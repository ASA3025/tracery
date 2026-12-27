import type { LetteringSpec } from './lettering';
import type { PlanId } from './plans';

export type StencilStyle = 'outline' | 'shaded';
export type LineWeight = 'Fine' | 'Medium' | 'Bold';
/** Simple: main lines only. Detailed: full shading guides. */
export type Detail = 'simple' | 'detailed';
export type Category = 'Flowers' | 'Portraits' | 'Lettering' | 'Geometric' | 'Other';
/** Which engine drew the stencil. Never shown to users. */
export type Engine = 'ai' | 'tracer' | 'lettering';

export type Collection = { id: string; name: string };

export type Stencil = {
  id: string;
  name: string;
  /** Ids of the artist's own collections this stencil is in. */
  collections?: string[];
  category: Category;
  style: StencilStyle;
  weight: LineWeight;
  portrait: boolean;
  /** Missing on stencils made before Simple/Detailed existed (they are Detailed). */
  detail?: Detail;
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
  /** Set when this stencil was bent to fit the body from another one. */
  bentFrom?: string;
  /** Set on lettering stencils: what was typed and how, so the clean file can be drawn again. */
  lettering?: LetteringSpec;
  /** Last photo of the client's skin used in Skin preview. */
  skinPhotoUri?: string;
  // ---- library backup (see lib/sync.ts); never shown ----
  /** Bumped on every change. Missing on stencils saved before backup existed (counts as 1). */
  rev?: number;
  /** The rev last backed up to the artist's account. */
  syncedRev?: number;
  /** Local file uri backed up for each file field, so unchanged files aren't sent again. */
  syncedFiles?: Partial<Record<StencilFileField, string>>;
  /** Server time of the backup copy this phone has seen. */
  remoteUpdatedAt?: number;
};

/** The Stencil fields that point at files on the phone. */
export const STENCIL_FILE_FIELDS = ['sourceUri', 'previewUri', 'cleanUri', 'skinPhotoUri'] as const;
export type StencilFileField = (typeof STENCIL_FILE_FIELDS)[number];

export type Account = {
  userId: string | null;
  token: string | null;
  artistName: string | null;
  studio: string | null;
  /** The address they sign in with. Missing until the server has been asked. */
  email?: string | null;
  /** False for guests, and for Apple/Google accounts that never set one. */
  hasPassword?: boolean;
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
/** Colour of the lines in exports and previews. */
export type Ink = 'black' | 'purple' | 'blue' | 'red';
/** Thermal printers only print black; inkjet takes any ink; tablet means a transparent PNG to draw over. */
export type Printer = 'thermal' | 'inkjet' | 'tablet';
export type ExportFormat = 'pdf' | 'png' | 'jpg';
/** Standard = 300 dpi at the chosen size; 4K = 4096 px on the long edge. */
export type Resolution = 'standard' | '4k';

export type Settings = {
  defaultStyle: StencilStyle;
  defaultWeight: LineWeight;
  portraitAuto: boolean;
  units: Units;
  paper: Paper;
  mirror: boolean;
  notifications: boolean;
  ink: Ink;
  printer: Printer;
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

/** An AI stencil the app has asked the server for and not yet received. */
export type PendingJob = {
  requestId: string;
  /** The artist pressed Cancel, but the server hasn't confirmed it yet (no connection). */
  cancelled?: boolean;
  startedAt: number;
  opts: {
    /** A copy of the photo kept until the stencil arrives. */
    photoUri: string;
    style: StencilStyle;
    weight: LineWeight;
    portrait: boolean;
    detail: Detail;
    subject: string | null;
    category: Category;
  };
};
