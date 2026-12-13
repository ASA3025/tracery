import type { PlanId } from './plans';

export type StencilStyle = 'outline' | 'shaded';
export type LineWeight = 'Fine' | 'Medium' | 'Bold';
export type Category = 'Flowers' | 'Portraits' | 'Lettering' | 'Geometric' | 'Other';
/** Which engine drew the stencil. Never shown to users. */
export type Engine = 'ai' | 'tracer';

export type Stencil = {
  id: string;
  name: string;
  category: Category;
  style: StencilStyle;
  weight: LineWeight;
  portrait: boolean;
  createdAt: number;
  /** Local copy of the photo the artist picked. */
  sourceUri: string;
  /** Local PNG shown in the app (watermarked until unlocked). Black lines on transparent. */
  previewUri: string;
  /** Local clean PNG, present once unlocked. Touch-up edits are saved here too. */
  cleanUri: string | null;
  unlocked: boolean;
  engine: Engine;
  /** Pixel size of the line art, used for true-size printing. */
  pixelWidth: number;
  pixelHeight: number;
  /** Last width on skin chosen in Print, in cm. */
  widthCm: number;
};

export type Account = {
  userId: string | null;
  token: string | null;
  artistName: string | null;
  studio: string | null;
  signedInWith: 'apple' | 'google' | 'email' | 'guest' | null;
  plan: PlanId | null;
  creditsLeft: number;
  creditsTotal: number;
  freeLeft: number;
  resetsAt: string | null;
  renewsAt: string | null;
};

export type Units = 'cm' | 'in';
export type Paper = 'A4' | 'Letter' | 'Thermal';

export type Settings = {
  defaultStyle: StencilStyle;
  defaultWeight: LineWeight;
  portraitAuto: boolean;
  units: Units;
  paper: Paper;
  mirror: boolean;
  notifications: boolean;
};

/** What the backend (or the offline engine) hands back for a new stencil. */
export type StencilResult = {
  id: string;
  engine: Engine;
  watermarked: boolean;
  /** base64 PNG, black lines on transparent */
  previewPng: string;
  /** present when the user is entitled to the clean file straight away */
  cleanPng: string | null;
  width: number;
  height: number;
  account: Partial<Account>;
};

export type PhotoAnalysis = { subject: string | null; category: Category; portrait: boolean };
