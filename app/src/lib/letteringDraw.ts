/**
 * Drawing lettering with Skia: on-screen previews and the PNG saved as a stencil.
 * Output matches every other stencil: black lines on a transparent background.
 */
import { AlphaType, ColorType, ImageFormat, loadData, PaintStyle, Skia, StrokeJoin, type SkCanvas, type SkTypeface } from '@shopify/react-native-skia';

import { alphaBounds, glyphBounds, letteringLines, placeLine, unionBoxes, type Box, type LetteringFontId, type LetteringSpec } from './lettering';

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
  const lines = letteringLines(spec.text).map((text, i) => {
    let ids = font.getGlyphIDs(text);
    if (ids.some((g) => g === 0)) {
      missing = true;
      ids = ids.filter((g) => g !== 0);
    }
    const advances = font.getGlyphWidths(ids);
    const places = placeLine(advances, spec.spacing * BASE, spec.arc);
    const dy = i * lineH;
    return { ids, places, dy, box: glyphBounds(places, advances, ascent, descent, BASE * 0.3, dy) };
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
        const xf = l.places.map((p) => Skia.RSXform(Math.cos(p.rot), Math.sin(p.rot), p.x, p.y + l.dy));
        canvas.drawTextBlob(Skia.TextBlob.MakeFromRSXformGlyphs(l.ids, xf, font), 0, 0, paint);
      }
    },
  };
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
  if (!built) throw new Error('Type some lettering first');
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
