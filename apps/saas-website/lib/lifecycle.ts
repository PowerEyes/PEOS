import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import { scheduleRecurringRenewals } from "@/lib/renewals";

const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

type AdminClient = ReturnType<typeof createAdminClient>;

type Org = {
  id: string;
  name: string | null;
  business_email: string | null;
  trial_ends_at: string | null;
};

type Subscription = {
  id: string;
  org_id: string;
  trial_ends_at: string | null;
  trial_reminder_sent_at: string | null;
  trial_expired_notice_sent_at: string | null;
  organizations: Org | Org[] | null;
};

type PlanLimits = {
  name: string | null;
  max_branches: number | null;
  max_employees: number | null;
  max_customers: number | null;
  storage_mb: number | null;
};

type LimitKey = Exclude<keyof PlanLimits, "name">;

type UsageSubscription = {
  id: string;
  org_id: string;
  status: string | null;
  organizations: Org | Org[] | null;
  billing_plans: PlanLimits | PlanLimits[] | null;
};

type UsageRow = {
  metric: string;
  value: number | string | null;
  period_start: string | null;
};

type UsageSummaryResult = {
  sent: number;
  skipped: number;
  failed: number;
  refreshFailed: boolean;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function orgOf(sub: Subscription): Org | null {
  return one(sub.organizations);
}

async function billingEmail(admin: AdminClient, org: Org): Promise<string | null> {
  if (org.business_email) return org.business_email;
  const { data: members } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("org_id", org.id)
    .eq("role", "owner")
    .limit(1);
  const ownerId = (members as any[] | null)?.[0]?.user_id;
  if (!ownerId) return null;
  const { data } = await admin.auth.admin.getUserById(ownerId);
  return data.user?.email ?? null;
}

async function notify(
  admin: AdminClient,
  sub: Subscription,
  kind: "reminder" | "expired",
): Promise<"sent" | "no-email" | "failed"> {
  const org = orgOf(sub);
  if (!org) return "no-email";
  const to = await billingEmail(admin, org);
  if (!to) return "no-email";

  const dashboard = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const days = sub.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(sub.trial_ends_at).getTime() - Date.now()) / 86_400_000))
    : 0;
  const subject = kind === "reminder"
    ? `Your PowerOS trial ends in ${days} day${days === 1 ? "" : "s"}`
    : "Your PowerOS trial has ended";
  const text = kind === "reminder"
    ? `Hello ${org.name || "there"},\n\nYour PowerOS trial ends on ${new Date(sub.trial_ends_at!).toLocaleDateString("en-IN")}. Choose a plan to keep full access: ${dashboard}/billing\n\nPowerOS`
    : `Hello ${org.name || "there"},\n\nYour PowerOS trial has ended. Your account is now read-only until you choose a plan: ${dashboard}/billing\n\nPowerOS`;
  const html = `<p>Hello ${org.name || "there"},</p><p>${kind === "reminder" ? `Your PowerOS trial ends on <strong>${new Date(sub.trial_ends_at!).toLocaleDateString("en-IN")}</strong>.` : "Your PowerOS trial has ended. Your account is now read-only."}</p><p><a href="${dashboard}/billing">Choose a plan</a> to keep full access.</p><p>— PowerOS</p>`;

  try {
    await sendEmail({
      to,
      subject,
      text,
      html,
      template: kind === "reminder" ? "trial_ending" : "trial_expired",
      context: { organisation: org.name, email: to, daysLeft: days, dashboardUrl: `${dashboard}/billing` },
      idempotencyKey: `trial:${kind}:${sub.id}:${new Date().toISOString().slice(0, 10)}`,
    });
  } catch {
    return "failed";
  }

  const column = kind === "reminder" ? "trial_reminder_sent_at" : "trial_expired_notice_sent_at";
  await admin.from("org_subscriptions").update({ [column]: new Date().toISOString() }).eq("id", sub.id);
  await admin.from("subscription_events").insert({
    org_id: sub.org_id,
    event_type: kind === "reminder" ? "subscription.trial_reminder_sent" : "subscription.trial_expired_notice_sent",
    payload: { subscription_id: sub.id, to },
  });
  return "sent";
}

/**
 * Monthly usage summaries ride on the same protected lifecycle sweep as trial
 * and dunning notices. The outbox idempotency key is one per organisation per
 * UTC calendar month, so an hourly cron cannot send duplicates.
 */
