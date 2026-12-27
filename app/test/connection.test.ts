import { test } from 'node:test';
import assert from 'node:assert/strict';

import { connectionNote, type Probe } from '../src/lib/connection.ts';

const probe = (p: Partial<Probe>) => connectionNote({ stage: 'drawing', tookMs: 200, elapsedMs: 12_000, previous: null, ...p });

test('no message while a stencil is drawn at the usual speed', () => {
  assert.equal(probe({}), null);
  assert.equal(probe({ elapsedMs: 26_000 }), null);
});

test('slow internet: photo still sending, slow answers, or a slow download', () => {
  assert.match(probe({ stage: 'sending' })!.body, /photo is still sending/);
  assert.match(probe({ tookMs: 4000 })!.title, /internet is slow/);
  assert.match(probe({ stage: 'ready', previous: 'ready' })!.body, /still downloading/);
  assert.match(probe({ stage: null })!.title, /no internet/);
});

test('a stencil that has only just finished is not called slow', () => {
  assert.equal(probe({ stage: 'ready', previous: 'drawing' }), null);
});

test('slow drawing is not blamed on the internet', () => {
  assert.match(probe({ elapsedMs: 50_000 })!.body, /internet is fine/);
});
