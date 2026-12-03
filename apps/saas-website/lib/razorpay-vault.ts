/**
 * Razorpay customer/token helpers.
 *
 * Card numbers, CVVs, UPI PINs and other sensitive data never reach PowerOS.
 * We store only provider customer/token/mandate identifiers and display
 * metadata returned by Razorpay, through service-role RPCs.
 */

type AdminClient = any;
type PaymentEntity = Record<string, any>;

export function razorpayConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function recurringEnabled() {
  return process.env.RAZORPAY_RECURRING_ENABLED === "true";
}

function razorpayAuth() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

function unixToIso(value: unknown) {
  const seconds = Number(value || 0);
  if (!seconds) return null;
  const date = new Date(seconds > 10_000_000_000 ? seconds : seconds * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normaliseMethod(value: unknown) {
  const method = String(value || "").toLowerCase();
  if (["card", "upi", "bank_transfer", "wallet", "emi"].includes(method)) return method;
  return "other";
}

/** Ensure the organisation has a Razorpay customer before tokenized checkout. */
export async function ensureRazorpayCustomer(
  admin: AdminClient,
  orgId: string,
  details: { name?: string | null; email: string; phone?: string | null },
): Promise<string | null> {
  const auth = razorpayAuth();
  if (!auth || !orgId || !details.email) return null;

  const { data: org } = await admin
    .from("organizations")
    .select("razorpay_customer_id")
    .eq("id", orgId)
    .maybeSingle();
  if (org?.razorpay_customer_id) return String(org.razorpay_customer_id);

  const contact = String(details.phone || "").replace(/[^0-9]/g, "").slice(0, 15);
  const response = await fetch("https://api.razorpay.com/v1/customers", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: String(details.name || details.email.split("@")[0] || "PowerOS customer").slice(0, 160),
      email: details.email.slice(0, 254),
      ...(contact ? { contact } : {}),
      fail_existing: "0",
      notes: { poweros_org_id: orgId, source: "poweros_website" },
    }),
    cache: "no-store",
  });
  if (!response.ok) return null;

  const customer = await response.json();
  const customerId = String(customer?.id || "");
  if (!customerId) return null;
  await admin.rpc("billing_set_provider_customer", { p_org_id: orgId, p_customer_id: customerId });
  return customerId;
}

/** Fetch the richer token object Razorpay returns for a customer token. */
async function fetchTokenDetails(customerId: string, tokenId: string): Promise<PaymentEntity | null> {
  const auth = razorpayAuth();
  if (!auth || !customerId || !tokenId) return null;
  try {
    const response = await fetch(
      `https://api.razorpay.com/v1/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`,
      { headers: { Authorization: auth }, cache: "no-store" },
    );
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function tokenFromPayment(payment: PaymentEntity) {
  const tokenId = String(payment?.token_id || payment?.token?.id || "");
  const customerId = String(payment?.customer_id || "");
  if (!tokenId || !customerId) return null;
  return { tokenId, customerId };
}

/**
 * Store the token from a captured payment. Missing tokens are normal: a customer
 * may pay by a one-time method or decline mandate registration.
 */
export async function vaultPaymentFromEntity(
  admin: AdminClient,
  orgId: string,
  payment: PaymentEntity,
): Promise<{ vaulted: boolean; reason?: string; method?: string; is_recurring?: boolean }> {
  const found = tokenFromPayment(payment);
  if (!found) return { vaulted: false, reason: "no_token" };

  const details = await fetchTokenDetails(found.customerId, found.tokenId);
  const card = details?.card || payment?.card || payment?.token?.card || {};
  const method = normaliseMethod(details?.method || payment?.method || payment?.token?.method);
  const brand = String(card.network || card.brand || payment?.bank || details?.bank || "").slice(0, 80) || null;
  const last4 = String(card.last4 || "").slice(-4) || null;
  const expiryMonth = Number(card.expiry_month || 0) || null;
  const expiryYear = Number(card.expiry_year || 0) || null;
  const mandateId = String(
    details?.mrn || details?.mandate_id || payment?.mandate_id ||
    details?.recurring_details?.mrn || ""
  ).slice(0, 120) || null;
  const isRecurring = Boolean(
    details?.recurring || details?.flows?.recurring ||
    payment?.token?.recurring || payment?.recurring
  );
  const expiresAt = unixToIso(details?.expired_at || details?.recurring_details?.expired_at);

  try {
    const { data, error } = await admin.rpc("billing_vault_payment_method", {
      p_org_id: orgId,
      p_customer_id: found.customerId,
      p_token_id: found.tokenId,
      p_mandate_id: mandateId,
      p_method: method,
      p_brand: brand,
      p_last4: last4,
      p_expiry_month: expiryMonth,
      p_expiry_year: expiryYear,
      p_is_recurring: isRecurring,
      p_expires_at: expiresAt,
    });
    if (error) return { vaulted: false, reason: "vault_rpc_failed" };
    return {
      vaulted: true,
      method: (data as any)?.method || method,
      is_recurring: Boolean((data as any)?.is_recurring ?? isRecurring),
    };
  } catch {
    return { vaulted: false, reason: "vault_failed" };
  }
}

/** Delete the token at Razorpay when a customer removes a saved method. */
export async function deleteRazorpayToken(customerId: string, tokenId: string) {
  const auth = razorpayAuth();
  if (!auth || !customerId || !tokenId) return false;
  try {
    const response = await fetch(
      `https://api.razorpay.com/v1/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`,
      { method: "DELETE", headers: { Authorization: auth }, cache: "no-store" },
    );
    return response.ok;
  } catch {
    return false;
  }
}
