import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isSameAccount, isWanted } from '../src/lib/owner.ts';

test('an answer about another account, or after signing out, is ignored', () => {
  assert.equal(isSameAccount({ userId: 'a' }, { userId: 'a' }), true);
  assert.equal(isSameAccount({ userId: 'b' }, { userId: 'a' }), false);
  assert.equal(isSameAccount({ userId: null }, { userId: 'a' }), false);
  assert.equal(isSameAccount({ userId: null }, {}), false);
});

test('a stencil is dropped once cancelled or once its account signed out', () => {
  assert.equal(isWanted([{ requestId: 'r1' }], 'r1'), true);
  assert.equal(isWanted([{ requestId: 'r1', cancelled: false }], 'r1'), true);
  assert.equal(isWanted([{ requestId: 'r1', cancelled: true }], 'r1'), false);
  assert.equal(isWanted([], 'r1'), false);
});
