/**
 * Turns the AI's drawing into a print-ready stencil: pure black lines, specks
 * removed, solid black areas opened up, thin lines thickened so they survive
 * thermal transfer (without closing dotted guides or hatching), cropped.
 */
import { blur, cropToInk, dilate, dilateKeepGaps, erode, inkRatio, labelComponents, removeSpecks, toGray, type Gray, type Mask } from './raster.js';
import type { LineWeight, StencilStyle } from './types.js';

const SIZE = 2400;
// Nano Banana draws fine lines; at 2400 px across a ~15 cm stencil these give ~0.25 / 0.4 / 0.55 mm lines.
const GROW: Record<LineWeight, number> = { Fine: 1, Medium: 2, Bold: 3 };
// White left between dots and hatch lines after thickening (~0.25 mm), so they don't merge on transfer.
const MIN_GAP = 4;
// Ink wider than this (px at 2400) is a fill, not a line. Pro stencils have no solid black.
const SOLID_HALF_WIDTH = 9;
// Small solid shapes (pupils, nostrils, solid dots in a pattern) stay solid.
const KEEP_SOLID_FRAC = 0.0004;
// Hatching drawn into leftover solid areas (Shaded): parallel lines running the same way as the strokes around
// the area, period and line width in px (~0.9 mm apart at 15 cm). A finer or crossed pattern reads as grey
// speckle on screen and prints muddy on thermal paper.
const HATCH_PERIOD = 14;
const HATCH_WIDTH = 3;
// How far around a solid area (px) the surrounding strokes are read to pick the hatch direction.
const HATCH_CONTEXT = 30;
// Outline kept around an opened-up solid area.
const RIM = 3;

// Dotted guides: pieces of ink at most this many px (at 2400) across count as dots and get one extra step of growth.
const DOT_MAX_SIDE = 14;
const DOT_MAX_AREA = 120;

export class UnusableDrawing extends Error {}

/**
 * Share of the drawing that is soft grey tone rather than line ink or the
 * anti-aliased edge of a line. A clean line drawing scores near 0; a drawing
 * where the model shaded with grey gradients scores well above 0.02.
 */
export async function greyShare(png: Buffer): Promise<number> {
  const g = await toGray(png, 2048, false); // full size: fine hatching blurs into grey when shrunk
  const dark = new Uint8Array(g.data.length);
  for (let i = 0; i < dark.length; i++) dark[i] = g.data[i] < 70 ? 1 : 0;
  const nearDark = dilate({ data: dark, width: g.width, height: g.height }, 1).data;
  let grey = 0;
  for (let i = 0; i < dark.length; i++) if (g.data[i] >= 70 && g.data[i] <= 190 && !nearDark[i]) grey++;
  return grey / dark.length;
}

/** Per-pixel flag for ink that belongs to a dot (a small, compact piece of ink). */
function dotPixels(mask: Mask): { dots: Uint8Array; any: boolean } {
  const { width: w, height: h } = mask;
  const { labels, sizes } = labelComponents(mask);
  const x0 = new Int32Array(sizes.length).fill(w), x1 = new Int32Array(sizes.length).fill(-1);
  const y0 = new Int32Array(sizes.length).fill(h), y1 = new Int32Array(sizes.length).fill(-1);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (!l) continue;
    const x = i % w, y = (i / w) | 0;
    if (x < x0[l]) x0[l] = x; if (x > x1[l]) x1[l] = x; if (y < y0[l]) y0[l] = y; if (y > y1[l]) y1[l] = y;
  }
  const isDot = (l: number) => sizes[l] <= DOT_MAX_AREA && x1[l] - x0[l] < DOT_MAX_SIDE && y1[l] - y0[l] < DOT_MAX_SIDE;
  const dots = new Uint8Array(labels.length);
  let any = false;
  for (let i = 0; i < labels.length; i++) if (labels[i] && isDot(labels[i])) { dots[i] = 1; any = true; }
  return { dots, any };
}

