/** Normalise the composite result of platform_billing_identity() across PostgREST shapes. */
export function billingIdentity(data: unknown): { gstin: string; gstRateBp: number } {
  const row = (data as any)?.platform_billing_identity ?? data ?? {};
  return {
    gstin: String(row.gstin || ""),
    gstRateBp: Number(row.gst_rate_bp ?? 1800),
  };
}
