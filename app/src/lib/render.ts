/**
 * Drawing stencils off screen with Skia: ink colour, mirror, smooth
 * upscaling (4K), line thickening, and baking a body bend into the file.
 * Stencil files are black lines on transparent; everything here keeps that.
 */
import { AlphaType, BlendMode, ColorType, ImageFormat, Skia, TileMode, VertexMode, FilterMode, MipmapMode, type SkImage, type SkCanvas } from '@shopify/react-native-skia';

import { readBase64 } from './files';
import { alphaBounds } from './lettering';
import { partOfPicture, WHOLE, type Part } from './sheets';
import type { Ink } from './types';
import { bendMesh, limbRadius, type Bend, type Wrap } from './warp';

export const INKS: Record<Ink, { name: string; hex: string }> = {
  black: { name: 'Black', hex: '#000000' },
  purple: { name: 'Purple', hex: '#5B2BD6' },
  blue: { name: 'Blue', hex: '#1E40D8' },
  red: { name: 'Red', hex: '#D3242B' },
};

export async function loadImage(uri: string): Promise<SkImage> {
  const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(await readBase64(uri)));
  if (!img) throw new Error('Could not read the stencil');
  return img;
}

/**
 * The part of the picture the lines cover. Stencil files keep a clear border so lines never touch the
 * edge; the size an artist sets is the size of the design, so printing leaves that border out.
 */
export function drawnPart(img: SkImage): Part {
  const width = img.width();
  const height = img.height();
  const px = img.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  const b = px instanceof Uint8Array ? alphaBounds(px, width, height) : null;
  return b ? { x: b.x / width, y: b.y / height, w: b.width / width, h: b.height / height } : WHOLE;
}

export type DrawOptions = {
  ink: Ink;
  mirror?: boolean;
  /** Line thickness change in output pixels: positive thickens, negative thins. */
  thicken?: number;
  /** The drawn part of the picture (see drawnPart). Left out: the whole picture. */
  drawn?: Part;
  /** Part of that to draw (for one sheet of a split print). */
  crop?: Part;
};

/**
 * Upscaled line art is sampled smoothly, then its edges are tightened again
 * (alpha contrast) so lines stay crisp instead of soft at 4K.
 */
const crispen = () => Skia.ColorFilter.MakeMatrix([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2.6, -0.8]);

function inkPaint(o: DrawOptions, upscaling: boolean) {
  const paint = Skia.Paint();
  const tint = Skia.ColorFilter.MakeBlend(Skia.Color(INKS[o.ink].hex), BlendMode.SrcIn);
  paint.setColorFilter(upscaling ? Skia.ColorFilter.MakeCompose(tint, crispen()) : tint);
  const t = o.thicken ?? 0;
  if (Math.abs(t) >= 0.25) paint.setImageFilter(t > 0 ? Skia.ImageFilter.MakeDilate(t, t, null) : Skia.ImageFilter.MakeErode(-t, -t, null));
  return paint;
}

/** Draws the stencil into a w×h box on `canvas`. */
export function drawStencil(canvas: SkCanvas, img: SkImage, w: number, h: number, o: DrawOptions) {
  // When mirrored, the crop is taken from the mirrored image so split sheets stay in order.
  const c = partOfPicture(o.drawn ?? WHOLE, o.crop ?? WHOLE, o.mirror);
  const src = Skia.XYWHRect(c.x * img.width(), c.y * img.height(), c.w * img.width(), c.h * img.height());
  const upscaling = w > src.width * 1.05;
  canvas.save();
  canvas.saveLayer(inkPaint(o, upscaling));
  if (o.mirror) {
    canvas.translate(w, 0);
    canvas.scale(-1, 1);
  }
  canvas.drawImageRectCubic(img, src, Skia.XYWHRect(0, 0, w, h), 1 / 3, 1 / 3, null);
  canvas.restore();
  canvas.restore();
}

export type Background = 'white' | 'transparent';

export function renderStencil(img: SkImage, w: number, h: number, o: DrawOptions, background: Background): SkImage {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('This stencil is too big for this phone. Try a smaller size.');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color(background === 'white' ? 'white' : 'transparent'));
  drawStencil(canvas, img, w, h, o);
  surface.flush();
  const snap = surface.makeImageSnapshot();
  return snap.makeNonTextureImage() ?? snap;
}

export const encode = (img: SkImage, format: 'png' | 'jpg') =>
  format === 'png' ? img.encodeToBase64(ImageFormat.PNG, 100) : img.encodeToBase64(ImageFormat.JPEG, 95);

/** Draws the stencil bent by `bend` (and wrapped by `curve`) to fill a w×h box. Returns the box the art fills. */
export function drawBent(canvas: SkCanvas, img: SkImage, bend: Bend, x: number, y: number, w: number, h: number, paint = Skia.Paint(), wrap: Wrap | number = 0) {
  const m = bendMesh(bend, 28, wrap);
  const positions = m.pos.map((p) => ({ x: x + p.x * w, y: y + p.y * h }));
  const tex = m.uv.map((p) => ({ x: p.x * img.width(), y: p.y * img.height() }));
  const r = limbRadius(wrap);
  // Wrapped: leave out the parts round the back of the limb (they'd fold over the front).
  const indices = Number.isFinite(r) ? m.indices.filter((_, k, all) => {
    const t = k - (k % 3);
    return m.seen[all[t]] > 0 || m.seen[all[t + 1]] > 0 || m.seen[all[t + 2]] > 0;
  }) : m.indices;
  const verts = Skia.MakeVertices(VertexMode.Triangles, positions, tex, undefined, indices);
  paint.setShader(img.makeShaderOptions(TileMode.Decal, TileMode.Decal, FilterMode.Linear, MipmapMode.None));
  if (!Number.isFinite(r)) {
    canvas.drawVertices(verts, BlendMode.SrcOver, paint);
    return;
  }
  // Fade the lines as the skin turns away towards the sides of the limb: a mask
  // mesh in the same shape, see-through where the skin faces away.
  const fade = Skia.MakeVertices(
    VertexMode.Triangles,
    positions,
    undefined,
    m.seen.map((a) => Skia.Color(`rgba(0,0,0,${a.toFixed(3)})`)),
    indices,
  );
  const mask = Skia.Paint();
  mask.setBlendMode(BlendMode.DstIn);
  // The caller's paint (ink colour, opacity, blend) applies when the faded layer is put down.
  const lines = Skia.Paint();
  lines.setAntiAlias(true);
  lines.setShader(img.makeShaderOptions(TileMode.Decal, TileMode.Decal, FilterMode.Linear, MipmapMode.None));
  canvas.saveLayer(paint);
  canvas.drawVertices(verts, BlendMode.SrcOver, lines);
  // Keep the lines only as much as the skin faces us (and nothing outside the mesh).
  canvas.saveLayer(mask);
  canvas.drawVertices(fade, BlendMode.Dst, Skia.Paint());
  canvas.restore();
  canvas.restore();
}

/** Bakes a bend into a new black-on-transparent PNG (base64), sized to the bent outline. */
export function bakeBend(img: SkImage, bend: Bend): { png: string; width: number; height: number } {
  const { bounds } = bendMesh(bend, 28);
  const w = Math.round(bounds.w * img.width());
  const h = Math.round(bounds.h * img.height());
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  drawBent(canvas, img, bend, -bounds.x * img.width(), -bounds.y * img.height(), img.width(), img.height());
  surface.flush();
  return { png: surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100), width: w, height: h };
}
