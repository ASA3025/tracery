import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emailFormError, OFFLINE_MESSAGE } from '../src/lib/signInErrors.ts';

test('each sign-in error lands beside the field it is about', () => {
  const at = (...a: Parameters<typeof emailFormError>) => emailFormError(...a).at;
  assert.equal(at('signin', { status: 401, message: 'Wrong email or password' }), 'password');
  assert.equal(at('reset', { status: 401, message: 'That code is wrong or has expired' }), 'code');
  assert.equal(at('signup', { status: 400, message: 'Enter a valid email address' }), 'email');
  assert.equal(at('signup', { status: 400, message: 'Use a password of at least 8 characters' }), 'password');
  assert.equal(at('signin', { status: 429, message: 'Too many tries.' }), 'form');
  assert.equal(at('forgot', { status: 503, message: 'Not switched on yet.' }), 'form');
});

test('an existing account offers sign in; no connection says so', () => {
  assert.deepEqual(emailFormError('signup', { status: 409, message: 'x', code: 'exists' }), { at: 'email', message: 'This email already has an account.', offerSignIn: true });
  assert.deepEqual(emailFormError('signin', null), { at: 'form', message: OFFLINE_MESSAGE });
});
