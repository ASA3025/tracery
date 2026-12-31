/**
 * Making stencils. Every stencil comes from the backend's AI engine. If the AI
 * or the network fails, the artist is told plainly and nothing is charged.
 * (The on-phone tracer is only used in offline demo builds.)
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { AppState } from 'react-native';

import { api, ApiError } from './api';
import { refreshSession } from './auth';
import { config, isDemoMode } from './config';
import { loadImage, traceImage, watermark } from './engine/onDevice';
import { copyInto, writeBase64 } from './files';
import { sendOrCollect, waitForJob } from './jobs';
import { isWanted } from './owner';
import { isSubscribed, useStore } from './store';
import type { Category, LineWeight, PendingJob, PhotoAnalysis, Stencil, StencilResult, StencilStyle, Detail } from './types';

import { newId } from './id';
import type { LetteringSpec } from './lettering';
import { renderLetteringPng } from './letteringDraw';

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

/**
 * AI stencils run as jobs the server keeps going even when the phone drops the
 * connection (the artist leaves the app and iOS suspends it). Each job has a
 * request id; sending it again collects the same stencil, charged once. Jobs are
 * saved on the phone, so one interrupted while the app was closed is picked up
 * the next time it opens and lands in the Library.
 */
const inflight = new Map<string, Promise<Stencil>>();
/** Give up on a job (and drop it) after this long: the server forgets jobs after 2 hours. */
const JOB_MAX_AGE = 90 * 60_000;
const RETRIES = 6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Resolves once the app is in the foreground (network requests fail while it is suspended). */
const whenActive = () =>
  AppState.currentState === 'active'
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        const sub = AppState.addEventListener('change', (st) => {
          if (st === 'active') {
            sub.remove();
            resolve();
          }
        });
      });

/** Calls back each time the app comes back from the background. */
const onReturn = (cb: () => void) => {
  let away = AppState.currentState === 'background';
  const sub = AppState.addEventListener('change', (st) => {
    if (st === 'background') away = true;
    else if (st === 'active' && away) {
      away = false;
      cb();
    }
  });
  return () => sub.remove();
};

/** The server answered: out of credits, AI failed (not charged), etc. Trying again won't change it. */
const isFinal = (e: unknown) =>
  e instanceof ApiError && (e.code === 'ai_failed' || (e.status !== 502 && e.status !== 503 && e.status !== 504));

/** Stops a job's upload, by request id (the artist pressed Cancel). */
const stopSending = new Map<string, () => void>();
/** Cancelled, or its account signed out: never send it again, or the next account would pay for it. */
const isCancelled = (job: PendingJob) => !isWanted(useStore.getState().pendingJobs, job.requestId);
class Cancelled extends Error {}

/** Thrown when the stencil is still being made but the phone couldn't collect it yet. */
export class StillWorking extends Error {}

/** `started`: the photo was sent on an earlier visit, so ask for the stencil before sending it again. */
function runJob(job: PendingJob, started = false): Promise<Stencil> {
  const running = inflight.get(job.requestId);
  if (running) return running;
  const p = (async () => {
    let lastError: unknown = null;
    const check = () => withSession(() => api.stencilJob(job.requestId));
    let returned = false;
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      if (attempt) {
        // Leaving the app is what broke the connection: once it's back there's nothing to wait for.
        if (isCancelled(job)) throw new Cancelled();
        const away = returned || AppState.currentState !== 'active';
        await whenActive();
        if (!away) await sleep(Math.min(8000, 1500 * attempt));
      }
      returned = false;
      const unsubscribe = onReturn(() => { returned = true; });
      try {
        const result =
          (started || attempt ? await waitForJob(check, { isFinal, stopped: () => isCancelled(job) }) : null) ??
          (await sendOrCollect({
            send: (signal) => {
              const sending = new AbortController();
              signal.addEventListener('abort', () => sending.abort());
              stopSending.set(job.requestId, () => sending.abort());
              if (isCancelled(job)) sending.abort();
              return withSession(() => api.createStencil(job.opts.photoUri, job.opts, job.requestId, sending.signal));
            },
            check,
            onReturn,
            isFinal,
          }));
        if (isCancelled(job)) throw new Cancelled();
        return await finishStencil(job, result);
      } catch (e) {
        // Cancelling (and dropping the job) is confirmCancel's business from here.
        if (e instanceof Cancelled || isCancelled(job)) throw new Cancelled();
        if (isFinal(e)) {
          dropJob(job);
          throw e;
        }
        lastError = e;
      } finally {
        unsubscribe();
        stopSending.delete(job.requestId);
      }
    }
    if (Date.now() - job.startedAt > JOB_MAX_AGE) dropJob(job);
    else throw new StillWorking(
      lastError instanceof ApiError
        ? 'Still working on this one. It will appear in your Library when it’s ready.'
        : 'We can’t reach Tracery right now. Check your connection. Once you’re back online we’ll finish your stencil and put it in your Library. You’re only charged when it’s made.',
    );
    if (lastError instanceof ApiError) throw lastError;
    throw new Error('We couldn’t reach Tracery. Check your connection and try again. Nothing was charged.');
  })().finally(() => inflight.delete(job.requestId));
  inflight.set(job.requestId, p);
  return p;
}

