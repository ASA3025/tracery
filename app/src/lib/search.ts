import type { Collection, Stencil } from './types';

/** Lower case, accents dropped, so "rose" finds "Rosé". */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** True when every word typed appears somewhere in the text, in any order. An empty search matches everything. */
export function matches(query: string, text: string): boolean {
  const hay = fold(text);
  return fold(query).split(/\s+/).every((word) => hay.includes(word));
}

const byName = (a: Collection, b: Collection) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });

/** The collections whose name matches, A to Z. */
export const searchCollections = (collections: Collection[], query: string) =>
  collections.filter((c) => matches(query, c.name)).sort(byName);

/** The stencils whose name matches (or what was typed, for lettering), in the order given. */
export const searchStencils = (stencils: Stencil[], query: string) =>
  stencils.filter((s) => matches(query, `${s.name} ${s.lettering?.text ?? ''}`));

/** Splits a list into rows for a grid. */
export function rowsOf<V>(items: V[], perRow = 2): V[][] {
  const rows: V[][] = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));
  return rows;
}
