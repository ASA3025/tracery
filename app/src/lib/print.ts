/**
 * True-size printing and export. Stencils are black on white for printing
 * (thermal transfer printers need pure black); the purple is only for screen.
 */
import { ImageFormat, Skia } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { readBase64 } from './files';
import type { Paper, Stencil, Units } from './types';

/** Paper sizes in cm. Thermal transfer paper is US Letter sized. */
export const PAPER_CM: Record<Paper, [number, number]> = {
  A4: [21, 29.7],
  Letter: [21.59, 27.94],
  Thermal: [21.59, 27.94],
};
const PT_PER_CM = 72 / 2.54;
export const MARGIN_CM = 1;

export const formatLength = (cm: number, units: Units) =>
  units === 'cm' ? `${cm.toFixed(1)} cm` : `${(cm / 2.54).toFixed(2)} in`;

export const heightFor = (s: Stencil, widthCm: number) => (widthCm * s.pixelHeight) / s.pixelWidth;

/** Largest width that still fits on the paper inside the margins. */
export function maxWidthCm(s: Stencil, paper: Paper) {
  const [pw, ph] = PAPER_CM[paper];
  const byWidth = pw - 2 * MARGIN_CM;
  const byHeight = ((ph - 2 * MARGIN_CM - 2) * s.pixelWidth) / s.pixelHeight; // 2 cm for the scale check
  return Math.max(1, Math.min(byWidth, byHeight));
}

const fileFor = (s: Stencil) => s.cleanUri ?? s.previewUri;

function html(s: Stencil, png: string, widthCm: number, paper: Paper, mirror: boolean) {
  const [pw, ph] = PAPER_CM[paper];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${pw}cm ${ph}cm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.sheet { width: ${pw}cm; height: ${ph}cm; position: relative; }
.art { position: absolute; top: ${MARGIN_CM}cm; left: 50%; width: ${widthCm}cm; transform: translateX(-50%) ${mirror ? 'scaleX(-1)' : ''}; }
.check { position: absolute; left: ${MARGIN_CM}cm; bottom: ${MARGIN_CM}cm; font: 8pt Helvetica, Arial, sans-serif; color: #000; }
.bar { width: 5cm; height: 0; border-top: 0.5mm solid #000; margin-bottom: 1mm; }
</style></head><body><div class="sheet">
<img class="art" src="data:image/png;base64,${png}" />
<div class="check"><div class="bar"></div>5 cm check: measure this line. Print at 100%, no scaling.</div>
</div></body></html>`;
}

export async function printStencil(s: Stencil, widthCm: number, paper: Paper, mirror: boolean) {
  const png = await readBase64(fileFor(s));
  const [pw, ph] = PAPER_CM[paper];
  await Print.printAsync({ html: html(s, png, widthCm, paper, mirror), width: pw * PT_PER_CM, height: ph * PT_PER_CM });
}

export async function exportPdf(s: Stencil, widthCm: number, paper: Paper, mirror: boolean) {
  const png = await readBase64(fileFor(s));
  const [pw, ph] = PAPER_CM[paper];
  const { uri } = await Print.printToFileAsync({
    html: html(s, png, widthCm, paper, mirror),
    width: pw * PT_PER_CM,
    height: ph * PT_PER_CM,
  });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save stencil PDF' });
}

/** 300 dpi black-on-white PNG at the chosen size, for thermal printer apps. */
export async function exportPng(s: Stencil, widthCm: number, mirror: boolean) {
  const png = await readBase64(fileFor(s));
  const img = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(png));
  if (!img) throw new Error('Could not read the stencil');
  const w = Math.round((widthCm / 2.54) * 300);
  const h = Math.round((w * img.height()) / img.width());
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('white'));
  if (mirror) {
    canvas.translate(w, 0);
    canvas.scale(-1, 1);
  }
  canvas.drawImageRect(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
  const out = surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100);
  const file = new File(Paths.cache, `${s.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'stencil'}-${Math.round(widthCm * 10)}mm.png`);
  if (file.exists) file.delete();
  file.create();
  file.write(out, { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Save stencil PNG' });
}
