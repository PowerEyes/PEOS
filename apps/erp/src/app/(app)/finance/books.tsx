"use client";
import { useEffect, useMemo, useState } from "react";
import { useScope } from "@/components/ScopeContext";
import { Drawer, Pill, useToast } from "@poweros/ui";
import { Plus, RefreshCw, RotateCcw } from "lucide-react";
import { dbError, inr } from "@poweros/business-rules";
import { supabaseBrowser } from "@/lib/supabase/client";
import {
  createAccount, createJournal, createPeriod, createTaxCodeVersion,
  approveTaxCodeVersion, closeAccountingPeriod, postJournal, reverseJournal,
} from "./books-actions";

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (rows: any[], k: string) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const Field = ({ t, children }: { t: string; children: React.ReactNode }) =>
  <label className="block"><span className="mb-1 block text-xs text-slate-500">{t}</span>{children}</label>;
const tone = (s: string): "green" | "gold" | "grey" | "blue" | "red" =>
  s === "posted" || s === "active" || s === "closed" ? "green"
    : s === "reversed" || s === "locked" || s === "inactive" ? "grey"
      : s === "pending_approval" || s === "draft" || s === "requested" ? "gold" : "blue";

type Line = { account_id: string; debit: string; credit: string; tax_code: string };
const blankLine = (): Line => ({ account_id: "", debit: "", credit: "", tax_code: "" });

