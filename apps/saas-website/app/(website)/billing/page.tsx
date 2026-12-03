import Link from "next/link";
import { redirect } from "next/navigation";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import BillingActions from "./billing-actions";
import PaymentMethods from "./payment-methods";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing" };

const money = (minor: number | string | null | undefined, currency: string) =>
  `${currency} ${((Number(minor || 0) / 100) || 0).toFixed(2)}`;

export default async function BillingPage({
  searchParams,
}: {
  searchParams: { paid?: string };
}) {
  const session = await getSiteSession();
  if (!session) redirect("/auth/login?next=/billing");
  const orgId = session.primaryOrganisationId;
  if (!orgId) redirect("/onboarding");

  const admin = createAdminClient();
  const [{ data: org }, { data: subscription }, { data: invoices }, { data: usage }, { data: paymentMethodsRpc }] =
    await Promise.all([
      admin.from("organizations").select("id,name,plan,status,trial_ends_at,gstin").eq("id", orgId).maybeSingle(),
      admin
        .from("org_subscriptions")
        .select("id,status,auto_renew,current_period_start,current_period_end,trial_ends_at,grace_ends_at,cancelled_at,dunning_stage,billing_plans(name,price_minor,currency,interval,max_branches,max_employees,max_customers,storage_mb)")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("subscription_invoices")
        .select("id,invoice_no,amount_minor,tax_minor,currency,status,issued_at,paid_at")
        .eq("org_id", orgId)
        .order("issued_at", { ascending: false })
        .limit(20),
      admin.from("subscription_usage").select("metric,value,period_end,period_start").eq("org_id", orgId)
        .order("period_start", { ascending: false }),
      admin.rpc("billing_list_payment_methods", { p_org_id: orgId }),
    ]);

  const plan: any = (subscription as any)?.billing_plans || null;
  const trialDays = org?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(org.trial_ends_at).getTime() - Date.now()) / 86_400_000))
    : 0;
  const status = subscription?.status || org?.status || "none";
  const usageRows = (usage as any[]) || [];
  const methodsRaw = (paymentMethodsRpc as any)?.billing_list_payment_methods ?? paymentMethodsRpc;
  const paymentMethods: any[] = Array.isArray(methodsRaw) ? methodsRaw : [];
  const defaultMethod = paymentMethods.find((method) => method.is_default);
  const usageValue = (metric: string) =>
    Number(usageRows.find((row) => row.metric === metric)?.value || 0);

  const limits = [
    ["Branches", usageValue("branches"), plan?.max_branches],
    ["Staff", usageValue("employees"), plan?.max_employees],
    ["Customers", usageValue("customers"), plan?.max_customers],
    ["Storage (MB)", usageValue("storage_mb"), plan?.storage_mb],
  ] as const;

  return (
    <div className="min-h-screen bg-navy-50 px-4 py-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-navy-900">Billing &amp; subscription</h1>
            <p className="text-sm text-slate-600">{org?.name || session.user.email}</p>
          </div>
          <Link href="/dashboard" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
            Back to dashboard
          </Link>
        </div>

        {searchParams.paid === "1" && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            Payment received. Your subscription is active and the GST invoice is ready below.
          </div>
        )}

        {status === "trialing" && trialDays > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Your free trial ends in {trialDays} day{trialDays === 1 ? "" : "s"}. Add a plan before then to keep full access.
            <Link className="ml-2 underline" href="/subscribe">Choose a plan</Link>
          </div>
        )}

        {(status === "past_due" || subscription?.dunning_stage !== "none") && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            We could not renew your subscription. Please update your payment method or choose a plan again.
            {subscription?.grace_ends_at && ` Grace window ends ${new Date(subscription.grace_ends_at).toLocaleDateString("en-IN")}.`}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-navy-900">Current plan</h2>
              <p className="mt-1 text-sm text-slate-600">
                {plan?.name || "No paid plan"} · status: <strong>{status}</strong>
              </p>
              {plan?.price_minor != null && (
                <p className="mt-1 text-sm text-slate-600">
                  {money(plan.price_minor, plan.currency)} / {plan.interval === "year" ? "year" : "month"}
                </p>
              )}
            </div>
            <BillingActions
              autoRenew={Boolean(subscription?.auto_renew)}
              status={String(status)}
            />
          </div>
          <dl className="mt-6 grid gap-4 border-t pt-4 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">Renewal</dt><dd className="font-medium">{subscription?.auto_renew ? "Auto renew on" : "Cancellation scheduled"}</dd></div>
            <div><dt className="text-slate-500">Current period ends</dt><dd className="font-medium">{subscription?.current_period_end ? new Date(subscription.current_period_end).toLocaleDateString("en-IN") : "—"}</dd></div>
            <div><dt className="text-slate-500">GSTIN</dt><dd className="font-medium">{org?.gstin || "Not provided"}</dd></div>
            <div>
              <dt className="text-slate-500">Payment method</dt>
              <dd className="font-medium">
                {defaultMethod
                  ? `${defaultMethod.brand || defaultMethod.method}${defaultMethod.last4 ? ` •••• ${defaultMethod.last4}` : ""}`
                  : "Not saved"}
              </dd>
            </div>
          </dl>
        </section>

        <PaymentMethods methods={paymentMethods} />

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-navy-900">Usage vs plan limits</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {limits.map(([name, used, limit]) => (
              <div key={name} className="rounded-xl border border-slate-200 p-4">
                <p className="text-sm text-slate-500">{name}</p>
                <p className="mt-1 text-xl font-bold text-navy-900">
                  {used} <span className="text-sm font-normal text-slate-500">/ {limit == null ? "Unlimited" : limit}</span>
                </p>
                {limit != null && (
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full bg-brand-500"
                      style={{ width: `${Math.min(100, (used / Math.max(limit, 1)) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-navy-900">Invoices</h2>
          {!invoices?.length ? (
            <p className="mt-4 text-sm text-slate-600">No invoices yet. Choose a plan to get started.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-slate-500">
                  <tr><th className="py-2">Invoice</th><th>Date</th><th>Amount</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {invoices.map((invoice: any) => (
                    <tr key={invoice.id} className="border-b last:border-0">
                      <td className="py-3 font-medium">{invoice.invoice_no || invoice.id.slice(0, 8)}</td>
                      <td>{new Date(invoice.issued_at).toLocaleDateString("en-IN")}</td>
                      <td>{money(Number(invoice.amount_minor) + Number(invoice.tax_minor), invoice.currency)}</td>
                      <td>{invoice.status}</td>
                      <td>
                        <a
                          href={`/api/billing/invoices/${invoice.id}`}
                          className="text-brand-600 underline"
                        >
                          Download PDF
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="flex flex-wrap gap-3">
          <Link href="/subscribe" className="rounded-lg bg-navy-900 px-5 py-3 text-sm font-semibold text-white">
            Change plan
          </Link>
          <Link href="/account/security" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm">
            Security settings
          </Link>
        </div>
      </div>
    </div>
  );
}
