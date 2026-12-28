/**
 * True-size printing and export: ink colour, printer type, PNG/JPG/PDF,
 * 4K, and big pieces split across several sheets with alignment marks.
 */
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { drawnPart, encode, loadImage, renderStencil, type Background } from './render';
import { layoutSheets, MARGIN_CM, printable, sheetsHtml, type Part, type SheetPaper } from './sheets';
import type { ExportFormat, Ink, Paper, Printer, Resolution, Stencil, Units } from './types';

/** Paper sizes in cm. Thermal transfer paper is US Letter sized. */
export const PAPER_CM: Record<Paper, [number, number]> = {
  A4: [21, 29.7],
  Letter: [21.59, 27.94],
  Thermal: [21.59, 27.94],
};
export { MARGIN_CM };
const PT_PER_CM = 72 / 2.54;
const DPI = 300;
/** Longest edge we render, to stay inside phone memory for very big pieces. */
const MAX_PX = 8192;

export const PRINTERS: Record<Printer, { name: string; note: string }> = {
  thermal: { name: 'Thermal', note: 'Uses heat, not ink, so the file is black. It comes out purple on stencil paper.' },
  inkjet: { name: 'Inkjet', note: 'Stencil ink in a regular printer. Any line colour.' },
  tablet: { name: 'Tablet', note: 'Transparent PNG to draw over in Procreate or similar.' },
};

export const sheetPaper = (paper: Paper): SheetPaper => ({ name: paper, widthCm: PAPER_CM[paper][0], heightCm: PAPER_CM[paper][1] });

export const formatLength = (cm: number, units: Units) =>
  units === 'cm' ? `${cm.toFixed(1)} cm` : `${(cm / 2.54).toFixed(2)} in`;

/** The design's shape, in stencil pixels. */
export type Art = Pick<Stencil, 'pixelWidth' | 'pixelHeight'>;

/** The design without the clear border round it: this is what gets printed at the chosen width. */
export const artOf = (s: Art, drawn: Part): Art => ({ pixelWidth: s.pixelWidth * drawn.w, pixelHeight: s.pixelHeight * drawn.h });

export const heightFor = (s: Art, widthCm: number) => (widthCm * s.pixelHeight) / s.pixelWidth;

/** Largest width that fits on one sheet. */
export function oneSheetWidthCm(s: Art, paper: Paper) {
  const { w, h } = printable(sheetPaper(paper));
  return Math.max(1, Math.min(w, (h * s.pixelWidth) / s.pixelHeight));
}

/** Biggest piece we let artists print: a full back, split across sheets. */
export const MAX_WIDTH_CM = 80;

export const sheetsFor = (s: Art, widthCm: number, paper: Paper) => layoutSheets(widthCm, heightFor(s, widthCm), sheetPaper(paper));

/** Thermal printers can only print black, whatever ink is chosen for the screen. */
export const printInk = (ink: Ink, printer: Printer): Ink => (printer === 'thermal' ? 'black' : ink);

export type ExportOptions = {
  /** Width of the design itself, edge line to edge line. */
  widthCm: number;
  paper: Paper;
  mirror: boolean;
  ink: Ink;
  printer: Printer;
  resolution: Resolution;
  /** Thicken (+) or thin (−) lines, in 300 dpi pixels. */
  thicken?: number;
};

const fileFor = (s: Stencil) => s.cleanUri ?? s.previewUri;
const slug = (s: Stencil) => s.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'stencil';

async function pagesHtml(s: Stencil, o: ExportOptions) {
  const img = await loadImage(fileFor(s));
  const paper = sheetPaper(o.paper);
  const drawn = drawnPart(img);
  const artH = heightFor(artOf(s, drawn), o.widthCm);
  const pxPerCm = Math.min(DPI / 2.54, MAX_PX / Math.max(o.widthCm, artH));
  const ink = printInk(o.ink, o.printer);
  return sheetsHtml({
    artW: o.widthCm,
    artH,
    paper,
    title: s.name,
    cutLine: o.printer !== 'thermal',
    src: (t) => {
      const tile = renderStencil(
        img,
        t.w * pxPerCm,
        t.h * pxPerCm,
        { ink, mirror: o.mirror, thicken: o.thicken, drawn, crop: { x: t.x / o.widthCm, y: t.y / artH, w: t.w / o.widthCm, h: t.h / artH } },
        'white',
      );
      return `data:image/png;base64,${encode(tile, 'png')}`;
    },
  });
}

const pageSize = (paper: Paper) => ({ width: PAPER_CM[paper][0] * PT_PER_CM, height: PAPER_CM[paper][1] * PT_PER_CM });

export async function printStencil(s: Stencil, o: ExportOptions) {
  await Print.printAsync({ html: await pagesHtml(s, o), ...pageSize(o.paper) });
}

async function share(uri: string, format: ExportFormat) {
  const type = { pdf: ['application/pdf', 'com.adobe.pdf'], png: ['image/png', 'public.png'], jpg: ['image/jpeg', 'public.jpeg'] }[format];
  await Sharing.shareAsync(uri, { mimeType: type[0], UTI: type[1], dialogTitle: `Save stencil ${format.toUpperCase()}` });
}

/** Pixel size of an image export. */
export function exportPixels(s: Art, o: Pick<ExportOptions, 'widthCm' | 'resolution'>) {
  const aspect = s.pixelHeight / s.pixelWidth;
  if (o.resolution === '4k') {
    return aspect >= 1 ? { w: Math.round(4096 / aspect), h: 4096 } : { w: 4096, h: Math.round(4096 * aspect) };
  }
  let w = Math.round((o.widthCm / 2.54) * DPI);
  let h = Math.round(w * aspect);
  const k = Math.min(1, MAX_PX / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export async function exportStencil(s: Stencil, format: ExportFormat, o: ExportOptions) {
  if (format === 'pdf') {
    const { uri } = await Print.printToFileAsync({ html: await pagesHtml(s, o), ...pageSize(o.paper) });
    const named = new File(Paths.cache, `${slug(s)}-${Math.round(o.widthCm * 10)}mm.pdf`);
    if (named.exists) named.delete();
    new File(uri).move(named);
    return share(named.uri, 'pdf');
  }
  const img = await loadImage(fileFor(s));
  const drawn = drawnPart(img);
  const { w, h } = exportPixels(artOf(s, drawn), o);
  // Tablet PNGs keep a transparent background so they can be layered; JPG has no transparency.
  const background: Background = format === 'png' && o.printer === 'tablet' ? 'transparent' : 'white';
  const scale = w / ((o.widthCm / 2.54) * DPI);
  const out = renderStencil(img, w, h, { ink: printInk(o.ink, o.printer), mirror: o.mirror, thicken: (o.thicken ?? 0) * scale, drawn }, background);
  const name = o.resolution === '4k' ? `${slug(s)}-4k.${format}` : `${slug(s)}-${Math.round(o.widthCm * 10)}mm.${format}`;
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(encode(out, format), { encoding: 'base64' });
  await share(file.uri, format);
}
