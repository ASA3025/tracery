import { test } from 'node:test';
import assert from 'node:assert/strict';

import { alignmentMarks, layoutSheets, partOfPicture, printable, sheetsHtml, WHOLE } from '../src/lib/sheets.ts';
import { bendMesh, bendPoint, coverChange, flatBend, GRID, radiusAlong, wrapAt, wrapPoint } from '../src/lib/warp.ts';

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

test('wrap keeps the middle true size and squeezes in towards the sides', () => {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  // Edges move inwards, the centre stays put, lengths along the limb are kept.
  assert.ok(wrapPoint({ x: 0, y: 0.2 }, 0.8).x > 0.05);
  assert.ok(wrapPoint({ x: 1, y: 0.2 }, 0.8).x < 0.95);
  assert.ok(near(wrapPoint({ x: 0.5, y: 0.2 }, 0.8).x, 0.5));
  assert.ok(near(wrapPoint({ x: 0, y: 0.2 }, 0.8).y, 0.2));
  // Near the middle the scale is ~1; towards the edge it is squeezed more.
  const mid = wrapPoint({ x: 0.51, y: 0.5 }, 0.8).x - 0.5;
  const edge = wrapPoint({ x: 1, y: 0.5 }, 0.8).x - wrapPoint({ x: 0.99, y: 0.5 }, 0.8).x;
  assert.ok(mid > 0.0099 && edge < mid * 0.7);
  // Limb running across the stencil (angle 90°): the squeeze is vertical instead.
  const side = wrapPoint({ x: 0, y: 0 }, { curve: 0.8, angle: Math.PI / 2, aspect: 1 });
  assert.ok(near(side.x, 0) && side.y > 0.05);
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

import { alphaBounds, glyphBounds, letteringLines, placeLine } from '../src/lib/lettering.ts';

test('lettering: straight line is centred and evenly spaced', () => {
  const p = placeLine([10, 20, 10], 5, 0);
  assert.deepEqual(p.map((g) => g.x), [-25, -10, 15]);
  assert.ok(p.every((g) => g.y === 0 && g.rot === 0));
});

test('lettering: arch up curves the ends down and tilts them outward; dip mirrors it', () => {
  const up = placeLine([10, 10, 10, 10, 10], 0, 90);
  const down = placeLine([10, 10, 10, 10, 10], 0, -90);
  assert.ok(up[0].y > up[2].y + 1 && up[4].y > up[2].y + 1, 'ends lower than middle');
  assert.ok(up[0].rot < 0 && up[4].rot > 0);
  for (let i = 0; i < 5; i++) {
    assert.ok(Math.abs(up[i].y + down[i].y) < 1e-9 && Math.abs(up[i].rot + down[i].rot) < 1e-9);
    assert.ok(Math.abs(up[i].x - down[i].x) < 1e-9);
  }
  // symmetric about the middle
  assert.ok(Math.abs(up[0].rot + up[4].rot) < 1e-9);
  // total turn matches the arch: first to last glyph centre spans 4/5 of 90°
  assert.ok(Math.abs(up[4].rot - up[0].rot - (Math.PI / 2) * 0.8) < 1e-9);
});

test('lettering: bounds cover glyphs, lines and empty text', () => {
  const p = placeLine([10, 10], 0, 0);
  const b = glyphBounds(p, [10, 10], 8, 2, 1)!;
  assert.deepEqual(b, { x: -11, y: -9, width: 22, height: 12 });
  assert.equal(glyphBounds([], [], 8, 2, 1), null);
  assert.deepEqual(letteringLines(' Mum \n\n 1962 \na\nb\nc'), ['Mum', '1962', 'a', 'b']);
});

test('lettering: alpha crop finds the inked pixels', () => {
  const w = 5, h = 4, px = new Uint8Array(w * h * 4);
  px[(1 * w + 2) * 4 + 3] = 255;
  px[(2 * w + 3) * 4 + 3] = 255;
  assert.deepEqual(alphaBounds(px, w, h), { x: 2, y: 1, width: 2, height: 2 });
  assert.equal(alphaBounds(new Uint8Array(16), 2, 2), null);
});

test('lettering arc warp: arch keeps the baseline length, dip keeps the letter tops apart', async () => {
  const { arcWarp } = await import('../src/lib/lettering.ts');
  const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;
  assert.equal(arcWarp(100, 0, 20), null);
  const up = arcWarp(100, 90, 20)!;
  // Middle stays put; the ends come down and in; the baseline keeps its length (arc of 90°).
  assert.ok(near(up(0, 0).x, 0) && near(up(0, 0).y, 0));
  const r = 100 / (Math.PI / 2);
  assert.ok(near(up(50, 0).x, r * Math.sin(Math.PI / 4)) && up(50, 0).y > 0);
  assert.ok(near(up(-50, 0).x, -up(50, 0).x) && near(up(-50, 0).y, up(50, 0).y));
  // Letter tops (y < 0) fan out on an arch.
  assert.ok(up(50, -20).x - up(-50, -20).x > up(50, 0).x - up(-50, 0).x);
  const dip = arcWarp(100, -90, 20)!;
  assert.ok(near(dip(0, 0).y, 0) && dip(50, 0).y < 0);
  // On a dip the tops are kept apart (no crushing): the span near the top matches the arc length's chord.
  const topSpan = dip(50, -15).x - dip(-50, -15).x;
  assert.ok(topSpan > 0.85 * 2 * r * Math.sin(Math.PI / 4));
});

test('arm-sized wrap never draws past the arm edges, and the edges follow the taper', () => {
  const wrap = { radius: 0.35, taper: 0.3, angle: 0, aspect: 1.2 };
  assert.ok(radiusAlong(wrap, 0.5) > radiusAlong(wrap, -0.5));
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 20; j++) {
      const { pt, seen } = wrapAt({ x: i / 20, y: j / 20 }, wrap);
      const along = (j / 20 - 0.5) * 1.2;
      const edge = radiusAlong(wrap, along);
      if (seen > 0) assert.ok(Math.abs(pt.x - 0.5) <= edge + 1e-9);
    }
  }
  // The far sides of a design wider than the arm go round the back, out of sight.
  assert.equal(wrapAt({ x: 0, y: 0.5 }, { radius: 0.2, angle: 0, aspect: 1 }).seen, 0);
});

