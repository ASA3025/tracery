import './helpers.js';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';

import { stencilPrompt } from '../src/engine/gemini.js';
import { bestDrawing, makeStencilImage } from '../src/engine/index.js';
import { boldenDots, cleanAiDrawing, fillPinholes, greyShare, inkMask, openSolidAreas, UnusableDrawing } from '../src/engine/postprocess.js';
import { dilate, dilateKeepGaps, inkRatio, maskToPng, removeSpecks, type Mask } from '../src/engine/raster.js';
import { trace } from '../src/engine/tracer.js';
import { watermark } from '../src/engine/watermark.js';
import { blankDrawing, dottedDrawing, greyDrawing, sampleDrawing, samplePhoto, solidDrawing } from './helpers.js';

test('tracer draws lines on a photo and leaves flat areas as paper', async () => {
  const mask = await trace(await samplePhoto(), { style: 'outline', weight: 'Medium', portrait: false });
  const r = inkRatio(mask);
  assert.ok(r > 0.01 && r < 0.3, `ink ratio ${r}`);
  assert.ok(Math.max(mask.width, mask.height) >= 1000, 'output is upscaled for print (cropped to the drawing)');
});

test('shaded tracing adds more ink than outline', async () => {
  const photo = await samplePhoto();
  const outline = inkRatio(await trace(photo, { style: 'outline', weight: 'Medium', portrait: false }));
  const shaded = inkRatio(await trace(photo, { style: 'shaded', weight: 'Medium', portrait: false }));
  assert.ok(shaded > outline);
});

test('AI drawing clean-up thickens lines with the chosen weight', async () => {
  const drawing = await sampleDrawing();
  const fine = inkRatio(await cleanAiDrawing(drawing, 'Fine'));
  const bold = inkRatio(await cleanAiDrawing(drawing, 'Bold'));
  assert.ok(bold > fine * 1.3, `fine ${fine} bold ${bold}`);
});

test('a blank AI answer is rejected so the tracer takes over', async () => {
  await assert.rejects(cleanAiDrawing(await blankDrawing(), 'Medium'), UnusableDrawing);
});

test('speck removal and dilation', () => {
  const data = new Uint8Array(100);
  data[0] = 1; // speck
  for (let i = 40; i < 50; i++) data[i] = 1; // line of 10
  const m = removeSpecks({ data, width: 10, height: 10 }, 5);
  assert.equal(m.data[0], 0);
  assert.equal(m.data[45], 1);
  assert.ok(inkRatio(dilate(m, 1)) > inkRatio(m));
});

test('PNG output is black on transparent, and watermarking keeps the size', async () => {
  const mask = await cleanAiDrawing(await sampleDrawing(), 'Medium');
  const png = await maskToPng(mask);
  const meta = await sharp(png).metadata();
  assert.equal(meta.channels, 4);
  const wm = await watermark(png);
  const wmMeta = await sharp(wm).metadata();
  assert.equal(wmMeta.width, meta.width);
  assert.notDeepEqual(wm, png);
});

test('prompts ask for dotted shading guides (Outline) and hatching instead of solid black (Shaded)', () => {
  const outline = stencilPrompt({ style: 'outline', weight: 'Medium', portrait: false });
  const shaded = stencilPrompt({ style: 'shaded', weight: 'Medium', portrait: false });
  assert.match(outline, /DOTTED lines/);
  assert.doesNotMatch(outline, /cross-hatching/);
  assert.match(shaded, /cross-hatching/);
  assert.match(shaded, /Never fill any area with solid black/);
});

const countBlobs = (m: Mask) => {
  // Number of separate ink pieces along the middle row.
  const y = m.height >> 1;
  let n = 0;
  for (let x = 1; x < m.width; x++) if (m.data[y * m.width + x] && !m.data[y * m.width + x - 1]) n++;
  return n;
};

