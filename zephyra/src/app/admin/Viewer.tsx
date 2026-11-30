"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isMarked, replacePhotoImage } from "@/lib/photos-client";
import { PRINT_EDGE, prepare } from "@/lib/resize";
import type { Edits } from "@/lib/edit";
import type { Photo } from "@/lib/types";
import Editor from "./Editor";

const SLIDE_MS = 4000;
const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Modal slideshow for the admin library: flip with ← →, play a slideshow with Space, Esc to close. */
export default function Viewer({ photos, index, onIndex, onClose, onChanged }: {
  photos: Photo[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onChanged: (p: Photo) => void;
}) {
  const n = photos.length;
  const i = Math.min(index, n - 1);
  const p = photos[i];
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [editFile, setEditFile] = useState<File | null>(null); // set while the editor is open
  const [busy, setBusy] = useState<"" | "opening" | "saving">("");
  const [note, setNote] = useState("");
  const film = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);

  const go = useCallback((to: number) => { setLoaded(false); onIndex(((to % n) + n) % n); }, [n, onIndex]);
  const full = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editFile || busy) return; // the editor (or a save in progress) owns the keyboard
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(n - 1);
      else if (e.key === " ") setPlaying((v) => !v);
      else if (e.key === "f" || e.key === "F") full();
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [i, n, go, onClose, full, editFile, busy]);

  // Only when the viewer itself closes: unlock page scroll and leave fullscreen.
  // (Kept apart from the effect above, which re-runs on every photo change.)
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      if (document.fullscreenElement) document.exitFullscreen();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => go(i + 1), SLIDE_MS);
    return () => clearTimeout(t);
  }, [playing, i, go]);

  useEffect(() => {
    for (const d of [1, -1]) new Image().src = photos[(i + d + n) % n].fullUrl;
    film.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [i, n, photos]);

  /** Load the stored picture so the editor can work on it. */
  async function startEdit() {
    setPlaying(false);
    setNote("");
    setBusy("opening");
    try {
      const res = await fetch(p.fullUrl);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      setEditFile(new File([blob], `${p.title || "photo"}.jpg`, { type: "image/jpeg" }));
    } catch {
      setNote("Couldn’t load the photo to edit it.");
    }
    setBusy("");
  }

  async function saveEdit(edits: Edits) {
    if (!editFile) return;
    setBusy("saving");
    try {
      // Prints stay watermarked and at the highest quality. The watermark is added only if the stored copy doesn't already have it.
      const isPrint = p.collection === "prints";
      const prep = await prepare(editFile, edits, isPrint ? PRINT_EDGE : undefined, isPrint && !isMarked(p), isPrint);
      const updated = await replacePhotoImage(p.id, prep, isPrint);
      setLoaded(false);
      onChanged(updated);
      setEditFile(null);
    } catch (e) {
      setEditFile(null);
      setNote(e instanceof Error ? `Couldn’t save the edit: ${e.message}` : "Couldn’t save the edit.");
    }
    setBusy("");
  }

  if (!p) return null;
  return (
    <div className="adm-modal adm-view" role="dialog" aria-modal="true" aria-label="Photo viewer"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? i + 1 : i - 1);
      }}>
      <header className="adm-view-top">
        <span>{i + 1} / {n}</span>
        <div>
          <button onClick={startEdit} disabled={busy !== ""} title="Edit this photo" aria-label="Edit this photo">{busy === "opening" ? "…" : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
                <circle cx="16" cy="7" r="2.2" />
                <circle cx="8" cy="17" r="2.2" />
              </svg>
            )}</button>
          {n > 1 && <button onClick={() => setPlaying((v) => !v)} aria-pressed={playing} title="Slideshow (Space)" aria-label={playing ? "Pause slideshow" : "Play slideshow"}>{playing ? "❚❚" : "▶"}</button>}
          <button onClick={full} title="Full screen (F)" aria-label="Full screen">⤢</button>
          <button onClick={onClose} title="Close (Esc)" aria-label="Close">✕</button>
        </div>
      </header>

      <div className="adm-view-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {n > 1 && <button className="adm-view-n prev" onClick={() => go(i - 1)} aria-label="Previous photo">←</button>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={p.id + "t"} className="t" src={p.thumbUrl} alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={p.id} className={"f" + (loaded ? " ok" : "")} src={p.fullUrl} alt={p.title || "Photograph"} onLoad={() => setLoaded(true)} draggable={false} />
        {n > 1 && <button className="adm-view-n next" onClick={() => go(i + 1)} aria-label="Next photo">→</button>}
      </div>

      <p className="adm-view-cap">
        {note && <em className="adm-view-note" role="alert">{note} </em>}
        <b>{p.title || "Untitled"}</b>
        {p.location && <> · {p.location}</>} · {fmt(p.takenAt)}
      </p>

      {editFile && <Editor file={editFile} initial={null} onCancel={() => setEditFile(null)} onApply={saveEdit} />}
      {busy === "saving" && <div className="adm-view-saving" role="status">Saving edit…</div>}

      {n > 1 && (
        <div className="adm-view-film" ref={film}>
          {photos.map((q, k) => (
            <button key={q.id} onClick={() => go(k)} aria-current={k === i} aria-label={`Go to photo ${k + 1}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={q.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
