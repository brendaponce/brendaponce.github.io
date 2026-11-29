/**
 * Photo edits, applied on a canvas in the browser. Order: rotate/flip → crop → colour adjustments.
 * Slider values run from -100 to +100 (0 = untouched).
 */
export interface Crop {
  x: number; // all four are 0–1, relative to the rotated/flipped picture
  y: number;
  w: number;
  h: number;
}
export interface Edits {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number; // − cooler (blue)  + warmer (orange)
  tint: number; // − greener  + more magenta
  highlights: number; // − recovers bright areas  + brightens them
  shadows: number; // + lifts dark areas  − deepens them
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  crop: Crop;
}

export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 };
export const SLIDERS = ["brightness", "contrast", "saturation", "temperature", "tint", "highlights", "shadows"] as const;
export type SliderKey = (typeof SLIDERS)[number];

export const neutral = (): Edits => ({
  brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0,
  rotate: 0, flipH: false, flipV: false, crop: { ...FULL_CROP },
});

export const hasColorEdits = (e: Edits) => SLIDERS.some((k) => e[k] !== 0);
export const isEdited = (e: Edits) =>
  hasColorEdits(e) || e.rotate !== 0 || e.flipH || e.flipV || e.crop.x > 0 || e.crop.y > 0 || e.crop.w < 1 || e.crop.h < 1;

type Source = ImageBitmap | HTMLCanvasElement;

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Size of the picture after rotating (90°/270° swap width and height). */
export const orientedSize = (src: { width: number; height: number }, rotate: number) =>
  rotate % 180 === 0 ? { w: src.width, h: src.height } : { w: src.height, h: src.width };

/** Rotates and flips (as seen on screen), scaled by `k`. */
export function orient(src: Source, e: Pick<Edits, "rotate" | "flipH" | "flipV">, k: number): HTMLCanvasElement {
  const { w, h } = orientedSize(src, e.rotate);
  const out = canvas(w * k, h * k);
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(out.width / 2, out.height / 2);
  ctx.scale(e.flipH ? -1 : 1, e.flipV ? -1 : 1); // on-screen flip, applied after the rotation
  ctx.rotate((e.rotate * Math.PI) / 180);
  ctx.drawImage(src, (-src.width * k) / 2, (-src.height * k) / 2, src.width * k, src.height * k);
  return out;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** The colour adjustments, applied in place. */
export function adjust(c: HTMLCanvasElement, e: Edits): void {
  if (!hasColorEdits(e)) return;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;

  const warm = e.temperature / 100;
  const tint = e.tint / 100;
  const rMul = 1 + warm * 0.18;
  const bMul = 1 - warm * 0.18;
  const gMul = 1 - tint * 0.12;
  const rbTint = 1 + tint * 0.05; // magenta also nudges red and blue up a little
  const exposure = Math.pow(2, (e.brightness / 100) * 0.9);
  const shadows = (e.shadows / 100) * 0.4;
  const highlights = (e.highlights / 100) * 0.4;
  const contrast = 1 + (e.contrast / 100) * 0.8;
  const sat = 1 + e.saturation / 100;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * rMul * rbTint;
    let g = d[i + 1] * gMul;
    let b = d[i + 2] * bMul * rbTint;

    r *= exposure; g *= exposure; b *= exposure;

    if (shadows || highlights) {
      const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const lift = 255 * (shadows * (1 - L) * (1 - L) + highlights * L * L);
      r += lift; g += lift; b += lift;
    }
    if (contrast !== 1) {
      r = (r - 127.5) * contrast + 127.5;
      g = (g - 127.5) * contrast + 127.5;
      b = (b - 127.5) * contrast + 127.5;
    }
    if (sat !== 1) {
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = gray + (r - gray) * sat;
      g = gray + (g - gray) * sat;
      b = gray + (b - gray) * sat;
    }
    d[i] = clamp(r);
    d[i + 1] = clamp(g);
    d[i + 2] = clamp(b);
  }
  ctx.putImageData(img, 0, 0);
}

/** The finished picture: oriented, cropped, adjusted, with its long edge at most `maxEdge`. */
export function render(src: Source, e: Edits, maxEdge: number): HTMLCanvasElement {
  const { w, h } = orientedSize(src, e.rotate);
  const k = Math.min(1, maxEdge / Math.max(e.crop.w * w, e.crop.h * h));
  const full = orient(src, e, k);
  const cx = Math.round(e.crop.x * full.width);
  const cy = Math.round(e.crop.y * full.height);
  const cw = Math.max(1, Math.min(full.width - cx, Math.round(e.crop.w * full.width)));
  const ch = Math.max(1, Math.min(full.height - cy, Math.round(e.crop.h * full.height)));
  const out = canvas(cw, ch);
  out.getContext("2d")!.drawImage(full, cx, cy, cw, ch, 0, 0, cw, ch);
  adjust(out, e);
  return out;
}
