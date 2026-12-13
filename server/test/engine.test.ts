import './helpers.js';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';

import { cleanAiDrawing, UnusableDrawing } from '../src/engine/postprocess.js';
import { dilate, inkRatio, maskToPng, removeSpecks } from '../src/engine/raster.js';
import { trace } from '../src/engine/tracer.js';
import { watermark } from '../src/engine/watermark.js';
import { blankDrawing, sampleDrawing, samplePhoto } from './helpers.js';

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
