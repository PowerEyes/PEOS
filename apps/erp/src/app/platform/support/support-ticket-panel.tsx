"use client";
import { useState, useTransition } from "react";
import { deleteSupportAttachment, replySupportTicket, updateSupportTicket } from "../actions";

type Staff = { user_id: string | null; email: string };
type Ticket = {
  id: string;
  subject: string;
  body: string | null;
  status: string;
  priority: string;
  org_id: string;
  assigned_to: string | null;
  sla_due_at: string | null;
  first_response_at: string | null;
  resolved_at: string | null;
  tags: string[] | null;
  created_at: string;
  updated_at: string;
  csat?: { rating: number; comment: string | null } | { rating: number; comment: string | null }[] | null;
  attachments?: Attachment[];
};
type Attachment = {
  id: string;
  file_name: string;
  size_bytes: number;
  url: string | null;
};
type CannedResponse = { id: string; title: string; body: string };
type Message = {
  id: string;
  body: string;
  author_name: string | null;
  is_internal: boolean | null;
  created_at: string | null;
};

function slaLabel(ticket: Ticket) {
  if (!ticket.sla_due_at) return { text: "SLA not set", tone: "text-slate-500" };
  if (ticket.first_response_at) {
    const responded = new Date(ticket.first_response_at).getTime();
    const due = new Date(ticket.sla_due_at).getTime();
    return responded <= due
      ? { text: "First response on time", tone: "text-emerald-400" }
      : { text: "First response late", tone: "text-amber-400" };
  }
  if (["resolved", "closed"].includes(ticket.status)) return { text: "Closed before response", tone: "text-slate-500" };
  const hours = Math.ceil((new Date(ticket.sla_due_at).getTime() - Date.now()) / 3_600_000);
  return hours <= 0
    ? { text: `SLA overdue by ${Math.abs(hours)}h`, tone: "text-rose-400" }
    : { text: `First response due in ${hours}h`, tone: hours <= 2 ? "text-amber-400" : "text-slate-400" };
}