test('dotted guides survive clean-up as separate dots at every weight', async () => {
  const drawing = await dottedDrawing();
  for (const weight of ['Fine', 'Medium', 'Bold'] as const) {
    const m = await cleanAiDrawing(drawing, weight);
    assert.ok(countBlobs(m) >= 30, `${weight}: ${countBlobs(m)} dots left`);
  }
});

test('thickening keeps a minimum white gap between close lines', () => {
  const w = 20;
  const data = new Uint8Array(w);
  data[5] = 1;
  data[11] = 1; // 5 px of paper between them
  const m = dilateKeepGaps({ data, width: w, height: 1 }, 3, 4);
  let gap = 0;
  for (let x = 6; x < 11; x++) gap += m.data[x] ? 0 : 1;
  assert.ok(gap >= 4, `gap ${gap}`);
  assert.equal(m.data[2], 1, 'grows freely on the open side');
});

test('solid black areas become hatching (Shaded) or an outline (Outline); small dots stay solid', async () => {
  const drawing = await solidDrawing();
  const shaded = await cleanAiDrawing(drawing, 'Medium', 'shaded');
  const outline = await cleanAiDrawing(drawing, 'Medium', 'outline');
  const centre = (m: Mask) => {
    // Ink share in a 100 px box in the middle of the big disc.
    let ink = 0;
    const cx = m.width >> 1;
    const cy = m.height >> 1;
    for (let y = cy - 50; y < cy + 50; y++) for (let x = cx - 50; x < cx + 50; x++) ink += m.data[y * m.width + x];
    return ink / 10000;
  };
  assert.ok(centre(shaded) > 0.2 && centre(shaded) < 0.7, `shaded centre ${centre(shaded)}`);
  assert.ok(centre(outline) < 0.02, `outline centre ${centre(outline)}`);
  // A pupil-sized dot stays solid; a big disc is opened up.
  const w = 1000;
  const data = new Uint8Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    if ((x - 100) ** 2 + (y - 100) ** 2 <= 100) data[y * w + x] = 1;
    if ((x - 500) ** 2 + (y - 500) ** 2 <= 150 ** 2) data[y * w + x] = 1;
  }
  const { mask } = openSolidAreas({ data, width: w, height: w }, 'outline');
  assert.equal(mask.data[100 * w + 100], 1, 'pupil kept');
  assert.equal(mask.data[500 * w + 500], 0, 'big disc opened');
});

test('Shaded fills solid areas with clean parallel lines that follow the strokes around them, not a speckled grid', () => {
  // Horizontal hatch strokes with a solid block in the middle (where strokes merged).
  const w = 600;
  const data = new Uint8Array(w * w);
  for (let y = 100; y < 500; y++) for (let x = 50; x < 550; x++) if (y % 12 < 4) data[y * w + x] = 1;
  for (let y = 200; y < 400; y++) for (let x = 200; x < 400; x++) data[y * w + x] = 1;
  const { mask } = openSolidAreas({ data, width: w, height: w }, 'shaded');
  // Inside the block every row is either all ink or all paper: horizontal lines, no grid of dots.
  let mixedRows = 0, inkRows = 0;
  for (let y = 230; y < 370; y++) {
    let ink = 0;
    for (let x = 230; x < 370; x++) ink += mask.data[y * w + x];
    if (ink === 140) inkRows++;
    else if (ink) mixedRows++;
  }
  assert.equal(mixedRows, 0, 'rows are uniform');
  assert.ok(inkRows > 15 && inkRows < 70, `ink rows ${inkRows}`);
});

