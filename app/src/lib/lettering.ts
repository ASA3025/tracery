/**
 * Lettering layout: where each glyph goes for straight or arched text.
 * Pure maths (no Skia) so it can be tested on its own.
 */

/** How a lettering stencil looks. Saved on the stencil so it can be drawn again. */
export type LetteringSpec = {
  text: string;
  font: LetteringFontId;
  /** Extra space between letters, as a fraction of the font size. */
  spacing: number;
  /** Bend in degrees: positive arches up (like a rainbow), negative dips down (like a smile). */
  arc: number;
  /** Draw the letter edges only, for bold fonts the artist will line and fill. */
  outline: boolean;
};

export type LetteringFontId =
  | 'fine-script' | 'fine-line' | 'signature' | 'bold-script' | 'brush'
  | 'old-english' | 'chicano' | 'heavy-gothic' | 'traditional' | 'typewriter'
  | 'handwritten' | 'classic-serif';

export type LetteringFontInfo = { id: LetteringFontId; name: string; family: string; note: string };

/** The fonts, in the order they're offered. Files live in assets/fonts/lettering (OFL / Apache licensed). */
export const LETTERING_FONTS: LetteringFontInfo[] = [
  { id: 'fine-script', name: 'Fine script', family: 'Great Vibes', note: 'Names, flowing and elegant' },
  { id: 'fine-line', name: 'Fine line', family: 'Sacramento', note: 'Single-needle, minimal' },
  { id: 'signature', name: 'Signature', family: 'Mrs Saint Delafield', note: 'Looks hand-signed' },
  { id: 'bold-script', name: 'Bold script', family: 'Yellowtail', note: 'Classic tattoo script' },
  { id: 'brush', name: 'Brush', family: 'Kaushan Script', note: 'Loose and energetic' },
  { id: 'old-english', name: 'Old English', family: 'UnifrakturMaguntia', note: 'Blackletter for names and words' },
  { id: 'chicano', name: 'Chicano', family: 'Pirata One', note: 'Tall, narrow gothic' },
  { id: 'heavy-gothic', name: 'Heavy gothic', family: 'UnifrakturCook', note: 'Bold blackletter, try Outline' },
  { id: 'traditional', name: 'Traditional', family: 'Rye', note: 'Old-school banner lettering' },
  { id: 'typewriter', name: 'Typewriter', family: 'Special Elite', note: 'Dates, quotes, coordinates' },
  { id: 'handwritten', name: 'Handwritten', family: 'Homemade Apple', note: 'Like a note from someone' },
  { id: 'classic-serif', name: 'Classic serif', family: 'Cormorant Garamond Italic', note: 'Quotes and fine words' },
];

export const MAX_LETTERING_CHARS = 120;

export const DEFAULT_LETTERING: Omit<LetteringSpec, 'text'> = { font: 'fine-script', spacing: 0, arc: 0, outline: false };

export type GlyphPlace = { x: number; y: number; rot: number };

/**
 * Places one line of glyphs, centred on x = 0 with its baseline at y = 0.
 * Returns each glyph's origin (left end of its baseline) and rotation in radians.
 * `spacing` is extra space between letters in the same units as `advances`.
 */
export function placeLine(advances: number[], spacing: number, arcDeg: number): GlyphPlace[] {
  const n = advances.length;
  if (!n) return [];
  const gaps = advances.map((a, i) => a + (i < n - 1 ? spacing : 0));
  const total = gaps.reduce((s, a) => s + a, 0);
  // Arc-length position of each glyph's centre, measured from the middle of the line.
  let run = -total / 2;
  const centres = advances.map((a, i) => {
    const c = run + a / 2;
    run += gaps[i];
    return c;
  });
  const angle = (Math.abs(arcDeg) * Math.PI) / 180;
  if (angle < 0.01 || total <= 0) return centres.map((c, i) => ({ x: c - advances[i] / 2, y: 0, rot: 0 }));
  const sign = arcDeg > 0 ? 1 : -1;
  const r = total / angle;
  return centres.map((s, i) => {
    const t = s / r;
    const rot = sign * t;
    const cx = r * Math.sin(t);
    const cy = sign * r * (1 - Math.cos(t));
    const half = advances[i] / 2;
    return { x: cx - half * Math.cos(rot), y: cy - half * Math.sin(rot), rot };
  });
}

