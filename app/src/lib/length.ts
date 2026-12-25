/**
 * Lengths the artist sets with − and + or by typing, in cm or inches.
 * Kept free of React Native so it can be tested on its own.
 */
import type { Units } from './types';

const CM_PER_IN = 2.54;
/** `fine` is one tap, `coarse` is each jump once a hold gets going; `places` is what formatLength shows. */
const STEPS = {
  cm: { fine: 0.5, coarse: 1, places: 1 },
  in: { fine: 0.25, coarse: 0.5, places: 2 },
} as const;

const fromCm = (cm: number, units: Units) => (units === 'cm' ? cm : cm / CM_PER_IN);
const toCm = (v: number, units: Units) => (units === 'cm' ? v : v * CM_PER_IN);
const roundTo = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;
const shown = (cm: number, units: Units) => roundTo(fromCm(cm, units), STEPS[units].places);

export type Range = { min: number; max: number };

/** One step up (dir 1) or down (dir −1). Coarse steps land on whole multiples, so they read cleanly. */
export function stepLength(cm: number, dir: 1 | -1, units: Units, { min, max }: Range, coarse = false): number {
  const { fine, coarse: jump, places } = STEPS[units];
  const v = shown(cm, units);
  const next = !coarse ? v + dir * fine : dir > 0 ? (Math.floor(v / jump) + 1) * jump : (Math.ceil(v / jump) - 1) * jump;
  return Math.min(max, Math.max(min, toCm(roundTo(next, places), units)));
}

/** The number to start typing from, without the unit. */
export const lengthInput = (cm: number, units: Units) => String(shown(cm, units));

/** Reads a typed length. Says what is allowed instead of quietly changing a number that is out of range. */
export function parseLength(text: string, units: Units, { min, max }: Range): { cm: number } | { error: string } {
  const t = text.trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return { error: 'Type a number, like 12.5.' };
  const v = roundTo(Number(t), STEPS[units].places);
  const lo = shown(min, units), hi = shown(max, units);
  if (v < lo) return { error: `Too small. The smallest is ${lo} ${units}.` };
  if (v > hi) return { error: `Too big. The largest is ${hi} ${units}.` };
  // 80 cm shows as 31.5 in, a hair over: typing what is shown must still work.
  return { cm: Math.min(max, Math.max(min, toCm(v, units))) };
}
