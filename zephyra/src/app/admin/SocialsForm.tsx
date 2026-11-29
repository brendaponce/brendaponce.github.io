"use client";

import { useState } from "react";
import { saveSocials } from "@/lib/photos-client";
import { SOCIAL_META, emptySocials, normalizeSocial } from "@/lib/socials";
import { SOCIAL_KEYS, type SocialKey, type Socials } from "@/lib/types";

/** The social links shown down the side of the site. Usernames are turned into full links when saved. */
export default function SocialsForm({ initial }: { initial: Socials }) {
  const [saved, setSaved] = useState<Socials>(initial);
  const [values, setValues] = useState<Socials>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: SocialKey; text: string } | null>(null);
  const [done, setDone] = useState(false);

  const dirty = SOCIAL_KEYS.some((k) => values[k].trim() !== saved[k]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    // Usernames are turned into full links; anything unusable is rejected before saving.
    const clean = emptySocials();
    for (const k of SOCIAL_KEYS) {
      const out = normalizeSocial(k, values[k]);
      if (out === null) {
        setError({ field: k, text: `That ${SOCIAL_META[k].label} link doesn’t look right.` });
        setBusy(false);
        return;
      }
      clean[k] = out;
    }
    try {
      await saveSocials(clean);
      setSaved(clean);
      setValues(clean); // shows the full links that were saved
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch {
      setError({ text: "Couldn’t save. You may have been signed out." });
    }
    setBusy(false);
  }

  return (
    <form className="adm-socials" onSubmit={submit}>
      <div className="adm-socials-grid">
        {SOCIAL_KEYS.map((k) => (
          <label key={k} className="adm-sfield">
            <span>{SOCIAL_META[k].label}</span>
            <input
              className="adm-input"
              value={values[k]}
              maxLength={200}
              placeholder={SOCIAL_META[k].placeholder}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error?.field === k}
              onChange={(e) => {
                setValues((v) => ({ ...v, [k]: e.target.value }));
                setDone(false);
                if (error) setError(null);
              }}
            />
            <small>{SOCIAL_META[k].hint}. Leave empty to hide it.</small>
          </label>
        ))}
      </div>
      <div className="adm-socials-foot">
        <button className="adm-btn primary" type="submit" disabled={busy || !dirty}>{busy ? "Saving…" : "Save links"}</button>
        {done && <span className="adm-ok">Saved ✓ · live on the site</span>}
        {error && <span className="adm-bad" role="alert">{error.text}</span>}
      </div>
    </form>
  );
}
