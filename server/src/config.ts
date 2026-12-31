/** All server settings come from environment variables (see ../.env.example). */
const env = process.env;

const bool = (v: string | undefined) => v === '1' || v === 'true';

export const config = {
  port: Number(env.PORT ?? 8787),
  /** Secret for signing app session tokens. Must be set in production. */
  sessionSecret: env.SESSION_SECRET ?? 'dev-only-insecure-secret-change-me',
  dbPath: env.DB_PATH ?? 'data/tracery.db',
  storageDir: env.STORAGE_DIR ?? 'data/files',
  gemini: {
    apiKey: env.GEMINI_API_KEY ?? '',
    /** Nano Banana 2 */
    imageModel: env.GEMINI_IMAGE_MODEL ?? 'gemini-3.1-flash-image',
    /** Cheap text model used to name the subject and spot faces/pets. */
    textModel: env.GEMINI_TEXT_MODEL ?? 'gemini-flash-lite-latest',
    imageSize: env.GEMINI_IMAGE_SIZE ?? '2K',
    timeoutMs: Number(env.GEMINI_TIMEOUT_MS ?? 60_000),
    /** AI drawings made per stencil, in parallel; the judge keeps the best. 1 = no judging. */
    candidates: Math.max(1, Math.min(4, Number(env.GEMINI_CANDIDATES ?? 2))),
    /** Vision model that compares candidates against the photo. */
    judgeModel: env.GEMINI_JUDGE_MODEL ?? 'gemini-flash-lite-latest',
  },
  revenueCat: {
    /**
     * Key used to ask RevenueCat who has paid. Reading works with the app's public key, which is in every
     * copy of the app anyway (app/eas.json), so no secret has to be set up; a secret key wins if there is one.
     */
    readKey: env.REVENUECAT_SECRET_KEY || (env.REVENUECAT_PUBLIC_KEY ?? 'appl_lQWoDNsvgjrzRzyPlofBuOJyUeu'),
    /** Value RevenueCat sends in the Authorization header of webhooks. */
    webhookAuth: env.REVENUECAT_WEBHOOK_AUTH ?? '',
  },
  apple: { bundleId: env.APPLE_BUNDLE_ID ?? 'com.gettracery.app' },
  google: { clientIds: (env.GOOGLE_CLIENT_IDS ?? '').split(',').filter(Boolean) },
  /** Outgoing mail (password-reset codes) through Resend's HTTPS API: Railway blocks SMTP below its Pro plan. */
  mail: {
    resendApiKey: env.RESEND_API_KEY ?? '',
    from: env.MAIL_FROM ?? 'Tracery <hello@gettracery.com>',
    apiUrl: env.RESEND_API_URL ?? 'https://api.resend.com',
  },
  /**
   * Refuse email sign-ups that don't bring an emailed code. Off while app builds from before codes are still in
   * use (they can't send one); turn on once everyone has a build that asks for the code.
   */
  requireSignupCode: bool(env.REQUIRE_SIGNUP_CODE),
  freeAiStencils: Number(env.FREE_AI_STENCILS ?? 3),
  /** Emails that joined the website waitlist (comma or newline separated). Each gets a one-off bonus of free AI stencils. */
  waitlistEmails: new Set((env.WAITLIST_EMAILS ?? '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean)),
  waitlistBonus: Number(env.WAITLIST_BONUS ?? 5),
  /**
   * Owner/tester accounts with unlimited, clean AI stencils (for testing and filming). Server-side only:
   * matched against the account's email or the verified email from Apple/Google sign-in, or its user id.
   */
  testerEmails: new Set((env.TESTER_EMAILS ?? '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean)),
  testerUserIds: new Set((env.TESTER_USER_IDS ?? '').split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean)),
  /** Lets the app simulate purchases before RevenueCat exists. Never enable in production. */
  devPurchases: bool(env.DEV_PURCHASES),
  maxUploadBytes: 15 * 1024 * 1024,
  /** Per-user stencils per minute. */
  rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 8),
  production: env.NODE_ENV === 'production',
};

export function assertProductionConfig() {
  if (!config.production) return;
  const missing: string[] = [];
  if (config.sessionSecret.startsWith('dev-only')) missing.push('SESSION_SECRET');
  if (config.devPurchases) missing.push('DEV_PURCHASES must be off');
  if (missing.length) throw new Error(`Unsafe production config: ${missing.join(', ')}`);
}
