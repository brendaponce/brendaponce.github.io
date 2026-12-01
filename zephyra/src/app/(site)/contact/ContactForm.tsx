"use client";

import { useRef, useState } from "react";
import { sendMessage } from "@/lib/messages-client";
import { supabaseConfigured } from "@/lib/supabase-browser";

type Status = "idle" | "sending" | "sent" | "error" | "limited";

export default function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [trap, setTrap] = useState(""); // honeypot: invisible to people, bots fill it in
  const [status, setStatus] = useState<Status>("idle");
  const opened = useRef(Date.now());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "sending") return;
    // Bots fill the hidden field or submit instantly. Pretend it worked and send nothing.
    if (trap || Date.now() - opened.current < 2500) return setStatus("sent");
    setStatus("sending");
    const result = supabaseConfigured ? await sendMessage({ name, email, message }) : "error";
    setStatus(result === "ok" ? "sent" : result === "rate_limited" ? "limited" : "error");
    if (result === "ok") { setName(""); setEmail(""); setMessage(""); }
  }

  if (status === "sent") {
    return (
      <div className="fform-done" role="status">
        <h2>Thank you</h2>
        <p>Your message has been sent. I’ll get back to you soon.</p>
      </div>
    );
  }

  return (
    <form className="fform" onSubmit={submit}>
      <label>
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoComplete="name" />
      </label>
      <label>
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} required autoComplete="email" />
      </label>
      <label>
        <span>Message</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={5000} rows={7} required />
      </label>
      <input className="fform-trap" tabIndex={-1} autoComplete="off" aria-hidden value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
      <div className="fform-foot">
        <button type="submit" disabled={status === "sending" || !name.trim() || !email.trim() || !message.trim()}>
          {status === "sending" ? "Sending…" : "Send message"}
        </button>
        {status === "error" && <span className="fform-err" role="alert">Couldn’t send that. Please try again in a moment.</span>}
        {status === "limited" && <span className="fform-err" role="alert">Lots of messages right now. Please try again a bit later.</span>}
      </div>
    </form>
  );
}
