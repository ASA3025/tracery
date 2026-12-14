/**
 * Making stencils. Tries the backend (AI engine with its own server-side
 * fallback). If the backend can't be reached, traces on the phone so the
 * artist still gets a stencil. Which engine was used is never shown.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { api, ApiError } from './api';
import { refreshSession } from './auth';
import { config, isDemoMode } from './config';
import { loadImage, traceImage, watermark } from './engine/onDevice';
import { copyInto, writeBase64 } from './files';
import { isSubscribed, useStore } from './store';
import type { Category, LineWeight, PhotoAnalysis, Stencil, StencilResult, StencilStyle, Detail } from './types';

import { newId } from './id';

export { newId };

/** Downscale, fix orientation and convert HEIC to JPEG before upload. */
export async function preparePhoto(uri: string): Promise<{ uri: string; width: number; height: number }> {
  const ctx = ImageManipulator.manipulate(uri, { maxWidth: 2048, maxHeight: 2048 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return { uri: out.uri, width: out.width, height: out.height };
}

export async function analyzePhoto(uri: string): Promise<PhotoAnalysis> {
  if (isDemoMode) return { subject: null, category: 'Other', portrait: false };
  try {
    return await api.analyze(uri);
  } catch {
    return { subject: null, category: 'Other', portrait: false };
  }
}

type MakeOptions = {
  photoUri: string;
  style: StencilStyle;
  weight: LineWeight;
  portrait: boolean;
  detail: Detail;
  subject: string | null;
  category: Category;
};

async function traceOnPhone(opts: MakeOptions, clean: boolean): Promise<StencilResult> {
  const img = await loadImage(opts.photoUri);
  const { png, width, height } = traceImage(img, opts);
  return {
    id: newId(),
    engine: 'tracer',
    watermarked: !clean,
    previewPng: clean ? png : watermark(png),
    cleanPng: clean ? png : null,
    width,
    height,
    account: {},
  };
}

async function makeDemo(opts: MakeOptions): Promise<StencilResult> {
  // Offline demo: simulates credits locally so every screen can be tried without a backend.
  const { account, updateAccount } = useStore.getState();
  const subscribed = isSubscribed(account);
  const result = await traceOnPhone(opts, subscribed);
  if (subscribed && account.creditsLeft > 0) updateAccount({ creditsLeft: account.creditsLeft - 1 });
  else if (!subscribed && account.freeLeft > 0) updateAccount({ freeLeft: account.freeLeft - 1 });
  return result;
}

/** Runs an API call; on an expired session, signs in again once and retries. */
async function withSession<T>(call: () => Promise<T>): Promise<T> {
  if (!useStore.getState().account.token) await refreshSession();
  try {
    return await call();
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) throw e;
    await refreshSession();
    return call();
  }
}

export async function makeStencil(opts: MakeOptions): Promise<Stencil> {
  const state = useStore.getState();
  let result: StencilResult;
  if (isDemoMode) {
    result = await makeDemo(opts);
  } else {
    try {
      result = await withSession(() => api.createStencil(opts.photoUri, opts));
    } catch (e) {
      // Auth/validation errors are real problems; anything else (offline, timeout, 5xx) falls back.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) throw e;
      result = await traceOnPhone(opts, isSubscribed(state.account));
    }
  }
  if (Object.keys(result.account).length) state.updateAccount(result.account);

  const id = result.id;
  const sourceUri = await copyInto(id, 'source.jpg', opts.photoUri);
  const previewUri = writeBase64(id, 'preview.png', result.previewPng);
  const cleanUri = result.cleanPng ? writeBase64(id, 'clean.png', result.cleanPng) : null;
  const stencil: Stencil = {
    id,
    name: opts.subject ? `${opts.subject}, ${opts.style}` : opts.style === 'outline' ? 'New stencil' : 'New shaded stencil',
    category: opts.category,
    style: opts.style,
    weight: opts.weight,
    portrait: opts.portrait,
    detail: opts.detail,
    createdAt: Date.now(),
    sourceUri,
    previewUri,
    cleanUri,
    unlocked: cleanUri !== null,
    engine: result.engine,
    pixelWidth: result.width,
    pixelHeight: result.height,
    widthCm: 12,
  };
  state.addStencil(stencil);
  return stencil;
}

/** After subscribing, swap the watermarked preview for the clean file. */
export async function unlockStencil(id: string): Promise<boolean> {
  const { stencils, updateStencil, account } = useStore.getState();
  const s = stencils.find((x) => x.id === id);
  if (!s || s.unlocked) return true;
  if (!isSubscribed(account)) return false;
  let png: string;
  const traceAgain = async () => traceImage(await loadImage(s.sourceUri), s).png;
  if (isDemoMode) {
    png = await traceAgain();
  } else {
    try {
      png = (await withSession(() => api.unlock(id))).cleanPng;
    } catch (e) {
      // Stencils traced on the phone while offline have no server copy: trace them again cleanly.
      if (e instanceof ApiError && e.status === 404) png = await traceAgain();
      else throw e;
    }
  }
  updateStencil(id, { cleanUri: writeBase64(id, 'clean.png', png), unlocked: true });
  return true;
}

export const freeTrialSize = config.freeAiStencils;
