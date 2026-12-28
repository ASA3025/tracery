import { test } from 'node:test';
import assert from 'node:assert/strict';

import { alphaBounds } from '../src/lib/lettering.ts';

const picture = (w: number, h: number, dots: [number, number, number][]) => {
  const px = new Uint8Array(w * h * 4);
  for (const [x, y, a] of dots) px[(y * w + x) * 4 + 3] = a;
  return px;
};

test('finds the edges of what is drawn', () => {
  assert.deepEqual(alphaBounds(picture(10, 8, [[2, 5, 255], [7, 1, 255], [4, 3, 255]]), 10, 8), { x: 2, y: 1, width: 6, height: 5 });
  assert.deepEqual(alphaBounds(picture(10, 8, [[9, 7, 255]]), 10, 8), { x: 9, y: 7, width: 1, height: 1 });
});

test('ignores nearly invisible pixels and empty pictures', () => {
  assert.deepEqual(alphaBounds(picture(10, 8, [[0, 0, 8], [3, 3, 200]]), 10, 8), { x: 3, y: 3, width: 1, height: 1 });
  assert.equal(alphaBounds(picture(10, 8, []), 10, 8), null);
});
