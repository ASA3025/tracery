/**
 * Runtime configuration. Everything here comes from EXPO_PUBLIC_* env vars
 * (see app/.env.example) so no secret ever ships in the app bundle.
 * The Gemini key lives only on the backend.
 */
// Each EXPO_PUBLIC_* must be read as `process.env.EXPO_PUBLIC_NAME` in full: Expo only inlines
// that exact form into the app bundle. Reading through an alias (const env = process.env) gives
// undefined in release builds, which silently put every build into demo mode.

export const config = {
  /** Tracery backend. Empty = offline demo mode (on-device mock engine). */
  apiUrl: (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, ''),
  revenueCat: {
    iosKey: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
    androidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
    entitlement: 'pro',
  },
  freeAiStencils: 3,
  legal: {
    terms: process.env.EXPO_PUBLIC_TERMS_URL ?? 'https://gettracery.com/terms',
    privacy: process.env.EXPO_PUBLIC_PRIVACY_URL ?? 'https://gettracery.com/privacy',
    support: process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? 'hello@gettracery.com',
  },
} as const;

export const isDemoMode = config.apiUrl === '';
