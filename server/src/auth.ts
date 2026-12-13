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

/** Verifies a Sign in with Apple identity token and returns Apple's stable user id. */
export async function verifyApple(identityToken: string): Promise<string> {
  const { payload } = await jwtVerify(identityToken, appleKeys, { issuer: 'https://appleid.apple.com', audience: config.apple.bundleId });
  if (!payload.sub) throw new Error('Apple token has no subject');
  return payload.sub;
}

/** Verifies a Google ID token (from Google Sign-In on iOS/Android). */
export async function verifyGoogle(idToken: string): Promise<string> {
  if (!config.google.clientIds.length) throw new Error('Google sign-in is not configured');
  const { payload } = await jwtVerify(idToken, googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: config.google.clientIds,
  });
  if (!payload.sub) throw new Error('Google token has no subject');
  return payload.sub;
}
