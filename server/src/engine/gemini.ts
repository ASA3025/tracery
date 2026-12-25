/**
 * Google Gemini API (REST). The key never leaves the server.
 * Image model: Nano Banana 2 (gemini-3.1-flash-image). Text model: subject check.
 */
import sharp from 'sharp';

import { config } from '../config.js';
import type { Analysis, Category, StencilOptions } from './types.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class AiRefused extends Error {}
export class AiFailed extends Error {}

export const aiConfigured = () => config.gemini.apiKey !== '';

const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
function closestRatio(w: number, h: number) {
  const r = w / h;
  let best = '1:1';
  let diff = Infinity;
  for (const s of RATIOS) {
    const [a, b] = s.split(':').map(Number);
    const d = Math.abs(Math.log(r / (a / b)));
    if (d < diff) [best, diff] = [s, d];
  }
  return best;
}

/**
 * Prompts follow how working artists hand-draw stencils: thin solid lines for
 * contours and features, plus either dotted shading guides (Outline) or
 * pen-and-ink hatching (Shaded). Never solid black: it clogs on thermal paper
 * and postprocess.ts converts any that slips through.
 */
export function stencilPrompt(opts: StencilOptions): string {
  const lines = [
    'Turn this photo into a professional tattoo stencil, drawn the way tattoo artists hand-draw stencils for thermal transfer paper.',
    'Pure black ink on a pure white background. No colour, no grey, no gradients, no text, no signature, no border.',
    'Trace only the main subject and remove the background completely.',
    'Keep the exact proportions, pose, likeness and composition of the subject. Do not add, invent or stylise details.',
  ];
  if (opts.portrait) {
    lines.push(
      'This is a portrait. Keep the likeness exactly: eye shape, pupils and highlights, brows, nose, lips and face outline.',
      'The eyes must look in exactly the same direction as in the photo (check where the pupils sit), with the same head angle, tilt and expression. Keep every wrinkle, freckle cluster and fold in its place.',
      'For hair or fur, draw the main flow with directional strands instead of filling it in.',
      opts.detail === 'simple'
        ? 'Draw hair, beards and fur as a few long, flowing locks with a handful of strands each, not every strand.'
        : 'Hair, beards and fur need the finest work: many thin, delicate solid strands that follow the flow, grouped into locks, thinner than the face outline, with fine dashed lines between the locks marking the darker shading. Keep strands long and flowing, never scribbled.',
    );
  }
  if (opts.style === 'shaded' && opts.detail === 'simple') {
    lines.push(
      'Make a SIMPLE shaded stencil that is quick to line: thin, crisp, even-weight solid lines for the outer contour and only the main inner shapes. Leave out small texture, tiny markings and minor folds.',
      'Hatch only the two or three deepest shadow areas with light, well-spaced parallel strokes that follow the form. Everything else stays white paper.',
      'Never fill any area with solid black; draw dark areas as light hatching with white gaps. Only the pupils may be solid.',
    );
  } else if (opts.style === 'shaded') {
    lines.push(
      'Draw thin, crisp, even-weight SOLID lines for contours and main feature edges.',
      'Render the light and shade of the photo with fine engraving-style hatching: thin parallel strokes that curve with the form. The spacing of the strokes must follow how dark the photo is: lit areas stay white paper, mid-tones get light, well-spaced strokes, shadows get closer strokes, and the deepest shadows get close cross-hatching so they clearly read as dark.',
      opts.portrait
        ? 'On faces, hatch every shadow the photo shows: the eye sockets and under the brows, the shadow side of the nose and under it, the shadow side of the face and under the cheekbones, under the lower lip, under the jaw and the neck shadow. In hair, beards and fur, put the dark hatching between the locks and in the shadowed side. The tonal range of the photo must be readable from the hatching density alone.'
        : 'The tonal range of the photo must be readable from the hatching density alone.',
      'Keep the strokes thin with clear white gaps between them, so the stencil transfers cleanly and the artist can build up shading on skin.',
      'Never fill any area with solid black, even dark objects, black fur or black patterns: draw them as hatching with white gaps instead. Only the pupils may be solid. Leave highlights completely empty.',
      'Mark the edges of highlights and light zones with dotted lines made of small separate dots.',
      'If the subject is flat graphic art such as lettering, a logo or a geometric pattern, draw it as clean solid outlines only.',
    );
  } else if (opts.detail === 'simple') {
    lines.push(
      'No fills and no hatching.',
      'Make a SIMPLE stencil that is quick to line on skin, like a clean flash outline: thin, crisp, even-weight solid lines for the outer contour and only the main inner shapes that define the design.',
      'Use roughly a third as many lines as a detailed stencil. Leave out small texture, tiny markings, minor folds, background and decoration.',
      'Add only a few dotted lines, made of small separate round dots, inside the subject along the two or three biggest shadow shapes. Never put dotted lines outside the subject’s outline, and no dotted texture anywhere else.',
      'Keep plenty of white paper between lines. Draw only the main subject, nothing next to it.',
    );
  } else {
    lines.push(
      'No fills and no hatching.',
      'If the subject is flat graphic art such as lettering, a logo, a mandala or a geometric pattern, copy its lines exactly as solid lines, keep its solid dots as solid dots, and do not add any dotted lines.',
      'Otherwise use two kinds of line.',
      'SOLID lines: thin, crisp and even in weight, for the outer contour, every main feature edge, and important inner detail such as eyes, lips, hair or fur flow strands, markings and folds.',
      'DOTTED lines: a light shading guide only, like a clean outline stencil, never stippling. Use single rows of small, clearly separated round dots with generous gaps between them.',
      'Draw one dotted line along the border of each main shadow shape (and each dark marking or patch), so the artist knows where the shading goes. Do not fill shadow areas with dots: no parallel rows of dots, no dot texture, no clusters. The inside of every shadow stays white paper.',
      opts.portrait
        ? 'On faces, mark only the key shadow borders with a single dotted line each: eye sockets, the shadow side of the nose, under the cheekbones, under the lower lip and the jaw or neck shadow.'
        : 'Keep dotted lines few: only where a shadow shape is not already described by solid lines.',
      'Every dotted line stays inside the subject’s outline: none in the background. Dotted lines must never touch or crowd each other; nowhere should dots be dense enough to read as a dark patch.',
      'Dark or black parts of the subject (black wings, black fur, dark clothing, shadows) stay white paper with only their border marked: never fill them and never shade them grey.',
      'The result should look clearly lighter and cleaner than a hatched, shaded stencil: mostly solid linework on open white paper.',
      'Only draw lines for edges, markings and tones that are actually visible in the photo: do not add texture, patterns, scales, veins or decoration that is not there.',
    );
  }
  lines.push('The finished image must contain only pure black lines and dots on white: no grey tones, no soft shading and no gradients anywhere.');
  return lines.join(' ');
}

