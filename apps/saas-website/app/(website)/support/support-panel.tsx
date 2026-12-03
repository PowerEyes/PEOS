"use client";

import { useState } from "react";
import type { TicketAttachment, TicketCsat, TicketMessage, TicketSummary } from "@/lib/support";

type Detail = {
  ticket: any | null;
  messages: TicketMessage[];
  attachments: TicketAttachment[];
  csat: TicketCsat | null;
};

const fmt = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

export function SupportPanel({ initialTickets }: { initialTickets: TicketSummary[] }) {
  const [tickets, setTickets] = useState(initialTickets);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail>({ ticket: null, messages: [], attachments: [], csat: null });
  const [showCreate, setShowCreate] = useState(initialTickets.length === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ subject: "", body: "", priority: "normal", reply: "" });
  const [rating, setRating] = useState(0);
  const [csatComment, setCsatComment] = useState("");

  async function loadTickets() {
    const response = await fetch("/api/support/tickets");
    if (response.ok) {
      const body = await response.json();
      setTickets(body.tickets ?? []);
    }
  }

  async function open(id: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${id}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not open ticket");
      setSelectedId(id);
      setDetail(body);
      setRating(body.csat?.rating ?? 0);
      setCsatComment(body.csat?.comment ?? "");
    } catch (err: any) {
      setError(err?.message || "Could not open ticket");
    } finally {
      setBusy(false);
    }
  }

  async function createTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: form.subject, body: form.body, priority: form.priority }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not create ticket");
      setForm((current) => ({ ...current, subject: "", body: "", priority: "normal" }));
      setShowCreate(false);
      await loadTickets();
      await open(body.ticket.id);
    } catch (err: any) {
      setError(err?.message || "Could not create ticket");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${selectedId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: form.reply }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not send reply");
      setForm((current) => ({ ...current, reply: "" }));
      await open(selectedId);
      await loadTickets();
    } catch (err: any) {
      setError(err?.message || "Could not send reply");
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: string) {
    if (!selectedId) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${selectedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update ticket");
      await open(selectedId);
      await loadTickets();
    } catch (err: any) {
      setError(err?.message || "Could not update ticket");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAttachment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId) return;
    const file = new FormData(event.currentTarget).get("file");
    if (!(file instanceof File)) return;
    setBusy(true);
    setError("");
    try {
      const payload = new FormData();
      payload.set("file", file);
      const response = await fetch(`/api/support/tickets/${selectedId}/attachments`, {
        method: "POST",
        body: payload,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not attach file");
      await open(selectedId);
    } catch (err: any) {
      setError(err?.message || "Could not attach file");
    } finally {
      setBusy(false);
    }
  }

  async function submitCsat(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${selectedId}/csat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, comment: csatComment }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save feedback");
      await open(selectedId);
    } catch (err: any) {
      setError(err?.message || "Could not save feedback");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-navy-900">Support</h1>
          <p className="text-sm text-slate-600">Ask a question, report a problem or follow an existing request.</p>
        </div>
        <button type="button" onClick={() => setShowCreate((value) => !value)} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white">
          {showCreate ? "Cancel" : "New ticket"}
        </button>
      </div>

      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700" role="alert">{error}</p>}

      {showCreate && (
        <form onSubmit={createTicket} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Subject
            <input className="field mt-1" required minLength={5} maxLength={160} value={form.subject}
              onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder="e.g. Invoice GST is wrong" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Priority
            <select className="field mt-1" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
              {["low", "normal", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Describe the issue
            <textarea className="field mt-1" required minLength={10} maxLength={5000} rows={4} value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })} placeholder="What happened, what did you expect, and which screen were you on?" />
          </label>
          <div className="sm:col-span-2">
            <button disabled={busy} className="btn">{busy ? "Sending…" : "Create ticket"}</button>
          </div>
        </form>
      )}

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <p className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Your tickets</p>
          {tickets.map((ticket) => (
            <button key={ticket.id} type="button" onClick={() => open(ticket.id)}
              className={`block w-full border-b border-slate-100 px-4 py-3 text-left last:border-0 ${selectedId === ticket.id ? "bg-navy-50" : "hover:bg-slate-50"}`}>
              <p className="line-clamp-1 text-sm font-semibold text-navy-900">{ticket.subject}</p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="capitalize">{ticket.status}</span> · {ticket.messageCount} message{ticket.messageCount === 1 ? "" : "s"} · {fmt(ticket.lastMessageAt || ticket.updated_at)}
              </p>
            </button>
          ))}
          {!tickets.length && <p className="px-4 py-6 text-sm text-slate-500">No tickets yet. Create one to contact support.</p>}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          {!detail.ticket ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center text-center">
              <p className="text-lg font-semibold text-navy-900">Select a ticket</p>
              <p className="mt-2 max-w-sm text-sm text-slate-500">Choose a ticket on the left to read the conversation and reply.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-navy-900">{detail.ticket.subject}</h2>
                  <p className="text-xs text-slate-500">Opened {fmt(detail.ticket.created_at)} · Priority {detail.ticket.priority}</p>
                </div>
                <select aria-label="Ticket status" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" value={detail.ticket.status}
                  disabled={busy} onChange={(event) => setStatus(event.target.value)}>
                  {["open", "pending", "resolved", "closed"].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </div>

              <div className="max-h-[360px] space-y-3 overflow-y-auto rounded-lg bg-slate-50 p-4">
                {detail.messages.map((message) => (
                  <div key={message.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="text-xs font-semibold text-navy-900">{message.author_name || "Support"}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{message.body}</p>
                    <p className="mt-2 text-[11px] text-slate-400">{fmt(message.created_at)}</p>
                  </div>
                ))}
                {!detail.messages.length && <p className="text-sm text-slate-500">No messages yet.</p>}
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <p className="text-sm font-semibold text-navy-900">Attachments</p>
                {detail.attachments.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {detail.attachments.map((file) => (
                      <li key={file.id}>
                        {file.url ? (
                          <a className="text-blue-700 underline" href={file.url} target="_blank" rel="noreferrer">{file.file_name}</a>
                        ) : file.file_name}
                        <span className="ml-2 text-xs text-slate-400">{Math.ceil(file.size_bytes / 1024)} KB</span>
                      </li>
                    ))}
                  </ul>
                )}
                {detail.ticket.status !== "closed" && (
                  <form onSubmit={uploadAttachment} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="file" name="file" required accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv"
                      className="max-w-full text-sm" />
                    <button disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Attach file</button>
                    <span className="text-xs text-slate-500">Up to 10 MB</span>
                  </form>
                )}
              </div>

              {detail.ticket.status !== "closed" && (
                <form onSubmit={sendReply} className="flex flex-col gap-3 sm:flex-row">
                  <textarea className="field min-h-[80px] flex-1" required minLength={2} maxLength={5000} value={form.reply}
                    onChange={(event) => setForm({ ...form, reply: event.target.value })} placeholder="Write a reply…" />
                  <button disabled={busy} className="btn self-end">Send reply</button>
                </form>
              )}

              {["resolved", "closed"].includes(detail.ticket.status) && (
                <form onSubmit={submitCsat} className="rounded-lg border border-gold-200 bg-gold-50/50 p-4">
                  <p className="text-sm font-semibold text-navy-900">{detail.csat ? "Your feedback" : "How did we do?"}</p>
                  <div className="mt-2 flex gap-1" role="group" aria-label="Rating from 1 to 5">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button key={value} type="button" onClick={() => setRating(value)}
                        aria-label={`${value} star${value === 1 ? "" : "s"}`}
                        className={`text-2xl ${value <= rating ? "text-gold-500" : "text-slate-300"}`}>
                        ★
                      </button>
                    ))}
                  </div>
                  <textarea className="field mt-2" rows={2} maxLength={1000} value={csatComment}
                    onChange={(event) => setCsatComment(event.target.value)} placeholder="Anything else we should know?" />
                  <button disabled={busy || rating < 1} className="btn mt-2">
                    {detail.csat ? "Update feedback" : "Submit feedback"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
