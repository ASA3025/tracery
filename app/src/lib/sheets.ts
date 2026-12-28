/**
 * True-size page layout for print and PDF, including big pieces split across
 * several sheets. Pure maths and HTML only (no native modules) so it can be
 * tested on its own.
 */

export type SheetPaper = { name: string; widthCm: number; heightCm: number };

/** Part of a picture, in 0–1 units. */
export type Part = { x: number; y: number; w: number; h: number };
export const WHOLE: Part = { x: 0, y: 0, w: 1, h: 1 };

/** Where a part of the drawn area sits in the whole picture, flipped left to right if mirrored. */
export function partOfPicture(drawn: Part, part: Part, mirror = false): Part {
  const x = mirror ? 1 - part.x - part.w : part.x;
  return { x: drawn.x + x * drawn.w, y: drawn.y + part.y * drawn.h, w: part.w * drawn.w, h: part.h * drawn.h };
}

/** White space kept round the edge of every sheet (most printers can't print to the edge). */
export const MARGIN_CM = 1;
/** Strip printed on both neighbouring sheets so they can be lined up. */
export const OVERLAP_CM = 1.5;
/** Room at the bottom of each sheet for the 5 cm check and the sheet label. */
export const FOOTER_CM = 1.6;

export type Tile = {
  /** Row and column, from the top left. */
  row: number;
  col: number;
  /** Sheet label artists can follow, e.g. "B2". */
  label: string;
  /** Part of the artwork on this sheet, in cm from the artwork's top left. */
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Layout = { cols: number; rows: number; tiles: Tile[]; printW: number; printH: number };

/** Printable window on one sheet. */
export function printable(paper: SheetPaper) {
  return { w: paper.widthCm - 2 * MARGIN_CM, h: paper.heightCm - 2 * MARGIN_CM - FOOTER_CM };
}

/** How many sheets a piece of this size needs on this paper. */
export function layoutSheets(artW: number, artH: number, paper: SheetPaper): Layout {
  const { w: printW, h: printH } = printable(paper);
  const count = (art: number, win: number) => (art <= win + 1e-6 ? 1 : Math.ceil((art - OVERLAP_CM) / (win - OVERLAP_CM) - 1e-6));
  const cols = count(artW, printW);
  const rows = count(artH, printH);
  // Spread the artwork evenly so the last sheet isn't a thin sliver.
  const stepX = cols > 1 ? (artW - printW) / (cols - 1) : 0;
  const stepY = rows > 1 ? (artH - printH) / (rows - 1) : 0;
  const tiles: Tile[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * stepX;
      const y = r * stepY;
      tiles.push({ row: r, col: c, label: `${String.fromCharCode(65 + r)}${c + 1}`, x, y, w: Math.min(printW, artW - x), h: Math.min(printH, artH - y) });
    }
  }
  return { cols, rows, tiles, printW, printH };
}

/**
 * Where neighbouring sheets meet, in artwork cm: the middle of each shared strip.
 * seamsX[i] sits between column i and i + 1, seamsY[i] between row i and i + 1.
 */
export function seamLines(layout: Layout, artW: number, artH: number) {
  const seamsX: number[] = [];
  const seamsY: number[] = [];
  for (let c = 1; c < layout.cols; c++) {
    const t = layout.tiles[c];
    const prevEnd = layout.tiles[c - 1].x + layout.printW;
    seamsX.push((t.x + Math.min(prevEnd, artW)) / 2);
  }
  for (let r = 1; r < layout.rows; r++) {
    const t = layout.tiles[r * layout.cols];
    const prevEnd = layout.tiles[(r - 1) * layout.cols].y + layout.printH;
    seamsY.push((t.y + Math.min(prevEnd, artH)) / 2);
  }
  return { seamsX, seamsY };
}

/** Where alignment crosses go, in artwork cm: along every seam, inside the shared strip. */
export function alignmentMarks(layout: Layout, artW: number, artH: number): { x: number; y: number }[] {
  const marks: { x: number; y: number }[] = [];
  const { seamsX, seamsY } = seamLines(layout, artW, artH);
  const along = (len: number) => {
    const n = Math.max(2, Math.round(len / 6) + 1);
    return Array.from({ length: n }, (_, i) => 1 + ((len - 2) * i) / (n - 1));
  };
  for (const x of seamsX) for (const y of along(artH)) marks.push({ x, y });
  for (const y of seamsY) for (const x of along(artW)) marks.push({ x, y });
  return marks;
}

