"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PRINT_EDGE, makeWallImage, prepare } from "@/lib/resize";
import { addPhoto, deletePhoto, isMarked, rebuildWallImage, replacePhotoImage, updatePhoto } from "@/lib/photos-client";
import { isEdited, type Edits } from "@/lib/edit";
import Editor from "./Editor";
import Viewer from "./Viewer";
import Inbox from "./Inbox";
import { listMessages, type Message } from "@/lib/messages-client";
import SocialsForm from "./SocialsForm";
import AboutForm from "./AboutForm";
import { COLLECTIONS, COLLECTION_LABEL, type Collection, type Photo, type Socials } from "@/lib/types";

interface QueueItem {
  key: number;
  name: string;
  to: Collection; // which page this photo is being uploaded to
  status: "waiting" | "working" | "done" | "fail";
  note?: string;
}
interface Toast {
  id: number;
  text: string;
  kind: "ok" | "err";
}
/** A photo picked for upload but not yet sent. `folder` is the name of the folder it came from ("" if loose). */
interface Staged {
  id: number;
  file: File;
  url: string;
  folder: string;
  edits: Edits | null;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const IMAGE = /\.(jpe?g|png|webp|gif|avif|heic)$/i;
const isImage = (f: File) => f.type.startsWith("image/") || IMAGE.test(f.name);

/** "Lisbon_Portugal" → "Lisbon Portugal". Only tidies separators; the owner can edit the result in the review step. */
const prettyPlace = (folder: string) => folder.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

/** Reads a dropped folder (and any folders inside it). Each file remembers the folder it sits directly in. */
async function walk(entry: FileSystemEntry, dir: string, out: { file: File; folder: string }[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    out.push({ file, folder: dir });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      // readEntries hands back results in batches until it returns an empty one
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const child of batch) await walk(child, entry.name, out);
    }
  }
}

