# Accounts and keys to set up before launch

Everything below is stubbed behind config, so the app and server already run without them
(demo mode / tracer only / simulated purchases). Do them in this order.

## 1. Google AI Studio (the stencil AI) – 10 minutes
1. Go to https://aistudio.google.com/apikey, create an API key in a new Google Cloud project.
2. Turn on billing for that project (Nano Banana 2 is paid; about 5p per stencil at 2K).
3. Set a monthly budget alert in Google Cloud Billing (e.g. £50) so a bug can't run up a bill.
4. Put the key in the server env as `GEMINI_API_KEY`. Never put it in the app.

## 2. Host the server – 20 minutes
Any Docker host with a persistent volume works. Simplest: **Fly.io** or **Railway**, smallest instance.
1. Deploy `server/` with its `Dockerfile`, mount a volume at `/data`.
2. Env vars: `NODE_ENV=production`, `SESSION_SECRET` (run `openssl rand -hex 32`), `GEMINI_API_KEY`,
   later `REVENUECAT_SECRET_KEY` and `REVENUECAT_WEBHOOK_AUTH`.
3. Point `api.gettracery.com` at it (you own gettracery.com: add a DNS record at GoDaddy). Check `https://api.gettracery.com/health`.
4. In the app, set `EXPO_PUBLIC_API_URL=https://api.gettracery.com` (EAS env var or `app/.env.local`).

While testing before the stores are ready you can set `DEV_PURCHASES=true` on a *staging*
server to fake purchases. Production refuses to start with it on.

## 3. Apple – Apple Developer Program (£79/year)
1. Enrol at https://developer.apple.com/programs/ (as yourself or a company).
2. App Store Connect → new app, bundle id **`com.gettracery.app`**, name Tracery.
3. Enable **Sign in with Apple** on the bundle id.
4. Create the subscriptions in one subscription group "Tracery":
   - `tracery_starter_monthly` £12.99/month (20 AI stencils)
   - `tracery_pro_monthly` £26.99/month (100)
   - `tracery_studio_monthly` £62.99/month (2 artists x 120 = 240)
   and a consumable `tracery_topup_10` at £4.99 (10 stencils).
5. Make an App Store Connect API key (In-App Purchase type) for RevenueCat.

## 4. Google Play Console ($25 once)
1. Sign up at https://play.google.com/console, create app with package **`com.gettracery.app`**.
2. Same products: three subscriptions (one monthly base plan each) with the ids above, and an in-app product `tracery_topup_10`.
3. Create a service account for RevenueCat (RevenueCat's guide walks through it).
4. New personal developer accounts must run a closed test with testers for 14 days before
   production; start this early.

## 5. RevenueCat (free until $2.5k/month revenue)
1. Create a project at https://app.revenuecat.com, add the iOS and Android apps.
2. Import the 4 products, create an entitlement **`pro`** attached to the 3 subscriptions.
3. Copy the public SDK keys into the app env: `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.
4. Optional: a secret API key (v1) on the server as `REVENUECAT_SECRET_KEY`. Without one the server checks
   purchases with the public iOS key (`REVENUECAT_PUBLIC_KEY`, already the default).
5. Integrations → Webhooks: URL `https://api.gettracery.com/v1/webhooks/revenuecat`,
   Authorization header value e.g. `Bearer <random string>`; put the same value in `REVENUECAT_WEBHOOK_AUTH`.

## 6. Expo / EAS (free tier is fine to start)
1. `npm i -g eas-cli`, `eas login`, then in `app/`: `eas init` (links the project).
2. `eas build --profile development --platform all` → install the dev build on your phones.
3. When ready: `eas build --profile production` and `eas submit`.

## 7. Website pages (on gettracery.com)
The app links to `https://gettracery.com/terms`, `/privacy` and `hello@gettracery.com`.
Both stores require a privacy policy URL. Change the links with the `EXPO_PUBLIC_*_URL` env vars if needed.

## 8. Resend (password-reset emails, free up to 100 a day)
Railway blocks SMTP below its Pro plan, so mail goes through Resend's web API. The hello@ mailbox stays on Zoho.
1. Sign up at https://resend.com, add the domain `gettracery.com`, and use **Auto Configure** to add the DNS records at GoDaddy.
   Leave **Receiving** off: it would compete with Zoho for incoming mail.
2. Create an API key with **Sending access** for `gettracery.com` only.
3. Put it in the server env as `RESEND_API_KEY`. `/health` then shows `"mail": true`.

## Later
- **Google sign-in**: needs a Google OAuth client (iOS, Android, web) and `@react-native-google-signin/google-signin`;
  server side is already done (`GOOGLE_CLIENT_IDS`).
- **Studio seats**: Studio currently shares 240 AI stencils on one login; invite a second artist later.
