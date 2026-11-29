"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-browser";

/** Email + password sign-in through Supabase Auth. AdminApp notices the new session and takes over. */
export default function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setError(
          error.code === "email_not_confirmed" ? "This email hasn’t been confirmed yet. Confirm the user in Supabase (Authentication → Users)."
          : error.status === 400 ? "That email or password isn’t right. Try again."
          : error.status === 429 ? "Too many tries. Wait a minute and try again."
          : "Something went wrong. Try again.",
        );
        setBusy(false);
      }
    } catch {
      setError("Couldn’t reach the server.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="adm-form">
      <h1 className="adm-title">Sign in</h1>
      <p className="adm-sub">Sign in to manage your photos.</p>
      <label className="adm-label" htmlFor="em">Email</label>
      <input
        id="em"
        className="adm-input"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(e) => { setEmail(e.target.value); setError(""); }}
        autoFocus
      />
      <label className="adm-label" htmlFor="pw">Password</label>
      <div className="adm-pw">
        <input
          id="pw"
          className="adm-input"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(""); }}
          aria-invalid={!!error}
          aria-describedby={error ? "pw-err" : undefined}
        />
        <button type="button" className="adm-toggle" onClick={() => setShow((s) => !s)} aria-pressed={show}>
          {show ? "Hide" : "Show"}
        </button>
      </div>
      {error && <p id="pw-err" className="adm-error" role="alert">{error}</p>}
      <button className="adm-btn primary block" type="submit" disabled={busy || !email || !password}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