/** Makes dotted guides read clearly at print size: small, compact ink pieces grow one more step (gap-safe). */
export function boldenDots(mask: Mask): Mask {
  const { width: w, height: h } = mask;
  const { dots, any } = dotPixels(mask);
  if (!any) return mask;
  const near = dilate({ data: dots, width: w, height: h }, 1).data;
  const grown = dilateKeepGaps(mask, 1, MIN_GAP).data;
  const out = new Uint8Array(mask.data);
  for (let i = 0; i < out.length; i++) if (grown[i] && near[i]) out[i] = 1;
  return { data: out, width: w, height: h };
}

// Ink detection (px at 2400). A line always has white paper within PAPER_NEAR px and is darker than its surroundings;
// a grey wash (leftover photo background, a soft shadow) has neither, so it is not ink.
const INK_MAX = 160;
const SOLID_INK = 70; // pupils, nostrils and other truly black marks always count
const PAPER = 215;
const PAPER_NEAR = 4;
const DARKER_THAN_AROUND = 20;

/** Ink mask from the AI drawing, ignoring grey washes the model left behind (background, soft shadows). */
export async function inkMask(g: Gray): Promise<Mask> {
  const n = g.width * g.height;
  const paper = new Uint8Array(n);
  for (let i = 0; i < n; i++) paper[i] = g.data[i] >= PAPER ? 1 : 0;
  const paperNear = dilate({ data: paper, width: g.width, height: g.height }, PAPER_NEAR).data;
  const around = (await blur(g, 6)).data;
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = g.data[i];
    ink[i] = v < SOLID_INK || (v < INK_MAX && paperNear[i] && v <= around[i] - DARKER_THAN_AROUND) ? 1 : 0;
  }
  return { data: ink, width: g.width, height: g.height };
}

// Stray specks: tiny groups of ink this far (share of the long side) from everything else, with under this share of all ink.
const STRAY_GAP = 0.01;
const STRAY_SHARE = 0.003;

/** Drops tiny bits of ink floating well away from the design (leftover background specks). */
export function removeStrays(mask: Mask): Mask {
  const { width: w, height: h } = mask;
  const S = 4, sw = Math.ceil(w / S), sh = Math.ceil(h / S);
  const at = (i: number) => (((i / w) | 0) / S | 0) * sw + ((i % w) / S | 0);
  const small = new Uint8Array(sw * sh);
  let total = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) { small[at(i)] = 1; total++; }
  const { labels, sizes } = labelComponents(dilate({ data: small, width: sw, height: sh }, Math.max(1, Math.round((STRAY_GAP * Math.max(w, h)) / S))));
  const ink = new Array(sizes.length).fill(0);
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) ink[labels[at(i)]]++;
  const drop = (l: number) => l > 0 && ink[l] < STRAY_SHARE * total;
  if (!ink.some((_, l) => drop(l))) return mask;
  const out = new Uint8Array(mask.data);
  for (let i = 0; i < out.length; i++) if (out[i] && drop(labels[at(i)])) out[i] = 0;
  return { data: out, width: w, height: h };
}

// Small white pockets (px at 2400) inside a solid area are hatched over instead of getting their own outline,
// which would scatter little rings through the hatching. Real light markings are far larger.
const POCKET_MAX_AREA = 700;

/** Fills enclosed paper components of at most `maxArea` px, in place. */
function fillSmallHoles(m: Uint8Array, w: number, h: number, maxArea: number): void {
  const paper = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) paper[i] = m[i] ? 0 : 1;
  const { labels, sizes } = labelComponents({ data: paper, width: w, height: h });
  for (let i = 0; i < m.length; i++) if (labels[i] && sizes[labels[i]] <= maxArea) m[i] = 1;
}

// White pinholes (px at 2400): the specks left inside crowded cross-hatching. Larger white cells are real gaps.
const PINHOLE_MAX_AREA = 40;
const PINHOLE_MAX_SIDE = 10;

/**
 * The mask with tiny enclosed white specks filled in. Over-dense cross-hatching
 * turns into black with white pinholes, which reads as grey speckle and clogs on
 * thermal paper; filled in, it is found as a solid area and redrawn as clean hatching.
 */
