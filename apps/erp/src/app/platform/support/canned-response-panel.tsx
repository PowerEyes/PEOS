"use client";
import { useState, useTransition } from "react";
import { deleteCannedResponse, saveCannedResponse } from "../actions";

type Response = { id: string; title: string; body: string; is_active: boolean };

export function CannedResponsePanel({ responses }: { responses: Response[] }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  const edit = (item: Response) => {
    setEditingId(item.id);
    setTitle(item.title);
    setBody(item.body);
    setMessage("");
  };

  const reset = () => {
    setEditingId(null);
    setTitle("");
    setBody("");
  };

  const save = (event: React.FormEvent) => start(async () => {
    event.preventDefault();
    setMessage("");
    const result = await saveCannedResponse(editingId ?? undefined, title, body, true);
    setMessage(result.error ?? result.ok ?? "");
    if (!result.error) reset();
  });

  const remove = (id: string) => start(async () => {
    setMessage("");
    const result = await deleteCannedResponse(id);
    setMessage(result.error ?? result.ok ?? "");
    if (!result.error && editingId === id) reset();
  });

  return (
    <div className="rounded-xl border border-slate-800 p-4">
      <h3 className="mb-3 text-sm font-semibold">Canned responses</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={save} className="space-y-2">
          <label className="block text-xs text-slate-400">Title
            <input required value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200" />
          </label>
          <label className="block text-xs text-slate-400">Reply text
            <textarea required value={body} rows={5} maxLength={5000} onChange={(e) => setBody(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200" />
          </label>
          <div className="flex gap-2">
            <button disabled={pending} className="btn bg-gold-500 text-slate-950 disabled:opacity-50">
              {editingId ? "Update response" : "Add response"}
            </button>
            {editingId && <button type="button" onClick={reset} className="btn border border-slate-700">Cancel</button>}
          </div>
          {message && <p role="status" className="text-xs text-slate-400">{message}</p>}
        </form>
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {responses.map((item) => (
            <li key={item.id} className="rounded-lg bg-slate-900/60 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{item.title}</p>
                <div className="flex gap-2 text-xs">
                  <button type="button" onClick={() => edit(item)} className="text-gold-300">Edit</button>
                  <button type="button" onClick={() => remove(item.id)} disabled={pending} className="text-rose-300">Delete</button>
                </div>
              </div>
              <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-xs text-slate-400">{item.body}</p>
            </li>
          ))}
          {!responses.length && <li className="text-sm text-slate-500">No canned responses yet.</li>}
        </ul>
      </div>
    </div>
  );
}
