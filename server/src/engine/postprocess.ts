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
// Hatching drawn into leftover solid areas (Shaded): diagonal cross-hatch, period and line width in px.
const HATCH_PERIOD = 9;
const HATCH_WIDTH = 2;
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

/**
 * Finds solid black areas and opens them up. Shaded: interior becomes
 * cross-hatching. Outline: interior is cleared, keeping the shape's outline.
 * Returns the mask and the share of ink that was converted.
 */
export function openSolidAreas(mask: Mask, style: StencilStyle): { mask: Mask; converted: number } {
  const { width: w, height: h } = mask;
  const n = w * h;
  const core = erode(mask, SOLID_HALF_WIDTH);
  let coreInk = 0;
  for (let i = 0; i < n; i++) coreInk += core.data[i];
  if (!coreInk) return { mask, converted: 0 };
  // The solid regions themselves: the core grown back, clipped to the ink.
  const regrown = dilate(core, SOLID_HALF_WIDTH + 1);
  const solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = regrown.data[i] & mask.data[i];
  const { labels, sizes } = labelComponents({ data: solid, width: w, height: h });
  const keep = KEEP_SOLID_FRAC * n;
  const big = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (labels[i] && sizes[labels[i]] >= keep) big[i] = 1;
  const interior = erode({ data: big, width: w, height: h }, RIM).data;
  const out = new Uint8Array(mask.data);
  let converted = 0;
  for (let i = 0; i < n; i++) {
    if (!interior[i]) continue;
    converted++;
    if (style === 'shaded') {
      const x = i % w;
      const y = (i / w) | 0;
      out[i] = (x + y) % HATCH_PERIOD < HATCH_WIDTH || (x - y + n) % HATCH_PERIOD < HATCH_WIDTH ? 1 : 0;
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
  mask = openSolidAreas(mask, style).mask;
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
