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
// Light strands cut into leftover solid areas (Shaded): thin white lines that follow the strokes around the area,
// so black gaps between locks of hair read as more hair. Spacing between strand centres, px (~0.9 mm at 15 cm).
const STRAND_GAP = 14;
// A strand stops when it gets this close to its neighbour, and is dropped when shorter than the minimum.
const STRAND_MIN_GAP = 10;
const STRAND_MIN_LENGTH = 16;
// Strands thin out to a point over this many px at each end; a blunt end reads as a block.
const STRAND_TAPER = 28;
// Strand half-width by depth inside the black (px from the edge): thin in the narrow gaps between locks,
// wider where the black is wider so it doesn't print heavy.
const STRAND_WIDTHS: [depth: number, halfWidth: number][] = [[0, 2.2], [10, 3], [18, 4], [28, 5]];
// A strand's centre keeps this far from the edge of the black.
const STRAND_MARGIN = 5;
// Cell size (px) of the grid that holds the drawing's stroke directions.
const FLOW_CELL = 8;
// A solid area where at least this share is wider than twice PLAIN_HALF_WIDTH (px) is a plain black shape (a visor,
// a shirt), not a gap between strands. It gets light, even, parallel hatching: period and line width in px.
const PLAIN_HALF_WIDTH = 30;
const PLAIN_SHARE = 0.72;
const HATCH_PERIOD = 14;
const HATCH_WIDTH = 3;
// How far around a plain black shape (px) the surrounding strokes are read to pick the hatch direction.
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
 * For each wide black shape, the direction across the strokes drawn around it (unit vector per label), from the
 * structure tensor of the ink edges in a ring around the area. Shapes with no clear
 * strokes around them get 45 degree lines.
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
 * Stroke direction everywhere in the drawing, as a function returning a unit vector. Read from the ink edges on a
 * coarse grid; cells inside solid areas (which have no strokes) are filled in smoothly from the cells around them,
 * so the direction bends with the hair on either side. With no strokes at all it is 45 degrees.
 */
function strokeFlow(mask: Mask, solid: Uint8Array): (x: number, y: number) => [number, number] {
  const { width: w, height: h, data: m } = mask;
  const cw = Math.ceil(w / FLOW_CELL), ch = Math.ceil(h / FLOW_CELL);
  // Doubled angles, so opposite directions along the same line add up instead of cancelling out.
  let c2 = new Float64Array(cw * ch), s2 = new Float64Array(cw * ch);
  // The edge of a solid area is its own shape, not a stroke.
  const skip = dilate({ data: solid, width: w, height: h }, 3).data;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (skip[i]) continue;
      const gx = m[i + 1] - m[i - 1], gy = m[i + w] - m[i - w];
      if (!gx && !gy) continue;
      const c = ((y / FLOW_CELL) | 0) * cw + ((x / FLOW_CELL) | 0);
      // The stroke runs at right angles to the gradient, hence the minus signs.
      c2[c] -= gx * gx - gy * gy;
      s2[c] -= 2 * gx * gy;
    }
  }
  const known = new Uint8Array(cw * ch);
  const wanted = new Uint8Array(cw * ch);
  for (let i = 0; i < solid.length; i++) if (solid[i]) wanted[(((i / w) | 0) / FLOW_CELL | 0) * cw + ((i % w) / FLOW_CELL | 0)] = 1;
  for (let c = 0; c < known.length; c++) known[c] = Math.hypot(c2[c], s2[c]) > 2 ? 1 : 0;
  // Fill unknown cells outwards from the known ones, one ring at a time, then smooth the filled part.
  const average = (c: number, use: Uint8Array): [number, number, number] => {
    const cx = c % cw, cy = (c / cw) | 0;
    let a = 0, b = 0, k = 0;
    for (let yy = Math.max(0, cy - 1); yy <= Math.min(ch - 1, cy + 1); yy++) {
      for (let xx = Math.max(0, cx - 1); xx <= Math.min(cw - 1, cx + 1); xx++) {
        const q = yy * cw + xx;
        if (use[q]) { a += c2[q]; b += s2[q]; k++; }
      }
    }
    return [a, b, k];
  };
  const filled = new Uint8Array(known);
  let todo: number[] = [];
  for (let c = 0; c < filled.length; c++) if (!filled[c]) todo.push(c);
  while (todo.length) {
    const next: number[] = [], add: [number, number, number][] = [];
    for (const c of todo) {
      const [a, b, k] = average(c, filled);
      if (k) add.push([c, a / k, b / k]); else next.push(c);
    }
    if (!add.length) break;
    for (const [c, a, b] of add) { c2[c] = a; s2[c] = b; filled[c] = 1; }
    todo = next;
  }
  for (let pass = 0; pass < 40; pass++) {
    const a2 = new Float64Array(c2), b2 = new Float64Array(s2);
    // Strokes themselves only get a light smoothing, to even out noise from single cells.
    for (let c = 0; c < filled.length; c++) if ((wanted[c] && !known[c]) || pass < 2) {
      const [a, b, k] = average(c, filled);
      if (k) { a2[c] = a / k; b2[c] = b / k; }
    }
    c2 = a2; s2 = b2;
  }
  return (x, y) => {
    const fx = Math.max(0, Math.min(cw - 1.001, x / FLOW_CELL - 0.5)), fy = Math.max(0, Math.min(ch - 1.001, y / FLOW_CELL - 0.5));
    const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
    const x1 = Math.min(cw - 1, x0 + 1), y1 = Math.min(ch - 1, y0 + 1);
    const mix = (f: Float64Array) =>
      (f[y0 * cw + x0] * (1 - tx) + f[y0 * cw + x1] * tx) * (1 - ty) + (f[y1 * cw + x0] * (1 - tx) + f[y1 * cw + x1] * tx) * ty;
    const c = mix(c2), s = mix(s2);
    const a = Math.hypot(c, s) < 1e-9 ? Math.PI / 4 : 0.5 * Math.atan2(s, c);
    return [Math.cos(a), Math.sin(a)];
  };
}