/** The "where do these photos go?" switch: Main page or Prints. */
function Destination({ value, onChange, counts }: { value: Collection; onChange: (c: Collection) => void; counts?: Record<Collection, number> }) {
  return (
    <div className="adm-dest" role="radiogroup" aria-label="Upload to">
      <span className="adm-dest-label">Upload to</span>
      <div className="adm-seg">
        {COLLECTIONS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value === c} className={value === c ? "on" : ""} onClick={() => onChange(c)}>
            {COLLECTION_LABEL[c]}
            {counts && <i>{counts[c]}</i>}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AdminClient({ initial, socials, onSignOut }: { initial: Photo[]; socials: Socials; onSignOut: () => void }) {
  const [photos, setPhotos] = useState<Photo[]>(initial);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [over, setOver] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [confirm, setConfirm] = useState<Photo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({}); // folder name → location text
  const [reading, setReading] = useState(false);
  const [editing, setEditing] = useState<Staged | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [socialsOpen, setSocialsOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null); // null = not loaded (or the table isn't set up yet)
  const [sharpen, setSharpen] = useState<{ done: number; total: number } | null>(null);
  const [target, setTarget] = useState<Collection>("main"); // where the next upload goes; always starts on the main page
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const counter = useRef(0);

  const say = (text: string, kind: Toast["kind"] = "ok") => setToast({ id: ++counter.current, text, kind });
  const reviewing = staged.length > 0;
  const unread = messages?.filter((m) => !m.isRead).length ?? 0;
  const counts = useMemo<Record<Collection, number>>(
    () => ({ main: photos.filter((p) => p.collection === "main").length, prints: photos.filter((p) => p.collection === "prints").length }),
    [photos],
  );

  // The library below follows the Main page / Prints switch.
  const shown = useMemo(() => photos.filter((p) => p.collection === target), [photos, target]);

  useEffect(() => {
    listMessages().then(setMessages).catch(() => setMessages(null));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!confirm && !reviewing && !socialsOpen && !inboxOpen && !aboutOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || deleting || editing || viewing !== null) return;
      if (socialsOpen) setSocialsOpen(false);
      else if (inboxOpen) setInboxOpen(false);
      else if (aboutOpen) setAboutOpen(false);
      else if (confirm) setConfirm(null);
      else cancelReview();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirm, reviewing, deleting, editing, socialsOpen, inboxOpen, aboutOpen, viewing]);

  const patchQueue = (key: number, p: Partial<QueueItem>) =>
    setQueue((q) => q.map((it) => (it.key === key ? { ...it, ...p } : it)));

  /** Put picked photos into the review step (nothing is uploaded yet). */
  function stage(picked: { file: File; folder: string }[]) {
    const ok = picked.filter((p) => isImage(p.file));
    const skipped = picked.length - ok.length;
    if (!ok.length) return say("No photos found in that selection.", "err");
    if (skipped) say(`${skipped} file${skipped === 1 ? "" : "s"} skipped (not photos).`, "err");
    ok.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
    setStaged((cur) => [...cur, ...ok.map((p) => ({ id: ++counter.current, file: p.file, url: URL.createObjectURL(p.file), folder: p.folder, edits: null }))]);
    setLabels((cur) => {
      const next = { ...cur };
      for (const p of ok) if (!(p.folder in next)) next[p.folder] = prettyPlace(p.folder);
      return next;
    });
  }

  function cancelReview() {
    staged.forEach((s) => URL.revokeObjectURL(s.url));
    setStaged([]);
    setLabels({});
  }

  function removeStaged(id: number) {
    setStaged((cur) => {
      const gone = cur.find((s) => s.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return cur.filter((s) => s.id !== id);
    });
  }

  function fromFileList(list: FileList) {
    stage(
      [...list].map((file) => {
        // For a picked folder the browser gives "Folder/sub/photo.jpg"; the folder a photo sits in is its parent.
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
        const parts = rel.split("/");
        return { file, folder: parts.length > 1 ? parts[parts.length - 2] : "" };
      }),
    );
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    // Entries must be grabbed right now; the browser clears them once we await.
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
    const loose = [...e.dataTransfer.files];
    if (!entries.length) return fromFileList(e.dataTransfer.files);
    setReading(true);
    try {
      const out: { file: File; folder: string }[] = [];
      for (const entry of entries) await walk(entry, "", out);
      stage(out.length ? out : loose.map((file) => ({ file, folder: "" })));
    } catch {
      say("Couldn’t read that folder.", "err");
    }
    setReading(false);
  }

  /** The confirmed upload: sends each staged photo with the (possibly edited) location. */
  async function upload() {
    const list = staged;
    const where = labels;
    const dest = target; // fixed now, so flipping the switch mid-upload can't send later photos elsewhere
    setStaged([]);
    setLabels({});
    const items = list.map((s) => ({ key: ++counter.current, name: s.file.name, to: dest, status: "waiting" as const }));
    setQueue((q) => [...items, ...q]);
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const key = items[i].key;
      patchQueue(key, { status: "working" });
      try {
        const isPrint = dest === "prints"; // prints are published at the highest quality, with a watermark
        const prep = await prepare(s.file, s.edits, isPrint ? PRINT_EDGE : undefined, isPrint, isPrint);
        const photo = await addPhoto({
          collection: dest,
          marked: isPrint,
          full: prep.full,
          thumb: prep.thumb,
          width: prep.width,
          height: prep.height,
          title: s.file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "),
          location: (where[s.folder] ?? "").trim(),
          takenAt: new Date(s.file.lastModified || Date.now()).toISOString(),
        });
        setPhotos((p) => [photo, ...p].sort((a, b) => b.takenAt.localeCompare(a.takenAt)));
        patchQueue(key, { status: "done" });
        ok++;
      } catch (e) {
        patchQueue(key, { status: "fail", note: e instanceof Error ? e.message : "Failed" });
      } finally {
        URL.revokeObjectURL(s.url);
      }
    }
    if (ok) say(ok === 1 ? `1 photo added to ${COLLECTION_LABEL[dest]}` : `${ok} photos added to ${COLLECTION_LABEL[dest]}`);
  }

  async function save(p: Photo, field: "title" | "location", value: string) {
    const v = value.trim().slice(0, 80);
    if (v === p[field]) return;
    try {
      await updatePhoto(p.id, { [field]: v });
      setPhotos((l) => l.map((x) => (x.id === p.id ? { ...x, [field]: v } : x)));
      setSaved(p.id);
      setTimeout(() => setSaved((s) => (s === p.id ? null : s)), 1500);
    } catch {
      say(`Couldn’t save that ${field}.`, "err");
    }
  }

  /** Main page, one-time: rebuild each photo's wall image at the sharper size (older uploads have the small version). */
  async function sharpenAll() {
    const list = photos.filter((p) => p.collection === "main");
    if (!list.length || sharpen) return;
    let failed = 0;
    setSharpen({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      try {
        const updated = await rebuildWallImage(list[i].id, makeWallImage);
        setPhotos((cur) => cur.map((x) => (x.id === updated.id ? updated : x)));
      } catch {
        failed++;
      }
      setSharpen({ done: i + 1, total: list.length });
    }
    setSharpen(null);
    say(failed ? `Sharpened ${list.length - failed}, ${failed} failed. Run it again to retry.` : `Wall images sharpened for ${list.length} photos`, failed ? "err" : "ok");
  }

  /** Prints: replace any unwatermarked file already online with a watermarked, highest-quality copy (the old files are deleted). */
  const bigPrints = useMemo(
    () => photos.filter((p) => p.collection === "prints" && (!isMarked(p) || Math.max(p.width, p.height) > PRINT_EDGE)),
    [photos],
  );
  async function downsizePrints() {
    const list = [...bigPrints];
    if (!list.length || sharpen) return;
    let failed = 0;
    setSharpen({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      try {
        const res = await fetch(list[i].fullUrl);
        if (!res.ok) throw new Error();
        const file = new File([await res.blob()], "print.jpg", { type: "image/jpeg" });
        // Stamp it only if it hasn't been stamped before, so re-running never doubles the watermark.
        const updated = await replacePhotoImage(list[i].id, await prepare(file, null, PRINT_EDGE, !isMarked(list[i]), true), true);
        setPhotos((cur) => cur.map((x) => (x.id === updated.id ? updated : x)));
      } catch {
        failed++;
      }
      setSharpen({ done: i + 1, total: list.length });
    }
    setSharpen(null);
    say(failed ? `Watermarked ${list.length - failed}, ${failed} failed. Run it again to retry.` : `${list.length} print${list.length === 1 ? "" : "s"} watermarked`, failed ? "err" : "ok");
  }

  async function remove() {
    if (!confirm) return;
    setDeleting(true);
    try {
      await deletePhoto(confirm.id);
      setPhotos((l) => l.filter((x) => x.id !== confirm.id));
      say("Photo deleted");
    } catch {
      say("Couldn’t delete that photo.", "err");
    }
    setDeleting(false);
    setConfirm(null);
  }

  // Review groups: one per folder, in the order they were picked.
  const groups = useMemo(() => {
    const map = new Map<string, Staged[]>();
    for (const s of staged) map.set(s.folder, [...(map.get(s.folder) ?? []), s]);
    return [...map.entries()].map(([name, items]) => ({ name, items }));
  }, [staged]);
  const unlabeled = groups.filter((g) => !(labels[g.name] ?? "").trim()).reduce((n, g) => n + g.items.length, 0);

  const active = queue.filter((q) => q.status === "waiting" || q.status === "working").length;
  const finished = queue.length - active;

  return (
    <div className="adm">
      <header className="adm-top">
        <Link href="/" className="adm-blogo" aria-label="Brenda Ponce, home">
          <span className="s">Brenda</span>
          <span className="b">Ponce</span>
        </Link>
        <span className="adm-toptitle">Admin</span>
        <nav className="adm-nav">
          <Link href="/" target="_blank">View site ↗</Link>
          <button onClick={onSignOut}>Sign out</button>
        </nav>
      </header>

      <main className="adm-main">
        <section className="adm-head">
          <div>
            <h1 className="adm-title">Photos</h1>
            <p className="adm-sub">
              {photos.length} {photos.length === 1 ? "photo" : "photos"} · {counts.main} on the main page · {counts.prints} in prints · stored online
            </p>
          </div>
          <div className="adm-headbtns">
            <button className="adm-btn adm-iconbtn adm-inboxbtn" onClick={() => setInboxOpen(true)} title="Messages" aria-label={`Messages${unread ? `, ${unread} unread` : ""}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="5" width="18" height="14" rx="2.5" />
                <path d="M3.5 7l8.5 6 8.5-6" />
              </svg>
              {unread > 0 && <i className="adm-badge">{unread}</i>}
            </button>
            <button className="adm-btn adm-iconbtn" onClick={() => setAboutOpen(true)} title="About me" aria-label="Edit About me">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="8" r="3.6" />
                <path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" />
              </svg>
            </button>
            <button className="adm-btn adm-iconbtn" onClick={() => setSocialsOpen(true)} title="Social links" aria-label="Edit social links">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
                <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
              </svg>
            </button>
            <button className="adm-btn" onClick={() => folder.current?.click()}>Upload a folder</button>
            <button className="adm-btn primary" onClick={() => files.current?.click()}>+ Add photos</button>
          </div>
        </section>

        <Destination value={target} onChange={setTarget} counts={counts} />

        <div
          className={"adm-drop" + (over ? " over" : "")}
          role="button"
          tabIndex={0}
          onClick={() => files.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), files.current?.click())}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <span className="adm-drop-icon" aria-hidden>↑</span>
          <span className="adm-drop-main">{reading ? "Reading folder…" : over ? "Drop to review" : "Drag photos or a folder here, or click to browse"}</span>
          <span className="adm-drop-sub">Going to <b>{COLLECTION_LABEL[target]}</b> · A folder’s name becomes the location · you review everything before it uploads</span>
        </div>
        <input ref={files} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) fromFileList(e.target.files); e.target.value = ""; }} />
        <input
          ref={folder}
          type="file"
          multiple
          hidden
          {...({ webkitdirectory: "", directory: "" } as object)}
          onChange={(e) => { if (e.target.files) fromFileList(e.target.files); e.target.value = ""; }}
        />

        {queue.length > 0 && (
          <section className="adm-queue" aria-live="polite">
            <div className="adm-queue-head">
              <span>{active ? `Uploading ${active} left…` : "Uploads finished"}</span>
              {finished > 0 && <button className="adm-link" onClick={() => setQueue((q) => q.filter((i) => i.status === "waiting" || i.status === "working"))}>Clear finished</button>}
            </div>
            <ul>
              {queue.map((it) => (
                <li key={it.key} className={it.status}>
                  <span className="adm-q-name">{it.name}</span>
                  <span className="adm-q-state">
                    {it.status === "working" && <i className="adm-spin" aria-hidden />}
                    {it.status === "fail" ? it.note : it.status === "done" ? `Added to ${COLLECTION_LABEL[it.to]} ✓` : it.status === "working" ? "Uploading" : "Waiting"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="adm-sechead">
          <h2 className="adm-section">{target === "prints" ? "Prints library" : "Library"} · {shown.length}</h2>
          {target === "main" && photos.some((p) => p.collection === "main") && (
            <button className="adm-link" onClick={sharpenAll} disabled={!!sharpen} title="Rebuilds the wall version of every main-page photo at a higher quality (one-time, for photos uploaded before this update)">
              {sharpen ? `Sharpening ${sharpen.done} / ${sharpen.total}…` : "Sharpen wall images"}
            </button>
          )}
          {target === "prints" && (sharpen || bigPrints.length > 0) && (
            <button className="adm-link" onClick={downsizePrints} disabled={!!sharpen} title={"Adds the watermark to prints that don’t have it yet (replaces the file online; keep your originals)"}>
              {sharpen ? `Watermarking ${sharpen.done} / ${sharpen.total}…` : `Watermark ${bigPrints.length} print${bigPrints.length === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
        {shown.length === 0 ? (
          <div className="adm-empty">
            <p>{target === "prints" ? "No prints yet" : "No photos yet"}</p>
            <span>Add photos or a folder above and they’ll appear here, on {COLLECTION_LABEL[target]}.</span>
          </div>
        ) : (
          <ul className="adm-grid">
            {shown.map((p) => (
              <li className="adm-card-photo" key={p.id}>
                <button className="adm-thumb" onClick={() => setViewing(shown.indexOf(p))} aria-label={`View ${p.title || "photo"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumbUrl} alt={p.title || "Photograph"} loading="lazy" />
                </button>
                <button className="adm-del" onClick={() => setConfirm(p)} aria-label={`Delete ${p.title || "photo"}`} title="Delete">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
                </button>
                <div className="adm-meta">
                  <label className="adm-field">
                    <span>Location</span>
                    <input
                      defaultValue={p.location}
                      maxLength={80}
                      placeholder="Add a location"
                      onBlur={(e) => save(p, "location", e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    />
                  </label>
                  <label className="adm-field">
                    <span>Title</span>
                    <input
                      defaultValue={p.title}
                      maxLength={80}
                      placeholder="Add a title"
                      onBlur={(e) => save(p, "title", e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    />
                  </label>
                  <div className="adm-foot">
                    <span className="adm-date">{saved === p.id ? "Saved ✓" : fmt(p.takenAt)}</span>
                    <span className={"adm-tag " + p.collection}>{COLLECTION_LABEL[p.collection]}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      {reviewing && (
        <div className="adm-modal adm-review-wrap" role="presentation">
          <div className="adm-review" role="dialog" aria-modal="true" aria-labelledby="rv-t">
            <header className="adm-review-head">
              <div>
                <h2 id="rv-t">Review before uploading</h2>
                <p>{staged.length} photo{staged.length === 1 ? "" : "s"} in {groups.length} group{groups.length === 1 ? "" : "s"}. Check each location, edit it if it’s wrong, or remove photos you don’t want.</p>
                <Destination value={target} onChange={setTarget} />
              </div>
              <button className="adm-btn ghost" onClick={cancelReview}>Cancel</button>
            </header>

            <div className="adm-review-body">
              {groups.map((g) => {
                const label = labels[g.name] ?? "";
                return (
                  <section className="adm-group" key={g.name || "__loose"}>
                    <div className="adm-group-head">
                      <label className="adm-group-loc">
                        <span>Location for {g.items.length} photo{g.items.length === 1 ? "" : "s"}</span>
                        <input
                          className="adm-input"
                          value={label}
                          maxLength={80}
                          placeholder="Type a location (optional)"
                          onChange={(e) => setLabels((l) => ({ ...l, [g.name]: e.target.value }))}
                        />
                      </label>
                      <p className="adm-group-src">
                        {g.name ? <>From folder <b>“{g.name}”</b></> : <>Loose photos (not from a folder)</>}
                        {!label.trim() && <em> · will upload with no location</em>}
                      </p>
                    </div>
                    <ul className="adm-thumbs">
                      {g.items.map((s) => (
                        <li key={s.id}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={s.url} alt={s.file.name} loading="lazy" decoding="async" />
                          <button onClick={() => removeStaged(s.id)} aria-label={`Remove ${s.file.name}`} title="Remove">✕</button>
                          <button className="adm-edit-btn" onClick={() => setEditing(s)} aria-label={`Edit ${s.file.name}`} title="Edit">Edit</button>
                          {s.edits && isEdited(s.edits) && <em className="adm-edited">Edited</em>}
                          <span>{s.file.name}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>

            <footer className="adm-review-foot">
              <span>{unlabeled > 0 ? `${unlabeled} photo${unlabeled === 1 ? "" : "s"} will have no location` : "All photos have a location"}</span>
              <div className="adm-actions">
                <button className="adm-btn ghost" onClick={cancelReview}>Cancel</button>
                <button className="adm-btn primary" onClick={upload}>Upload {staged.length} photo{staged.length === 1 ? "" : "s"} to {COLLECTION_LABEL[target]}</button>
              </div>
            </footer>
          </div>
        </div>
      )}

      {inboxOpen && <Inbox messages={messages} onChange={setMessages} onClose={() => setInboxOpen(false)} />}

      {aboutOpen && (
        <div className="adm-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && setAboutOpen(false)}>
          <div className="adm-dialog adm-socials-dialog" role="dialog" aria-modal="true" aria-labelledby="abt-t">
            <header>
              <h3 id="abt-t">About me</h3>
              <button className="adm-btn ghost" onClick={() => setAboutOpen(false)} aria-label="Close">✕</button>
            </header>
            <p>Shown on the About page. Leave a blank line between paragraphs.</p>
            <AboutForm />
          </div>
        </div>
      )}

      {socialsOpen && (
        <div className="adm-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && setSocialsOpen(false)}>
          <div className="adm-dialog adm-socials-dialog" role="dialog" aria-modal="true" aria-labelledby="soc-t">
            <header>
              <h3 id="soc-t">Social links</h3>
              <button className="adm-btn ghost" onClick={() => setSocialsOpen(false)} aria-label="Close">✕</button>
            </header>
            <p>Shown on the site. Type a username or paste a link. Leave one empty to hide it.</p>
            <SocialsForm initial={socials} />
          </div>
        </div>
      )}

      {viewing !== null && shown.length > 0 && (
        <Viewer
          photos={shown}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          onChanged={(ph) => { setPhotos((l) => l.map((x) => (x.id === ph.id ? ph : x))); say("Edit saved"); }}
        />
      )}

      {editing && (
        <Editor
          file={editing.file}
          initial={editing.edits}
          onCancel={() => setEditing(null)}
          onApply={(edits) => {
            setStaged((cur) => cur.map((x) => (x.id === editing.id ? { ...x, edits: isEdited(edits) ? edits : null } : x)));
            setEditing(null);
          }}
        />
      )}

      {confirm && (
        <div className="adm-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && !deleting && setConfirm(null)}>
          <div className="adm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="del-t">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={confirm.thumbUrl} alt="" />
            <h3 id="del-t">Delete this photo?</h3>
            <p>“{confirm.title || "Untitled"}” will be removed from your site. This can’t be undone.</p>
            <div className="adm-actions">
              <button className="adm-btn ghost" onClick={() => setConfirm(null)} disabled={deleting} autoFocus>Cancel</button>
              <button className="adm-btn danger" onClick={remove} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div key={toast.id} className={"adm-toast " + toast.kind} role="status">{toast.text}</div>
      )}
    </div>
  );
}
