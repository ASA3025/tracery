import { test } from 'node:test';
import assert from 'node:assert/strict';

import { matches, rowsOf, searchCollections, searchStencils } from '../src/lib/search.ts';
import type { Stencil } from '../src/lib/types.ts';

test('search ignores case, accents and word order; empty finds everything', () => {
  assert.ok(matches('ROSE', 'Fine line rosé'));
  assert.ok(matches('sam client', 'Client: Sam'));
  assert.ok(matches('  rose ', 'Roses'));
  assert.ok(matches('', 'anything'));
  assert.ok(!matches('rose lion', 'Roses'));
});

test('collections come back A to Z, numbers in order, without changing the original list', () => {
  const list = ['Flash 10', 'roses', 'Flash 2', 'Animals'].map((name) => ({ id: name, name }));
  assert.deepEqual(searchCollections(list, '').map((c) => c.name), ['Animals', 'Flash 2', 'Flash 10', 'roses']);
  assert.deepEqual(searchCollections(list, 'flash').map((c) => c.name), ['Flash 2', 'Flash 10']);
  assert.equal(list[0].name, 'Flash 10');
});

test('stencils are found by name or by the words in a lettering piece', () => {
  const list = [{ name: 'Lion' }, { name: 'Mum', lettering: { text: 'Mum\n1962' } }] as Stencil[];
  assert.deepEqual(searchStencils(list, '1962').map((s) => s.name), ['Mum']);
  assert.deepEqual(searchStencils(list, 'lio').map((s) => s.name), ['Lion']);
});

test('grid rows', () => {
  assert.deepEqual(rowsOf([1, 2, 3]), [[1, 2], [3]]);
  assert.deepEqual(rowsOf([]), []);
});