test('Shaded opens black gaps in hair with strands that curve with the hair, not a straight-ruled block', () => {
  // Hair strokes on circles around the top-left corner, with a black gap (40 px wide) between two locks.
  const w = 800;
  const data = new Uint8Array(w * w);
  const inGap = (r: number) => r > 480 && r < 520;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const r = Math.hypot(x, y);
    if (r > 300 && r < 700 && (inGap(r) || r % 12 < 6)) data[y * w + x] = 1;
  }
  const { mask } = openSolidAreas({ data, width: w, height: w }, 'shaded');
  let ink = 0, all = 0, along = 0, across = 0;
  for (let y = 60; y < w; y++) for (let x = 60; x < w; x++) {
    const r = Math.hypot(x, y);
    if (r <= 484 || r >= 516) continue;
    const at = (d: number, dx: number, dy: number) => mask.data[Math.round(y + dy * d) * w + Math.round(x + dx * d)];
    const v = mask.data[y * w + x];
    all++;
    ink += v;
    // Colour changes 5 px further along the hair, and 5 px across it.
    if (at(5, -y / r, x / r) !== v) along++;
    if (at(5, x / r, y / r) !== v) across++;
  }
  assert.ok(ink / all > 0.4 && ink / all < 0.85, `reads as dark hair, neither solid nor a white patch: ${ink / all}`);
  assert.ok(across > 4 * along, `strands run along the hair: ${along} changes along, ${across} across`);
  // Outside the gap the drawing is untouched.
  for (let i = 0; i < data.length; i++) if (!inGap(Math.hypot(i % w, (i / w) | 0)) && data[i] !== mask.data[i]) assert.fail('strokes changed outside the gap');
});

test('crowded cross-hatching (black with white pinholes) counts as solid; real gaps stay open', () => {
  const w = 200;
  const data = new Uint8Array(w * w).fill(1);
  for (let y = 5; y < 195; y += 5) for (let x = 5; x < 195; x += 5) data[y * w + x] = 0; // 1 px pinholes
  for (let y = 0; y < w; y++) for (let x = 90; x < 110; x++) data[y * w + x] = 0; // a 20 px wide white band
  const filled = fillPinholes({ data, width: w, height: w });
  assert.equal(filled.data[5 * w + 5], 1, 'pinhole filled');
  assert.equal(filled.data[100 * w + 100], 0, 'band stays white');
});

test('grey shading is detected, and such a drawing is redrawn once', async () => {
  assert.ok((await greyShare(await sampleDrawing())) < 0.005);
  assert.ok((await greyShare(await greyDrawing())) > 0.05);
  let calls = 0;
  const draw = async () => (++calls === 1 ? greyDrawing() : sampleDrawing());
  const r = await makeStencilImage(await samplePhoto(), { style: 'outline', weight: 'Medium', portrait: false }, true, draw);
  assert.equal(calls, 2);
  assert.equal(r.engine, 'ai');
  calls = 0;
  await makeStencilImage(await samplePhoto(), { style: 'outline', weight: 'Medium', portrait: false }, true, async () => (++calls, sampleDrawing()));
  assert.equal(calls, 1, 'clean drawings are not redrawn');
});

test('dots grow one extra step, lines do not', () => {
  const w = 60;
  const data = new Uint8Array(w * w);
  for (let y = 28; y < 32; y++) for (let x = 10; x < 14; x++) data[y * w + x] = 1; // 4x4 dot
  for (let y = 10; y < 50; y++) for (let x = 40; x < 43; x++) data[y * w + x] = 1; // long line
  const out = boldenDots({ data, width: w, height: w });
  assert.equal(out.data[30 * w + 9], 1, 'dot grew');
  assert.equal(out.data[30 * w + 39], 0, 'line unchanged');
});

