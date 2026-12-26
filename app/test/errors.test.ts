import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emailFormError, errorText, OFFLINE_MESSAGE } from '../src/lib/errors.ts';

test('each sign-in error lands beside the field it is about', () => {
  const at = (...a: Parameters<typeof emailFormError>) => emailFormError(...a).at;
  assert.equal(at('signin', { status: 401, message: 'Wrong email or password' }), 'password');
  assert.equal(at('reset', { status: 401, message: 'That code is wrong or has expired' }), 'code');
  assert.equal(at('verify', { status: 401, message: 'That code is wrong or has expired' }), 'code');
  assert.equal(at('signup', { status: 400, message: 'Enter a valid email address' }), 'email');
  assert.equal(at('signup', { status: 400, message: 'Use a password of at least 8 characters' }), 'password');
  assert.equal(at('change', { status: 403, message: 'That isn’t your current password', code: 'wrong_password' }), 'current');
  assert.equal(at('change', { status: 400, message: 'Use a password of at least 8 characters' }), 'password');
  assert.equal(at('change', { status: 401, message: 'Please sign in again', code: 'auth' }), 'form');
  assert.equal(at('signin', { status: 429, message: 'Too many tries.' }), 'form');
  assert.equal(at('forgot', { status: 503, message: 'Not switched on yet.' }), 'form');
});

test('an existing account offers sign in; no connection says so', () => {
  assert.deepEqual(emailFormError('signup', { status: 409, message: 'x', code: 'exists' }), { at: 'email', message: 'This email already has an account.', offerSignIn: true });
  assert.deepEqual(emailFormError('signin', null), { at: 'form', message: OFFLINE_MESSAGE });
});

test('technical errors become plain words, our own messages stay', () => {
  assert.equal(errorText(new TypeError('Failed to fetch')), OFFLINE_MESSAGE);
  assert.equal(errorText(new TypeError('Network request failed')), OFFLINE_MESSAGE);
  assert.equal(errorText(new TypeError('r.create is not a function')), 'Please try again.');
  assert.equal(errorText(undefined), 'Please try again.');
  assert.equal(errorText(new Error('Purchases are not set up yet.')), 'Purchases are not set up yet.');
});
