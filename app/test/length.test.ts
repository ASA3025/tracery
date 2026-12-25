import { test } from 'node:test';
import assert from 'node:assert/strict';

import { lengthInput, parseLength, stepLength } from '../src/lib/length.ts';

const R = { min: 2, max: 80 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('a tap moves half a centimetre or a quarter inch', () => {
  near(stepLength(12, 1, 'cm', R), 12.5);
  near(stepLength(12.3, -1, 'cm', R), 11.8);
  near(stepLength(2.54 * 4, 1, 'in', R), 2.54 * 4.25);
});

test('inch steps do not drift', () => {
  let cm = 2.54 * 4;
  for (let i = 0; i < 20; i++) cm = stepLength(cm, 1, 'in', R);
  assert.equal(lengthInput(cm, 'in'), '9');
});

test('fast steps land on whole sizes and move on from them', () => {
  near(stepLength(12.5, 1, 'cm', R, true), 13);
  near(stepLength(13, 1, 'cm', R, true), 14);
  near(stepLength(12.5, -1, 'cm', R, true), 12);
  near(stepLength(12, -1, 'cm', R, true), 11);
  near(stepLength(2.54 * 4.25, 1, 'in', R, true), 2.54 * 4.5);
});

test('steps stop at the limits, both ways and in both units', () => {
  for (const units of ['cm', 'in'] as const) {
    let cm = 12;
    for (let i = 0; i < 200; i++) cm = stepLength(cm, 1, units, R, true);
    assert.equal(cm, 80);
    assert.ok(stepLength(cm, -1, units, R) < 80);
    for (let i = 0; i < 200; i++) cm = stepLength(cm, -1, units, R, true);
    assert.equal(cm, 2);
    assert.ok(stepLength(cm, 1, units, R) > 2);
  }
});

test('typed sizes: decimals, commas and inches', () => {
  assert.deepEqual(parseLength('34', 'cm', R), { cm: 34 });
  assert.deepEqual(parseLength(' 12,5 ', 'cm', R), { cm: 12.5 });
  const r = parseLength('3.25', 'in', R);
  assert.ok('cm' in r);
  near(r.cm, 8.255);
});

test('the limits as shown can be typed, in both units', () => {
  for (const units of ['cm', 'in'] as const) {
    assert.deepEqual(parseLength(lengthInput(80, units), units, R), { cm: 80 });
    const lo = parseLength(lengthInput(2, units), units, R);
    assert.ok('cm' in lo && lo.cm >= 2 && lo.cm < 2.01);
  }
});

test('out of range or not a number is explained, not changed', () => {
  assert.deepEqual(parseLength('95', 'cm', R), { error: 'Too big. The largest is 80 cm.' });
  assert.deepEqual(parseLength('1', 'cm', R), { error: 'Too small. The smallest is 2 cm.' });
  assert.deepEqual(parseLength('40', 'in', R), { error: 'Too big. The largest is 31.5 in.' });
  assert.deepEqual(parseLength('0.5', 'in', R), { error: 'Too small. The smallest is 0.79 in.' });
  for (const bad of ['', '.', '1.2.3', 'abc', '-5']) assert.ok('error' in parseLength(bad, 'cm', R), bad);
});
