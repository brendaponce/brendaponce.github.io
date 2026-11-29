"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FULL_CROP, SLIDERS, adjust, neutral, orient, orientedSize, type Crop, type Edits, type SliderKey } from "@/lib/edit";

const PREVIEW_EDGE = 1100;
const MIN = 0.05;
const LABEL: Record<SliderKey, string> = {
  brightness: "Brightness", contrast: "Contrast", saturation: "Saturation", temperature: "Temperature",
  tint: "Tint", highlights: "Highlights", shadows: "Shadows",
};
const RATIOS: { label: string; value: number | null }[] = [
  { label: "Free", value: null }, { label: "Original", value: -1 }, { label: "1:1", value: 1 },
  { label: "4:5", value: 4 / 5 }, { label: "3:2", value: 3 / 2 }, { label: "16:9", value: 16 / 9 },
];

type Drag = { mode: "move" | "nw" | "ne" | "sw" | "se"; start: { x: number; y: number }; crop: Crop };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Edit one photo: colour sliders, rotate / flip, crop box, and an original/edited toggle. Nothing is saved until Apply. */
export default function Editor({ file, initial, onApply, onCancel }: {
  file: File;
  initial: Edits | null;
  onApply: (e: Edits) => void;
  onCancel: () => void;
}) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [failed, setFailed] = useState(false);
  const [e, setE] = useState<Edits>(() => initial ?? neutral());
  const [ratio, setRatio] = useState<number | null>(null); // width / height in pixels; -1 = same as the photo
  const [original, setOriginal] = useState(false);
  const view = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 }); // room the picture may use
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    let gone = false;
    createImageBitmap(file, { imageOrientation: "from-image" })
      .then((b) => (gone ? b.close() : setBitmap(b)))
      .catch(() => setFailed(true));
    return () => { gone = true; };
  }, [file]);
  useEffect(() => () => bitmap?.close(), [bitmap]);

  // The rotated/flipped picture at preview size. Only rebuilt when the geometry changes.
  const base = useMemo(() => {
    if (!bitmap) return null;
    return orient(bitmap, e, Math.min(1, PREVIEW_EDGE / Math.max(bitmap.width, bitmap.height)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bitmap, e.rotate, e.flipH, e.flipV]);

  // Paint the preview: base picture + colour adjustments (skipped while comparing with the original).
  useEffect(() => {
    const c = view.current;
    if (!c || !base) return;
    const id = requestAnimationFrame(() => {
      c.width = base.width;
      c.height = base.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(base, 0, 0);
      if (!original) adjust(c, e);
    });
    return () => cancelAnimationFrame(id);
  }, [base, original, e.brightness, e.contrast, e.saturation, e.temperature, e.tint, e.highlights, e.shadows]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && onCancel();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // Measure the picture area so the frame (and its crop handles) always fits inside it.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setAvail({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const size = bitmap ? orientedSize(bitmap, e.rotate) : { w: 1, h: 1 };
  /** The crop box's width ÷ height in normalised units, for a given pixel ratio. */
  const normRatio = (r: number) => (r === -1 ? 1 : r) * (r === -1 ? size.w / size.h : size.h / size.w);
  const set = (p: Partial<Edits>) => setE((cur) => ({ ...cur, ...p }));

  function chooseRatio(r: number | null) {
    setRatio(r);
    if (r === null) return;
    const ar = r === -1 ? size.w / size.h : r;
    const n = ar * (size.h / size.w); // normalised width ÷ height
    const w = n >= 1 ? 1 : n;
    const h = n >= 1 ? 1 / n : 1;
    set({ crop: { x: (1 - w) / 2, y: (1 - h) / 2, w, h } });
  }
  const rotate = (d: 90 | -90) => {
    set({ rotate: ((e.rotate + d + 360) % 360) as Edits["rotate"], crop: { ...FULL_CROP } });
    setRatio(null);
  };
  const flip = (axis: "flipH" | "flipV") =>
    set({
      [axis]: !e[axis],
      crop: axis === "flipH" ? { ...e.crop, x: 1 - e.crop.x - e.crop.w } : { ...e.crop, y: 1 - e.crop.y - e.crop.h },
    });

  // ---- crop box dragging ----
  const point = (ev: React.PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
  };
  const begin = (mode: Drag["mode"]) => (ev: React.PointerEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    drag.current = { mode, start: point(ev), crop: e.crop };
  };
  const move = (ev: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(ev);
    const c = d.crop;
    if (d.mode === "move") {
      set({ crop: { ...c, x: clamp(c.x + p.x - d.start.x, 0, 1 - c.w), y: clamp(c.y + p.y - d.start.y, 0, 1 - c.h) } });
      return;
    }
    const left = d.mode === "nw" || d.mode === "sw";
    const top = d.mode === "nw" || d.mode === "ne";
    const ax = left ? c.x + c.w : c.x; // the corner that stays put
    const ay = top ? c.y + c.h : c.y;
    const px = clamp(p.x, 0, 1);
    const py = clamp(p.y, 0, 1);
    let w = Math.abs(px - ax);
    let h = Math.abs(py - ay);
    if (ratio !== null) {
      const ar = normRatio(ratio);
      if (w / Math.max(h, 1e-6) > ar) w = h * ar; else h = w / ar;
    }
    const sx = px >= ax ? 1 : -1;
    const sy = py >= ay ? 1 : -1;
    const k = Math.min(1, (sx > 0 ? 1 - ax : ax) / Math.max(w, 1e-6), (sy > 0 ? 1 - ay : ay) / Math.max(h, 1e-6));
    w *= k; h *= k;
    if (w < MIN || h < MIN) return;
    set({ crop: { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h } });
  };
  const end = () => { drag.current = null; };

  const c = e.crop;
  const resetAll = () => { setE(neutral()); setRatio(null); };

  return (
    <div className="adm-modal adm-review-wrap" role="presentation">
      <div className="adm-editor" role="dialog" aria-modal="true" aria-label={`Edit ${file.name}`}>
        <div className="adm-ed-stage" ref={stage}>
          {failed && <p className="adm-alert">Couldn’t open this photo for editing.</p>}
          {!bitmap && !failed && <p className="adm-sub">Loading…</p>}
          {base && (
            <div className="adm-ed-frame" ref={frame} style={(() => {
              const k = Math.min(avail.w / base.width, avail.h / base.height);
              return { width: Math.floor(base.width * k), height: Math.floor(base.height * k) };
            })()}>
              <canvas ref={view} />
              <div className="adm-crop" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
                <div className="adm-shade" style={{ left: 0, top: 0, width: "100%", height: `${c.y * 100}%` }} />
                <div className="adm-shade" style={{ left: 0, top: `${(c.y + c.h) * 100}%`, width: "100%", bottom: 0 }} />
                <div className="adm-shade" style={{ left: 0, top: `${c.y * 100}%`, width: `${c.x * 100}%`, height: `${c.h * 100}%` }} />
                <div className="adm-shade" style={{ left: `${(c.x + c.w) * 100}%`, top: `${c.y * 100}%`, right: 0, height: `${c.h * 100}%` }} />
                <div className="adm-box" style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }} onPointerDown={begin("move")}>
                  {(["nw", "ne", "sw", "se"] as const).map((m) => (
                    <i key={m} className={`adm-h ${m}`} onPointerDown={begin(m)} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <aside className="adm-ed-side">
          <div className="adm-ed-head">
            <h2>Edit photo</h2>
            <button className="adm-link" onClick={resetAll}>Reset all</button>
          </div>

          <div className="adm-ed-scroll">
            {SLIDERS.map((k) => (
              <label className="adm-slider" key={k}>
                <span>{LABEL[k]}<b>{e[k] > 0 ? "+" : ""}{e[k]}</b></span>
                <input
                  type="range" min={-100} max={100} value={e[k]}
                  className={`s-${k}`}
                  onChange={(ev) => set({ [k]: +ev.target.value })}
                  onDoubleClick={() => set({ [k]: 0 })}
                />
              </label>
            ))}

            <div className="adm-ed-group">
              <span>Rotate &amp; flip</span>
              <div className="adm-ed-row">
                <button className="adm-btn" onClick={() => rotate(-90)} title="Rotate left">⟲</button>
                <button className="adm-btn" onClick={() => rotate(90)} title="Rotate right">⟳</button>
                <button className="adm-btn" onClick={() => flip("flipH")} aria-pressed={e.flipH} title="Flip horizontally">⇆</button>
                <button className="adm-btn" onClick={() => flip("flipV")} aria-pressed={e.flipV} title="Flip vertically">⇅</button>
              </div>
            </div>

            <div className="adm-ed-group">
              <span>Crop</span>
              <div className="adm-ed-row wrap">
                {RATIOS.map((r) => (
                  <button key={r.label} className={"adm-chip" + (ratio === r.value ? " on" : "")} onClick={() => chooseRatio(r.value)}>{r.label}</button>
                ))}
              </div>
              <button className="adm-link" onClick={() => { set({ crop: { ...FULL_CROP } }); setRatio(null); }}>Reset crop</button>
            </div>
          </div>

          <div className="adm-ed-foot">
            <button className={"adm-btn" + (original ? " primary" : "")} onClick={() => setOriginal((o) => !o)} aria-pressed={original}>
              {original ? "Showing original" : "Compare with original"}
            </button>
            <div className="adm-actions">
              <button className="adm-btn ghost" onClick={onCancel}>Cancel</button>
              <button className="adm-btn primary" onClick={() => onApply(e)} disabled={!bitmap}>Apply</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
