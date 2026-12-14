/**
 * Picks the engine for each stencil. AI first when the artist has AI stencils
 * left; the classic tracer when the AI refuses, fails or returns something
 * unusable, or when no AI stencils are left. Every photo gets a stencil.
 */
import sharp from 'sharp';

import { AiFailed, AiRefused, aiConfigured, drawStencil } from './gemini.js';
import { cleanAiDrawing, greyShare, UnusableDrawing } from './postprocess.js';
import { maskToPng } from './raster.js';
import { trace } from './tracer.js';
import type { StencilOptions } from './types.js';

/** Grey-tone share above which an AI drawing is redrawn once (clean drawings score under 0.005). */
const GREY_RETRY = 0.02;

export type EngineResult = { png: Buffer; width: number; height: number; engine: 'ai' | 'tracer'; fallbackReason?: string };

/** Normalises any upload (HEIC/PNG/rotated JPEG) to an upright sRGB JPEG for the model. */
export const normalisePhoto = (input: Buffer) =>
  sharp(input).rotate().flatten({ background: '#ffffff' }).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();

export async function makeStencilImage(photo: Buffer, opts: StencilOptions, useAi: boolean, draw = drawStencil): Promise<EngineResult> {
  let fallbackReason: string | undefined;
  if (useAi && aiConfigured()) {
    try {
      let drawing = await draw(photo, opts);
      // Now and then the model shades dark subjects with grey instead of lines. One retry fixes it most of the time.
      if ((await greyShare(drawing)) > GREY_RETRY) {
        const second = await draw(photo, opts).catch(() => null);
        if (second && (await greyShare(second)) < (await greyShare(drawing))) drawing = second;
      }
      const mask = await cleanAiDrawing(drawing, opts.weight, opts.style);
      return { png: await maskToPng(mask), width: mask.width, height: mask.height, engine: 'ai' };
    } catch (e) {
      if (!(e instanceof AiRefused || e instanceof AiFailed || e instanceof UnusableDrawing || (e as Error).name === 'TimeoutError')) throw e;
      fallbackReason = `${(e as Error).constructor.name}: ${(e as Error).message}`;
    }
  } else if (useAi) {
    fallbackReason = 'GEMINI_API_KEY not set';
  }
  const mask = await trace(photo, opts);
  return { png: await maskToPng(mask), width: mask.width, height: mask.height, engine: 'tracer', fallbackReason };
}
