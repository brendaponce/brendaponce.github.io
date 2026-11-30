"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listPhotos } from "@/lib/photos-client";
import { supabaseConfigured } from "@/lib/supabase-browser";
import type { Collection, Photo } from "@/lib/types";

/** Frame shapes (width / height) the wall mixes: tall, square, wide. */
const SHAPES = [3 / 4, 3 / 2, 1, 2 / 3, 5 / 4, 4 / 5, 16 / 10];
const hash = (str: string) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Smallest allowed difference (in column-widths) between neighbouring photo bottoms, so edges never line up. */
const MIN_STEP = 0.3;

/** The Prints page uses one frame for every photo (width / height): 4:5 portrait. */
const PRINT_SHAPE = 4 / 5;

/**
 * Deals photos into columns: each goes to the currently shortest column, in a frame shape picked from the file name.
 * A shape is skipped if it repeats the one above or the previous photo, or if it would end level with another
 * column. Every column starts flush at the top, so any ragged edge is at the bottom.
 * With `fixed`, every photo gets that same frame shape, so the tiles form an even grid.
 */
function deal(photos: Photo[], cols: number, fixed?: number) {
  const heights: number[] = Array(cols).fill(0);
  const lastShape: number[] = Array(cols).fill(-1);
  const columns: { photo: Photo; index: number; shape: number }[][] = Array.from({ length: cols }, () => []);
  let prev = -1;
  photos.forEach((photo, index) => {
    const c = heights.indexOf(Math.min(...heights));
    if (fixed) {
      columns[c].push({ photo, index, shape: fixed });
      heights[c] += 1 / fixed;
      return;
    }
    const start = hash(photo.id.split(":")[0]) % SHAPES.length;
    const ok = (k: number, strict: boolean) =>
      k !== lastShape[c] &&
      k !== prev &&
      (!strict || heights.every((h, j) => j === c || Math.abs(heights[c] + 1 / SHAPES[k] - h) > MIN_STEP));
    let k = start;
    for (const strict of [true, false]) {
      const found = SHAPES.map((_, i) => (start + i) % SHAPES.length).find((cand) => ok(cand, strict));
      if (found !== undefined) {
        k = found;
        break;
      }
    }
    lastShape[c] = prev = k;
    columns[c].push({ photo, index, shape: SHAPES[k] });
    heights[c] += 1 / SHAPES[k];
  });
  return columns;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
const SLIDE_MS = 4000; // slideshow: time on each photo
const MS = 650; // must match the viewer's transition time in final.css

/** The largest box with the photo's own proportions that fits the screen, centred, with a small margin. */
function fit(photo: Photo, vw: number, vh: number): Box {
  const pad = vw < 700 ? 12 : 28;
  const scale = Math.min((vw - pad * 2) / photo.width, (vh - pad * 2) / photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  return { left: (vw - width) / 2, top: (vh - height) / 2, width, height };
}
const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/**
 * Rounded masonry wall with a full-screen viewer. Photos come from Supabase and refresh when the tab regains focus.
 * `collection` picks which page's photos to show (main wall or prints); `empty` is what to show when there are none.
 */
export default function FinalGallery({ collection = "main", empty }: { collection?: Collection; empty?: React.ReactNode }) {
  const protect = collection === "prints"; // prints are for sale: discourage saving the images
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null); // where the viewer's photo frame is right now
  const [animate, setAnimate] = useState(false); // only the open / close moves are animated
  const [shown, setShown] = useState(false); // backdrop and buttons
  const [loaded, setLoaded] = useState(false); // full-size image ready
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cols, setCols] = useState(2);
  const [playing, setPlaying] = useState(false);
  const [full, setFull] = useState(false);
  const film = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px)");
    const set = () => setCols(mq.matches ? 1 : 2);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  const columns = useMemo(() => deal(photos, cols, collection === "prints" ? PRINT_SHAPE : undefined), [photos, cols, collection]);

  useEffect(() => {
    if (!supabaseConfigured) return setReady(true);
    const load = async () => {
      try {
        const next = await listPhotos(collection);
        setPhotos((cur) => (cur.map((p) => p.id).join("|") === next.map((p) => p.id).join("|") ? cur : next));
      } catch {}
      setReady(true);
    };
    load();
    const onVisible = () => !document.hidden && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [collection]);

  const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });
  /** Room kept free at the bottom of the viewer for the filmstrip. */
  const filmH = () => (photos.length > 1 ? (window.innerWidth < 700 ? 68 : 92) : 0);
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Opens the viewer: the photo frame starts exactly over the tile that was clicked, then unwraps to fit the screen. */
  const openAt = (index: number, from: DOMRect) => {
    if (closing.current) clearTimeout(closing.current);
    setOpen(index);
    setLoaded(false);
    setAnimate(false);
    setShown(false);
    setBox(boxOf(from));
    // wait two frames so the browser paints the starting box before it moves
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const { vw, vh } = viewport();
        setAnimate(true);
        setShown(true);
        setBox(fit(photos[index], vw, vh - filmH()));
      }),
    );
  };

  /** Closes the viewer: the frame folds back into its tile (or just fades if that tile is off screen). */
  const closeViewer = useCallback(() => {
    if (open === null) return;
    const tile = document.querySelector<HTMLElement>(`[data-i="${open}"]`);
    const r = tile?.getBoundingClientRect();
    const visible = !!r && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
    setAnimate(true);
    setShown(false);
    if (r && visible) setBox(boxOf(r));
    closing.current = setTimeout(() => {
      setOpen(null);
      setBox(null);
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : MS);
  }, [open]);

  const step = useCallback(
    (d: number) => {
      if (open === null) return;
      const next = (open + d + photos.length) % photos.length;
      setAnimate(false); // flipping between photos is instant
      setLoaded(false);
      setOpen(next);
      setBox(fit(photos[next], window.innerWidth, window.innerHeight - filmH()));
    },
    [open, photos],
  );

  const jump = useCallback(
    (i: number) => {
      if (open === null || i === open) return;
      setAnimate(false);
      setLoaded(false);
      setOpen(i);
      setBox(fit(photos[i], window.innerWidth, window.innerHeight - filmH()));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, photos],
  );

  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    const h = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  // Slideshow: advance on a timer; any manual move restarts the clock.
  useEffect(() => {
    if (!playing || open === null) return;
    const t = setTimeout(() => step(1), SLIDE_MS);
    return () => clearTimeout(t);
  }, [playing, open, step]);

  // Leaving the viewer stops the slideshow and leaves fullscreen.
  useEffect(() => {
    if (open !== null) return;
    setPlaying(false);
    if (document.fullscreenElement) document.exitFullscreen();
  }, [open]);

  // Keep the current thumbnail in view in the filmstrip.
  useEffect(() => {
    film.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [open, shown]);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeViewer();
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowDown" || e.key === "PageDown") step(1);
      if (e.key === "ArrowUp" || e.key === "PageUp") step(-1);
      if (e.key === "Home") jump(0);
      if (e.key === "End") jump(photos.length - 1);
      if (e.key === " ") { e.preventDefault(); setPlaying((p) => !p); }
      if (e.key === "f" || e.key === "F") toggleFull();
    };
    // keep the photo fitted if the window is resized while it's open
    const onResize = () => shown && setBox(fit(photos[open], window.innerWidth, window.innerHeight - filmH()));
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      document.body.style.overflow = "";
    };
  }, [open, step, jump, toggleFull, closeViewer, shown, photos]);

  // Quietly load the neighbours so flipping through feels instant.
  useEffect(() => {
    if (open === null) return;
    for (const d of [1, -1]) {
      const p = photos[(open + d + photos.length) % photos.length];
      if (p) new Image().src = p.fullUrl;
    }
  }, [open, photos]);

  if (!ready) return null;
  if (!photos.length) return empty ?? <p className="fempty">No photographs yet</p>;
  const current = open === null ? null : photos[open];

  return (
    <>
      <div className={"fgrid" + (protect ? " prot" : "")} onContextMenu={protect ? (e) => e.preventDefault() : undefined}>
        {columns.map((col, c) => (
          <div className="fcol" key={c}>
            {col.map(({ photo: p, index, shape }) => (
              <button key={p.id} type="button" className="ftile" style={{ aspectRatio: String(shape) }} data-i={index} onClick={(e) => openAt(index, e.currentTarget.getBoundingClientRect())} aria-label={`View photo ${index + 1} full screen`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.thumbUrl} alt={p.title || "Photograph"} loading={index < 6 ? "eager" : "lazy"} decoding="async" />
                {p.location && <span className="floc">{p.location}</span>}
              </button>
            ))}
          </div>
        ))}
      </div>

      {current && box && (
        <div className={"flb" + (shown ? " on" : "") + (protect ? " prot" : "")} onContextMenu={protect ? (e) => e.preventDefault() : undefined} role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={closeViewer}
          onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            if (touch.current === null) return;
            const dx = e.changedTouches[0].clientX - touch.current;
            touch.current = null;
            if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); // swipe left = next
          }}
        >
          {/* While the photo is still tile-sized (opening / closing) this mask hides anything above the header's bottom edge,
              so the photo appears to slide out from under the header and back beneath it. Fully open, the mask lifts. */}
          <div className={"flb-clip" + (shown ? " open" : "")}>
            <div
              className={"flb-stage" + (animate && !reduced() ? " anim" : "")}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* the small version is already loaded, so the unwrap starts instantly; the sharp one fades in over it */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="t" src={current.thumbUrl} alt="" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img key={current.id} className={"f" + (loaded ? " ok" : "")} src={current.fullUrl} alt={current.title || "Photograph"} onLoad={() => setLoaded(true)} />
            </div>
          </div>
          <button className="flb-x" onClick={closeViewer} aria-label="Close">✕</button>
          {photos.length > 1 && <span className="flb-count">{(open ?? 0) + 1} / {photos.length}</span>}
          <div className="flb-tools" onClick={(e) => e.stopPropagation()}>
            {photos.length > 1 && (
              <button onClick={() => setPlaying((p) => !p)} aria-pressed={playing} aria-label={playing ? "Pause slideshow" : "Play slideshow"} title="Slideshow (Space)">
                {playing ? "❚❚" : "▶"}
              </button>
            )}
            <button onClick={toggleFull} aria-pressed={full} aria-label={full ? "Exit full screen" : "Full screen"} title="Full screen (F)">⤢</button>
          </div>
          {photos.length > 1 && (
            <div className="flb-film" ref={film} onClick={(e) => e.stopPropagation()}>
              {photos.map((p, i) => (
                <button key={p.id} onClick={() => jump(i)} aria-current={i === open} aria-label={`Go to photo ${i + 1}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} />
                </button>
              ))}
            </div>
          )}
          {photos.length > 1 && (
            <>
              <button className="flb-n prev" onClick={(e) => { e.stopPropagation(); step(-1); }} aria-label="Previous">←</button>
              <button className="flb-n next" onClick={(e) => { e.stopPropagation(); step(1); }} aria-label="Next">→</button>
            </>
          )}
        </div>
      )}
    </>
  );
}
