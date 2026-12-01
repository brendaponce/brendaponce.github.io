"use client";

import { useEffect, useState } from "react";
import { ABOUT_MAX, getAbout, saveAbout } from "@/lib/photos-client";

/** Edits the text of the public About page. */
export default function AboutForm() {
  const [saved, setSaved] = useState<string | null>(null); // null = still loading
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    getAbout()
      .then((t) => { if (live) { setSaved(t); setText(t); } })
      .catch(() => { if (live) setError("Couldn’t load the current text."); });
    return () => { live = false; };
  }, []);

  const dirty = saved !== null && text.trim() !== saved.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await saveAbout(text);
      setSaved(text.trim());
      setText(text.trim());
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch {
      setError("Couldn’t save. You may have been signed out.");
    }
    setBusy(false);
  }

  return (
    <form className="adm-socials" onSubmit={submit}>
      <textarea
        className="adm-input adm-about"
        value={text}
        maxLength={ABOUT_MAX}
        rows={12}
        disabled={saved === null && !error}
        placeholder={saved === null && !error ? "Loading…" : "Write a few lines about yourself and your photographs."}
        aria-label="About me text"
        onChange={(e) => { setText(e.target.value); setDone(false); setError(""); }}
      />
      <div className="adm-socials-foot">
        <button className="adm-btn primary" type="submit" disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button>
        <span className="adm-sub">{text.length}/{ABOUT_MAX}</span>
        {done && <span className="adm-ok">Saved ✓ · live on the site</span>}
        {error && <span className="adm-bad" role="alert">{error}</span>}
      </div>
    </form>
  );
}
