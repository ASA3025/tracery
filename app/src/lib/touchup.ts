/**
 * Touch-up edits baked into the line art, in the order they were made:
 * erase, draw a line, or the Bold brush, which thickens only the lines
 * under the painted area (paint again to go bolder still).
 */
import { BlendMode, ClipOp, Skia, StrokeCap, StrokeJoin, type SkCanvas, type SkImage, type SkPath } from '@shopify/react-native-skia';

export type Tool = 'erase' | 'pen' | 'bold';
export type Stroke = { tool: Tool; width: number; points: { x: number; y: number }[] };

/**
 * How far one pass of the Bold brush grows lines on each side, in whole image
 * pixels (about 0.1 mm at 15 cm wide). Small on purpose: dense hatching merges
 * into solid black quickly, so bolder comes from painting again.
 */
export const boldPx = (imageWidth: number) => Math.max(1, Math.round(imageWidth / 1400));

export const toPath = (pts: Stroke['points']): SkPath => {
  const p = Skia.PathBuilder.Make();
  if (!pts.length) return p.build();
  p.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) p.lineTo(pts[0].x + 0.1, pts[0].y);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i].x, pts[i].y);
  return p.build();
};

const strokePaint = (st: Stroke) => {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(1);
  paint.setStrokeWidth(st.width);
  paint.setStrokeCap(1);
  paint.setStrokeJoin(1);
  paint.setColor(Skia.Color('black'));
  return paint;
};

/** The area a brush stroke covers, as a filled outline (for clipping). */
export const brushArea = (st: Stroke): SkPath =>
  Skia.Path.Stroke(toPath(st.points), { width: st.width, cap: StrokeCap.Round, join: StrokeJoin.Round }) ?? Skia.Path.Make();

/** Draws `source` thickened by `grow` px, but only inside the brush stroke. */
export function drawBoldPass(canvas: SkCanvas, source: SkImage, st: Stroke, grow: number) {
  canvas.save();
  canvas.clipPath(brushArea(st), ClipOp.Intersect, true);
  const thick = Skia.Paint();
  thick.setImageFilter(Skia.ImageFilter.MakeDilate(grow, grow, null));
  canvas.drawImage(source, 0, 0, thick);
  canvas.restore();
}

/**
 * The line art with every edit applied: whole-image weight change first
 * (`grow` px, negative thins), then each stroke in order. Black on transparent.
 */
export function applyEdits(image: SkImage, strokes: Stroke[], grow: number): SkImage {
  const w = image.width();
  const h = image.height();
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  const base = Skia.Paint();
  if (grow) base.setImageFilter(grow > 0 ? Skia.ImageFilter.MakeDilate(grow, grow, null) : Skia.ImageFilter.MakeErode(-grow, -grow, null));
  canvas.drawImage(image, 0, 0, base);
  const bold = boldPx(w);
  for (const st of strokes) {
    if (st.tool === 'bold') {
      // The brush thickens what is there now, including lines drawn earlier.
      surface.flush();
      const now = surface.makeImageSnapshot();
      drawBoldPass(canvas, now.makeNonTextureImage() ?? now, st, bold);
      continue;
    }
    const paint = strokePaint(st);
    if (st.tool === 'erase') paint.setBlendMode(BlendMode.Clear);
    canvas.drawPath(toPath(st.points), paint);
  }
  surface.flush();
  const out = surface.makeImageSnapshot();
  return out.makeNonTextureImage() ?? out;
}
