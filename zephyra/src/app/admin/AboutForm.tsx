"use client";

import { useEffect, useRef, useState } from "react";
import { ABOUT_MAX, getAbout, saveAbout } from "@/lib/photos-client";
import EmojiPicker from "./EmojiPicker";

/** Edits the text of the public About page. */
export default function AboutForm() {
  const [saved, setSaved] = useState<string | null>(null); // null = still loading
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    getAbout()
      .then((t) => { if (live) { setSaved(t); setText(t); } })
      .catch(() => { if (live) setError("Couldn’t load the current text."); });
    return () => { live = false; };
  }, []);

  const dirty = saved !== null && text.trim() !== saved.trim();

  /** Put the emoji where the cursor is (replacing any selection), then put the cursor after it. */
  function insert(emoji: string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    if (next.length > ABOUT_MAX) return;
    setText(next);
    setDone(false);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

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
        ref={area}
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
        <EmojiPicker onPick={insert} />
        <button className="adm-btn primary" type="submit" disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button>
        <span className="adm-sub">{text.length}/{ABOUT_MAX}</span>
        {done && <span className="adm-ok">Saved ✓ · live on the site</span>}
        {error && <span className="adm-bad" role="alert">{error}</span>}
      </div>
    </form>
  );
}
