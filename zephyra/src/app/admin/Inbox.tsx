"use client";

import { useState } from "react";
import { deleteMessage, setRead, type Message } from "@/lib/messages-client";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Messages sent from the contact form. Click one to read it (that marks it read). */
export default function Inbox({ messages, onChange, onClose }: {
  messages: Message[] | null;
  onChange: (m: Message[]) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function toggleRead(m: Message, to: boolean) {
    try {
      await setRead(m.id, to);
      onChange((messages ?? []).map((x) => (x.id === m.id ? { ...x, isRead: to } : x)));
    } catch {
      setError("Couldn’t update that message.");
    }
  }
  async function remove(m: Message) {
    if (!window.confirm(`Delete the message from ${m.name}? This can’t be undone.`)) return;
    try {
      await deleteMessage(m.id);
      onChange((messages ?? []).filter((x) => x.id !== m.id));
      setOpen(null);
    } catch {
      setError("Couldn’t delete that message.");
    }
  }
  function select(m: Message) {
    setOpen(open === m.id ? null : m.id);
    if (!m.isRead) toggleRead(m, true);
  }

  return (
    <div className="adm-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="adm-dialog adm-inbox" role="dialog" aria-modal="true" aria-labelledby="inb-t">
        <header>
          <h3 id="inb-t">Messages</h3>
          <button className="adm-btn ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        {error && <p className="adm-alert" role="alert">{error}</p>}
        {messages === null ? (
          <p className="adm-inbox-empty">Couldn’t load messages. The database may need the latest <b>supabase/schema.sql</b> run (it adds the messages table).</p>
        ) : messages.length === 0 ? (
          <p className="adm-inbox-empty">No messages yet. They’ll show up here when someone uses the Contact page.</p>
        ) : (
          <ul>
            {messages.map((m) => (
              <li key={m.id} className={(m.isRead ? "" : "unread ") + (open === m.id ? "open" : "")}>
                <button className="adm-inbox-row" onClick={() => select(m)} aria-expanded={open === m.id}>
                  <b>{m.name}</b>
                  <span className="adm-inbox-snip">{m.message.replace(/\s+/g, " ").slice(0, 80)}</span>
                  <time>{when(m.createdAt)}</time>
                </button>
                {open === m.id && (
                  <div className="adm-inbox-body">
                    <p className="adm-inbox-from">
                      From <a href={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message")}`}>{m.email}</a>
                    </p>
                    <p className="adm-inbox-text">{m.message}</p>
                    <div className="adm-inbox-actions">
                      <a className="adm-btn primary" href={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message")}`}>Reply by email</a>
                      <button className="adm-btn ghost" onClick={() => toggleRead(m, false)}>Mark unread</button>
                      <button className="adm-btn ghost" onClick={() => remove(m)}>Delete</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
