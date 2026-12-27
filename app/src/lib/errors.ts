/** Errors in words an artist can use, and where on the page they go. */

/** Turns a failed email sign-in into a message and the place on the page it belongs. */
export type EmailMode = 'signin' | 'signup' | 'verify' | 'forgot' | 'reset' | 'change';
export type FormError = { at: 'email' | 'current' | 'password' | 'code' | 'form'; message: string; offerSignIn?: boolean };

export const OFFLINE_MESSAGE = 'We couldn’t reach Tracery. Check your connection and try again.';

/** `error` is what the server answered, or null when it could not be reached. */
export function emailFormError(mode: EmailMode, error: { status: number; message: string; code?: string } | null): FormError {
  if (!error) return { at: 'form', message: OFFLINE_MESSAGE };
  const { status, message, code } = error;
  if (code === 'exists') return { at: 'email', message: 'This email already has an account.', offerSignIn: true };
  if (code === 'wrong_password') return { at: 'current', message };
  if (status === 401 && mode === 'signin') return { at: 'password', message };
  if (status === 401 && (mode === 'reset' || mode === 'verify')) return { at: 'code', message };
  if (status === 400) return { at: mode === 'forgot' || /email/i.test(message) ? 'email' : 'password', message };
  return { at: 'form', message };
}

/** An error in words an artist can use: never "Failed to fetch" or "x is not a function". */
export function errorText(e: unknown): string {
  const { name = '', message = '' } = (e ?? {}) as { name?: string; message?: string };
  if (name === 'AbortError' || /failed to fetch|network request failed|fetch failed|internet connection|timed out/i.test(message)) return OFFLINE_MESSAGE;
  if (!message || /^(Type|Reference|Range|Syntax)Error$/.test(name)) return 'Please try again.';
  return message;
}
