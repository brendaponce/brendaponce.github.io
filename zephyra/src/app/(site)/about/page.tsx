"use client";

import { useEffect, useState } from "react";
import { getAbout } from "@/lib/photos-client";
import { supabaseConfigured } from "@/lib/supabase-browser";

/** Shown until the owner writes their own text in admin. */
const FALLBACK = "Write a few lines about yourself and your photographs here.";

export default function About() {
  const [text, setText] = useState<string | null>(null); // null = loading

  useEffect(() => {
    if (!supabaseConfigured) { setText(""); return; }
    getAbout().then(setText).catch(() => setText(""));
  }, []);

  const paragraphs = (text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

  return (
    <section className="fpage">
      <h1>About</h1>
      {text === null ? null : paragraphs.length ? (
        paragraphs.map((p, i) => <p key={i} className="fabout">{p}</p>)
      ) : (
        <p>{FALLBACK}</p>
      )}
    </section>
  );
}
