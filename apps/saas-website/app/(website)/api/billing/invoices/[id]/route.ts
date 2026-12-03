import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { simplePdf } from "@/lib/pdf";
import { billingIdentity } from "@/lib/billing";

export const dynamic = "force-dynamic";

const money = (minor: number | null | undefined, currency: string) =>
  `${currency} ${((Number(minor || 0) / 100) || 0).toFixed(2)}`;

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: invoice } = await admin
    .from("subscription_invoices")
    .select("id,invoice_no,org_id,amount_minor,tax_minor,currency,status,issued_at,paid_at,billing_name,billing_gstin,provider_order_id")
    .eq("id", params.id)
    .maybeSingle();

  if (!invoice || invoice.org_id !== session.primaryOrganisationId) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const { data: identity } = await admin.rpc("platform_billing_identity");
  const sellerGstin = billingIdentity(identity).gstin || "Not configured";
  const total = Number(invoice.amount_minor) + Number(invoice.tax_minor);
  const currency = invoice.currency || "INR";

  const pdf = simplePdf([
    "POWEROS - TAX INVOICE",
    `Invoice: ${invoice.invoice_no || invoice.id}`,
    `Date: ${new Date(invoice.issued_at).toLocaleDateString("en-IN")}`,
    `Status: ${invoice.status}`,
    "",
    `Billed to: ${invoice.billing_name || session.user.email}`,
    `GSTIN: ${invoice.billing_gstin || "Not provided"}`,
    `Seller GSTIN: ${sellerGstin}`,
    "",
    `Subscription plan amount: ${money(invoice.amount_minor, currency)}`,
    `GST: ${money(invoice.tax_minor, currency)}`,
    `Total paid: ${money(total, currency)}`,
    "",
    `Razorpay order: ${invoice.provider_order_id || "-"}`,
    "PowerOS · software for optical retail",
  ]);

  return new NextResponse(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoice.invoice_no || invoice.id}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
