/**
 * Quick quality check without the app:
 *   npm run sample -- photo.jpg [more.jpg]            → tracer output next to each photo
 *   npm run sample -- --ai-output drawing.png         → clean-up of an AI drawing (Outline)
 *   npm run sample -- --ai-shaded drawing.png         → clean-up of an AI drawing (Shaded)
 * Writes PNGs (black on white) to ./samples-out/.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import sharp from 'sharp';

import { normalisePhoto } from '../src/engine/index.js';
import { cleanAiDrawing } from '../src/engine/postprocess.js';
import { maskToPng } from '../src/engine/raster.js';
import { trace } from '../src/engine/tracer.js';

const args = process.argv.slice(2);
const aiMode = args[0] === '--ai-output' || args[0] === '--ai-shaded';
const aiStyle = args[0] === '--ai-shaded' ? 'shaded' : 'outline';
const files = aiMode ? args.slice(1) : args;
mkdirSync('samples-out', { recursive: true });

const onWhite = (png: Buffer) => sharp(png).flatten({ background: '#ffffff' }).png().toBuffer();

for (const f of files) {
  const input = readFileSync(f);
  const name = basename(f).replace(/\.[^.]+$/, '');
  if (aiMode) {
    for (const weight of ['Fine', 'Medium', 'Bold'] as const) {
      const t = performance.now();
      const mask = await cleanAiDrawing(input, weight, aiStyle);
      await sharp(await onWhite(await maskToPng(mask))).toFile(`samples-out/${name}-ai-${aiStyle}-${weight}.png`);
      console.log(name, weight, `${Math.round(performance.now() - t)} ms`, `${mask.width}x${mask.height}`);
    }
  } else {
    const photo = await normalisePhoto(input);
    for (const style of ['outline', 'shaded'] as const) {
      const t = performance.now();
      const mask = await trace(photo, { style, weight: 'Medium', portrait: /face|pet|dog|cat|portrait/i.test(name) });
      await sharp(await onWhite(await maskToPng(mask))).toFile(`samples-out/${name}-tracer-${style}.png`);
      console.log(name, style, `${Math.round(performance.now() - t)} ms`, `${mask.width}x${mask.height}`);
    }
  }
}