async function sendUsageSummaries(admin: AdminClient): Promise<UsageSummaryResult> {
  const result: UsageSummaryResult = { sent: 0, skipped: 0, failed: 0, refreshFailed: false };
  const now = new Date();
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const periodLabel = new Date(periodStart).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const { error: refreshError } = await admin.rpc("refresh_subscription_usage");
  if (refreshError) {
    result.refreshFailed = true;
    result.failed += 1;
    return result;
  }

  const { data: subscriptions, error: subscriptionError } = await admin
    .from("org_subscriptions")
    .select("id,org_id,status,organizations(id,name,business_email),billing_plans(name,max_branches,max_employees,max_customers,storage_mb)")
    .in("status", ["trialing", "active", "past_due"])
    .order("created_at", { ascending: false });
  if (subscriptionError) {
    result.failed += 1;
    return result;
  }

  // Keep only the newest subscription for each organisation.
  const latestByOrg = new Map<string, UsageSubscription>();
  for (const sub of (subscriptions ?? []) as UsageSubscription[]) {
    if (!latestByOrg.has(sub.org_id)) latestByOrg.set(sub.org_id, sub);
  }

  const website = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const metrics: Array<{ metric: string; label: string; limitKey: LimitKey }> = [
    { metric: "branches", label: "Branches", limitKey: "max_branches" },
    { metric: "employees", label: "Staff", limitKey: "max_employees" },
    { metric: "customers", label: "Customers", limitKey: "max_customers" },
    { metric: "storage_mb", label: "Storage (MB)", limitKey: "storage_mb" },
  ];

  for (const sub of latestByOrg.values()) {
    const org = one(sub.organizations);
    if (!org) {
      result.skipped += 1;
      continue;
    }
    const to = await billingEmail(admin, org);
    if (!to) {
      result.skipped += 1;
      continue;
    }

    const { data: usageRows, error: usageError } = await admin
      .from("subscription_usage")
      .select("metric,value,period_start")
      .eq("org_id", sub.org_id)
      .gte("period_start", periodStart)
      .order("period_start", { ascending: false });
    if (usageError || !(usageRows as UsageRow[] | null)?.length) {
      result.skipped += 1;
      continue;
    }
    const rowsByMetric = new Map((usageRows as UsageRow[]).map((row) => [row.metric, row]));
    const plan = one(sub.billing_plans);
    const rows = metrics.map(({ metric, label, limitKey }) => ({
      label,
      used: Number(rowsByMetric.get(metric)?.value ?? 0),
      limit: plan?.[limitKey] ?? null,
    }));

    try {
      const enqueued: any = await sendEmail({
        to,
        subject: `Your PowerOS usage for ${periodLabel}`,
        text: `Your PowerOS usage for ${periodLabel} is ready.`,
        template: "usage_summary",
        context: {
          organisation: org.name,
          email: to,
          periodLabel,
          rows,
          dashboardUrl: `${website}/dashboard`,
          billingUrl: `${website}/billing`,
        },
        idempotencyKey: `usage-summary:${sub.org_id}:${periodStart.slice(0, 10)}`,
      });
      if (enqueued?.duplicate === true) {
        result.skipped += 1;
        continue;
      }
      result.sent += 1;
      await admin.from("subscription_events").insert({
        org_id: sub.org_id,
        event_type: "subscription.usage_summary_sent",
        payload: { to, period_start: periodStart, rows },
      });
    } catch {
      result.failed += 1;
    }
  }

  return result;
}

/**
 * One idempotent lifecycle job:
 * 1. expire trials whose window ended (writes become read-only);
 * 2. auto-suspend payment-failed subscriptions whose grace window ended;
 * 3. email trial contacts at T-3 days and on expiry;
 * 4. send one usage summary per active organisation per UTC month;
 * 5. schedule Razorpay recurring renewals when enabled;
 * 6. record every decision in subscription_events.
 */
export async function runLifecycleSweep() {
  const admin = createAdminClient();
  const [{ data: expired, error: expiredError }, { data: dunning, error: dunningError }] = await Promise.all([
    admin.rpc("expire_trials"),
    admin.rpc("process_expired_dunning"),
  ]);
  if (expiredError) throw expiredError;
  if (dunningError) throw dunningError;

  const select = "id,org_id,trial_ends_at,trial_reminder_sent_at,trial_expired_notice_sent_at,organizations(id,name,business_email,trial_ends_at)";
  const [reminders, expiredNotices] = await Promise.all([
    admin.from("org_subscriptions").select(select)
      .eq("status", "trialing")
      .lte("trial_ends_at", daysFromNow(3))
      .gt("trial_ends_at", new Date().toISOString())
      .is("trial_reminder_sent_at", null),
    admin.from("org_subscriptions").select(select)
      .eq("status", "expired")
      .not("trial_ends_at", "is", null)
      .lte("trial_ends_at", new Date().toISOString())
      .is("trial_expired_notice_sent_at", null),
  ]);
  if (reminders.error) throw reminders.error;
  if (expiredNotices.error) throw expiredNotices.error;

  const renewals = await scheduleRecurringRenewals(admin);

  let remindersSent = 0;
  let expiredNoticesSent = 0;
  let skipped = 0;
  for (const sub of (reminders.data ?? []) as Subscription[]) {
    const result = await notify(admin, sub, "reminder");
    if (result === "sent") remindersSent += 1;
    else skipped += 1;
  }
  for (const sub of (expiredNotices.data ?? []) as Subscription[]) {
    const result = await notify(admin, sub, "expired");
    if (result === "sent") expiredNoticesSent += 1;
    else skipped += 1;
  }

  const usage = await sendUsageSummaries(admin);

  return {
    ok: true,
    expired: (expired as any)?.expired ?? 0,
    dunningSuspended: (dunning as any)?.suspended ?? 0,
    remindersSent,
    expiredNoticesSent,
    skipped,
    usageSummariesSent: usage.sent,
    usageSummariesSkipped: usage.skipped,
    usageSummariesFailed: usage.failed,
    usageRefreshFailed: usage.refreshFailed,
    renewalsScheduled: renewals.scheduled,
    renewalsSkipped: renewals.skipped,
    renewalErrors: renewals.errors,
    renewalsDisabled: renewals.disabled,
    at: new Date().toISOString(),
  };
}
