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
const THUMB_QUALITIES = [0.9, 0.86, 0.82, 0.76, 0.7];

export interface Prepared {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

function encode(src: ImageBitmap, edge: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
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
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve({ blob: b, w, h }) : reject(new Error("Could not encode image"))), "image/jpeg", quality),
  );
}

/** Highest quality that still fits under `maxBytes`; shrinks the picture slightly only as a last resort. */
async function fit(src: ImageBitmap, edge: number, maxBytes: number, qualities: number[]) {
  let e = edge;
  for (let round = 0; round < 4; round++) {
    for (const q of qualities) {
      const out = await encode(src, e, q);
      if (out.blob.size <= maxBytes) return out;
    }
    e = Math.round(e * 0.85);
  }
  throw new Error("Image too large to upload");
}

export async function prepare(file: File, edits?: Edits | null): Promise<Prepared> {
  const decoded = await createImageBitmap(file, { imageOrientation: "from-image" });
  // With edits, bake them in first; the rest of the pipeline then treats the result as the photo.
  const bitmap = edits && isEdited(edits) ? await createImageBitmap(render(decoded, edits, FULL_EDGE)) : decoded;
  if (bitmap !== decoded) decoded.close();
  try {
    const full = await fit(bitmap, FULL_EDGE, FULL_MAX_BYTES, [0.92, 0.88, 0.84, 0.8, 0.75]);
    const thumb = await fit(bitmap, THUMB_EDGE, THUMB_MAX_BYTES, THUMB_QUALITIES);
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