export function fillPinholes(mask: Mask): Mask {
  const { width: w, height: h } = mask;
  const paper = new Uint8Array(mask.data.length);
  for (let i = 0; i < paper.length; i++) paper[i] = mask.data[i] ? 0 : 1;
  const { labels, sizes } = labelComponents({ data: paper, width: w, height: h });
  const x0 = new Int32Array(sizes.length).fill(w), x1 = new Int32Array(sizes.length).fill(-1);
  const y0 = new Int32Array(sizes.length).fill(h), y1 = new Int32Array(sizes.length).fill(-1);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (!l || sizes[l] > PINHOLE_MAX_AREA) continue;
    const x = i % w, y = (i / w) | 0;
    if (x < x0[l]) x0[l] = x; if (x > x1[l]) x1[l] = x; if (y < y0[l]) y0[l] = y; if (y > y1[l]) y1[l] = y;
  }
  const out = new Uint8Array(mask.data);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (l && sizes[l] <= PINHOLE_MAX_AREA && x1[l] - x0[l] < PINHOLE_MAX_SIDE && y1[l] - y0[l] < PINHOLE_MAX_SIDE) out[i] = 1;
  }
  return { data: out, width: w, height: h };
}

/** Big areas of ink wider than a line (px at 2400): the solid regions of `dense`, small pockets filled. */
function solidRegions(dense: Mask): Uint8Array | null {
  const { width: w, height: h } = dense;
  const n = w * h;
  const core = erode(dense, SOLID_HALF_WIDTH);
  let coreInk = 0;
  for (let i = 0; i < n; i++) coreInk += core.data[i];
  if (!coreInk) return null;
  const regrown = dilate(core, SOLID_HALF_WIDTH + 1);
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = regrown.data[i] & dense.data[i];
  const { labels, sizes } = labelComponents({ data: solid, width: w, height: h });
  const keep = KEEP_SOLID_FRAC * n;
  const big = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (labels[i] && sizes[labels[i]] >= keep) big[i] = 1;
  fillSmallHoles(big, w, h, POCKET_MAX_AREA);
  return big;
}

// Stricter ink threshold inside crowded cross-hatching: only the cores of the strokes count, so the white
// cells between them (greyed by anti-aliasing) come back.
const DENSE_INK = 105;

/**
 * Opens up over-dense cross-hatching in place, keeping the drawing's own strokes: inside areas that only
 * read as solid once their white pinholes are filled, ink is re-read from the grey drawing with a stricter
 * threshold. (Replacing such areas with new hatching left blocky patches whose texture didn't match the
 * drawing around them.)
 */
export function openDenseHatching(mask: Mask, g: Gray): Mask {
  const dense = solidRegions(fillPinholes(mask));
  if (!dense) return mask;
  const out = new Uint8Array(mask.data);
  for (let i = 0; i < out.length; i++) if (dense[i] && out[i]) out[i] = g.data[i] < DENSE_INK ? 1 : 0;
  return { data: out, width: mask.width, height: mask.height };
}

/**
 * For each solid area, the direction across the strokes drawn around it (unit vector per label), from the
 * structure tensor of the ink edges in a ring around the area. Hatching laid along this keeps flowing with the
 * drawing, e.g. where engraving lines converge and merge into a solid wedge. Areas with no clear strokes around
 * them (a plain black shape) get 45 degree lines.
 */
function hatchDirections(mask: Mask, solid: Uint8Array): { labels: Int32Array; cos: Float64Array; sin: Float64Array } {
  const { width: w, height: h } = mask;
  const near = dilate({ data: solid, width: w, height: h }, HATCH_CONTEXT);
  const { labels, sizes } = labelComponents(near);
  const jxx = new Float64Array(sizes.length), jyy = new Float64Array(sizes.length), jxy = new Float64Array(sizes.length);
  const m = mask.data;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = labels[i];
      if (!l || solid[i]) continue;
      const gx = m[i + 1] - m[i - 1];
      const gy = m[i + w] - m[i - w];
      if (!gx && !gy) continue;
      jxx[l] += gx * gx; jyy[l] += gy * gy; jxy[l] += gx * gy;
    }
  }
  const cos = new Float64Array(sizes.length), sin = new Float64Array(sizes.length);
  for (let l = 1; l < sizes.length; l++) {
    const diff = jxx[l] - jyy[l];
    const coherence = Math.hypot(diff, 2 * jxy[l]) / Math.max(1e-9, jxx[l] + jyy[l]);
    const a = coherence > 0.15 ? 0.5 * Math.atan2(2 * jxy[l], diff) : Math.PI / 4;
    cos[l] = Math.cos(a);
    sin[l] = Math.sin(a);
  }
  return { labels, cos, sin };
}

