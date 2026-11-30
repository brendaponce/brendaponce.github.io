/**
 * Runs in the browser. Shrinks a photo to a sharp, web-sized JPEG (long edge up to 3000 px)
 * plus a smaller version for the wall. Re-encoding also strips hidden metadata such as the
 * GPS location stored inside phone photos, so it never ends up on a public site.
 */
import { isEdited, render, type Edits } from "./edit";

const FULL_EDGE = 3000;
// The wall shows photos up to ~850 CSS px wide per column, which is ~1700 px on a retina screen,
// so the wall version needs real resolution and gentle compression to look as sharp as the viewer.
const THUMB_EDGE = 2000;
const FULL_MAX_BYTES = 9_000_000; // the storage bucket allows 15 MB per file
const THUMB_MAX_BYTES = 1_300_000;
/**
 * Prints are published at full web quality (the biggest size the site stores) and protected by the
 * watermark. To trade some quality for safety, lower this: ~1600 is sharp on screens but prints poorly.
 */
export const PRINT_EDGE = 3000;
const BEST_FULL_QUALITIES = [0.96, 0.94, 0.92, 0.88, 0.84];
const BEST_THUMB_QUALITIES = [0.94, 0.92, 0.9, 0.86, 0.82];
const BEST_FULL_MAX_BYTES = 12_000_000; // bucket limit is 15 MB
const BEST_THUMB_MAX_BYTES = 2_500_000;
const BEST_THUMB_EDGE = 2400;
const THUMB_QUALITIES = [0.9, 0.86, 0.82, 0.76, 0.7];

export interface Prepared {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/**
 * Burns a faint, repeating diagonal "© BRENDA PONCE" across the whole picture. It covers the entire image
 * (not one corner) so cropping can't remove it; a soft shadow keeps it visible on light and dark areas.
 */
function stamp(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const text = "© BRENDA PONCE";
  const size = Math.max(14, Math.round(Math.max(w, h) * 0.026));
  ctx.save();
  ctx.font = `600 ${size}px Futura, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = size * 0.2;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 9); // about -20°
  const stepX = ctx.measureText(text).width + size * 3;
  const stepY = size * 5;
  const reach = Math.hypot(w, h) / 2 + stepX;
  let row = 0;
  for (let y = -reach; y <= reach; y += stepY, row++) {
    for (let x = -reach + (row % 2 ? stepX / 2 : 0); x <= reach; x += stepX) ctx.fillText(text, x, y);
  }
  ctx.restore();
}

function encode(src: ImageBitmap, edge: number, quality: number, mark = false): Promise<{ blob: Blob; w: number; h: number }> {
  const k = Math.min(1, edge / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas not supported"));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  if (mark) stamp(ctx, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve({ blob: b, w, h }) : reject(new Error("Could not encode image"))), "image/jpeg", quality),
  );
}

/** Highest quality that still fits under `maxBytes`; shrinks the picture slightly only as a last resort. */
async function fit(src: ImageBitmap, edge: number, maxBytes: number, qualities: number[], mark = false) {
  let e = edge;
  for (let round = 0; round < 4; round++) {
    for (const q of qualities) {
      const out = await encode(src, e, q, mark);
      if (out.blob.size <= maxBytes) return out;
    }
    e = Math.round(e * 0.85);
  }
  throw new Error("Image too large to upload");
}

/** `watermark` stamps the picture; `best` uses the highest JPEG quality and a larger wall copy (used for prints). */
export async function prepare(file: File, edits?: Edits | null, maxEdge: number = FULL_EDGE, watermark = false, best = false): Promise<Prepared> {
  const decoded = await createImageBitmap(file, { imageOrientation: "from-image" });
  // With edits, bake them in first; the rest of the pipeline then treats the result as the photo.
  const bitmap = edits && isEdited(edits) ? await createImageBitmap(render(decoded, edits, maxEdge)) : decoded;
  if (bitmap !== decoded) decoded.close();
  try {
    const full = await fit(bitmap, maxEdge, best ? BEST_FULL_MAX_BYTES : FULL_MAX_BYTES, best ? BEST_FULL_QUALITIES : [0.92, 0.88, 0.84, 0.8, 0.75], watermark);
    const thumb = await fit(
      bitmap,
      Math.min(best ? BEST_THUMB_EDGE : THUMB_EDGE, maxEdge),
      best ? BEST_THUMB_MAX_BYTES : THUMB_MAX_BYTES,
      best ? BEST_THUMB_QUALITIES : THUMB_QUALITIES,
      watermark,
    );
    return { full: full.blob, thumb: thumb.blob, width: full.w, height: full.h };
  } finally {
    bitmap.close();
  }
}

/** Makes a fresh wall-sized version from an already-stored photo (used to sharpen older uploads). */
export async function makeWallImage(source: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
  try {
    return (await fit(bitmap, THUMB_EDGE, THUMB_MAX_BYTES, THUMB_QUALITIES)).blob;
  } finally {
    bitmap.close();
  }
}
