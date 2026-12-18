/** Thin client for the Tracery backend (see /server). */
import { File } from 'expo-file-system';

import { config } from './config';
import type { Account, LineWeight, PhotoAnalysis, StencilResult, StencilStyle, Detail } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

let authToken: string | null = null;
export const setAuthToken = (t: string | null) => {
  authToken = t;
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(`${config.apiUrl}${path}`, { ...init, headers, signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.code);
    return body as T;
  } finally {
    clearTimeout(timer);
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

export const api = {
  guest: (installId: string) => request<AuthResponse>('/v1/auth/guest', { method: 'POST', body: JSON.stringify({ installId }) }),
  apple: (identityToken: string, fullName: string | null, installId: string) =>
    request<AuthResponse>('/v1/auth/apple', { method: 'POST', body: JSON.stringify({ identityToken, fullName, installId }) }),
  google: (idToken: string, installId: string) =>
    request<AuthResponse>('/v1/auth/google', { method: 'POST', body: JSON.stringify({ idToken, installId }) }),
  emailSignUp: (email: string, password: string, name: string | null, installId: string) =>
    request<AuthResponse>('/v1/auth/email/signup', { method: 'POST', body: JSON.stringify({ email, password, name, installId }) }),
  emailSignIn: (email: string, password: string) =>
    request<AuthResponse>('/v1/auth/email/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  emailForgot: (email: string) => request<{ ok: true }>('/v1/auth/email/forgot', { method: 'POST', body: JSON.stringify({ email }) }),
  emailReset: (email: string, code: string, password: string) =>
    request<AuthResponse>('/v1/auth/email/reset', { method: 'POST', body: JSON.stringify({ email, code, password }) }),
  me: () => request<{ account: Partial<Account> }>('/v1/me'),
  updateProfile: (p: { artistName?: string; studio?: string }) =>
    request<{ account: Partial<Account> }>('/v1/me', { method: 'PATCH', body: JSON.stringify(p) }),
  deleteAccount: () => request<{ ok: true }>('/v1/me', { method: 'DELETE' }),
  analyze: (photoUri: string) => {
    const form = new FormData();
    form.append('image', photoPart(photoUri));
    return request<PhotoAnalysis>('/v1/analyze', { method: 'POST', body: form });
  },
  createStencil: (photoUri: string, opts: { style: StencilStyle; weight: LineWeight; portrait: boolean; detail?: Detail }) => {
    const form = new FormData();
    form.append('image', photoPart(photoUri));
    form.append('style', opts.style);
    form.append('weight', opts.weight);
    form.append('portrait', String(opts.portrait));
    form.append('detail', opts.detail ?? 'detailed');
    return request<StencilResult>('/v1/stencils', { method: 'POST', body: form });
  },
  /** Clean file for a stencil made during the free trial, once the user is subscribed. */
  unlock: (id: string) => request<{ cleanPng: string }>(`/v1/stencils/${id}/unlock`, { method: 'POST' }),
  /** Ask the server to re-read the RevenueCat subscriber right after a purchase. */
  syncPurchases: () => request<{ account: Partial<Account> }>('/v1/purchases/sync', { method: 'POST' }),
};
