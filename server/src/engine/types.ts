export type StencilStyle = 'outline' | 'shaded';
export type LineWeight = 'Fine' | 'Medium' | 'Bold';
/** Simple: main lines only, quick to line and good for small pieces. Detailed: the full shading map. */
export type Detail = 'simple' | 'detailed';
export type StencilOptions = { style: StencilStyle; weight: LineWeight; portrait: boolean; detail?: Detail };
export type Category = 'Flowers' | 'Portraits' | 'Lettering' | 'Geometric' | 'Other';
export type Analysis = { subject: string | null; category: Category; portrait: boolean };