test('several drawings: the judge picks one, a missing object triggers one more drawing, a judge failure is harmless', async () => {
  const photo = await samplePhoto();
  const opts = { style: 'outline', weight: 'Medium', portrait: false } as const;
  const drawings = [await sampleDrawing(), await dottedDrawing(), await sampleDrawing()];
  let calls = 0;
  const draw = async () => drawings[calls++ % 3];

  let judged: number[] = [];
  const r1 = await bestDrawing(photo, opts, draw, async (_p, ds) => (judged.push(ds.length), { best: 1, missing: [] }), 2);
  assert.equal(calls, 2);
  assert.deepEqual(judged, [2]);
  assert.equal(r1.png, drawings[1]);

  calls = 0;
  judged = [];
  await bestDrawing(photo, opts, draw, async (_p, ds) => (judged.push(ds.length), { best: 0, missing: judged.length === 1 ? ['helmet'] : [] }), 2);
  assert.equal(calls, 3, 'one extra drawing when the pick leaves something out');
  assert.deepEqual(judged, [2, 3]);

  calls = 0;
  judged = [];
  await bestDrawing(photo, opts, draw, async (_p, ds) => (judged.push(ds.length), { best: 0, missing: [], likeness: judged.length > 1 }), 2);
  assert.equal(calls, 3, 'one extra drawing when the pick changes the face (gaze, angle, expression)');
  assert.deepEqual(judged, [2, 3]);

  calls = 0;
  const r3 = await bestDrawing(photo, opts, draw, async () => { throw new Error('judge down'); }, 2);
  assert.equal(r3.png, drawings[0]);

  calls = 0;
  const grey = await greyDrawing();
  const r4 = await bestDrawing(photo, opts, async () => (calls++ === 0 ? grey : drawings[0]), async () => ({ best: 0, missing: [] }), 2);
  assert.equal(r4.png, drawings[0], 'grey drawings never win over clean ones');
});

test('Simple detail asks for fewer lines, Detailed keeps the full shading map', () => {
  const detailed = stencilPrompt({ style: 'outline', weight: 'Medium', portrait: false, detail: 'detailed' });
  const simple = stencilPrompt({ style: 'outline', weight: 'Medium', portrait: false, detail: 'simple' });
  assert.ok(!/SIMPLE stencil/.test(detailed));
  assert.ok(/SIMPLE stencil/.test(simple) && /few dotted lines/.test(simple) && !/full shading map/.test(simple));
  assert.ok(/deepest shadow/.test(stencilPrompt({ style: 'shaded', weight: 'Medium', portrait: false, detail: 'simple' })));
});

test('Simple tracer still draws the subject', async () => {
  const simple = inkRatio(await trace(await samplePhoto(), { style: 'outline', weight: 'Medium', portrait: false, detail: 'simple' }));
  assert.ok(simple > 0.005, `simple ink ${simple}`);
});

test('portrait prompts ask for the same gaze and tone-following shading; portrait dots stay fine', async () => {
  const outline = stencilPrompt({ style: 'outline', weight: 'Fine', portrait: true, detail: 'detailed' });
  const shaded = stencilPrompt({ style: 'shaded', weight: 'Fine', portrait: true, detail: 'detailed' });
  for (const p of [outline, shaded]) assert.ok(/same direction as in the photo/.test(p));
  // Outline is a light guide: shadow borders only, never filled with dots (arun, 21 Dec).
  assert.ok(/border of each main shadow shape/.test(outline) && /eye sockets/.test(outline));
  assert.ok(/Do not fill shadow areas with dots/.test(outline) && !/full shading map/.test(outline));
  assert.ok(/follow how dark the photo is/.test(shaded) && /cross-hatching/.test(shaded));
  assert.ok(!/bold rows/.test(outline));
});

test('grey washes the AI leaves behind (background, soft shadow) are not ink; lines and pupils are', async () => {
  const w = 400, h = 400;
  const px = new Uint8Array(w * h).fill(255);
  for (let y = 20; y < 180; y++) for (let x = 20; x < 180; x++) px[y * w + x] = 140; // grey wash patch
  for (let y = 250; y < 350; y++) for (let x = 200; x < 203; x++) px[y * w + x] = 120; // thin grey-ish line
  for (let y = 300; y < 312; y++) for (let x = 300; x < 312; x++) px[y * w + x] = 10; // solid pupil
  const m = await inkMask({ data: px, width: w, height: h });
  let wash = 0;
  for (let y = 40; y < 160; y++) for (let x = 40; x < 160; x++) wash += m.data[y * w + x];
  assert.equal(wash, 0, 'inside of a wash is not ink');
  assert.equal(m.data[300 * w + 201], 1, 'thin line kept');
  assert.equal(m.data[306 * w + 306], 1, 'pupil kept');
});
