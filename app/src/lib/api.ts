/** Thin client for the Tracery backend (see /server). */
import { File } from 'expo-file-system';

import { config } from './config';
import type { JobStage } from './connection';
import type { JobStatus } from './jobs';
import type { Account, Collection, LineWeight, PhotoAnalysis, StencilResult, StencilStyle, Detail } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** Sending a photo on weak mobile data can take minutes; giving up early only means starting the upload again. */
const STENCIL_TIMEOUT_MS = 5 * 60_000;

let authToken: string | null = null;
export const setAuthToken = (t: string | null) => {
  authToken = t;
};
export const getAuthToken = () => authToken;

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 90_000): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const outer = init.signal;
  const abort = () => controller.abort();
  if (outer?.aborted) abort();
  outer?.addEventListener('abort', abort);
  try {
    const res = await fetch(`${config.apiUrl}${path}`, { ...init, headers, signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.code);
    return body as T;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

/**
 * A photo as a multipart file. Expo's built-in fetch (SDK 52+) can't send React Native's
 * `{ uri }` file parts and fails before the request leaves the phone, so we also give it
 * `bytes()`, which it reads. `uri` stays for React Native's own fetch.
 */
const photoPart = (uri: string) =>
  ({
    uri,
    name: 'photo.jpg',
    type: 'image/jpeg',
    bytes: async () => new Uint8Array(await new File(uri).arrayBuffer()),
  }) as unknown as Blob;

type AuthResponse = { token: string; account: Partial<Account> };

export type BackupStencil = { id: string; deleted: boolean; updatedAt: number; files: string[]; meta: Record<string, unknown> | null };
export type Backup = { stencils: BackupStencil[]; collections: { list: Collection[]; updatedAt: number } | null };

export const api = {
  /** `resume`: our session expired, so carry on with this phone's account even if it is a signed-in one. */
  guest: (installId: string, resume = false) =>
    request<AuthResponse>('/v1/auth/guest', { method: 'POST', body: JSON.stringify({ installId, resume }) }),
  apple: (identityToken: string, fullName: string | null, installId: string) =>
    request<AuthResponse>('/v1/auth/apple', { method: 'POST', body: JSON.stringify({ identityToken, fullName, installId }) }),
  google: (idToken: string, installId: string) =>
    request<AuthResponse>('/v1/auth/google', { method: 'POST', body: JSON.stringify({ idToken, installId }) }),
  emailSignUpCode: (email: string, password: string) =>
    request<{ ok: true }>('/v1/auth/email/signup/code', { method: 'POST', body: JSON.stringify({ email, password }) }),
  emailSignUp: (email: string, password: string, name: string | null, installId: string, code: string) =>
    request<AuthResponse>('/v1/auth/email/signup', { method: 'POST', body: JSON.stringify({ email, password, name, installId, code }) }),
  emailSignIn: (email: string, password: string, installId: string) =>
    request<AuthResponse>('/v1/auth/email/login', { method: 'POST', body: JSON.stringify({ email, password, installId }) }),
  emailForgot: (email: string) => request<{ ok: true }>('/v1/auth/email/forgot', { method: 'POST', body: JSON.stringify({ email }) }),
  emailReset: (email: string, code: string, password: string) =>
    request<AuthResponse>('/v1/auth/email/reset', { method: 'POST', body: JSON.stringify({ email, code, password }) }),
  me: () => request<{ account: Partial<Account>; token?: string }>('/v1/me'),
  updateProfile: (p: { artistName?: string; studio?: string }) =>
    request<{ account: Partial<Account> }>('/v1/me', { method: 'PATCH', body: JSON.stringify(p) }),
  changePassword: (current: string, password: string) =>
    request<{ account: Partial<Account> }>('/v1/me/password', { method: 'POST', body: JSON.stringify({ current, password }) }),
  deleteAccount: () => request<{ ok: true }>('/v1/me', { method: 'DELETE' }),
  analyze: (photoUri: string) => {
    const form = new FormData();
    form.append('image', photoPart(photoUri));
    return request<PhotoAnalysis>('/v1/analyze', { method: 'POST', body: form });
  },
  /** `requestId` lets the server finish the job if the connection drops, and send it again without charging twice. */
  createStencil: (photoUri: string, opts: { style: StencilStyle; weight: LineWeight; portrait: boolean; detail?: Detail }, requestId?: string, signal?: AbortSignal) => {
    const form = new FormData();
    if (requestId) form.append('requestId', requestId);
    form.append('image', photoPart(photoUri));
    form.append('style', opts.style);
    form.append('weight', opts.weight);
    form.append('portrait', String(opts.portrait));
    form.append('detail', opts.detail ?? 'detailed');
    return request<StencilResult>('/v1/stencils', { method: 'POST', body: form, signal }, STENCIL_TIMEOUT_MS);
  },
  /** Asks for a stencil started earlier with this request id, without sending the photo again. */
  stencilJob: async (requestId: string): Promise<JobStatus<StencilResult>> => {
    try {
      const r = await request<StencilResult | { pending: true }>(`/v1/stencils/jobs/${requestId}`, {}, STENCIL_TIMEOUT_MS);
      return 'pending' in r ? { state: 'pending' } : { state: 'done', result: r };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { state: 'unknown' };
      throw e;
    }
  },
  /**
   * How far a stencil has got, from the status line alone: a finished one is several MB, which must not be
   * downloaded a second time over a slow connection. Fails when there's no answer within 8 seconds.
   */
  stencilStage: async (requestId: string): Promise<JobStage> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${config.apiUrl}/v1/stencils/jobs/${requestId}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        signal: controller.signal,
      });
      // The server hears of a job once the whole photo has arrived.
      return res.status === 404 ? 'sending' : res.status === 200 ? 'ready' : 'drawing';
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  },
  /** Stops a stencil being made. It costs nothing, even if it had just finished. `cancelled: false`: it's kept (and charged). */
  cancelStencil: (requestId: string) => request<{ cancelled: boolean; account?: Partial<Account> }>(`/v1/stencils/jobs/${requestId}`, { method: 'DELETE' }),
  /** Clean file for a stencil made during the free trial, once the user is subscribed. */
  unlock: (id: string) => request<{ cleanPng: string }>(`/v1/stencils/${id}/unlock`, { method: 'POST' }),
  // ---------- library backup ----------
  library: () => request<Backup>('/v1/library'),
  libraryPut: (id: string, meta: Record<string, unknown>) =>
    request<{ updatedAt: number; files: string[] }>(`/v1/library/stencils/${id}`, { method: 'PUT', body: JSON.stringify({ meta }) }),
  libraryPutFile: (id: string, name: string, bytes: Uint8Array) =>
    request<{ updatedAt: number; files: string[] }>(`/v1/library/stencils/${id}/files/${name}`, {
      method: 'PUT',
      body: bytes as unknown as BodyInit,
      headers: { 'Content-Type': 'application/octet-stream' },
    }),
  libraryFileUrl: (id: string, name: string) => `${config.apiUrl}/v1/library/stencils/${id}/files/${name}`,
  libraryDelete: (id: string) => request<{ updatedAt: number }>(`/v1/library/stencils/${id}`, { method: 'DELETE' }),
  libraryCollections: (list: Collection[]) =>
    request<{ updatedAt: number }>('/v1/library/collections', { method: 'PUT', body: JSON.stringify({ list }) }),
  /** Ask the server to re-read the RevenueCat subscriber right after a purchase. */
  syncPurchases: () => request<{ account: Partial<Account> }>('/v1/purchases/sync', { method: 'POST' }, 15_000),
};
