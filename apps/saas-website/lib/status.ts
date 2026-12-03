import { serviceDb } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";

export type StatusLevel = "operational" | "degraded" | "down";
export type StatusCheck = {
  name: string;
  status: StatusLevel;
  detail: string;
  latencyMs?: number;
};

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; error?: unknown; ms: number }> {
  const start = Date.now();
  try {
    return { value: await fn(), ms: Date.now() - start };
  } catch (error) {
    return { error, ms: Date.now() - start };
  }
}

export async function getSystemStatus(): Promise<{
  status: StatusLevel;
  updatedAt: string;
  checks: StatusCheck[];
}> {
  const database = await timed(async () => {
    const { error } = await serviceDb().from("billing_plans").select("id").limit(1);
    if (error) throw error;
  });

  const auth = await timed(async () => {
    const { error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error) throw error;
  });

  const emailBase = (process.env.EMAIL_SERVICE_URL || "").replace(/\/$/, "");
  const email = await timed(async () => {
    if (!emailBase) return "not configured";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(`${emailBase}/health`, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return "ok";
    } finally {
      clearTimeout(timer);
    }
  });

  const checks: StatusCheck[] = [
    {
      name: "Database",
      status: database.error ? "down" : "operational",
      detail: database.error ? "Catalogue query failed" : "Supabase Postgres reachable",
      latencyMs: database.ms,
    },
    {
      name: "Authentication",
      status: auth.error ? "degraded" : "operational",
      detail: auth.error ? "Auth administration check failed" : "Supabase Auth reachable",
      latencyMs: auth.ms,
    },
    {
      name: "Email delivery",
      status: email.error ? "degraded" : email.value === "not configured" ? "degraded" : "operational",
      detail: email.error ? "Email service did not answer" : email.value === "not configured" ? "EMAIL_SERVICE_URL is not configured" : "Email service reachable",
      latencyMs: email.ms,
    },
  ];

  const status: StatusLevel = checks.some((check) => check.status === "down")
    ? "down"
    : checks.some((check) => check.status === "degraded")
      ? "degraded"
      : "operational";

  return { status, updatedAt: new Date().toISOString(), checks };
}
