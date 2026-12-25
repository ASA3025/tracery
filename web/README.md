# gettracery.com

The Tracery website: a plain HTML/CSS site, no build step.

- `index.html` – landing page with the waitlist (a Tally form, `LDdo8l`, embedded).
- `privacy/` – privacy policy (extend for the app before store submission).
- `support/` – support page (the App Store and Google Play need a support URL).
- `CNAME` – custom domain for GitHub Pages.

Every push to `main` that touches `web/` publishes the site via `.github/workflows/website.yml`.
To preview locally: `npx serve web` (or `python3 -m http.server -d web`).

Add a new page by creating `web/<name>/index.html` (copy `support/index.html` as a template).

`email/` holds the pictures used in Tracery's emails (`server/src/emails.ts`). Sent emails link to them, so don't rename or delete them.
