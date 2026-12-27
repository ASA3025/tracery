# Tracery server

Small Node backend (Hono + sharp + built-in SQLite). It keeps the Gemini key off the phone,
counts free and paid AI stencils, bakes the preview watermark and listens to RevenueCat.

```bash
cd server
npm install
cp .env.example .env   # fill in what you have; everything works without keys (tracer only)
npm run dev            # http://localhost:8787/health
npm test
```

## How a stencil is made

1. The app uploads the photo to `POST /v1/stencils` with style, line weight and portrait mode.
2. If the artist has an AI stencil left (3 free, or plan credits), the photo goes to
   **Nano Banana 2** (`gemini-3.1-flash-image`) with a stencil prompt (`src/engine/gemini.ts`).
3. The drawing is cleaned (`src/engine/postprocess.ts`): pure black, specks removed, lines
   thickened for the chosen weight (thin AI lines don't transfer well), cropped to the design.
4. If the AI refuses, times out, or returns something that isn't line art, the classic tracer
   (`src/engine/tracer.ts`) draws it instead and **no credit is used**. Same when the artist has
   no AI stencils left. The app never says which engine drew it.
5. Not subscribed → the app gets a watermarked preview; the clean file stays on the server until
   they subscribe (`POST /v1/stencils/:id/unlock`).

Try the engine on your own photos without the app:

```bash
npm run sample -- ~/Pictures/rose.jpg            # tracer
npm run sample -- --ai-output drawing.png         # clean-up of an AI drawing
```

## Endpoints

| | |
| --- | --- |
| `POST /v1/auth/guest` | one account per install (free stencils can't be reset by reinstalling). If the install's account was upgraded to Apple/Google/email, a fresh guest with no free stencils is made instead, unless `resume: true` (expired session) |
| `POST /v1/auth/apple`, `/v1/auth/google` | verifies the ID token, upgrades the guest account |
| `GET/PATCH/DELETE /v1/me` | account, name/studio, delete account |
| `POST /v1/me/password` | change password (needs the current one) |
| `GET /v1/library`, `PUT/DELETE /v1/library/stencils/:id`, `GET/PUT …/:id/files/:name`, `PUT /v1/library/collections` | library backup for signed-in accounts (files on the volume under `<user>/lib/`) |
| `POST /v1/analyze` | names the subject and spots faces/pets (Portrait mode auto-on) |
| `POST /v1/stencils` | make a stencil |
| `POST /v1/stencils/:id/unlock` | clean file after subscribing |
| `POST /v1/purchases/sync` | re-read RevenueCat right after a purchase |
| `POST /v1/webhooks/revenuecat` | plan start/renewal/change/expiry, top-ups (idempotent) |
| `POST /v1/dev/grant` | simulated purchases, only with `DEV_PURCHASES=true` |

## Deploy

`Dockerfile` runs anywhere with a persistent volume mounted at `/data` (SQLite + files),
e.g. Fly.io or Railway, smallest instance. Set the env vars from `.env.example`;
`NODE_ENV=production` refuses to start with the dev session secret or `DEV_PURCHASES` on.
Move to Postgres + S3/R2 storage when you need more than one instance.