/**
 * Cuts evenly spaced white strands through the solid areas, in place, following the strokes around them.
 * `ink` is all the black the strands may run through, so they can leave a solid area and taper off
 * where the black narrows. Returns the number of pixels cut.
 */
function cutStrands(out: Uint8Array, ink: Mask, solid: Uint8Array, flow: (x: number, y: number) => [number, number]): number {
  const { width: w, height: h } = ink;
  const n = w * h;
  const inside = erode(ink, STRAND_MARGIN).data;
  const rim = erode(ink, RIM).data;
  const halfWidth = new Float32Array(n);
  for (const [depth, r] of STRAND_WIDTHS) {
    const deep = erode(ink, depth).data;
    for (let i = 0; i < n; i++) if (deep[i]) halfWidth[i] = r;
  }
  // Strand points already placed, in buckets, to keep strands evenly apart.
  const bw = Math.ceil(w / STRAND_GAP);
  const buckets = new Map<number, [number, number][]>();
  const tooClose = (x: number, y: number, gap: number) => {
    const bx = (x / STRAND_GAP) | 0, by = (y / STRAND_GAP) | 0;
    for (let yy = by - 1; yy <= by + 1; yy++) for (let xx = bx - 1; xx <= bx + 1; xx++) {
      if (xx < 0 || xx >= bw || yy < 0) continue;
      for (const p of buckets.get(yy * bw + xx) ?? []) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < gap * gap) return true;
    }
    return false;
  };
  const isInside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && inside[(y | 0) * w + (x | 0)] === 1;
  const walk = (x: number, y: number, sign: number) => {
    const pts: [number, number][] = [];
    let [dx, dy] = flow(x, y);
    dx *= sign; dy *= sign;
    // The limit only guards against a strand circling forever.
    for (let k = 0; k < 2 * (w + h); k++) {
      x += dx; y += dy;
      if (!isInside(x, y) || tooClose(x, y, STRAND_MIN_GAP)) break;
      // Curling back onto itself: stop.
      const back = pts[pts.length - 40];
      if (back && (back[0] - x) ** 2 + (back[1] - y) ** 2 < STRAND_MIN_GAP ** 2) break;
      pts.push([x, y]);
      const [ex, ey] = flow(x, y);
      const s = ex * dx + ey * dy < 0 ? -1 : 1;
      dx = ex * s; dy = ey * s;
    }
    return pts;
  };
  let cut = 0;
  const queue: [number, number][] = [];
  const strand = (sx: number, sy: number) => {
    if (!isInside(sx, sy) || !solid[(sy | 0) * w + (sx | 0)] || tooClose(sx, sy, STRAND_GAP - 0.5)) return;
    const pts = [...walk(sx, sy, -1).reverse(), [sx, sy] as [number, number], ...walk(sx, sy, 1)];
    if (pts.length < STRAND_MIN_LENGTH) return;
    for (let k = 0; k < pts.length; k++) {
      const [x, y] = pts[k];
      const b = ((y / STRAND_GAP) | 0) * bw + ((x / STRAND_GAP) | 0);
      const list = buckets.get(b);
      if (list) list.push([x, y]); else buckets.set(b, [[x, y]]);
      const r = halfWidth[(y | 0) * w + (x | 0)] * Math.min(1, (Math.min(k, pts.length - 1 - k) + 6) / STRAND_TAPER);
      const R = Math.ceil(r);
      for (let yy = Math.max(0, (y | 0) - R); yy <= Math.min(h - 1, (y | 0) + R); yy++) {
        for (let xx = Math.max(0, (x | 0) - R); xx <= Math.min(w - 1, (x | 0) + R); xx++) {
          const i = yy * w + xx;
          if (rim[i] && out[i] && (xx - x) ** 2 + (yy - y) ** 2 <= r * r) { out[i] = 0; cut++; }
        }
      }
      if (k % 6 === 0) {
        const [dx, dy] = flow(x, y);
        queue.push([x - dy * STRAND_GAP, y + dx * STRAND_GAP], [x + dy * STRAND_GAP, y - dx * STRAND_GAP]);
      }
    }
  };
  for (let i = 0; i < n; i++) {
    if (!solid[i] || !inside[i]) continue;
    strand(i % w, (i / w) | 0);
    // Neighbours of a strand come first, so spacing stays even.
    for (let q = queue.pop(); q; q = queue.pop()) strand(q[0], q[1]);
  }
  return cut;
}

