/** Small greyscale raster helpers. Ink masks are Uint8Array with 1 = line, 0 = paper. */
import sharp, { type Sharp } from 'sharp';

export type Gray = { data: Uint8Array; width: number; height: number };
export type Mask = Gray;

export async function toGray(input: Buffer | Sharp, maxSide: number, enlarge = true): Promise<Gray> {
  const img = (Buffer.isBuffer(input) ? sharp(input) : input)
    .rotate() // respect EXIF orientation
    .flatten({ background: '#ffffff' })
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: !enlarge })
    .grayscale();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, info.width * info.height), width: info.width, height: info.height };
}

export async function blur(g: Gray, sigma: number): Promise<Gray> {
  const { data, info } = await sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } })
    .blur(sigma)
    .extractChannel(0) // raw 1-channel input comes back as 3 channels otherwise
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, info.width * info.height), width: g.width, height: g.height };
}

export async function clahe(g: Gray): Promise<Gray> {
  const { data } = await sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } })
    .median(3)
    .clahe({ width: 64, height: 64, maxSlope: 3 })
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, g.width * g.height), width: g.width, height: g.height };
}

export const inkRatio = (m: Mask) => {
  let n = 0;
  for (let i = 0; i < m.data.length; i++) n += m.data[i];
  return n / m.data.length;
};

/** Removes connected ink blobs smaller than minArea pixels (8-connectivity). */
export function removeSpecks(m: Mask, minArea: number): Mask {
  const { width: w, height: h, data } = m;
  const out = new Uint8Array(data);
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const comp: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!data[start] || seen[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    comp.length = 0;
    while (sp) {
      const p = stack[--sp];
      comp.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (data[q] && !seen[q]) {
            seen[q] = 1;
            stack[sp++] = q;
          }
        }
      }
    }
    if (comp.length < minArea) for (const p of comp) out[p] = 0;
  }
  return { data: out, width: w, height: h };
}

/** Grows lines by `r` pixels (disc-ish structuring element) – used to thicken thin AI lines. */
export function dilate(m: Mask, r: number): Mask {
  if (r <= 0) return m;
  const { width: w, height: h, data } = m;
  // Separable square dilation run twice with radius r/2 approximates a disc well enough for lines.
  const pass = (src: Uint8Array, rad: number) => {
    const tmp = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let run = -1;
      for (let x = 0; x < w; x++) if (src[y * w + x]) run = x; else if (run >= 0 && x - run <= rad) tmp[y * w + x] = 1;
      run = -1;
      for (let x = w - 1; x >= 0; x--) if (src[y * w + x]) { tmp[y * w + x] = 1; run = x; } else if (run >= 0 && run - x <= rad) tmp[y * w + x] = 1;
    }
    const out = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) {
      let run = -1;
      for (let y = 0; y < h; y++) if (tmp[y * w + x]) run = y; else if (run >= 0 && y - run <= rad) out[y * w + x] = 1;
      run = -1;
      for (let y = h - 1; y >= 0; y--) if (tmp[y * w + x]) { out[y * w + x] = 1; run = y; } else if (run >= 0 && run - y <= rad) out[y * w + x] = 1;
    }
    return out;
  };
  return { data: pass(data, r), width: w, height: h };
}

/** Black lines on a transparent background, so the app can tint them for screen and print black. */
export async function maskToPng(m: Mask): Promise<Buffer> {
  const rgba = Buffer.alloc(m.width * m.height * 4);
  for (let i = 0; i < m.data.length; i++) rgba[i * 4 + 3] = m.data[i] ? 255 : 0;
  return sharp(rgba, { raw: { width: m.width, height: m.height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
}

/** Lines → bounding box crop with a margin, so the stencil prints at the size of the design itself. */
export function cropToInk(m: Mask, marginFrac = 0.03): Mask {
  const { width: w, height: h, data } = m;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return m;
  const pad = Math.round(Math.max(w, h) * marginFrac);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) out.set(data.subarray((y + y0) * w + x0, (y + y0) * w + x0 + cw), y * cw);
  return { data: out, width: cw, height: ch };
}

/** Smoothly resizes a mask so its long side is `side` px (anti-aliased resample, then re-threshold). */
export async function resizeMask(m: Mask, side: number): Promise<Mask> {
  const gray = Buffer.alloc(m.data.length);
  for (let i = 0; i < m.data.length; i++) gray[i] = m.data[i] ? 0 : 255;
  const { data, info } = await sharp(gray, { raw: { width: m.width, height: m.height, channels: 1 } })
    .resize({ width: side, height: side, fit: 'inside', kernel: 'lanczos3' })
    .blur(0.6)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = new Uint8Array(info.width * info.height);
  for (let i = 0; i < out.length; i++) out[i] = data[i] < 128 ? 1 : 0;
  return { data: out, width: info.width, height: info.height };
}
