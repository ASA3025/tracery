import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';

import { config } from './config.js';

const key = () => new TextEncoder().encode(config.sessionSecret);

export async function issueToken(userId: string): Promise<string> {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(userId).setIssuedAt().setExpirationTime('180d').sign(key());
}

export async function verifyToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export type VerifiedIdentity = { sub: string; email: string | null };

/** The email in a provider token, only when the provider says it is verified. */
const verifiedEmail = (payload: Record<string, unknown>) =>
  typeof payload.email === 'string' && (payload.email_verified === true || payload.email_verified === 'true') ? normaliseEmail(payload.email) : null;

/** Verifies a Sign in with Apple identity token and returns Apple's stable user id (and verified email, if shared). */
export async function verifyApple(identityToken: string): Promise<VerifiedIdentity> {
  const { payload } = await jwtVerify(identityToken, appleKeys, { issuer: 'https://appleid.apple.com', audience: config.apple.bundleId });
  if (!payload.sub) throw new Error('Apple token has no subject');
  return { sub: payload.sub, email: verifiedEmail(payload) };
}

/** Verifies a Google ID token (from Google Sign-In on iOS/Android). */
export async function verifyGoogle(idToken: string): Promise<VerifiedIdentity> {
  if (!config.google.clientIds.length) throw new Error('Google sign-in is not configured');
  const { payload } = await jwtVerify(idToken, googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: config.google.clientIds,
  });
  if (!payload.sub) throw new Error('Google token has no subject');
  return { sub: payload.sub, email: verifiedEmail(payload) };
}

// ---------- email + password ----------

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const normaliseEmail = (email: string) => email.trim().toLowerCase();
export const validEmail = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const PASSWORD_MIN = 8;

/** scrypt with a random salt, stored as "scrypt$<salt b64>$<hash b64>". */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function checkSecret(secret: string, stored: string | null): Promise<boolean> {
  const [kind, salt, hash] = (stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) {
    await scrypt(secret, randomBytes(16), 32); // same timing whether or not the account exists
    return false;
  }
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(secret, Buffer.from(salt, 'base64'), want.length);
  return timingSafeEqual(want, got);
}

export const newResetCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
