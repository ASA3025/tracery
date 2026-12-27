/**
 * Bend-to-body maths. A 4×4 grid of handles the artist drags (stored as
 * offsets in 0–1 units of the stencil), plus a taper for limbs that narrow
 * (forearm to wrist, calf to ankle). A smooth Catmull-Rom surface runs
 * through the handles, so the design bends without kinks.
 *
 * The curve setting is separate and only used for the skin preview: it shows
 * how a flat stencil looks wrapped round an arm or leg.
 */

export type Pt = { x: number; y: number };

export const GRID = 4;

export type Bend = {
  /** GRID×GRID offsets, row by row, in stencil units (1 = full width/height). */
  handles: Pt[];
  /** −1 to 1: positive narrows the bottom, negative narrows the top. */
  taper: number;
};

export const flatBend = (): Bend => ({ handles: Array.from({ length: GRID * GRID }, () => ({ x: 0, y: 0 })), taper: 0 });

export const isFlat = (b: Bend | null | undefined) =>
  !b || (Math.abs(b.taper) < 1e-3 && b.handles.every((h) => Math.abs(h.x) < 1e-4 && Math.abs(h.y) < 1e-4));

/** Resting position of handle (i, j), in 0–1 units. */
export const restHandle = (i: number, j: number): Pt => ({ x: i / (GRID - 1), y: j / (GRID - 1) });

const catmull = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

/** Smooth interpolation of the handle offsets at (u, v) in 0–1. */
function offsetAt(handles: Pt[], u: number, v: number): Pt {
  const n = GRID - 1;
  const fu = Math.min(n - 1e-9, Math.max(0, u * n));
  const fv = Math.min(n - 1e-9, Math.max(0, v * n));
  const ci = Math.floor(fu);
  const cj = Math.floor(fv);
  const tu = fu - ci;
  const tv = fv - cj;
  const at = (i: number, j: number) => handles[Math.max(0, Math.min(n, j)) * GRID + Math.max(0, Math.min(n, i))];
  const row = (j: number, k: 'x' | 'y') => catmull(at(ci - 1, j)[k], at(ci, j)[k], at(ci + 1, j)[k], at(ci + 2, j)[k], tu);
  const col = (k: 'x' | 'y') => catmull(row(cj - 1, k), row(cj, k), row(cj + 1, k), row(cj + 2, k), tv);
  return { x: col('x'), y: col('y') };
}

/** Where point (u, v) of the flat stencil lands after bending, in 0–1 units. */
export function bendPoint(b: Bend, u: number, v: number): Pt {
  const o = offsetAt(b.handles, u, v);
  // Taper scales the width about the centre line, more towards one end.
  const along = b.taper >= 0 ? v : 1 - v;
  const squeeze = 1 - Math.abs(b.taper) * 0.6 * along;
  return { x: 0.5 + (u - 0.5) * squeeze + o.x, y: v + o.y };
}

/**
 * How the stencil wraps round a limb in the skin preview.
 * Either `radius` (the arm's radius, in stencil widths: half the arm's width on
 * screen divided by the stencil's width) or the older `curve` (0 flat, 1 the
 * design reaches most of the way round).
 * `taper` makes the arm wider further down the limb: the radius grows by
 * `taper` times its size for every arm width you go down.
 * `angle` (radians, in the stencil's own frame) is the direction ACROSS the
 * limb: 0 when the limb runs straight up and down the stencil.
 * `aspect` is the stencil's height / width, so the wrap is round in real space.
 */
export type Wrap = { curve?: number; radius?: number; taper?: number; angle?: number; aspect?: number };

/**
 * Seen from the front, a design wrapped round a cylinder keeps its true size
 * along the middle of the limb and squeezes in towards the sides as the skin
 * turns away. Lengths along the limb don't change.
 */
export function wrapPoint(p: Pt, wrap: Wrap | number): Pt {
  return wrapAt(p, wrap).pt;
}

