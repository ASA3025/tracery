export type StencilStyle = 'outline' | 'shaded';
export type LineWeight = 'Fine' | 'Medium' | 'Bold';
export type StencilOptions = { style: StencilStyle; weight: LineWeight; portrait: boolean };
export type Category = 'Flowers' | 'Portraits' | 'Lettering' | 'Geometric' | 'Other';
export type Analysis = { subject: string | null; category: Category; portrait: boolean };
