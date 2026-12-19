import { test } from 'node:test';
import assert from 'node:assert/strict';

import { alignmentMarks, layoutSheets, printable, sheetsHtml } from '../src/lib/sheets.ts';
import { bendMesh, bendPoint, flatBend, GRID, wrapPoint } from '../src/lib/warp.ts';

const A4 = { name: 'A4', widthCm: 21, heightCm: 29.7 };

test('small piece fits on one sheet', () => {
  const l = layoutSheets(10, 15, A4);
  assert.equal(l.tiles.length, 1);
  assert.deepEqual([l.tiles[0].w, l.tiles[0].h], [10, 15]);
});

test('big piece splits with overlap and covers everything', () => {
  const artW = 40, artH = 60;
  const l = layoutSheets(artW, artH, A4);
  const { w, h } = printable(A4);
  assert.ok(l.cols >= 3 && l.rows >= 3);
  for (let c = 1; c < l.cols; c++) {
    const prev = l.tiles[c - 1], cur = l.tiles[c];
    assert.ok(prev.x + w - cur.x >= 1.5 - 1e-6, 'columns overlap by at least 1.5 cm');
  }
  const last = l.tiles[l.tiles.length - 1];
  assert.ok(Math.abs(last.x + last.w - artW) < 1e-6 && Math.abs(last.y + last.h - artH) < 1e-6);
  assert.ok(l.tiles.every((t) => t.w <= w + 1e-6 && t.h <= h + 1e-6));
  assert.equal(l.tiles[l.cols + 1].label, 'B2');
  // every mark sits inside the overlap of the sheets either side of its seam
  for (const m of alignmentMarks(l, artW, artH)) {
    const holders = l.tiles.filter((t) => m.x >= t.x && m.x <= t.x + t.w && m.y >= t.y && m.y <= t.y + t.h);
    assert.ok(holders.length >= 2, `mark ${m.x},${m.y} is on ${holders.length} sheets`);
  }
});

test('html has one page per sheet and escapes the title', () => {
  const html = sheetsHtml({ src: () => 'data:,', artW: 40, artH: 30, paper: A4, title: '<rose>' });
  const n = layoutSheets(40, 30, A4).tiles.length;
  assert.equal(html.split('<section class="sheet">').length - 1, n);
  assert.ok(html.includes('&lt;rose&gt;'));
});

test('flat bend is the identity, taper narrows one end', () => {
  const b = flatBend();
  for (const [u, v] of [[0, 0], [0.3, 0.7], [1, 1]]) {
    const p = bendPoint(b, u, v);
    assert.ok(Math.abs(p.x - u) < 1e-9 && Math.abs(p.y - v) < 1e-9);
  }
  b.taper = 1;
  const top = bendPoint(b, 1, 0).x - bendPoint(b, 0, 0).x;
  const bottom = bendPoint(b, 1, 1).x - bendPoint(b, 0, 1).x;
  assert.ok(top > 0.99 && bottom < 0.5);
});

test('bend passes through dragged handles', () => {
  const b = flatBend();
  b.handles[1 * GRID + 2] = { x: 0.1, y: -0.05 };
  const p = bendPoint(b, 2 / 3, 1 / 3);
  assert.ok(Math.abs(p.x - (2 / 3 + 0.1)) < 1e-9 && Math.abs(p.y - (1 / 3 - 0.05)) < 1e-9);
});

test('wrap keeps edges and compresses towards them', () => {
  assert.ok(Math.abs(wrapPoint({ x: 0, y: 0 }, 0.8).x) < 1e-9);
  assert.ok(Math.abs(wrapPoint({ x: 1, y: 0 }, 0.8).x - 1) < 1e-9);
  assert.ok(wrapPoint({ x: 0.9, y: 0 }, 0.8).x > 0.9);
  const m = bendMesh(flatBend(), 8);
  assert.equal(m.pos.length, 81);
  assert.equal(m.indices.length, 8 * 8 * 6);
});

test('join guides: cut line on one side of each seam, ticks on the other', () => {
  const html = sheetsHtml({ src: () => 'data:,', artW: 40, artH: 50, paper: A4, title: 'zeus' });
  const l = layoutSheets(40, 50, A4);
  const seams = (l.cols - 1) * l.rows + (l.rows - 1) * l.cols;
  assert.equal(html.split('class="cutl ').length - 1, seams, 'one cut line per seam');
  assert.equal(html.split('class="tick ').length - 1, seams * 2, 'two ticks per seam');
  assert.ok(!sheetsHtml({ src: () => 'data:,', artW: 10, artH: 10, paper: A4, title: 'x' }).includes('class="cutl'));
});