const norm = (wrap: Wrap | number) => {
  const { curve = 0, radius, taper = 0, angle = 0, aspect = 1 } = typeof wrap === 'number' ? { curve: wrap } : wrap;
  return { curve, radius, taper, angle, aspect };
};

/**
 * The limb's radius in stencil-width units at the design's centre. With `curve`
 * the slider goes from flat (huge radius) to a thin limb the design reaches all
 * the way round.
 */
export function limbRadius(wrap: Wrap | number): number {
  const { curve, radius, angle, aspect } = norm(wrap);
  if (radius !== undefined) return radius > 1e-4 ? radius : Infinity;
  if (curve < 1e-3) return Infinity;
  const half = 0.5 * Math.abs(Math.cos(angle)) + 0.5 * aspect * Math.abs(Math.sin(angle));
  const span = curve * Math.PI * 1.9; // angle round the limb covered by the whole design
  return half / (span / 2);
}

/** The limb's radius `along` (stencil widths, + = down the limb) from the design's centre. */
export function radiusAlong(wrap: Wrap | number, along: number): number {
  const r = limbRadius(wrap);
  const { taper } = norm(wrap);
  if (!Number.isFinite(r) || !taper) return r;
  return r * Math.max(0.25, 1 + (taper * along) / (2 * r));
}

/**
 * Where a stencil point lands once wrapped, and how visible it is: 1 facing
 * the camera, fading as the skin turns away at the sides, 0 round the back.
 * Nothing past the limb's edges is visible.
 */
export function wrapAt(p: Pt, wrap: Wrap | number): { pt: Pt; seen: number } {
  const { angle, aspect } = norm(wrap);
  if (!Number.isFinite(limbRadius(wrap))) return { pt: p, seen: 1 };
  // Centred, in width units for both axes.
  const X = p.x - 0.5;
  const Y = (p.y - 0.5) * aspect;
  const c = Math.cos(angle), s = Math.sin(angle);
  const across = X * c + Y * s;
  const along = -X * s + Y * c;
  const r = radiusAlong(wrap, along);
  const t = Math.max(-Math.PI, Math.min(Math.PI, across / r)); // angle round the limb
  const wrapped = r * Math.sin(t);
  const facing = Math.cos(t);
  // Full strength on the front, fading steadily as the skin turns away.
  const seen = Math.max(0, Math.min(1, facing / 0.6));
  const nx = wrapped * c - along * s;
  const ny = wrapped * s + along * c;
  return { pt: { x: 0.5 + nx, y: 0.5 + ny / aspect }, seen: seen * seen * (3 - 2 * seen) };
}

/** Triangle mesh of the bent stencil, for drawing with Skia vertices. */
export function bendMesh(b: Bend, steps = 24, wrap: Wrap | number = 0) {
  const pos: Pt[] = [];
  const uv: Pt[] = [];
  const seen: number[] = [];
  for (let j = 0; j <= steps; j++) {
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const v = j / steps;
      const w = wrapAt(bendPoint(b, u, v), wrap);
      pos.push(w.pt);
      seen.push(w.seen);
      uv.push({ x: u, y: v });
    }
  }
  const indices: number[] = [];
  const w = steps + 1;
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      const a = j * w + i;
      indices.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pos) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { pos, uv, seen, indices, bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

type Size = { w: number; h: number };

/**
 * A photo that fills a box ("cover", centred) when the box changes size: how much bigger the photo
 * is drawn (`k`), and where a point that sat on the old one lands on the new one.
 * With `toFit` "contain", the new box shows the whole photo instead of filling itself.
 */
export function coverChange(photo: Size, from: Size, to: Size, toFit: 'cover' | 'contain' = 'cover') {
  const ratios = (box: Size) => [box.w / photo.w, box.h / photo.h];
  const k = (toFit === 'cover' ? Math.max(...ratios(to)) : Math.min(...ratios(to))) / Math.max(...ratios(from));
  const move = (p: Pt): Pt => ({ x: to.w / 2 + (p.x - from.w / 2) * k, y: to.h / 2 + (p.y - from.h / 2) * k });
  return { k, move };
}