test('skin preview: a stencil placed on the photo stays on the same skin when the box changes size', () => {
  const photo = { w: 2400, h: 1600 }; // landscape, so a tall box crops its sides
  const tall = { w: 360, h: 470 };
  const short = { w: 360, h: 300 };
  /** A point on the box, as a point on the photo. */
  const onPhoto = (box: typeof tall, p: { x: number; y: number }) => {
    const fit = Math.max(box.w / photo.w, box.h / photo.h);
    return [photo.w / 2 + (p.x - box.w / 2) / fit, photo.h / 2 + (p.y - box.h / 2) / fit].map(Math.round);
  };
  const there = coverChange(photo, tall, short);
  const at = { x: 90, y: 400 };
  assert.deepEqual(onPhoto(short, there.move(at)), onPhoto(tall, at));
  assert.ok(there.k < 1);
  const back = coverChange(photo, short, tall);
  assert.ok(Math.abs(back.k * there.k - 1) < 1e-9);
});

test('the clean preview shows the whole photo with the design on the same bit of skin', () => {
  const photo = { w: 4000, h: 3000 };
  const box = { w: 360, h: 420 }; // filled: the photo's sides are cropped
  const view = { w: 390, h: 700 };
  const { k, move } = coverChange(photo, box, view, 'contain');
  // The photo's own corner lands on the letterboxed photo's corner.
  const cover = 420 / 3000, contain = 390 / 4000;
  const corner = move({ x: 180 - 2000 * cover, y: 210 - 1500 * cover });
  assert.ok(Math.abs(corner.x) < 1e-9);
  assert.ok(Math.abs(corner.y - (350 - 1500 * contain)) < 1e-9);
  assert.ok(Math.abs(k - contain / cover) < 1e-9);
});

test('only the drawn part of the picture is printed, in the right place when mirrored', () => {
  const near = (a: object, b: object) => assert.deepEqual(Object.values(a).map((v) => +v.toFixed(6)), Object.values(b));
  // Lines cover 0.1–0.7 across and 0.2–0.9 down: the border is wider on the right.
  const drawn = { x: 0.1, y: 0.2, w: 0.6, h: 0.7 };
  near(partOfPicture(drawn, WHOLE), drawn);
  near(partOfPicture(drawn, WHOLE, true), drawn);
  // The left half of a mirrored print comes from the right half of the design, never from the border.
  const left = { x: 0, y: 0, w: 0.5, h: 1 };
  near(partOfPicture(drawn, left), { x: 0.1, y: 0.2, w: 0.3, h: 0.7 });
  near(partOfPicture(drawn, left, true), { x: 0.4, y: 0.2, w: 0.3, h: 0.7 });
});
