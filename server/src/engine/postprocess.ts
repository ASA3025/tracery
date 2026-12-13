/**
 * Turns the AI's drawing into a print-ready stencil: pure black lines, specks
 * removed, thin lines thickened so they survive thermal transfer, cropped.
 */
import { cropToInk, dilate, inkRatio, removeSpecks, toGray, type Mask } from './raster.js';
import type { LineWeight } from './types.js';

const SIZE = 2400;
// Nano Banana draws fine lines; at 2400 px across a ~15 cm stencil these give ~0.25 / 0.4 / 0.55 mm lines.
const GROW: Record<LineWeight, number> = { Fine: 1, Medium: 2, Bold: 3 };

export class UnusableDrawing extends Error {}

export async function cleanAiDrawing(png: Buffer, weight: LineWeight): Promise<Mask> {
  const g = await toGray(png, SIZE);
  const n = g.width * g.height;
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = g.data[i] < 150 ? 1 : 0;
  let mask: Mask = { data: ink, width: g.width, height: g.height };
  const ratio = inkRatio(mask);
  // Blank, or mostly filled in (the model returned a photo or solid shading): not a stencil.
  if (ratio < 0.002 || ratio > 0.35) throw new UnusableDrawing(`ink ratio ${ratio.toFixed(3)}`);
  mask = removeSpecks(mask, Math.max(24, Math.round(n / 40000)));
  mask = dilate(mask, GROW[weight]);
  return cropToInk(mask);
}
