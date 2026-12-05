"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, ScanBarcode, Search } from "lucide-react";
import { Modal, useToast } from "@poweros/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CameraScanner } from "./CameraScanner";

export function GlobalBarcodeScanner({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [camOpen, setCamOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function resolveAndRedirect(raw: string) {
    const q = raw.trim();
    if (!q || busy) return;
    setBusy(true);
    try {
      const upper = q.toUpperCase();
      const sb = supabaseBrowser();

      // 1. Check exact prefix routes first for instant navigation
      if (upper.startsWith("RX-")) {
        toast(`Opening prescription ${upper}`);
        onClose();
        router.push(`/prescriptions?q=${encodeURIComponent(q)}`);
        return;
      }
      if (upper.startsWith("REP-")) {
        toast(`Opening repair ${upper}`);
        onClose();
        router.push(`/repairs?q=${encodeURIComponent(q)}`);
        return;
      }

      // 2. Query Supabase across core ERP tables in parallel
      const [prodRes, custRes, saleRes, repairRes, rxRes] = await Promise.all([
        sb.from("products").select("id,sku,model").or(`barcode.eq.${q},sku.eq.${upper}`).limit(1).maybeSingle(),
        sb.from("customers").select("id,customer_code,vision_id,full_name").or(`customer_code.eq.${upper},vision_id.eq.${upper},phone.eq.${q}`).limit(1).maybeSingle(),
        sb.from("sales").select("id,code,kind").eq("code", upper).limit(1).maybeSingle(),
        sb.from("repairs").select("id,code").eq("code", upper).limit(1).maybeSingle(),
        sb.from("prescriptions").select("id,rx_code").eq("rx_code", upper).limit(1).maybeSingle(),
      ]);

      if (prodRes.data) {
        toast(`Found product: ${prodRes.data.model} (${prodRes.data.sku})`);
        onClose();
        router.push(`/inventory?q=${encodeURIComponent(q)}`);
        return;
      }
      if (custRes.data) {
        toast(`Found customer: ${custRes.data.full_name}`);
        onClose();
        router.push(`/customers?q=${encodeURIComponent(q)}`);
        return;
      }
      if (saleRes.data) {
        toast(`Found ${saleRes.data.kind === "quotation" ? "quotation" : "order"}: ${saleRes.data.code}`);
        onClose();
        router.push(`/orders?q=${encodeURIComponent(q)}`);
        return;
      }
      if (repairRes.data) {
        toast(`Found repair: ${repairRes.data.code}`);
        onClose();
        router.push(`/repairs?q=${encodeURIComponent(q)}`);
        return;
      }
      if (rxRes.data) {
        toast(`Found prescription: ${rxRes.data.rx_code}`);
        onClose();
        router.push(`/prescriptions?q=${encodeURIComponent(q)}`);
        return;
      }

      // 3. Fallback to inventory search if no exact ID matched
      toast(`Searching inventory for "${q}"`);
      onClose();
      router.push(`/inventory?q=${encodeURIComponent(q)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal
        open={open && !camOpen}
        onClose={onClose}
        title="Universal Barcode Scanner"
        subtitle="Scan or enter any Product SKU/Barcode, Order, Repair, Prescription, or Customer ID"
      >
        <div className="space-y-4 p-6">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ScanBarcode size={16} className="pointer-events-none absolute left-3.5 top-3 text-gold-500" />
              <input
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void resolveAndRedirect(code);
                  }
                }}
                placeholder="Scan with USB scanner or type code…"
                className="field pl-10"
              />
            </div>
            <button
              type="button"
              disabled={busy || !code.trim()}
              onClick={() => void resolveAndRedirect(code)}
              className="btn btn-primary shrink-0"
            >
              <Search size={15} />
              {busy ? "Finding…" : "Go"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCamOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-navy-200 bg-navy-50/40 px-4 py-5 text-sm font-semibold text-navy-900 transition hover:border-navy-400 hover:bg-navy-50"
          >
            <Camera size={20} className="text-gold-600" />
            <span>Open Camera Barcode Scanner</span>
          </button>

          <p className="text-center text-xs text-slate-400">
            Supports Product Barcodes/SKUs, Customer/Vision IDs, Orders, Repairs (REP-), and Prescriptions (RX-).
          </p>
        </div>
      </Modal>

      <CameraScanner
        open={camOpen}
        onClose={() => setCamOpen(false)}
        onResult={(scanned) => {
          setCode(scanned);
          void resolveAndRedirect(scanned);
        }}
      />
    </>
  );
}