function TicketDetail({ ticket, messages, orgName, staff, cannedResponses }: {
  ticket: Ticket;
  messages: Message[];
  orgName: string;
  staff: Staff[];
  cannedResponses: CannedResponse[];
}) {
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const sla = slaLabel(ticket);
  const csat = Array.isArray(ticket.csat) ? ticket.csat[0] ?? null : ticket.csat ?? null;

  const removeAttachment = (id: string) => start(async () => {
    setMsg("");
    const result = await deleteSupportAttachment(id);
    setMsg(result.error ?? result.ok ?? "");
  });

  const save = (formData: FormData) => start(async () => {
    setMsg("");
    const assignedTo = String(formData.get("assigned_to") || "") || null;
    const r = await updateSupportTicket(ticket.id, {
      status: String(formData.get("status") || ""),
      priority: String(formData.get("priority") || ""),
      assignedTo,
      tags: String(formData.get("tags") || "").split(","),
    });
    setMsg(r.error ?? r.ok ?? "");
  });

  const reply = (internal: boolean) => start(async () => {
    setMsg("");
    if (!body.trim()) return setMsg("Write a reply first.");
    const r = await replySupportTicket(ticket.id, body, internal);
    setMsg(r.error ?? r.ok ?? "");
    if (r.ok) setBody("");
  });

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-semibold">{ticket.subject}</p>
          <span className={`text-xs font-medium ${sla.tone}`}>{sla.text}</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {orgName} · opened {new Date(ticket.created_at).toLocaleString("en-IN")}
          {ticket.first_response_at ? ` · first reply ${new Date(ticket.first_response_at).toLocaleString("en-IN")}` : ""}
        </p>
        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{ticket.body}</p>
      </div>

      <form action={save} className="grid gap-2 sm:grid-cols-5">
        <label className="text-xs text-slate-400">Status
          <select name="status" defaultValue={ticket.status} disabled={pending}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200">
            {["open", "pending", "resolved", "closed"].map((x) => <option key={x} value={x} className="capitalize">{x}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Priority
          <select name="priority" defaultValue={ticket.priority} disabled={pending}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200">
            {["low", "normal", "high", "urgent"].map((x) => <option key={x} value={x} className="capitalize">{x}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Assigned to
          <select name="assigned_to" defaultValue={ticket.assigned_to ?? ""} disabled={pending}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200">
            <option value="">Unassigned</option>
            {staff.filter((s) => s.user_id).map((s) => <option key={s.user_id!} value={s.user_id!}>{s.email}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Tags
          <input name="tags" defaultValue={(ticket.tags ?? []).join(", ")} maxLength={200} placeholder="billing, urgent"
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200" />
        </label>
        <button disabled={pending} className="btn mt-5 bg-gold-500 text-slate-950 disabled:opacity-50">Update</button>
      </form>

      {(ticket.attachments?.length || csat) ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs">
            <p className="mb-2 font-semibold text-slate-300">Attachments</p>
            {ticket.attachments?.length ? ticket.attachments.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-2 py-1">
                <span className="truncate">
                  {file.url ? <a className="underline" href={file.url} target="_blank" rel="noreferrer">{file.file_name}</a> : file.file_name}
                  <span className="ml-1 text-slate-500">({Math.ceil(file.size_bytes / 1024)} KB)</span>
                </span>
                <button type="button" onClick={() => removeAttachment(file.id)} disabled={pending} className="text-rose-300">Remove</button>
              </div>
            )) : <p className="text-slate-500">None</p>}
          </div>
          {csat && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs">
              <p className="mb-2 font-semibold text-slate-300">Customer feedback</p>
              <p className="text-gold-300">{"★".repeat(csat.rating)}{"☆".repeat(5 - csat.rating)} ({csat.rating}/5)</p>
              {csat.comment && <p className="mt-1 whitespace-pre-wrap text-slate-400">{csat.comment}</p>}
            </div>
          )}
        </div>
      ) : null}

      <div className="space-y-2">
        {messages.map((m) => (
          <div key={m.id} className={`rounded-lg p-3 text-sm ${m.is_internal ? "border border-amber-900 bg-amber-950/30" : "bg-slate-900/60"}`}>
            <p className="text-xs text-slate-500">
              {m.author_name || "Unknown"} · {m.created_at ? new Date(m.created_at).toLocaleString("en-IN") : ""}
              {m.is_internal ? " · internal only" : ""}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-slate-300">{m.body}</p>
          </div>
        ))}
        {!messages.length && <p className="text-sm text-slate-500">No messages yet.</p>}
      </div>

      <div className="space-y-2">
        {cannedResponses.length > 0 && (
          <label className="block text-xs text-slate-400">
            Canned response
            <select
              defaultValue=""
              onChange={(e) => {
                const chosen = cannedResponses.find((item) => item.id === e.target.value);
                if (chosen) setBody(chosen.body);
              }}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200"
            >
              <option value="">Choose a template…</option>
              {cannedResponses.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
        )}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={5000}
          placeholder="Reply to the customer, or leave an internal note"
          className="input w-full" />
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={pending} onClick={() => reply(false)} className="btn bg-emerald-600 text-white disabled:opacity-50">Reply to customer</button>
          <button disabled={pending} onClick={() => reply(true)} className="btn border border-amber-700 text-amber-300 disabled:opacity-50">Internal note</button>
          {msg && <span className="text-xs text-slate-400">{msg}</span>}
        </div>
      </div>
    </div>
  );
}

export function SupportTicketPanel({ tickets, messagesByTicket, orgNames, staff, cannedResponses }: {
  tickets: Ticket[];
  messagesByTicket: Record<string, Message[]>;
  orgNames: Record<string, string>;
  staff: Staff[];
  cannedResponses: CannedResponse[];
}) {
  const [selectedId, setSelectedId] = useState(tickets[0]?.id ?? "");
  const selected = tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null;

  return (
    <div className="rounded-xl border border-slate-800 p-4">
      <p className="mb-3 text-sm font-semibold">Support tickets</p>
      {!tickets.length ? <p className="text-sm text-slate-500">No tickets.</p> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(220px,300px)_1fr]">
          <ul className="max-h-[520px] space-y-1 overflow-y-auto border-r border-slate-800 pr-2">
            {tickets.map((t) => {
              const sla = slaLabel(t);
              return (
                <li key={t.id}>
                  <button onClick={() => setSelectedId(t.id)}
                    className={`w-full rounded-lg p-2 text-left text-sm ${selected?.id === t.id ? "bg-slate-800" : "hover:bg-slate-900"}`}>
                    <span className="block truncate font-medium">{t.subject}</span>
                    <span className="block truncate text-xs text-slate-500">{orgNames[t.org_id] ?? "Unknown company"} · {t.priority}</span>
                    <span className={`block text-[11px] ${sla.tone}`}>{sla.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected && (
            <TicketDetail key={selected.id} ticket={selected}
              messages={messagesByTicket[selected.id] ?? []}
              orgName={orgNames[selected.org_id] ?? "Unknown company"}
              staff={staff}
              cannedResponses={cannedResponses} />
          )}
        </div>
      )}
    </div>
  );
}