export type PageOptions = {
  /** Data URL of the part of the artwork on one sheet (already coloured and mirrored). */
  src: (tile: Tile) => string;
  artW: number;
  artH: number;
  paper: SheetPaper;
  title: string;
  /** Faint line round the artwork, handy for cutting thermal paper. */
  cutLine?: boolean;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** HTML for every sheet of the stencil, at true size. One page per sheet. */
export function sheetsHtml(o: PageOptions): string {
  const { paper, artW, artH } = o;
  const layout = layoutSheets(artW, artH, paper);
  const multi = layout.tiles.length > 1;
  const marks = multi ? alignmentMarks(layout, artW, artH) : [];
  const { seamsX, seamsY } = seamLines(layout, artW, artH);
  // Every element stays inside its sheet: some print engines shrink the whole page if anything overflows.
  const inside = (m: { x: number; y: number }, t: Tile) => m.x >= t.x + 0.45 && m.x <= t.x + t.w - 0.45 && m.y >= t.y + 0.45 && m.y <= t.y + t.h - 0.45;
  const cross = (m: { x: number; y: number }) =>
    `<div class="mark" style="left:${m.x}cm;top:${m.y}cm"><i class="h"></i><i class="v"></i><i class="o"></i></div>`;
  const pages = layout.tiles.map((t) => {
    // A single sheet is centred; split sheets start at the margin so they line up edge to edge.
    const left = multi ? MARGIN_CM : (paper.widthCm - t.w) / 2;
    const map = multi
      ? `<div class="map">${Array.from({ length: layout.rows }, (_, r) =>
          `<div>${Array.from({ length: layout.cols }, (_, c) => `<b class="${r === t.row && c === t.col ? 'on' : ''}"></b>`).join('')}</div>`,
        ).join('')}</div>`
      : '';
    // Join guides. The sheet on the left (or above) gets a dashed cut line through the middle of the
    // shared strip; the sheet on the right (or below) gets ticks in its margin at the same place.
    // Cut on the line, lay the cut edge on the ticks, the ⊕ marks match up, tape.
    const top = MARGIN_CM;
    const cutX = t.col < layout.cols - 1 ? seamsX[t.col] - t.x : null;
    const tickX = t.col > 0 ? seamsX[t.col - 1] - t.x : null;
    const cutY = t.row < layout.rows - 1 ? seamsY[t.row] - t.y : null;
    const tickY = t.row > 0 ? seamsY[t.row - 1] - t.y : null;
    const seams = [
      cutX !== null ? `<div class="cutl v" style="left:${left + cutX}cm;top:${top - 0.6}cm;height:${t.h + 1.2}cm"></div><div class="tag" style="left:${left + cutX + 0.1}cm;top:${top - 0.75}cm">✂ cut</div>` : '',
      cutY !== null ? `<div class="cutl h" style="left:${left - 0.6}cm;top:${top + cutY}cm;width:${t.w + 1.2}cm"></div><div class="tag" style="left:${left - 0.95}cm;top:${top + cutY - 0.55}cm">✂</div>` : '',
      tickX !== null ? `<div class="tick v" style="left:${left + tickX}cm;top:${top - 0.7}cm"></div><div class="tick v" style="left:${left + tickX}cm;top:${top + t.h + 0.1}cm"></div>` : '',
      tickY !== null ? `<div class="tick h" style="left:${left - 0.7}cm;top:${top + tickY}cm"></div><div class="tick h" style="left:${left + t.w + 0.1}cm;top:${top + tickY}cm"></div>` : '',
    ].join('');
    return `<section class="sheet">
<div class="win" style="left:${left}cm;top:${MARGIN_CM}cm;width:${t.w}cm;height:${t.h}cm">
<img src="${o.src(t)}" />${marks.filter((m) => inside(m, t)).map((m) => cross({ x: m.x - t.x, y: m.y - t.y })).join('')}
</div>${o.cutLine && !multi ? `<div class="cut" style="left:${left - 0.3}cm;top:${MARGIN_CM - 0.3}cm;width:${t.w + 0.6}cm;height:${t.h + 0.6}cm"></div>` : ''}${seams}
<footer><div class="check"><div class="bar"></div>5 cm check: measure this line. Print at 100%, no scaling.</div>
<div class="label">${multi ? `${map}<span>Sheet <strong>${t.label}</strong> of ${layout.tiles.length} · cut on the dashed line, lay the edge on the next sheet's ticks, match the ⊕ marks, tape</span>` : ''}<span class="name">${esc(o.title)} · ${artW.toFixed(1)} × ${artH.toFixed(1)} cm</span></div></footer>
</section>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${paper.widthCm}cm ${paper.heightCm}cm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
.sheet { width: ${paper.widthCm}cm; height: ${paper.heightCm}cm; position: relative; overflow: hidden; page-break-after: always; break-after: page; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
.win { position: absolute; overflow: hidden; }
.win img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.cut { position: absolute; border: 0.2mm dashed #999; }
.mark { position: absolute; width: 0; height: 0; }
.mark i { position: absolute; display: block; }
.mark .h { left: -4mm; top: -0.15mm; width: 8mm; height: 0.3mm; background: #000; }
.mark .v { left: -0.15mm; top: -4mm; width: 0.3mm; height: 8mm; background: #000; }
.mark .o { left: -2mm; top: -2mm; width: 4mm; height: 4mm; border: 0.3mm solid #000; border-radius: 50%; }
.cutl { position: absolute; }
.cutl.v { width: 0; margin-left: -0.15mm; border-left: 0.3mm dashed #000; }
.cutl.h { height: 0; margin-top: -0.15mm; border-top: 0.3mm dashed #000; }
.tag { position: absolute; font: 6pt Helvetica, Arial, sans-serif; color: #000; white-space: nowrap; }
.tick { position: absolute; background: #000; }
.tick.v { width: 0.4mm; height: 6mm; margin-left: -0.2mm; }
.tick.h { width: 6mm; height: 0.4mm; margin-top: -0.2mm; }
footer { position: absolute; left: ${MARGIN_CM}cm; right: ${MARGIN_CM}cm; bottom: ${MARGIN_CM}cm; height: ${FOOTER_CM - 0.4}cm; display: flex; justify-content: space-between; align-items: flex-end; font: 7.5pt Helvetica, Arial, sans-serif; color: #000; }
.bar { width: 5cm; height: 0; border-top: 0.5mm solid #000; margin-bottom: 1mm; }
.label { display: flex; flex-direction: column; align-items: flex-end; gap: 1mm; text-align: right; }
.name { color: #666; }
.map { display: flex; flex-direction: column; gap: 0.4mm; }
.map div { display: flex; gap: 0.4mm; }
.map b { width: 2.6mm; height: 2.6mm; border: 0.2mm solid #000; }
.map b.on { background: #000; }
</style></head><body>${pages.join('\n')}</body></html>`;
}
