/**
 * On-device line tracer (XDoG: eXtended Difference of Gaussians) built from
 * Skia image filters, so it runs on the GPU on both iOS and Android.
 *
 * This is the last-resort fallback: it is used when the phone is offline or
 * the backend can't be reached, so an artist always gets a stencil.
 * Quality is lower than the AI engine on faces and fur; it is never advertised.
 */
import { BlendMode, ImageFormat, matchFont, Skia, TileMode, type SkImage } from '@shopify/react-native-skia';
import { Platform } from 'react-native';

import type { LineWeight, StencilStyle } from '../types';

const MAX_SIDE = 1600;

export type TraceOptions = { style: StencilStyle; weight: LineWeight; portrait: boolean };

const LUMA = [
  0.299, 0.587, 0.114, 0, 0,
  0.299, 0.587, 0.114, 0, 0,
  0.299, 0.587, 0.114, 0, 0,
  0, 0, 0, 1, 0,
];

/** Black ink where the input's red channel is below `t`, transparent elsewhere. */
const inkBelow = (t: number, hardness = 60) => [
  0, 0, 0, 0, 0,
  0, 0, 0, 0, 0,
  0, 0, 0, 0, 0,
  -hardness, 0, 0, 0, hardness * t,
];

/** Contrast stretch around mid grey so flat photos still produce edges. */
const contrast = (c: number) => {
  const o = 0.5 * (1 - c);
  return [c, 0, 0, 0, o, 0, c, 0, 0, o, 0, 0, c, 0, o, 0, 0, 0, 1, 0];
};

export async function loadImage(uri: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(uri);
  const img = Skia.Image.MakeImageFromEncoded(data);
  if (!img) throw new Error('Could not read that photo');
  return img;
}

export function traceImage(src: SkImage, opts: TraceOptions): { png: string; width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(src.width(), src.height()));
  const w = Math.round(src.width() * scale);
  const h = Math.round(src.height() * scale);
  const F = Skia.ImageFilter;
  const CF = Skia.ColorFilter;

  // Portrait mode keeps finer detail (eyes, fur) with a smaller sigma.
  const sigma = (opts.portrait ? 0.9 : 1.2) * Math.max(1, w / 1024);
  const p = 20;

  const gray = F.MakeColorFilter(CF.MakeCompose(CF.MakeMatrix(contrast(1.25)), CF.MakeMatrix(LUMA)), null);
  const a = F.MakeBlur(sigma, sigma, TileMode.Clamp, gray);
  const b = F.MakeBlur(sigma * 1.6, sigma * 1.6, TileMode.Clamp, gray);
  // s = (1 + p) * a - p * b, clamped to [0, 1]
  const dog = F.MakeArithmetic(0, 1 + p, -p, 0, true, b, a);
  let lines = F.MakeColorFilter(CF.MakeMatrix(inkBelow(0.04)), dog);

  const radius = opts.weight === 'Bold' ? 2 : opts.weight === 'Medium' ? 1 : 0;
  if (radius > 0) lines = F.MakeDilate(radius, radius, lines);

  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create drawing surface');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));

  const paint = Skia.Paint();
  paint.setImageFilter(lines);
  const rect = Skia.XYWHRect(0, 0, w, h);
  canvas.drawImageRect(src, Skia.XYWHRect(0, 0, src.width(), src.height()), rect, paint);

  if (opts.style === 'shaded') {
    // Hatching in the darkest areas: tone mask (dark = opaque) used to clip a line pattern.
    const tone = F.MakeColorFilter(
      CF.MakeMatrix(inkBelow(0.3, 8)),
      F.MakeBlur(3 * scale + 2, 3 * scale + 2, TileMode.Clamp, gray),
    );
    canvas.saveLayer();
    const tonePaint = Skia.Paint();
    tonePaint.setImageFilter(tone);
    canvas.drawImageRect(src, Skia.XYWHRect(0, 0, src.width(), src.height()), rect, tonePaint);
    const hatch = Skia.Paint();
    hatch.setColor(Skia.Color('black'));
    hatch.setStrokeWidth(1.2 + radius * 0.6);
    hatch.setBlendMode(BlendMode.SrcIn);
    const gap = 7;
    const path = Skia.PathBuilder.Make();
    for (let x = -h; x < w; x += gap) {
      path.moveTo(x, h);
      path.lineTo(x + h, 0);
    }
    hatch.setStyle(1); // stroke
    canvas.drawPath(path.build(), hatch);
    canvas.restore();
  }

  const out = surface.makeImageSnapshot();
  return { png: out.encodeToBase64(ImageFormat.PNG, 100), width: w, height: h };
}

/** Bakes a "TRACERY PREVIEW" watermark into line art (demo mode; the backend bakes its own). */
export function watermark(pngBase64: string): string {
  const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(pngBase64));
  if (!img) return pngBase64;
  const w = img.width();
  const h = img.height();
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) return pngBase64;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  canvas.drawImage(img, 0, 0);
  const size = Math.max(18, Math.round(w / 16));
  const font = matchFont({ fontFamily: Platform.select({ ios: 'Helvetica', default: 'sans-serif' }), fontSize: size, fontWeight: 'bold' });
  const paint = Skia.Paint();
  paint.setColor(Skia.Color('rgba(0,0,0,0.22)'));
  canvas.save();
  canvas.rotate(-28, w / 2, h / 2);
  const text = 'TRACERY PREVIEW';
  const tw = font.measureText(text).width;
  for (let y = -h; y < h * 2; y += size * 4) {
    for (let x = -w; x < w * 2; x += tw + size * 2) canvas.drawText(text, x, y, paint, font);
  }
  canvas.restore();
  return surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100);
}
