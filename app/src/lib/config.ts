/**
 * Runtime configuration. Everything here comes from EXPO_PUBLIC_* env vars
 * (see app/.env.example) so no secret ever ships in the app bundle.
 * The Gemini key lives only on the backend.
 */
const env = process.env;

export const config = {
  /** Tracery backend. Empty = offline demo mode (on-device mock engine). */
  apiUrl: (env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, ''),
  revenueCat: {
    iosKey: env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
    androidKey: env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
    entitlement: 'pro',
  },
  freeAiStencils: 3,
  legal: {
    terms: env.EXPO_PUBLIC_TERMS_URL ?? 'https://gettracery.com/terms',
    privacy: env.EXPO_PUBLIC_PRIVACY_URL ?? 'https://gettracery.com/privacy',
    support: env.EXPO_PUBLIC_SUPPORT_EMAIL ?? 'hello@gettracery.com',
  },
} as const;

export const isDemoMode = config.apiUrl === '';
