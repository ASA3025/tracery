import assert from 'node:assert/strict';
import { test } from 'node:test';

import { passwordStrength } from '../src/lib/password.ts';

const label = (p: string, email?: string) => passwordStrength(p, email).label;

test('under 8 characters is too short, whatever is in it', () => {
  assert.equal(label(''), 'Too short');
  assert.equal(label('aB3$xY!'), 'Too short');
});

test('guessable passwords are weak even with every kind of character', () => {
  for (const p of ['Password123!', 'P4ssw0rd1', '12345678', 'hgfedcba', 'aaaaaaaaaaaa', 'Tattoo2026!']) assert.equal(label(p), 'Weak', p);
});

test('a password built on the email name is weak', () => {
  assert.equal(label('inkbyjoX12', 'inkbyjo@example.com'), 'Weak');
  assert.notEqual(label('inkbyjoX12', 'other@example.com'), 'Weak');
});

test('longer and more varied passwords climb the bar', () => {
  assert.equal(label('kwzmtrpb'), 'Weak');
  assert.equal(label('kwzmtrP4'), 'Fair');
  assert.equal(label('kwzmtrP4!'), 'Good');
  assert.equal(label('kwzmtrP4!vnq'), 'Strong');
  assert.equal(label('river candle otter moss'), 'Strong');
});
