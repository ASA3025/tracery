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

export function stencilPrompt(opts: StencilOptions): string {
  const lines = [
    'Turn this photo into a tattoo stencil: a clean line drawing that a tattoo artist can print on thermal transfer paper.',
    'Pure black lines on a pure white background. No colour, no grey fills, no gradients, no text, no signature, no border.',
    'Trace only the main subject and remove the background completely.',
    'Keep the exact proportions, pose and composition of the subject. Do not add, invent or stylise details.',
    'Use confident, continuous lines of even weight. Close outer contours so the shape reads clearly.',
  ];
  if (opts.portrait) {
    lines.push(
      'This is a portrait. Keep the likeness exactly: eye shape, pupils and highlights, brows, nose, lips and face outline.',
      'For hair or fur, draw the main flow with a few directional strands instead of filling it in.',
    );
  }
  if (opts.style === 'shaded') {
    lines.push('Show shadows with line hatching and stipple dots only, in the darkest areas. Never use solid black or grey areas except pupils.');
  } else {
    lines.push('Outline style: contours and essential inner detail lines only, no shading at all.');
  }
  return lines.join(' ');
}

async function post(model: string, body: unknown, timeoutMs: number): Promise<any> {
  const res = await fetch(`${BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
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