/**
 * Finds solid black areas and opens them up. Shaded: interior becomes
 * parallel hatching that follows the strokes around it. Outline: interior is cleared, keeping the shape's outline.
 * `dense` (default: the mask itself) is used to find the areas: pass the mask with pinholes filled so that
 * crowded cross-hatching (black with tiny white specks) counts as solid too.
 * Returns the mask and the share of ink that was converted.
 */
export function openSolidAreas(mask: Mask, style: StencilStyle, dense: Mask = mask): { mask: Mask; converted: number } {
  const { width: w, height: h } = mask;
  const n = w * h;
  const core = erode(dense, SOLID_HALF_WIDTH);
  let coreInk = 0;
  for (let i = 0; i < n; i++) coreInk += core.data[i];
  if (!coreInk) return { mask, converted: 0 };
  // The solid regions themselves: the core grown back, clipped to the ink.
  const regrown = dilate(core, SOLID_HALF_WIDTH + 1);
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = regrown.data[i] & dense.data[i];
  const { labels, sizes } = labelComponents({ data: solid, width: w, height: h });
  const keep = KEEP_SOLID_FRAC * n;
  const big = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (labels[i] && sizes[labels[i]] >= keep) big[i] = 1;
  fillSmallHoles(big, w, h, POCKET_MAX_AREA);
  const interior = erode({ data: big, width: w, height: h }, RIM).data;
  const dir = style === 'shaded' ? hatchDirections(mask, big) : null;
  const out = new Uint8Array(mask.data);
  let converted = 0;
  for (let i = 0; i < n; i++) {
    if (!interior[i]) continue;
    converted++;
    if (dir) {
      const x = i % w;
      const y = (i / w) | 0;
      const l = dir.labels[i];
      // Distance across the strokes (along the gradient), so the lines run with the strokes.
      const d = x * dir.cos[l] + y * dir.sin[l];
      out[i] = ((d % HATCH_PERIOD) + HATCH_PERIOD) % HATCH_PERIOD < HATCH_WIDTH ? 1 : 0;
    } else {
      out[i] = 0;
    }
  }
  return { mask: { data: out, width: w, height: h }, converted: converted / Math.max(1, inkRatio(mask) * n) };
}

export async function cleanAiDrawing(png: Buffer, weight: LineWeight, style: StencilStyle = 'outline', portrait = false): Promise<Mask> {
  const g = await toGray(png, SIZE);
  const n = g.width * g.height;
  let mask = await inkMask(g);
  const ratio = inkRatio(mask);
  // Blank, or mostly filled in (the model returned a photo): not a stencil.
  if (ratio < 0.002 || ratio > 0.5) throw new UnusableDrawing(`ink ratio ${ratio.toFixed(3)}`);
  // Dotted guides are made of 5-40 px dots at this size, so only true noise goes.
  mask = removeSpecks(mask, Math.max(3, Math.round(n / 1_500_000)));
  // Real solid black is opened up (Shaded: re-hatched). Crowded cross-hatching keeps its own strokes
  // and only has its pinholes opened, so its texture still matches the drawing around it.
  mask = openSolidAreas(mask, style).mask;
  if (style === 'shaded') mask = openDenseHatching(mask, g);
  mask = removeStrays(mask);
  if (inkRatio(mask) > 0.4) throw new UnusableDrawing(`ink ratio after clean-up ${inkRatio(mask).toFixed(3)}`);
  // Hatching is already dense: shaded stencils grow one step less so shadows stay light enough to read.
  mask = dilateKeepGaps(mask, style === 'shaded' ? GROW[weight] - 1 : GROW[weight], MIN_GAP);
  if (style === 'outline') {
    // Realism needs fine dotted contours (the look artists asked for); bold dots stay for flash and simple subjects.
    if (!portrait) mask = boldenDots(mask);
  }
  return cropToInk(mask);
}