/**
 * The solid areas that are plain black shapes, wide nearly all over; null when there are none. An area is taken
 * whole or not at all: hatching just the wide part of a shadow in hair would leave a square patch.
 */
function plainShapes(solid: Mask): Uint8Array | null {
  const { width: w, height: h } = solid;
  const wide = dilate(erode(solid, PLAIN_HALF_WIDTH), PLAIN_HALF_WIDTH + 1).data;
  const { labels, sizes } = labelComponents(solid);
  const wideArea = new Array(sizes.length).fill(0);
  for (let i = 0; i < labels.length; i++) if (labels[i] && wide[i]) wideArea[labels[i]]++;
  const plain = sizes.map((size, l) => l > 0 && wideArea[l] >= PLAIN_SHARE * size);
  if (!plain.includes(true)) return null;
  const out = new Uint8Array(labels.length);
  for (let i = 0; i < out.length; i++) out[i] = plain[labels[i]] ? 1 : 0;
  return out;
}

/**
 * Finds solid black areas and opens them up. Shaded: thin white strands are cut through the black,
 * following the strokes around it; wide plain shapes get light parallel hatching. Outline: the
 * interior is cleared, keeping the shape's outline.
 * Returns the mask and the share of ink that was converted.
 */
export function openSolidAreas(mask: Mask, style: StencilStyle): { mask: Mask; converted: number } {
  const { width: w, height: h } = mask;
  const n = w * h;
  const big = solidRegions(mask);
  if (!big) return { mask, converted: 0 };
  const out = new Uint8Array(mask.data);
  let converted = 0;
  if (style === 'shaded') {
    // Small white pockets inside the black are filled first, or they would leave rings among the strands.
    for (let i = 0; i < n; i++) if (big[i]) out[i] = 1;
    const ink = new Uint8Array(out), narrow = new Uint8Array(big);
    const plain = plainShapes({ data: big, width: w, height: h });
    if (plain) {
      const interior = erode({ data: plain, width: w, height: h }, RIM).data;
      const dir = hatchDirections(mask, plain);
      for (let i = 0; i < n; i++) {
        if (plain[i]) ink[i] = narrow[i] = 0;
        if (!interior[i]) continue;
        converted++;
        const l = dir.labels[i];
        // Distance across the strokes (along the gradient), so the lines run with the strokes.
        const d = (i % w) * dir.cos[l] + ((i / w) | 0) * dir.sin[l];
        out[i] = ((d % HATCH_PERIOD) + HATCH_PERIOD) % HATCH_PERIOD < HATCH_WIDTH ? 1 : 0;
      }
    }
    converted += cutStrands(out, { data: ink, width: w, height: h }, narrow, strokeFlow(mask, big));
  } else {
    const interior = erode({ data: big, width: w, height: h }, RIM).data;
    for (let i = 0; i < n; i++) if (interior[i]) { out[i] = 0; converted++; }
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
  // Real solid black is opened up (Shaded: light strands that follow the hatching or hair around it). Crowded cross-hatching keeps its own strokes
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
