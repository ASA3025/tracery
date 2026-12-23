/**
 * Drawing lettering with Skia: on-screen previews and the PNG saved as a stencil.
 * Output matches every other stencil: black lines on a transparent background.
 */
import { AlphaType, ColorType, ImageFormat, loadData, PaintStyle, PathVerb, Skia, StrokeJoin, type SkCanvas, type SkPath, type SkTypeface } from '@shopify/react-native-skia';

import { alphaBounds, arcWarp, glyphBounds, letteringLines, placeLine, unionBoxes, type Box, type LetteringFontId, type LetteringSpec } from './lettering';

/** Font files, bundled with the app. Licences are in assets/fonts/lettering/licenses. */
export const LETTERING_FONT_FILES: Record<LetteringFontId, number> = {
  'fine-script': require('../../assets/fonts/lettering/GreatVibes-Regular.ttf'),
  'fine-line': require('../../assets/fonts/lettering/Sacramento-Regular.ttf'),
  signature: require('../../assets/fonts/lettering/MrsSaintDelafield-Regular.ttf'),
  'bold-script': require('../../assets/fonts/lettering/Yellowtail-Regular.ttf'),
  brush: require('../../assets/fonts/lettering/KaushanScript-Regular.ttf'),
  'old-english': require('../../assets/fonts/lettering/UnifrakturMaguntia-Book.ttf'),
  chicano: require('../../assets/fonts/lettering/PirataOne-Regular.ttf'),
  'heavy-gothic': require('../../assets/fonts/lettering/UnifrakturCook-Bold.ttf'),
  traditional: require('../../assets/fonts/lettering/Rye-Regular.ttf'),
  typewriter: require('../../assets/fonts/lettering/SpecialElite-Regular.ttf'),
  handwritten: require('../../assets/fonts/lettering/HomemadeApple-Regular.ttf'),
  'classic-serif': require('../../assets/fonts/lettering/CormorantGaramond-Italic.ttf'),
};

const cache = new Map<LetteringFontId, Promise<SkTypeface | null>>();

/** Loads (once) the typeface for a lettering font. */
export function loadLetteringFont(id: LetteringFontId): Promise<SkTypeface | null> {
  let p = cache.get(id);
  if (!p) {
    p = loadData(LETTERING_FONT_FILES[id], (d) => Skia.Typeface.MakeFreeTypeFaceFromData(d));
    cache.set(id, p);
  }
  return p;
}

/** Size lettering is laid out at; previews and exports scale from this. */
const BASE = 200;
const LINE_GAP = 1.25;
/** Outline stroke, as a fraction of the font size. */
const OUTLINE = 0.018;

export type BuiltLettering = {
  bounds: Box;
  /** True when some characters aren't in this font (they're left out). */
  missing: boolean;
  draw: (canvas: SkCanvas, color: string) => void;
};

export function buildLettering(tf: SkTypeface, spec: Omit<LetteringSpec, 'font'>): BuiltLettering | null {
  const font = Skia.Font(tf, BASE);
  const m = font.getMetrics();
  const ascent = -m.ascent;
  const descent = m.descent;
  const lineH = (ascent + descent) * LINE_GAP;
  let missing = false;
  const rows = letteringLines(spec.text).map((text) => {
    let ids = font.getGlyphIDs(text);
    const chars = Array.from(text);
    let kept = chars;
    if (ids.some((g) => g === 0)) {
      missing = true;
      kept = chars.filter((_, k) => ids[k] !== 0);
      ids = ids.filter((g) => g !== 0);
    }
    const advances = font.getGlyphWidths(ids);
    const total = advances.reduce((sum, a) => sum + a, 0) + spec.spacing * BASE * Math.max(0, advances.length - 1);
    return { ids, kept, advances, total };
  });
  // Every line bends round the same centre (the longest line sets the arch), so a short
  // second line sits inside the first like a banner instead of curling up on its own.
  const warp = arcWarp(Math.max(0, ...rows.map((r) => r.total)), spec.arc, ascent);
  const lines = rows.map(({ ids, kept, advances }, i) => {
    const places = placeLine(advances, spec.spacing * BASE, 0);
    const dy = i * lineH;
    if (!warp || !ids.length) return { ids, places, dy, path: null, box: glyphBounds(places, advances, ascent, descent, BASE * 0.3, dy) };
    // Arched: the whole line's outlines are bent onto the arc, so script letters stay joined.
    const glyphs = kept.map((ch, k) => Skia.Path.MakeFromText(ch, places[k].x, 0, font)).filter((g): g is SkPath => !!g);
    const path = bendPaths(glyphs, warp, dy);
    const r = path.computeTightBounds();
    const pad = BASE * 0.1;
    return { ids, places, dy, path, box: { x: r.x - pad, y: r.y - pad, width: r.width + 2 * pad, height: r.height + 2 * pad } };
  });
  const bounds = unionBoxes(lines.map((l) => l.box));
  if (!bounds) return null;
  return {
    bounds,
    missing,
    draw: (canvas, color) => {
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      paint.setColor(Skia.Color(color));
      if (spec.outline) {
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeWidth(BASE * OUTLINE);
        paint.setStrokeJoin(StrokeJoin.Round);
      }
      for (const l of lines) {
        if (!l.ids.length) continue;
        if (l.path) {
          canvas.drawPath(l.path, paint);
          continue;
        }
        const xf = l.places.map((p) => Skia.RSXform(Math.cos(p.rot), Math.sin(p.rot), p.x, p.y + l.dy));
        canvas.drawTextBlob(Skia.TextBlob.MakeFromRSXformGlyphs(l.ids, xf, font), 0, 0, paint);
      }
    },
  };
}

