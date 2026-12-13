import sharp from 'sharp';

/** Tiles "TRACERY PREVIEW" across a line-art PNG (keeps the transparent background). */
export async function watermark(png: Buffer): Promise<Buffer> {
  const meta = await sharp(png).metadata();
  const w = meta.width ?? 1000;
  const h = meta.height ?? 1000;
  const size = Math.max(18, Math.round(w / 16));
  const rows: string[] = [];
  const step = size * 4;
  for (let y = -h; y < h * 2; y += step) {
    rows.push(
      `<text x="${-w}" y="${y}" font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="rgba(0,0,0,0.22)">${'TRACERY PREVIEW   '.repeat(Math.ceil((w * 3) / (size * 10)))}</text>`,
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="rotate(-28 ${w / 2} ${h / 2})">${rows.join('')}</g></svg>`;
  return sharp(png).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png({ compressionLevel: 9 }).toBuffer();
}
