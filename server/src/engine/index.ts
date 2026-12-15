/**
 * Picks the engine for each stencil. AI first when the artist has AI stencils
 * left; the classic tracer when the AI refuses, fails or returns something
 * unusable, or when no AI stencils are left. Every photo gets a stencil.
 */
import sharp from 'sharp';

import { config } from '../config.js';
import { AiFailed, AiRefused, aiConfigured, drawStencil, judgeStencils } from './gemini.js';
import { cleanAiDrawing, greyShare, UnusableDrawing } from './postprocess.js';
import { maskToPng } from './raster.js';
import { trace } from './tracer.js';
import type { StencilOptions } from './types.js';

export type EngineResult = {
  png: Buffer;
  width: number;
  height: number;
  engine: 'ai' | 'tracer';
  fallbackReason?: string;
  /** AI drawings made for this stencil (for cost tracking). */
  drawings?: number;
};

/** Normalises any upload (HEIC/PNG/rotated JPEG) to an upright sRGB JPEG for the model. */
export const normalisePhoto = (input: Buffer) =>
  sharp(input).rotate().flatten({ background: '#ffffff' }).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();

/** Grey-tone share above which an AI drawing counts as shaded rather than drawn (clean drawings score under 0.005). */
const GREY_LIMIT = 0.02;

export type Judge = typeof judgeStencils;
type Candidate = { png: Buffer; grey: number };

/**
 * Makes `n` drawings in parallel and keeps the best: drawings shaded in grey
 * are dropped, then a vision model picks the most faithful, cleanest one. If
 * its pick still leaves something important out, changes a face, or every drawing is grey,
 * one more drawing is made and judged with the rest. Judging problems never
 * fail the stencil: the cleanest drawing is used instead.
 */
export async function bestDrawing(photo: Buffer, opts: StencilOptions, draw: typeof drawStencil, judge: Judge, n: number): Promise<{ png: Buffer; drawings: number }> {
  const make = async (k: number) => {
    const settled = await Promise.allSettled(Array.from({ length: k }, () => draw(photo, opts)));
    const ok: Candidate[] = [];
    for (const r of settled) if (r.status === 'fulfilled') ok.push({ png: r.value, grey: await greyShare(r.value) });
    if (!ok.length) throw (settled[0] as PromiseRejectedResult).reason;
    return ok;
  };
  const pick = async (all: Candidate[]): Promise<{ c: Candidate; missing: string[]; likeness: boolean }> => {
    const clean = all.filter((c) => c.grey <= GREY_LIMIT);
    const pool = clean.length ? clean : [...all].sort((a, b) => a.grey - b.grey).slice(0, 1);
    if (pool.length === 1) return { c: pool[0], missing: [], likeness: true };
    try {
      const v = await judge(photo, pool.map((c) => c.png));
      return { c: pool[v.best], missing: v.missing, likeness: v.likeness !== false };
    } catch {
      return { c: pool[0], missing: [], likeness: true };
    }
  };
  let all = await make(n);
  let { c, missing, likeness } = await pick(all);
  // One more drawing when the pick leaves something out, changes a face (gaze, angle, expression) or is shaded grey.
  if (missing.length || !likeness || c.grey > GREY_LIMIT) {
    const extra = await make(1).catch(() => [] as Candidate[]);
    if (extra.length) {
      all = [...all, ...extra];
      ({ c } = await pick(all));
    }
  }
  return { png: c.png, drawings: all.length };
}

export async function makeStencilImage(
  photo: Buffer,
  opts: StencilOptions,
  useAi: boolean,
  draw = drawStencil,
  judge: Judge = judgeStencils,
  candidates = config.gemini.candidates,
): Promise<EngineResult> {
  let fallbackReason: string | undefined;
  if (useAi && aiConfigured()) {
    try {
      const { png, drawings } = await bestDrawing(photo, opts, draw, judge, candidates);
      const mask = await cleanAiDrawing(png, opts.weight, opts.style, opts.portrait);
      return { png: await maskToPng(mask), width: mask.width, height: mask.height, engine: 'ai', drawings };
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
