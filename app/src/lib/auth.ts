/**
 * Sign in. Every install starts with a guest account on the server (so the 3
 * free AI stencils are tracked server-side). Apple/Google sign-in upgrades it
 * and lets the library follow the artist across phones.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { api, ApiError, setAuthToken } from './api';
import { isDemoMode } from './config';
import { configurePurchases } from './purchases';
import { newId } from './id';
import { isSameAccount } from './owner';
import { useStore } from './store';
import type { Account } from './types';

const INSTALL_KEY = 'tracery.installId';

async function installId(): Promise<string> {
  if (Platform.OS === 'web') return 'web';
  let id = await SecureStore.getItemAsync(INSTALL_KEY);
  if (!id) {
    id = newId() + newId();
    await SecureStore.setItemAsync(INSTALL_KEY, id);
  }
  return id;
}

function apply(token: string | null, account: Partial<Account>, via: Account['signedInWith']) {
  setAuthToken(token);
  useStore.getState().updateAccount({ ...account, token, signedInWith: via });
  if (account.userId) configurePurchases(account.userId);
}

/** Called on launch: restores the session or creates a guest account. */
export async function bootstrapSession() {
  const { account } = useStore.getState();
  if (isDemoMode) {
    // Earlier test builds simulated purchases; take back any plan or credits granted that way.
    if (!__DEV__ && (account.plan || account.creditsTotal > 0)) {
      useStore.getState().updateAccount({ plan: null, creditsLeft: 0, creditsTotal: 0, resetsAt: null, renewsAt: null });
    }
    if (!account.userId) apply(null, { userId: `demo-${await installId()}` }, account.signedInWith ?? 'guest');
    return;
  }
  if (account.token) {
    setAuthToken(account.token);
    if (account.userId) configurePurchases(account.userId);
    try {
      const { account: fresh, token } = await api.me();
      // Signed out or switched account while waiting: leave the new session alone.
      if (!isSameAccount(useStore.getState().account, fresh)) return;
      if (token) setAuthToken(token);
      useStore.getState().updateAccount({ ...fresh, ...(token ? { token } : {}) });
      return;
    } catch (e) {
      // Expired session: get a fresh one. Offline: keep the old one and try again next launch.
      if (e instanceof ApiError && e.status === 401) await refreshSession().catch(() => undefined);
      return;
    }
  }
  try {
    await refreshSession();
  } catch {
    // Offline on first launch: the on-phone tracer still works; we retry next launch.
  }
}

/** Makes sure there is a session (a guest one if need be) before the artist starts a stencil. */
export async function ensureSession() {
  if (!isDemoMode && !useStore.getState().account.token) await refreshSession();
}

export const appleSignInAvailable = () =>
  Platform.OS === 'ios' ? AppleAuthentication.isAvailableAsync() : Promise.resolve(false);

export async function signInWithApple() {
  const cred = await AppleAuthentication.signInAsync({
    requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
  });
  const fullName = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ') || null;
  if (isDemoMode) {
    apply(null, { artistName: fullName ?? useStore.getState().account.artistName }, 'apple');
    return;
  }
  if (!cred.identityToken) throw new Error('Apple did not return a sign-in token');
  const { token, account } = await api.apple(cred.identityToken, fullName, await installId());
  apply(token, account, 'apple');
}

/**
 * Gets a session when there is none. If this phone is still signed in and only the token expired, that
 * account carries on. After signing out (or on a new phone) it's a plain guest: never the account the
 * artist just signed out of.
 */
export async function refreshSession() {
  const { signedInWith: via, userId: before } = useStore.getState().account;
  useStore.getState().updateAccount({ token: null });
  setAuthToken(null);
  if (isDemoMode) return;
  const { token, account } = await api.guest(await installId(), via !== null);
  // A different account means theirs couldn't be resumed (deleted on another phone, or signed in here but
  // made elsewhere). Say so by showing a guest, rather than a guest's credits under their name.
  const same = !before || account.userId === before;
  apply(token, account, same ? (via ?? 'guest') : 'guest');
}

// ---------- Google ----------

const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
const googleWebClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';

/** Google needs its client id baked into the build (see app.config.ts). */
export const googleSignInAvailable = () =>
  !isDemoMode && (Platform.OS === 'ios' ? Boolean(googleIosClientId) : Platform.OS === 'android' && Boolean(googleWebClientId));

export async function signInWithGoogle() {
  // Loaded lazily so builds without Google configured never touch the native module.
  const { GoogleSignin, isSuccessResponse } = await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ iosClientId: googleIosClientId || undefined, webClientId: googleWebClientId || undefined });
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices();
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) throw Object.assign(new Error('Cancelled'), { code: 'ERR_REQUEST_CANCELED' });
  const idToken = res.data.idToken;
  if (!idToken) throw new Error('Google did not return a sign-in token');
  const { token, account } = await api.google(idToken, await installId());
  apply(token, { ...account, artistName: account.artistName ?? res.data.user.name ?? null }, 'google');
}

// ---------- email ----------

export const emailSignInAvailable = () => !isDemoMode;

/** Emails a 6-digit code. The account is only made once signUpWithEmail brings it back. */
export const sendSignUpCode = (email: string, password: string) => api.emailSignUpCode(email.trim(), password).then(() => undefined);

export async function signUpWithEmail(email: string, password: string, name: string | null, code: string) {
  const { token, account } = await api.emailSignUp(email.trim(), password, name, await installId(), code.trim());
  apply(token, account, 'email');
}

export async function signInWithEmail(email: string, password: string) {
  const { token, account } = await api.emailSignIn(email.trim(), password, await installId());
  apply(token, account, 'email');
}

export const sendResetCode = (email: string) => api.emailForgot(email.trim()).then(() => undefined);

export async function resetPassword(email: string, code: string, password: string) {
  const { token, account } = await api.emailReset(email.trim(), code.trim(), password);
  apply(token, account, 'email');
}

/** For someone already signed in with email. They stay signed in. */
export async function changePassword(current: string, password: string) {
  const { account } = await api.changePassword(current, password);
  useStore.getState().refreshAccount(account);
}

/** Keep using the guest account on this phone. */
export async function continueAsGuest() {
  await bootstrapSession();
  useStore.getState().updateAccount({ signedInWith: 'guest' });
}