async function post(model: string, body: unknown, timeoutMs: number): Promise<any> {
  const res = await fetch(`${BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e: Error) => {
    if (e.name === 'TimeoutError') throw e;
    throw new AiFailed(`Could not reach Gemini: ${e.message}`); // retried, then reported plainly, like any AI failure
  });
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    const msg = json?.error?.message ?? `HTTP ${res.status}`;
    // Prompt/content policy rejections come back as 400 with a safety message.
    if (res.status === 400 && /safety|blocked|policy/i.test(msg)) throw new AiRefused(msg);
    throw new AiFailed(msg);
  }
  return json;
}

/** Returns the model's drawing as an image buffer. Throws AiRefused / AiFailed. */
export async function drawStencil(photoJpeg: Buffer, opts: StencilOptions): Promise<Buffer> {
  const meta = await sharp(photoJpeg).metadata();
  const json = await post(
    config.gemini.imageModel,
    {
      contents: [
        {
          role: 'user',
          parts: [{ text: stencilPrompt(opts) }, { inline_data: { mime_type: 'image/jpeg', data: photoJpeg.toString('base64') } }],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: closestRatio(meta.width ?? 1, meta.height ?? 1), imageSize: config.gemini.imageSize },
      },
    },
    config.gemini.timeoutMs,
  );
  if (json?.promptFeedback?.blockReason) throw new AiRefused(json.promptFeedback.blockReason);
  const cand = json?.candidates?.[0];
  const part = cand?.content?.parts?.find((p: any) => p.inlineData?.data || p.inline_data?.data);
  const data: string | undefined = part?.inlineData?.data ?? part?.inline_data?.data;
  if (!data) {
    const reason = cand?.finishReason ?? 'no image returned';
    if (/SAFETY|PROHIBITED|BLOCK|IMAGE_OTHER|RECITATION/i.test(reason)) throw new AiRefused(reason);
    throw new AiFailed(reason);
  }
  return Buffer.from(data, 'base64');
}

const CATEGORIES: Category[] = ['Flowers', 'Portraits', 'Lettering', 'Geometric', 'Other'];

/** Names the subject ("Rose", "Dog") and spots faces/pets, for Portrait mode auto-on. */
export async function analyzePhoto(photoJpeg: Buffer): Promise<Analysis> {
  const small = await sharp(photoJpeg).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
  const json = await post(
    config.gemini.textModel,
    {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                'This image will become a tattoo stencil. Name the main subject in one to three plain words (for example "Rose", "Dog", "Woman", "Script lettering", "Mandala"). ' +
                'Pick a category. Set portrait to true if a human or animal face is a main part of the image.',
            },
            { inline_data: { mime_type: 'image/jpeg', data: small.toString('base64') } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            subject: { type: 'STRING' },
            category: { type: 'STRING', enum: CATEGORIES },
            portrait: { type: 'BOOLEAN' },
          },
          required: ['subject', 'category', 'portrait'],
        },
      },
    },
    15_000,
  );
  const text: string = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  const parsed = JSON.parse(text) as Partial<Analysis>;
  const subject = typeof parsed.subject === 'string' ? parsed.subject.trim().slice(0, 30) : null;
  return {
    subject: subject ? subject.charAt(0).toUpperCase() + subject.slice(1) : null,
    category: CATEGORIES.includes(parsed.category as Category) ? (parsed.category as Category) : 'Other',
    portrait: parsed.portrait === true,
  };
}

export type Verdict = { best: number; missing: string[]; likeness?: boolean };

/**
 * Shows the photo and the candidate drawings to a vision model and asks which
 * is the best stencil, and what (if anything) the best one leaves out.
 */
export async function judgeStencils(photoJpeg: Buffer, drawings: Buffer[]): Promise<Verdict> {
  const small = (b: Buffer) => sharp(b).flatten({ background: '#ffffff' }).resize(768, 768, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
  const parts: any[] = [
    {
      text:
        `The first image is a photo. The next ${drawings.length} images are candidate tattoo stencils drawn from it, numbered 1 to ${drawings.length}. ` +
        'Pick the one a professional tattoo artist would rather print. Judge, in this order: ' +
        '(1) nothing important from the photo is missing (every main object, limb, accessory and feature); ' +
        '(2) likeness: same face shape, same eye direction (where the pupils point), same head angle and expression, correct proportions; (3) nothing invented that is not in the photo, and no background drawn (walls, windows, sills, furniture, scenery, grey wash); ' +
        '(4) the shading guides or hatching follow where the photo is light and dark, so the shadows read clearly; ' +
        '(5) clean, confident linework, no dotted lines in the background, no grey tones and no messy scribbles. ' +
        'Set likeness to false if your pick changes where a face is looking, its head angle or its expression, or clearly changes who it looks like; otherwise true (also true when there is no face). ' +
        'Then list only MAJOR things your pick leaves out: a whole person, animal or large object that is part of the main subject (for example a held helmet, a second face, an arm). ' +
        'Ignore the background, small details, text, patches and anything cut off at the photo edge. Usually this list is empty.',
    },
    { inline_data: { mime_type: 'image/jpeg', data: (await small(photoJpeg)).toString('base64') } },
  ];
  for (const d of drawings) parts.push({ inline_data: { mime_type: 'image/jpeg', data: (await small(d)).toString('base64') } });
  const json = await post(
    config.gemini.judgeModel,
    {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: { best: { type: 'INTEGER' }, missing: { type: 'ARRAY', items: { type: 'STRING' } }, likeness: { type: 'BOOLEAN' } },
          required: ['best', 'missing', 'likeness'],
        },
      },
    },
    20_000,
  );
  const parsed = JSON.parse(json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}');
  const best = Number(parsed.best) - 1;
  if (!Number.isInteger(best) || best < 0 || best >= drawings.length) throw new AiFailed('judge gave no valid pick');
  return { best, missing: Array.isArray(parsed.missing) ? parsed.missing.map(String).slice(0, 5) : [], likeness: parsed.likeness !== false };
}