function dropJob(job: PendingJob) {
  useStore.getState().removePendingJob(job.requestId);
  try {
    const f = new File(job.opts.photoUri.split('?')[0]);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}

async function finishStencil(job: PendingJob, result: StencilResult): Promise<Stencil> {
  const state = useStore.getState();
  const opts = job.opts;
  state.refreshAccount(result.account);
  const existing = state.stencils.find((x) => x.id === result.id);
  if (existing) {
    dropJob(job);
    return existing;
  }
  const id = result.id;
  const sourceUri = await copyInto(id, 'source.jpg', opts.photoUri);
  const previewUri = writeBase64(id, 'preview.png', result.previewPng);
  const cleanUri = result.cleanPng ? writeBase64(id, 'clean.png', result.cleanPng) : null;
  const stencil: Stencil = {
    id,
    name: opts.subject ?? 'Untitled stencil',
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
  dropJob(job);
  return stencil;
}

export const newRequestId = () => `req_${newId()}`;

export async function makeStencil(opts: MakeOptions, requestId = newRequestId()): Promise<Stencil> {
  if (isDemoMode) {
    const result = await makeDemo(opts);
    return finishStencil({ requestId: newId(), startedAt: Date.now(), opts: { ...opts, photoUri: await keepPhoto(opts.photoUri, newId()) } }, result);
  }
  const job: PendingJob = { requestId, startedAt: Date.now(), opts: { ...opts, photoUri: await keepPhoto(opts.photoUri, requestId) } };
  useStore.getState().addPendingJob(job);
  return runJob(job);
}

/**
 * The artist pressed Cancel. The upload stops at once and the server is told to throw the stencil away,
 * which costs nothing. With no connection the cancel is remembered and sent once there is one.
 */
export async function cancelStencil(requestId: string) {
  if (isDemoMode) return;
  const { pendingJobs, addPendingJob } = useStore.getState();
  const job = pendingJobs.find((j) => j.requestId === requestId);
  if (!job) return; // It has just arrived: it's in the Library.
  const flagged = { ...job, cancelled: true };
  addPendingJob(flagged);
  stopSending.get(requestId)?.();
  await confirmCancel(flagged);
}

const confirming = new Set<string>();
async function confirmCancel(job: PendingJob) {
  if (confirming.has(job.requestId)) return;
  confirming.add(job.requestId);
  try {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      if (attempt) await sleep(Math.min(8000, 1500 * attempt));
      await whenActive();
      try {
        const { cancelled, account } = await withSession(() => api.cancelStencil(job.requestId));
        if (account) useStore.getState().refreshAccount(account);
        if (cancelled) return dropJob(job);
        // The server kept it, and it has been paid for, so it shouldn't vanish: put it in the Library.
        const kept = { ...job, cancelled: false };
        useStore.getState().addPendingJob(kept);
        await inflight.get(job.requestId)?.catch(() => undefined);
        await runJob(kept, true).catch(() => undefined);
        return;
      } catch {
        // No connection yet. If it never gets through now, it's tried again when the app next opens.
      }
    }
  } finally {
    confirming.delete(job.requestId);
  }
}

/** A copy of the photo that survives the app being closed (the picker's copy lives in the cache). */
async function keepPhoto(uri: string, name: string): Promise<string> {
  const dir = new Directory(Paths.document, 'pending');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const target = new File(dir, `${name}.jpg`);
  if (target.exists) target.delete();
  new File(uri.split('?')[0]).copySync(target);
  return target.uri;
}

/** Collects AI stencils left unfinished when the app was closed or the connection dropped. */
export function resumePendingJobs() {
  if (isDemoMode) return;
  for (const job of useStore.getState().pendingJobs) {
    if (Date.now() - job.startedAt > JOB_MAX_AGE) {
      dropJob(job);
      continue;
    }
    if (job.cancelled) void confirmCancel(job);
    else if (!inflight.has(job.requestId)) runJob(job, true).catch(() => {});
  }
}

/** Resume unfinished stencils now and whenever the app comes back to the foreground. */
export function startPendingJobs() {
  resumePendingJobs();
  AppState.addEventListener('change', (st) => {
    if (st === 'active') resumePendingJobs();
  });
}

/** After subscribing, swap the watermarked preview for the clean file. */
export async function unlockStencil(id: string): Promise<boolean> {
  const { stencils, updateStencil, account } = useStore.getState();
  const s = stencils.find((x) => x.id === id);
  if (!s || s.unlocked) return true;
  if (!isSubscribed(account)) return false;
  let png: string;
  if (s.lettering) {
    // Lettering is drawn on the phone, so the clean file is just drawn again.
    png = (await renderLetteringPng(s.lettering)).png;
    updateStencil(id, { cleanUri: writeBase64(id, 'clean.png', png), unlocked: true });
    return true;
  }
  const traceAgain = async () => traceImage(await loadImage(s.sourceUri), s).png;
  if (isDemoMode) {
    png = await traceAgain();
  } else {
    try {
      png = (await withSession(() => api.unlock(id))).cleanPng;
    } catch (e) {
      // Stencils traced on the phone while offline have no server copy: trace them again cleanly.
      // Never do that to an AI stencil: the artist would get a different, worse drawing.
      if (!(e instanceof ApiError && e.status === 404)) throw e;
      if (s.engine !== 'tracer') throw new Error('We couldn’t find the clean file for this stencil on your account. Email hello@gettracery.com and we’ll sort it.');
      png = await traceAgain();
    }
  }
  updateStencil(id, { cleanUri: writeBase64(id, 'clean.png', png), unlocked: true });
  return true;
}

/**
 * Lettering stencils are drawn on the phone from bundled fonts. They never use an AI
 * credit; without a plan the saved preview is watermarked like any other stencil.
 */
export async function makeLetteringStencil(spec: LetteringSpec): Promise<Stencil> {
  const state = useStore.getState();
  const clean = isSubscribed(state.account);
  const { png, width, height } = await renderLetteringPng(spec);
  const id = newId();
  const cleanUri = clean ? writeBase64(id, 'clean.png', png) : null;
  const previewUri = writeBase64(id, 'preview.png', clean ? png : watermark(png));
  const firstLine = spec.text.split('\n').map((l) => l.trim()).find(Boolean) ?? 'Lettering';
  const stencil: Stencil = {
    id,
    name: firstLine.length > 28 ? `${firstLine.slice(0, 27)}…` : firstLine,
    category: 'Lettering',
    style: 'outline',
    weight: 'Medium',
    portrait: false,
    detail: 'simple',
    createdAt: Date.now(),
    // There's no photo: the lettering itself stands in as the source.
    sourceUri: writeBase64(id, 'source.png', png),
    previewUri,
    cleanUri,
    unlocked: clean,
    engine: 'lettering',
    lettering: spec,
    pixelWidth: width,
    pixelHeight: height,
    // A name across a forearm is usually 8 to 12 cm.
    widthCm: 10,
  };
  state.addStencil(stencil);
  return stencil;
}

export const freeTrialSize = config.freeAiStencils;