/** Double-entry foundation: journals, chart of accounts, periods and effective-dated tax versions. */
export function BooksTab({ branches }: { branches: any[] }) {
  const scope = useScope();
  const toast = useToast();
  const [sub, setSub] = useState<"Journals" | "Chart of Accounts" | "Periods" | "Tax Codes">("Journals");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [role, setRole] = useState("");
  const [journals, setJournals] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [periods, setPeriods] = useState<any[]>([]);
  const [taxVersions, setTaxVersions] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [jOpen, setJOpen] = useState(false);
  const [aOpen, setAOpen] = useState(false);
  const [pOpen, setPOpen] = useState(false);
  const [tOpen, setTOpen] = useState(false);
  const [jf, setJF] = useState({ posting_date: isoDate(new Date()), branch_id: "", period_id: "", reference: "", memo: "", lines: [blankLine()] as Line[] });
  const [af, setAF] = useState({ code: "", name: "", type: "asset", parent_id: "", branch_id: "", active: true });
  const [pf, setPF] = useState({ name: "", start_date: isoDate(new Date()), end_date: isoDate(new Date(Date.now() + 90 * 86400000)) });
  const [tf, setTF] = useState({ hsn_sac: "", description: "", rate_type: "CGST", rate: "", effective_from: isoDate(new Date()), effective_to: "" });

  const canApprove = ["owner", "admin", "accountant"].includes(role);
  const canPost = ["owner", "admin", "accountant", "branch_manager"].includes(role);

  useEffect(() => {
    let live = true;
    setLoading(true);
    (async () => {
      const sb = supabaseBrowser();
      const [j, a, p, t, u] = await Promise.all([
        sb.from("journals").select("id,code,posting_date,period_id,branch_id,source_type,reference,status,memo,created_by,posted_by,posted_at,reversal_of,created_at,journal_lines(id,account_id,debit,credit,branch_id,tax_code,metadata)").order("created_at", { ascending: false }).limit(400),
        sb.from("chart_of_accounts").select("id,code,name,type,parent_id,active,branch_id").order("code"),
        sb.from("accounting_periods").select("id,name,start_date,end_date,status,closed_at").order("start_date", { ascending: false }),
        sb.from("tax_code_versions").select("id,hsn_sac,description,rate_type,rate,effective_from,effective_to,status,approved_by,approved_at").order("effective_from", { ascending: false }),
        sb.auth.getUser(),
      ]);
      if (!live) return;
      if (j.error) toast(dbError(j.error.message), "err"); else setJournals(j.data ?? []);
      if (a.error) toast(dbError(a.error.message), "err"); else setAccounts(a.data ?? []);
      if (p.error) toast(dbError(p.error.message), "err"); else setPeriods(p.data ?? []);
      if (t.error) toast(dbError(t.error.message), "err"); else setTaxVersions(t.data ?? []);
      if (u.data.user) {
        const { data: prof } = await sb.from("profiles").select("role_key").eq("id", u.data.user.id).maybeSingle();
        if (live) setRole(prof?.role_key ?? "");
      }
      setLoading(false);
    })();
    return () => { live = false; };
  }, [refreshKey]);

  const reload = () => setRefreshKey((k) => k + 1);
  const visibleAccounts = useMemo(() => accounts.filter((a) => !scope || !a.branch_id || a.branch_id === scope), [accounts, scope]);
  const visibleJournals = useMemo(() => journals.filter((j) => !scope || !j.branch_id || j.branch_id === scope), [journals, scope]);
  const accountLabel = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} · ${a.name}` : id.slice(0, 8);
  };
  const jDebit = r2(jf.lines.reduce((a, l) => a + Number(l.debit || 0), 0));
  const jCredit = r2(jf.lines.reduce((a, l) => a + Number(l.credit || 0), 0));
  const jBalanced = jDebit > 0 && jDebit === jCredit;

  function setLine(i: number, patch: Partial<Line>) {
    setJF((f) => ({ ...f, lines: f.lines.map((l, n) => n === i ? { ...l, ...patch } : l) }));
  }

  async function run<T extends { error?: string; ok?: string }>(fn: () => Promise<T>, success?: string): Promise<T | null> {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (r.error) { toast(r.error, "err"); return null; }
    if (success || r.ok) toast(success ?? r.ok!);
    reload();
    return r;
  }

  async function saveJournal(post: boolean) {
    if (!jBalanced) return toast("Debits and credits must match before saving", "err");
    const lines = jf.lines.map((l) => ({
      account_id: l.account_id, debit: Number(l.debit || 0), credit: Number(l.credit || 0),
      tax_code: l.tax_code || undefined, branch_id: jf.branch_id || undefined,
    }));
    const saved = await run(() => createJournal({
      posting_date: jf.posting_date, branch_id: jf.branch_id || undefined,
      period_id: jf.period_id || undefined, reference: jf.reference, memo: jf.memo, lines,
    }));
    if (!saved?.id) return;
    if (post) {
      const r = await run(() => postJournal(saved.id!), "Journal saved and posted");
      if (r) setJOpen(false);
    } else setJOpen(false);
  }

  async function saveAccount() {
    const r = await run(() => createAccount({ ...af, parent_id: af.parent_id || null, branch_id: af.branch_id || null }));
    if (r) { setAOpen(false); setAF({ code: "", name: "", type: "asset", parent_id: "", branch_id: "", active: true }); }
  }
  async function savePeriod() {
    const r = await run(() => createPeriod(pf));
    if (r) { setPOpen(false); setPF({ name: "", start_date: isoDate(new Date()), end_date: isoDate(new Date(Date.now() + 90 * 86400000)) }); }
  }
  async function saveTax() {
    const r = await run(() => createTaxCodeVersion({ ...tf, rate: Number(tf.rate), effective_to: tf.effective_to || null }), "Saved as pending_approval — not an accountant sign-off");
    if (r) { setTOpen(false); setTF({ hsn_sac: "", description: "", rate_type: "CGST", rate: "", effective_from: isoDate(new Date()), effective_to: "" }); }
  }

  const Journals = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Balanced double-entry journals. Posted entries are immutable; corrections are made with a reversal.</p>
        <div className="flex gap-2">
          <button onClick={reload} className="btn btn-ghost !py-1 text-xs"><RefreshCw size={14} />Refresh</button>
          {canPost && <button onClick={() => setJOpen(true)} className="btn btn-primary"><Plus size={16} />New journal</button>}
        </div>
      </div>
      {loading ? <div className="card p-10 text-center text-slate-500">Loading journals…</div>
        : visibleJournals.length === 0 ? <div className="card p-10 text-center text-slate-500">No journals yet.</div>
          : visibleJournals.map((j) => {
            const lines = j.journal_lines ?? [];
            return <div key={j.id} className="card space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{j.code} <span className="text-xs font-normal text-slate-500">{j.posting_date} · {j.reference || "No reference"}</span></p>
                  <p className="truncate text-xs text-slate-500">{j.memo || j.source_type || "Manual entry"}{j.posted_at ? ` · posted ${new Date(j.posted_at).toLocaleString("en-IN")}` : ""}</p>
                </div>
                <Pill tone={tone(j.status)}>{j.status}</Pill>
                {j.status === "draft" && canPost && <button disabled={busy} onClick={async () => { await run(() => postJournal(j.id)); }} className="btn btn-ghost !py-1 text-xs">Post</button>}
                {j.status === "posted" && canPost && <button disabled={busy} onClick={async () => { await run(() => reverseJournal(j.id), "Reversal posted"); }} className="btn btn-ghost !py-1 text-xs"><RotateCcw size={13} />Reverse</button>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-slate-500"><tr className="border-b"><th className="py-1 text-left">Account</th><th className="py-1 text-left">Tax code</th><th className="py-1 text-right">Debit</th><th className="py-1 text-right">Credit</th></tr></thead>
                  <tbody className="divide-y divide-slate-50">
                    {lines.map((l: any) => <tr key={l.id}><td className="py-1.5">{accountLabel(l.account_id)}</td><td className="py-1.5 text-xs text-slate-500">{l.tax_code || "—"}</td><td className="py-1.5 text-right">{Number(l.debit) ? inr(r2(l.debit)) : "—"}</td><td className="py-1.5 text-right">{Number(l.credit) ? inr(r2(l.credit)) : "—"}</td></tr>)}
                  </tbody>
                  <tfoot className="border-t font-semibold"><tr><td colSpan={2}>Total</td><td className="py-1.5 text-right">{inr(r2(sum(lines, "debit")))}</td><td className="py-1.5 text-right">{inr(r2(sum(lines, "credit")))}</td></tr></tfoot>
                </table>
              </div>
              {j.reversal_of && <p className="text-xs text-slate-500">Reversal of an earlier journal.</p>}
            </div>;
          })}
      <Drawer open={jOpen} onClose={() => setJOpen(false)} title="New journal" subtitle="Draft first, then post into an open accounting period"
        footer={<><button onClick={() => setJOpen(false)} className="btn btn-ghost">Cancel</button>
          <button disabled={busy || !jBalanced} onClick={() => saveJournal(false)} className="btn btn-ghost">Save draft</button>
          <button disabled={busy || !jBalanced} onClick={() => saveJournal(true)} className="btn btn-gold">Save &amp; post</button></>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field t="Posting date"><input type="date" className="field" value={jf.posting_date} onChange={(e) => setJF({ ...jf, posting_date: e.target.value })} /></Field>
            <Field t="Branch"><select className="field" value={jf.branch_id} onChange={(e) => setJF({ ...jf, branch_id: e.target.value })}><option value="">Organisation-wide</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            <Field t="Accounting period"><select className="field" value={jf.period_id} onChange={(e) => setJF({ ...jf, period_id: e.target.value })}><option value="">Auto: open period for posting date</option>{periods.filter((p) => p.status === "open").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field t="Reference"><input className="field" value={jf.reference} onChange={(e) => setJF({ ...jf, reference: e.target.value })} placeholder="Bank ref, invoice no…" /></Field>
          </div>
          <Field t="Memo"><textarea className="field" rows={2} value={jf.memo} onChange={(e) => setJF({ ...jf, memo: e.target.value })} /></Field>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">Lines</p>
            {jf.lines.map((l, i) => <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-3 sm:grid-cols-[1fr_90px_90px_90px_28px]">
              <Field t="Account"><select className="field" value={l.account_id} onChange={(e) => setLine(i, { account_id: e.target.value })}><option value="">Select…</option>{visibleAccounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></Field>
              <Field t="Debit (₹)"><input className="field" inputMode="decimal" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: "" })} /></Field>
              <Field t="Credit (₹)"><input className="field" inputMode="decimal" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: "" })} /></Field>
              <Field t="Tax code"><input className="field" value={l.tax_code} onChange={(e) => setLine(i, { tax_code: e.target.value })} /></Field>
              <button disabled={jf.lines.length === 1} onClick={() => setJF((f) => ({ ...f, lines: f.lines.filter((_, n) => n !== i) }))} className="btn btn-ghost mt-5 !px-2 text-rose-600" aria-label="Remove line">×</button>
            </div>)}
            <button onClick={() => setJF((f) => ({ ...f, lines: [...f.lines, blankLine()] }))} className="btn btn-ghost !py-1 text-xs"><Plus size={13} />Add line</button>
          </div>
          <div className={`flex justify-between rounded-xl p-3 text-sm ${jBalanced ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            <span>{jBalanced ? "Balanced" : "Debits and credits must match"}</span>
            <span className="font-semibold">{inr(jDebit)} / {inr(jCredit)}</span>
          </div>
        </div>
      </Drawer>
    </div>);

  const Accounts = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Organisation chart of accounts. Branch-specific accounts are only usable in that branch.</p>
        <div className="flex gap-2"><button onClick={reload} className="btn btn-ghost !py-1 text-xs"><RefreshCw size={14} />Refresh</button>{canPost && <button onClick={() => setAOpen(true)} className="btn btn-primary"><Plus size={16} />New account</button>}</div>
      </div>
      {visibleAccounts.length === 0 ? <div className="card p-10 text-center text-slate-500">No accounts yet.</div> :
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3 text-left">Code</th><th className="p-3 text-left">Account</th><th className="p-3 text-left">Type</th><th className="p-3 text-left">Parent</th><th className="p-3 text-left">Branch</th><th className="p-3 text-left">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{visibleAccounts.map((a) => <tr key={a.id}><td className="p-3 font-mono text-xs">{a.code}</td><td className="p-3 font-medium">{a.name}</td><td className="p-3 capitalize">{a.type}</td><td className="p-3 text-xs text-slate-500">{a.parent_id ? accountLabel(a.parent_id) : "—"}</td><td className="p-3 text-xs text-slate-500">{branches.find((b) => b.id === a.branch_id)?.name ?? "All"}</td><td className="p-3"><Pill tone={tone(a.active ? "active" : "inactive")}>{a.active ? "active" : "inactive"}</Pill></td></tr>)}</tbody></table></div>}
      <Drawer open={aOpen} onClose={() => setAOpen(false)} title="New account" footer={<><button onClick={() => setAOpen(false)} className="btn btn-ghost">Cancel</button><button disabled={busy} onClick={saveAccount} className="btn btn-gold">Save account</button></>}>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2"><Field t="Code"><input className="field" value={af.code} onChange={(e) => setAF({ ...af, code: e.target.value })} placeholder="1200" /></Field>
            <Field t="Type"><select className="field" value={af.type} onChange={(e) => setAF({ ...af, type: e.target.value })}>{["asset", "liability", "equity", "income", "expense"].map((t) => <option key={t} value={t} className="capitalize">{t}</option>)}</select></Field></div>
          <Field t="Name"><input className="field" value={af.name} onChange={(e) => setAF({ ...af, name: e.target.value })} placeholder="Accounts Receivable" /></Field>
          <Field t="Parent account"><select className="field" value={af.parent_id} onChange={(e) => setAF({ ...af, parent_id: e.target.value })}><option value="">None</option>{visibleAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></Field>
          <Field t="Branch"><select className="field" value={af.branch_id} onChange={(e) => setAF({ ...af, branch_id: e.target.value })}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={af.active} onChange={(e) => setAF({ ...af, active: e.target.checked })} />Active</label>
        </div>
      </Drawer>
    </div>);

  const Periods = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Journals post only into open periods. Closed and locked periods cannot be reopened.</p>
        <div className="flex gap-2"><button onClick={reload} className="btn btn-ghost !py-1 text-xs"><RefreshCw size={14} />Refresh</button>{canPost && <button onClick={() => setPOpen(true)} className="btn btn-primary"><Plus size={16} />New period</button>}</div>
      </div>
      {periods.length === 0 ? <div className="card p-10 text-center text-slate-500">No accounting periods. Create one before posting.</div> :
        <div className="card divide-y divide-slate-100">{periods.map((p) => <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <span className="min-w-0 flex-1"><b>{p.name}</b><span className="block text-xs text-slate-500">{p.start_date} → {p.end_date}{p.closed_at ? ` · closed ${new Date(p.closed_at).toLocaleDateString("en-IN")}` : ""}</span></span>
          <Pill tone={tone(p.status)}>{p.status}</Pill>
          {p.status === "open" && canApprove && <button disabled={busy} onClick={async () => { await run(() => closeAccountingPeriod(p.id)); }} className="btn btn-ghost !py-1 text-xs">Close period</button>}
          {p.status === "open" && !canApprove && <span className="text-xs text-slate-400">Accountant / admin closes</span>}
        </div>)}</div>}
      <Drawer open={pOpen} onClose={() => setPOpen(false)} title="New accounting period" footer={<><button onClick={() => setPOpen(false)} className="btn btn-ghost">Cancel</button><button disabled={busy} onClick={savePeriod} className="btn btn-gold">Save period</button></>}>
        <div className="space-y-3"><Field t="Name"><input className="field" value={pf.name} onChange={(e) => setPF({ ...pf, name: e.target.value })} placeholder="FY 2026-27 · April" /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field t="Start date"><input type="date" className="field" value={pf.start_date} onChange={(e) => setPF({ ...pf, start_date: e.target.value })} /></Field>
            <Field t="End date"><input type="date" className="field" value={pf.end_date} onChange={(e) => setPF({ ...pf, end_date: e.target.value })} /></Field></div>
          <p className="text-xs text-slate-500">New periods open automatically. Closing is restricted to an assigned accountant or admin.</p></div>
      </Drawer>
    </div>);

  const TaxCodes = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Effective-dated HSN/SAC and GST rate versions. New versions always start pending_approval.</p>
        <div className="flex gap-2"><button onClick={reload} className="btn btn-ghost !py-1 text-xs"><RefreshCw size={14} />Refresh</button>{canPost && <button onClick={() => setTOpen(true)} className="btn btn-primary"><Plus size={16} />New tax version</button>}</div>
      </div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        Pending versions are not approved and are not accountant sign-off. Approve only after a qualified accountant reviews the classification, rate and effective dates; the approving user is recorded on the version.
      </div>
      {taxVersions.length === 0 ? <div className="card p-10 text-center text-slate-500">No tax versions yet.</div> :
        <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-3 text-left">HSN/SAC</th><th className="p-3 text-left">Description</th><th className="p-3 text-left">Rate</th><th className="p-3 text-left">Effective</th><th className="p-3 text-left">Status</th><th className="p-3 text-left" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{taxVersions.map((t) => <tr key={t.id}>
            <td className="p-3 font-mono text-xs">{t.hsn_sac}</td><td className="p-3">{t.description}</td>
            <td className="p-3">{t.rate_type} {Number(t.rate)}%</td>
            <td className="p-3 text-xs text-slate-500">{t.effective_from}{t.effective_to ? ` → ${t.effective_to}` : " → open"}</td>
            <td className="p-3"><Pill tone={tone(t.status)}>{t.status === "pending_approval" ? "pending_approval" : t.status}</Pill><span className="block text-[11px] text-slate-400">{t.status === "active" ? "explicitly approved" : "awaiting approval"}</span></td>
            <td className="p-3">{t.status === "pending_approval" && canApprove && <button disabled={busy} onClick={async () => { await run(() => approveTaxCodeVersion(t.id)); }} className="btn btn-ghost !py-1 text-xs">Approve</button>}</td>
          </tr>)}</tbody></table></div>}
      <Drawer open={tOpen} onClose={() => setTOpen(false)} title="New tax version" subtitle="Stored as pending_approval until explicitly approved"
        footer={<><button onClick={() => setTOpen(false)} className="btn btn-ghost">Cancel</button><button disabled={busy} onClick={saveTax} className="btn btn-gold">Save version</button></>}>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2"><Field t="HSN / SAC"><input className="field" value={tf.hsn_sac} onChange={(e) => setTF({ ...tf, hsn_sac: e.target.value })} placeholder="9004" /></Field>
            <Field t="Rate type"><select className="field" value={tf.rate_type} onChange={(e) => setTF({ ...tf, rate_type: e.target.value })}>{["CGST", "SGST", "IGST", "UTGST"].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
          <Field t="Description"><input className="field" value={tf.description} onChange={(e) => setTF({ ...tf, description: e.target.value })} placeholder="Spectacle frames" /></Field>
          <Field t="Rate (%)"><input className="field" inputMode="decimal" value={tf.rate} onChange={(e) => setTF({ ...tf, rate: e.target.value })} placeholder="5" /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field t="Effective from"><input type="date" className="field" value={tf.effective_from} onChange={(e) => setTF({ ...tf, effective_from: e.target.value })} /></Field>
            <Field t="Effective to (optional)"><input type="date" className="field" value={tf.effective_to} onChange={(e) => setTF({ ...tf, effective_to: e.target.value })} /></Field></div>
          <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Status: <b>pending_approval</b>. This form never marks a tax version approved.</div>
        </div>
      </Drawer>
    </div>);

  const SUBTABS = ["Journals", "Chart of Accounts", "Periods", "Tax Codes"] as const;
  return <div className="space-y-4">
    <div className="flex gap-1 overflow-x-auto rounded-2xl bg-white p-1 shadow-sm">
      {SUBTABS.map((t) => <button key={t} onClick={() => setSub(t)} className={`whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium ${sub === t ? "bg-navy-800 text-white" : "text-slate-600 hover:bg-slate-50"}`}>{t}</button>)}
    </div>
    {sub === "Journals" && Journals}
    {sub === "Chart of Accounts" && Accounts}
    {sub === "Periods" && Periods}
    {sub === "Tax Codes" && TaxCodes}
  </div>;
}
