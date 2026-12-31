import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

// Must run before any src module reads config.
process.env.DB_PATH = ':memory:';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'tracery-test-'));
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_CANDIDATES = '1';
process.env.DEV_PURCHASES = 'true';
process.env.REVENUECAT_WEBHOOK_AUTH = 'Bearer hook-secret';
process.env.REVENUECAT_PUBLIC_KEY = ''; // no real lookups
process.env.RATE_LIMIT_PER_MINUTE = '100';

/** A photo-like test image: grey gradient with a dark ring and a bar. */
export async function samplePhoto(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <defs><linearGradient id="g"><stop offset="0" stop-color="#d8d2c8"/><stop offset="1" stop-color="#b9b2a6"/></linearGradient></defs>
    <rect width="800" height="600" fill="url(#g)"/>
    <circle cx="400" cy="300" r="180" fill="none" stroke="#3a2f28" stroke-width="14"/>
    <rect x="250" y="280" width="300" height="40" fill="#5a4a3a"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

/** What a good AI answer looks like: thin black lines on white. */
export async function sampleDrawing(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768">
    <rect width="1024" height="768" fill="#fff"/>
    <circle cx="512" cy="384" r="250" fill="none" stroke="#000" stroke-width="3"/>
    <path d="M300 384 L724 384" stroke="#000" stroke-width="3"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export const blankDrawing = () => sharp({ create: { width: 512, height: 512, channels: 3, background: '#fff' } }).png().toBuffer();

/** A dotted guide line: 40 small dots in a row, like a pro stencil's shading guide. */
export async function dottedDrawing(): Promise<Buffer> {
  const dots = Array.from({ length: 40 }, (_, i) => `<circle cx="${100 + i * 20}" cy="384" r="3" fill="#000"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768">
    <rect width="1024" height="768" fill="#fff"/>
    <rect x="80" y="100" width="860" height="568" fill="none" stroke="#000" stroke-width="3"/>${dots}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** An AI answer that left a big solid black area (a helmet visor) and a small solid pupil. */
export async function solidDrawing(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768">
    <rect width="1024" height="768" fill="#fff"/>
    <rect x="40" y="40" width="944" height="688" fill="none" stroke="#000" stroke-width="3"/>
    <circle cx="512" cy="384" r="200" fill="#000"/>
    <circle cx="120" cy="120" r="8" fill="#000"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** An AI answer that shaded with soft grey instead of lines. */
export async function greyDrawing(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768">
    <defs><radialGradient id="r"><stop offset="0" stop-color="#bbb"/><stop offset="1" stop-color="#777"/></radialGradient></defs>
    <rect width="1024" height="768" fill="#fff"/>
    <circle cx="512" cy="384" r="250" fill="url(#r)" stroke="#000" stroke-width="3"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
