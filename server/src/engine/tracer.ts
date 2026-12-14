/**
 * Classic line tracer (difference of Gaussians), adapted from the stencil-quality test (trace.py).
 * Free to run, never refuses. Used when the AI refuses or fails, or when the
 * artist is out of AI stencils. Never advertised.
 */
import { blur, clahe, cropToInk, dilate, removeSpecks, resizeMask, toGray, type Mask } from './raster.js';
import type { StencilOptions } from './types.js';

const KEEP = 0.08;
const WORK = 1024; // detect edges at up to this size
const OUT = 2000; // print-ready output size

export async function trace(photo: Buffer, opts: StencilOptions): Promise<Mask> {
  const raw = await toGray(photo, WORK, false);
  const g = await clahe(raw);
  // Blur scale follows image size so small and large photos trace alike.
  const sigma = (opts.portrait ? 0.9 : 1.2) * Math.max(0.5, Math.max(g.width, g.height) / WORK);
  const [a, b] = await Promise.all([blur(g, sigma), blur(g, sigma * 1.6)]);
  const n = g.width * g.height;
  // Difference of Gaussians: positive where a pixel is darker than its surroundings, i.e. on a line or
  // the dark side of an edge. Flat dark areas give ~0, so they stay paper (no ink blobs).
  const d = new Int16Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const v = b.data[i] - a.data[i];
    d[i] = v;
    if (v > 0) hist[Math.min(255, v)]++;
  }
  // Keep the strongest ~8% of edge pixels, but never react to sensor noise.
  // Simple keeps only the strongest edges and drops small fragments.
  const target = n * KEEP * (opts.detail === 'simple' ? 0.55 : 1);
  let acc = 0;
  let t = 255;
  while (t > 1 && acc + hist[t] < target) acc += hist[t--];
  t = Math.max(t, 2);
  let ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = d[i] >= t ? 1 : 0;
  let mask: Mask = removeSpecks({ data: ink, width: g.width, height: g.height }, Math.max(30, Math.round(n / 20000)) * (opts.detail === 'simple' ? 1.5 : 1));
  // Shading only goes near the traced lines, so dark backgrounds (foliage, walls, vignettes) stay paper.
  const nearLines = dilate(mask, Math.round(0.04 * Math.max(g.width, g.height))).data;

  // Upscale first so line weight and hatching are in print pixels.
  const scale = OUT / Math.max(g.width, g.height);
  mask = await resizeMask(mask, OUT);
  const W = mask.width;
  const H = mask.height;
  mask = dilate(mask, Math.round((opts.weight === 'Bold' ? 2.5 : opts.weight === 'Medium' ? 1.5 : 0.5) * Math.max(1, scale / 2)));

  if (opts.style === 'shaded') {
    // Thin diagonal hatching in the darkest 22% (single) and 8% (cross-hatched) of the image, but only
    // where the photo is actually dark (so light photos such as lettering on paper get no shading) and
    // only near the traced lines. Tone is read from the photo before contrast boosting.
    const tone = await blur(raw, 3 * Math.max(1, Math.max(g.width, g.height) / WORK));
    const sorted = Uint8Array.from(tone.data).sort();
    const t1 = Math.min(sorted[Math.floor(n * 0.22)], 110);
    const t2 = Math.min(sorted[Math.floor(n * 0.08)], 70);
    const out = new Uint8Array(mask.data);
    const gap = 14;
    for (let y = 0; y < H; y++) {
      const ty = Math.min(g.height - 1, Math.floor(y / scale));
      for (let x = 0; x < W; x++) {
        const gi = ty * g.width + Math.min(g.width - 1, Math.floor(x / scale));
        if (!nearLines[gi]) continue;
        const v = tone.data[gi];
        const h1 = (x + y) % gap < 2;
        const h2 = h1 || (x - y + gap * 1000) % gap < 2;
        if ((v < t1 && h1) || (v < t2 && h2)) out[y * W + x] = 1;
      }
    }
    mask = { data: out, width: W, height: H };
  }

  return cropToInk(mask);
}
