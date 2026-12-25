/** Turns a failed email sign-in into a message and the place on the page it belongs. */
export type EmailMode = 'signin' | 'signup' | 'forgot' | 'reset';
export type FormError = { at: 'email' | 'password' | 'code' | 'form'; message: string; offerSignIn?: boolean };

export const OFFLINE_MESSAGE = 'We couldn’t reach Tracery. Check your connection and try again.';

/** `error` is what the server answered, or null when it could not be reached. */
export function emailFormError(mode: EmailMode, error: { status: number; message: string; code?: string } | null): FormError {
  if (!error) return { at: 'form', message: OFFLINE_MESSAGE };
  const { status, message, code } = error;
  if (code === 'exists') return { at: 'email', message: 'This email already has an account.', offerSignIn: true };
  if (status === 401 && mode === 'signin') return { at: 'password', message };
  if (status === 401 && mode === 'reset') return { at: 'code', message };
  if (status === 400) return { at: mode === 'forgot' || /email/i.test(message) ? 'email' : 'password', message };
  return { at: 'form', message };
}
