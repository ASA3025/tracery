# Tracery app (Expo / React Native)

One codebase for iPhone and Android. Screens follow the Tracery mockups canvas
(ink #0F0E0D, bone #F2ECE3, transfer purple #A594FF, stencil lines #4B3FA8 on paper #F4EFE6,
Bricolage Grotesque + Inter).

## Run it

```bash
cd app
npm install
cp .env.example .env.local   # optional: leave empty for offline demo mode
npx expo run:ios              # or run:android – needs a dev build (Skia, RevenueCat, Apple sign-in are native)
```

Expo Go will not work because the app uses native modules (Skia, RevenueCat).
Use a development build: `npx eas-cli build --profile development`.

### Demo mode

With `EXPO_PUBLIC_API_URL` empty the app runs fully offline: stencils are traced on the
phone, the 3 free stencils and plans are simulated locally. Good for clicking through every
screen before the backend and store accounts exist.

## Map

| Screen | File |
| --- | --- |
| Welcome | `src/app/welcome.tsx` |
| Sign in | `src/app/sign-in.tsx` |
| Library (home, usage meter) | `src/app/(tabs)/index.tsx` |
| Account (usage, top-up) | `src/app/(tabs)/account.tsx` |
| Add photo | `src/app/new.tsx` |
| Style (Outline/Shaded, Portrait mode, line weight) | `src/app/style.tsx` |
| Generating | `src/app/generating.tsx` |
| Preview (before/after, watermark) | `src/app/stencil/[id]/index.tsx` |
| Paywall | `src/app/paywall.tsx` |
| Touch-up (erase / draw, pinch zoom) | `src/app/stencil/[id]/touch-up.tsx` |
| Print & export (true size, mirror, PDF/PNG) | `src/app/stencil/[id]/print.tsx` |
| Settings | `src/app/settings.tsx` |

Logic lives in `src/lib/`: `stencils.ts` (make/unlock), `engine/onDevice.ts` (offline tracer),
`print.ts` (true-size print, PDF, 300 dpi PNG), `purchases.ts` (RevenueCat), `auth.ts`, `store.ts`.

## Checks

```bash
npx tsc --noEmit
EXPO_OFFLINE=1 npx expo export --platform android   # bundles without a device
```