/**
 * Bends a point of a straight line of lettering onto an arc, so joined-up script
 * stays joined (the outlines bend, instead of each letter being turned on its own).
 * The line runs from x = -length/2 to length/2 with its baseline at y = 0 (y down).
 * Arch up: the circle's centre is below, so letter tops fan out and the baseline
 * keeps its length. Dip: the centre is above, so letter tops would crowd together;
 * there the length is kept near the top of the letters instead and the feet fan out.
 */
export function arcWarp(length: number, arcDeg: number, ascent: number): ((x: number, y: number) => { x: number; y: number }) | null {
  const angle = (Math.abs(arcDeg) * Math.PI) / 180;
  if (angle < 0.01 || length <= 0) return null;
  const ref = length / angle; // radius of the line whose length is kept
  if (arcDeg > 0) {
    return (x, y) => {
      const t = x / ref;
      const R = ref - y;
      return { x: R * Math.sin(t), y: ref - R * Math.cos(t) };
    };
  }
  const top = 0.75 * ascent;
  const r = ref + top; // baseline radius; the line `top` above it keeps the length
  return (x, y) => {
    const t = x / ref;
    const R = r + y;
    return { x: R * Math.sin(t), y: -r + R * Math.cos(t) };
  };
}

export type Box = { x: number; y: number; width: number; height: number };

/**
 * Rough box round placed glyphs, using the font's ascent/descent. `pad` is added on every
 * side because script capitals and swashes reach past their advance width.
 */
export function glyphBounds(places: GlyphPlace[], advances: number[], ascent: number, descent: number, pad: number, dy = 0): Box | null {
  if (!places.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  places.forEach((p, i) => {
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    for (const [u, v] of [[0, -ascent], [advances[i], -ascent], [0, descent], [advances[i], descent]]) {
      const x = p.x + u * c - v * s;
      const y = p.y + dy + u * s + v * c;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  });
  return { x: x0 - pad, y: y0 - pad, width: x1 - x0 + 2 * pad, height: y1 - y0 + 2 * pad };
}

export function unionBoxes(boxes: (Box | null)[]): Box | null {
  const b = boxes.filter((x): x is Box => !!x);
  if (!b.length) return null;
  const x0 = Math.min(...b.map((r) => r.x));
  const y0 = Math.min(...b.map((r) => r.y));
  const x1 = Math.max(...b.map((r) => r.x + r.width));
  const y1 = Math.max(...b.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Lines to draw: trimmed, empty lines dropped, at most 4. */
export const letteringLines = (text: string) =>
  text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4);

/** Tight crop round the non-transparent pixels of an RGBA buffer. */
export function alphaBounds(px: Uint8Array, width: number, height: number): Box | null {
  const drawn = (x: number, y: number) => px[(y * width + x) * 4 + 3] > 8;
  const rowDrawn = (y: number) => {
    for (let x = 0; x < width; x++) if (drawn(x, y)) return true;
    return false;
  };
  // Working inwards from each edge only reads the empty border, not the whole (large) picture.
  let y0 = 0, y1 = height - 1;
  while (y0 < height && !rowDrawn(y0)) y0++;
  if (y0 === height) return null;
  while (!rowDrawn(y1)) y1--;
  const colDrawn = (x: number) => {
    for (let y = y0; y <= y1; y++) if (drawn(x, y)) return true;
    return false;
  };
  let x0 = 0, x1 = width - 1;
  while (!colDrawn(x0)) x0++;
  while (!colDrawn(x1)) x1--;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}
