# NBBL Landing

Static marketing site for **No Backboard Basketball League** (NBBL): hero, game rules, ecosystem carousel, tech videos, **NBBL Showcase Gym** (Gilbert, Arizona — operations begin September 1, 2026), social embeds, and **Join the Movement** contact form.

## Tech stack

- Single-page **`index.html`** with [Tailwind CSS](https://tailwindcss.com/) **built for production** (see [Styling](#styling))
- Deployed on [Vercel](https://vercel.com/)
- **`api/contact.js`** — serverless handler: [Resend](https://resend.com/) for email notifications, optional [Constant Contact](https://www.constantcontact.com/) V3 API for CRM list signup

## Styling

Tailwind is **not** loaded from `cdn.tailwindcss.com` in production. The site uses a prebuilt stylesheet:

| Path | Role |
|------|------|
| `styles/tailwind.source.css` | `@tailwind` entry |
| `tailwind.config.js` | `content: ['./index.html']` for purging |
| `tw.css` | Minified output (referenced by `index.html`) |

After changing Tailwind utility classes in `index.html`, regenerate CSS:

```bash
npm install
npm run build:css
```

Vercel runs **`npm run build`** on deploy, which runs `build:css`, so `tw.css` stays current in production.

## Contact form and CRM

The form in **`#stay-in-touch`** posts JSON to **`/api/contact`** (`name`, `email`, optional `message`). Flow:

1. **Resend** — Sends a plaintext email to your team (`CONTACT_TO_EMAIL` or built-in defaults), with visitor email as `replyTo`.
2. **Constant Contact** (optional) — If all CC env vars below are set, the handler calls **`POST /v3/contacts/sign_up_form`** so the address is created or updated and added to your list(s). The JSON response includes **`ccSync`**: `"ok"` (added/updated), `"failed"` (CRM error — check **Vercel → deployment → Functions → Logs** for `[contact] Constant Contact`), or `"off"` (CRM not configured on that deployment). Resend can succeed while `ccSync` is `"failed"` if the token or list ID is wrong.

   **Production checklist:** add every `CONSTANT_CONTACT_*` variable in the **Vercel** project (not only in `.env.local`). A partial set logs a warning and skips CRM.

   **Constant Contact account settings:** if **Confirmed Opt-In** is on, new addresses may show as **pending** until they confirm; they can still be on the list with restricted mailing status.

OAuth setup (one-time): [Constant Contact Authorization Code Flow](https://v3.developer.constantcontact.com/api_guide/server_flow.html). Use scopes including **`contact_data`** and **`offline_access`**, then store the **refresh token** in `CONSTANT_CONTACT_REFRESH_TOKEN`.

If Vercel logs show **`invalid_grant`** / “refresh token is invalid or expired,” the value in **Vercel** is wrong, revoked, or rotated—run the authorize URL again, exchange the new **`code`** for tokens, and **replace** `CONSTANT_CONTACT_REFRESH_TOKEN` (and redeploy). The app no longer sends a second token request when `invalid_grant` occurs, so you avoid extra **429** rate limits from Constant Contact.

List IDs are UUIDs from **`GET https://api.cc.email/v3/contact_lists`** (`list_id` on each list).

## Environment variables

Copy `.env.example` to **`.env.local`** for `vercel dev`. Set the same keys in **Vercel → Project → Settings → Environment Variables** for production.

| Variable | Purpose |
|----------|---------|
| `RESEND_API_KEY` | Resend API key |
| `RESEND_FROM_EMAIL` | Verified sender (`Name <email@domain>`) |
| `CONTACT_TO_EMAIL` | Optional comma-separated internal recipients |
| `CONSTANT_CONTACT_CLIENT_ID` | OAuth client ID (API key) |
| `CONSTANT_CONTACT_CLIENT_SECRET` | OAuth client secret |
| `CONSTANT_CONTACT_REFRESH_TOKEN` | OAuth refresh token (`contact_data` + `offline_access`) |
| `CONSTANT_CONTACT_LIST_ID` | Single list UUID |
| `CONSTANT_CONTACT_LIST_IDS` | Optional comma-separated list UUIDs (overrides single ID if you prefer many) |

Never commit real secrets. **`.env.local`** is gitignored.

Optional local-only placeholders (not read by the app; for copy/paste tests):

| Variable | Purpose |
|----------|---------|
| `CONTACT_TEST_NAME` | Sample name for manual `/api/contact` tests |
| `CONTACT_TEST_EMAIL` | Sample email for manual tests |

## Local development

**Static HTML only** (no API):

```bash
npx --yes serve .
```

**Full stack** (contact API + env from `.env.local`):

```bash
npm install
npm run build:css
npx --yes vercel dev
```

Then open the URL shown (often `http://localhost:3000`).

## Vercel

This repo keeps **`index.html`** and static assets at the **project root** (not under `public/`). **`vercel.json`** sets **`outputDirectory` to `"."`** so deployments do not expect a `public` folder after `npm run build`.

## Repository layout

- `index.html` — main site
- `tw.css` — generated Tailwind (rebuild after class changes)
- `api/contact.js` — contact form API route
- `styles/tailwind.source.css` — Tailwind source
- `tailwind.config.js` — Tailwind config
- `.env.example` — documented env vars
- `vercel.json` — build output directory (root) for static files + `api/` functions
- `AGENTS.md` — notes for AI/human contributors (Vercel practices)
- `Gym Annoucement.png` — hero gym announcement graphic (links to [nobackboardbasketballgym.com](https://nobackboardbasketballgym.com/))
- `Gym Annoucement 2.png` — The Gym section announcement graphic (same gym site link)
- `Gym Annoucement 3.png` — Get Ready for Gilbert graphic (same gym site link)

## Recent changes

- **AZ Magic family survey (`/azmagic`):** `azmagic.html` is a page for AZ Magic families (experience survey with a per-athlete price question for one extra 90-minute session, plus a Founding Member invite). The Worker serves it at `/azmagic` and handles `POST /api/azmagic-survey`: it saves the response in the back office database (`nobackboard/nbbl-backoffice`, Surveys page) over the `BACKOFFICE` service binding with the secret `BACKOFFICE_SURVEY_TOKEN` (same value as `SURVEY_INTAKE_TOKEN` there), emails the answers via Resend to `SURVEY_TO_EMAIL` (default helpkeepmymoney@gmail.com, mark@nobackboard.com), adds the family to HubSpot through the public form, and attaches the answers as a HubSpot Note when `HUBSPOT_PRIVATE_APP_TOKEN` is set. If the survey is closed in the back office, families are told so.
- **Gilbert gym site CTAs:** The yellow **Gilbert Gym Opening 9/1/26** nav button and all three Showcase Gym announcement graphics (`Gym Annoucement.png`, `Gym Annoucement 2.png`, `Gym Annoucement 3.png`) open [https://nobackboardbasketballgym.com/](https://nobackboardbasketballgym.com/) in a new tab. **Join the Movement** still goes to `#stay-in-touch`. The Gym nav/footer menu items still scroll to `#the-gym`.
- **Showcase Gym announcement graphics:** Text banners replaced with three graphics. Hero uses **`Gym Annoucement.png`**. The Gym copy uses **`Gym Annoucement 2.png`**. The Get Ready for Gilbert card uses **`Gym Annoucement 3.png`**.
- **Gilbert gym copy and SEO:** Title, description, and Open Graph/Twitter tags now lead with the NBBL Showcase Gym in Gilbert, Arizona (operations begin September 1, 2026). The Gym section copy frames Gilbert as the first physical operating node.
- **Nav and footer CTAs:** Yellow nav button is **Gilbert Gym Opening 9/1/26** (gym site). **Support Showcase Gym** GoFundMe lives in the footer Join column.
- **Constant Contact:** Optional sync of signups to a contact list via V3 `sign_up_form` after Resend succeeds.
- **Tailwind production build:** Replaced Play CDN with CLI-built **`tw.css`** and `npm run build` / `build:css` for Vercel.
- **Brand accent (site-wide):** Primary accent **`#E70910`** (logo red); yellow CTAs **`#FFE500`** with black text.
- **PlayCenter campaign (The Tech):** CTA card with `id="playcenter-demo"` linking to the Indiegogo campaign (`https://www.indiegogo.com/en/projects/nobackboards/playcenter-by-nbbl`) and CTAs updated to **Back PlayCenter on Indiegogo** (links open in a new tab).
- **Join the Movement:** Contact block id **`#stay-in-touch`**; form submits to **`/api/contact`**.
