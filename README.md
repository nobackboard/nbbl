# NBBL Landing

Static marketing site for **No Backboard Basketball League** (NBBL): hero, game rules, ecosystem carousel, tech videos, **NBBL Showcase Gym** (Gilbert, Arizona — operations begin September 1, 2026), social embeds, and **Join the Movement** contact form.

## Tech stack

- Single-page **`index.html`** with [Tailwind CSS](https://tailwindcss.com/) **built for production** (see [Styling](#styling))
- Deployed on [Vercel](https://vercel.com/)
- **`src/worker.js`** (Cloudflare Worker; `api/contact.js` is the older Vercel version) — `/api/contact`: [Resend](https://resend.com/) email notification to members@nobackboard.com, then HubSpot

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

1. **Resend** — Emails every submission (name, email, message) to **members@nobackboard.com**, with the visitor's email as `replyTo`.
2. **HubSpot** — Submits the contact to HubSpot's collected form and, with `HUBSPOT_PRIVATE_APP_TOKEN`, saves the message on the contact as a Note.

## Environment variables

Copy `.env.example` to **`.env.local`** for `vercel dev`. Set the same keys in **Vercel → Project → Settings → Environment Variables** for production.

| Variable | Purpose |
|----------|---------|
| `RESEND_API_KEY` | Resend API key |
| `RESEND_FROM_EMAIL` | Verified sender (`Name <email@domain>`) |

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

- **Fan sign-up funnel (`/fan` → `/gotofounder`):** `fan.html` is a short landing page with an email box. Submitting it opens the NBBL MEMBERS sign-up (`https://members.nobackboard.com/signup/embed?email=…`, from `nobackboard/nbbl-members`) in a pop-up, with the email filled in; that page creates the fan account (name, date of birth 18+, consent, HubSpot contact, sign-in link). When it reports the `sent` step, the pop-up shows a button to `/gotofounder`, the Founding Member benefits page (buttons go to `/founding#join` and `/founding#lifetime`). Nothing is saved by this site. Images live in `fan-assets/`.
- **Contact form:** Every submission is emailed to members@nobackboard.com (no longer to personal Gmail addresses or `CONTACT_TO_EMAIL`). Constant Contact leftovers removed.
- **360 Edition notify-me page (`/360`):** `360.html` is the off-platform "Notify me" landing page for the 360 Edition limited-edition UHoop apparel Kickstarter (launch January 1, 2027). The Worker serves it at `/360` and handles `POST /api/360-notify`: it adds the visitor to NBBL HubSpot (portal 247117755) through the public Forms endpoint on page `nobackboard.com/360` (form `HUBSPOT_360_FORM_GUID` if set, otherwise the site's collected form), and with `HUBSPOT_PRIVATE_APP_TOKEN` first creates the contact as a marketing contact (`hs_marketable_status`, falling back to a plain create if HubSpot refuses it) and adds a Note with the piece they want and any UTM tags. It then emails the visitor a confirmation (with the free fan account link, `/fan`) and the team a notice (`NOTIFY_360_TO`, default members@nobackboard.com) through Resend. After a sign-up the page shows the thank-you with a 10-second countdown, then opens the same NBBL MEMBERS fan sign-up as `/fan` (members.nobackboard.com/signup/embed, email prefilled) in a pop-up. Paste the Kickstarter pre-launch link into `KICKSTARTER_URL` at the top of `360.html` once Kickstarter approves the project. The concept mockup is in `360-assets/`.
- **AZ Magic family survey (`/azmagic`):** `azmagic.html` is a page for AZ Magic families (experience survey with a per-athlete price question for one extra 90-minute session, plus a Founding Member invite). The Worker serves it at `/azmagic` and handles `POST /api/azmagic-survey`: it saves the response in the back office database (`nobackboard/nbbl-backoffice`, Surveys page) over the `BACKOFFICE` service binding with the secret `BACKOFFICE_SURVEY_TOKEN` (same value as `SURVEY_INTAKE_TOKEN` there), emails the answers via Resend to `SURVEY_TO_EMAIL` (default members@nobackboard.com), adds the family to HubSpot through the public form, and attaches the answers as a HubSpot Note when `HUBSPOT_PRIVATE_APP_TOKEN` is set. If the survey is closed in the back office, families are told so.
- **Gilbert gym site CTAs:** The yellow **Gilbert Gym Opening 9/1/26** nav button and all three Showcase Gym announcement graphics (`Gym Annoucement.png`, `Gym Annoucement 2.png`, `Gym Annoucement 3.png`) open [https://nobackboardbasketballgym.com/](https://nobackboardbasketballgym.com/) in a new tab. **Join the Movement** still goes to `#stay-in-touch`. The Gym nav/footer menu items still scroll to `#the-gym`.
- **Showcase Gym announcement graphics:** Text banners replaced with three graphics. Hero uses **`Gym Annoucement.png`**. The Gym copy uses **`Gym Annoucement 2.png`**. The Get Ready for Gilbert card uses **`Gym Annoucement 3.png`**.
- **Gilbert gym copy and SEO:** Title, description, and Open Graph/Twitter tags now lead with the NBBL Showcase Gym in Gilbert, Arizona (operations begin September 1, 2026). The Gym section copy frames Gilbert as the first physical operating node.
- **Nav and footer CTAs:** Yellow nav button is **Gilbert Gym Opening 9/1/26** (gym site). **Support Showcase Gym** GoFundMe lives in the footer Join column.
- **Tailwind production build:** Replaced Play CDN with CLI-built **`tw.css`** and `npm run build` / `build:css` for Vercel.
- **Brand accent (site-wide):** Primary accent **`#E70910`** (logo red); yellow CTAs **`#FFE500`** with black text.
- **PlayCenter campaign (The Tech):** CTA card with `id="playcenter-demo"` linking to the Indiegogo campaign (`https://www.indiegogo.com/en/projects/nobackboards/playcenter-by-nbbl`) and CTAs updated to **Back PlayCenter on Indiegogo** (links open in a new tab).
- **Join the Movement:** Contact block id **`#stay-in-touch`**; form submits to **`/api/contact`**.
