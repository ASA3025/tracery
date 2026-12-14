/** The stencil being set up (photo → style → generating). Not persisted. */
import { create } from 'zustand';

import type { Category, Detail, LineWeight, StencilStyle } from './types';

type Draft = {
  photoUri: string | null;
  photoSize: { width: number; height: number } | null;
  subject: string | null;
  category: Category;
  portrait: boolean;
  /** true once the subject check finished (so auto Portrait mode doesn't flip later) */
  analyzed: boolean;
  style: StencilStyle;
  weight: LineWeight;
  detail: Detail;
  set: (p: Partial<Omit<Draft, 'set' | 'reset'>>) => void;
  reset: () => void;
};

const initial = {
  photoUri: null,
  photoSize: null,
  subject: null,
  category: 'Other' as Category,
  portrait: false,
  analyzed: false,
  style: 'outline' as StencilStyle,
  weight: 'Medium' as LineWeight,
  detail: 'detailed' as Detail,
};

export const useDraft = create<Draft>()((set) => ({
  ...initial,
  set: (p) => set(p),
  reset: () => set(initial),
}));

/**
 * Portraits read best with fine lines (faces and fur detail clog when thick),
 * so turning Portrait mode on switches to Fine, unless the artist has already
 * picked a weight other than their default for this stencil.
 */
export const portraitWeight = (current: LineWeight, defaultWeight: LineWeight): LineWeight =>
  current === defaultWeight && current === 'Medium' ? 'Fine' : current;
