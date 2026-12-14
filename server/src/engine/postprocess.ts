/**
 * Turns the AI's drawing into a print-ready stencil: pure black lines, specks
 * removed, solid black areas opened up, thin lines thickened so they survive
 * thermal transfer (without closing dotted guides or hatching), cropped.
 */
import { cropToInk, dilate, dilateKeepGaps, erode, inkRatio, labelComponents, removeSpecks, toGray, type Mask } from './raster.js';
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

export class UnusableDrawing extends Error {}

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

export async function cleanAiDrawing(png: Buffer, weight: LineWeight, style: StencilStyle = 'outline'): Promise<Mask> {
  const g = await toGray(png, SIZE);
  const n = g.width * g.height;
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = g.data[i] < 160 ? 1 : 0;
  let mask: Mask = { data: ink, width: g.width, height: g.height };
  const ratio = inkRatio(mask);
  // Blank, or mostly filled in (the model returned a photo): not a stencil.
  if (ratio < 0.002 || ratio > 0.5) throw new UnusableDrawing(`ink ratio ${ratio.toFixed(3)}`);
  // Dotted guides are made of 5-40 px dots at this size, so only true noise goes.
  mask = removeSpecks(mask, Math.max(3, Math.round(n / 1_500_000)));
  mask = openSolidAreas(mask, style).mask;
  if (inkRatio(mask) > 0.4) throw new UnusableDrawing(`ink ratio after clean-up ${inkRatio(mask).toFixed(3)}`);
  // Hatching is already dense: shaded stencils grow one step less so shadows stay light enough to read.
  mask = dilateKeepGaps(mask, style === 'shaded' ? GROW[weight] - 1 : GROW[weight], MIN_GAP);
  return cropToInk(mask);
}