/**
 * The paths, joined, with every point moved by `warp` (then down by `dy`). Long segments are
 * split first so straight strokes curve with the arc instead of cutting across it.
 */
function bendPaths(paths: SkPath[], warp: (x: number, y: number) => { x: number; y: number }, dy: number): SkPath {
  const STEP = BASE * 0.08;
  const b = Skia.PathBuilder.Make();
  const at = (x: number, y: number) => {
    const p = warp(x, y);
    return { x: p.x, y: p.y + dy };
  };
  let cx = 0, cy = 0, sx = 0, sy = 0;
  const lineTo = (x: number, y: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x - cx, y - cy) / STEP));
    for (let k = 1; k <= n; k++) {
      const p = at(cx + ((x - cx) * k) / n, cy + ((y - cy) * k) / n);
      b.lineTo(p.x, p.y);
    }
    cx = x; cy = y;
  };
  // Curves are flattened into short pieces so every point lands on the arc exactly.
  const curve = (pts: number[], degree: 2 | 3) => {
    const x0 = cx, y0 = cy;
    const len = Math.hypot(pts[pts.length - 2] - x0, pts[pts.length - 1] - y0) + Math.hypot(pts[0] - x0, pts[1] - y0);
    const n = Math.max(2, Math.ceil(len / STEP));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      let x: number, y: number;
      if (degree === 2) {
        x = u * u * x0 + 2 * u * t * pts[0] + t * t * pts[2];
        y = u * u * y0 + 2 * u * t * pts[1] + t * t * pts[3];
      } else {
        x = u * u * u * x0 + 3 * u * u * t * pts[0] + 3 * u * t * t * pts[2] + t * t * t * pts[4];
        y = u * u * u * y0 + 3 * u * u * t * pts[1] + 3 * u * t * t * pts[3] + t * t * t * pts[5];
      }
      const p = at(x, y);
      b.lineTo(p.x, p.y);
    }
    cx = pts[pts.length - 2]; cy = pts[pts.length - 1];
  };
  for (const cmd of paths.flatMap((p) => p.toCmds())) {
    const [verb, ...a] = cmd;
    if (verb === PathVerb.Move) {
      cx = sx = a[0]; cy = sy = a[1];
      const p = at(cx, cy);
      b.moveTo(p.x, p.y);
    } else if (verb === PathVerb.Line) lineTo(a[0], a[1]);
    else if (verb === PathVerb.Quad) curve(a, 2);
    else if (verb === PathVerb.Cubic) curve(a, 3);
    else if (verb === PathVerb.Conic) curve([a[0], a[1], a[2], a[3]], 2);
    else if (verb === PathVerb.Close) {
      lineTo(sx, sy);
      b.close();
    }
  }
  if (paths.length) b.setFillType(paths[0].getFillType());
  return b.build();
}

/** Records the lettering scaled to fit a w×h box, for on-screen previews. */
export function letteringPicture(built: BuiltLettering, w: number, h: number, color: string) {
  const rec = Skia.PictureRecorder();
  const canvas = rec.beginRecording(Skia.XYWHRect(0, 0, w, h));
  const b = built.bounds;
  const k = Math.min(w / b.width, h / b.height);
  canvas.translate((w - b.width * k) / 2, (h - b.height * k) / 2);
  canvas.scale(k, k);
  canvas.translate(-b.x, -b.y);
  built.draw(canvas, color);
  return rec.finishRecordingAsPicture();
}

/** Font size in the saved PNG, in pixels (about 3.4 cm tall capitals at 300 dpi). */
const EXPORT_PX = 400;
const MAX_PX = 6000;

/** Renders the lettering to a tightly cropped black-on-transparent PNG (base64). */
export async function renderLetteringPng(spec: LetteringSpec): Promise<{ png: string; width: number; height: number }> {
  const tf = await loadLetteringFont(spec.font);
  if (!tf) throw new Error('Could not load that font');
  const built = buildLettering(tf, spec);
  if (!built) throw new Error("This font can't draw any of those characters. Try another font.");
  const b = built.bounds;
  const k = Math.min(EXPORT_PX / BASE, MAX_PX / Math.max(b.width, b.height));
  const w = Math.ceil(b.width * k);
  const h = Math.ceil(b.height * k);
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('This lettering is too big for this phone. Try fewer words.');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  canvas.scale(k, k);
  canvas.translate(-b.x, -b.y);
  built.draw(canvas, '#000000');
  surface.flush();
  const snap = surface.makeImageSnapshot();
  const full = snap.makeNonTextureImage() ?? snap;
  const px = full.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  const tight = px instanceof Uint8Array ? alphaBounds(px, w, h) : null;
  if (!tight) return { png: full.encodeToBase64(ImageFormat.PNG, 100), width: w, height: h };
  // Keep a small clear margin so lines never touch the edge.
  const m = Math.round(EXPORT_PX * 0.08);
  const cw = tight.width + 2 * m;
  const ch = tight.height + 2 * m;
  const out = Skia.Surface.MakeOffscreen(cw, ch) ?? Skia.Surface.Make(cw, ch);
  if (!out) return { png: full.encodeToBase64(ImageFormat.PNG, 100), width: w, height: h };
  const oc = out.getCanvas();
  oc.clear(Skia.Color('transparent'));
  oc.drawImage(full, m - tight.x, m - tight.y);
  out.flush();
  return { png: out.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100), width: cw, height: ch };
}
