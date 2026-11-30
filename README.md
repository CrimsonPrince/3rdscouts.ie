# 3rd/40th/41st Dublin — Donnybrook Scout Group (`3rdscouts.ie`)

Static website for the **3rd/40th/41st Dublin, Donnybrook Scout Group** (*"All the Red Ties"*), rebuilt with [Astro](https://astro.build) for speed, accessibility, and zero-JS-by-default performance.

## Project Structure

```text
/
├── google-apps-script/
│   └── Code.gs              # Google Apps Script Web App backend for forms
├── public/
│   ├── favicon.ico
│   ├── favicon.svg
│   └── images/              # Group logos, section crests, and photography
├── scripts/
│   └── fetch-instagram.mjs  # Build-time Meta Graph API sync + image optimizer
├── src/
│   ├── components/          # Header, Footer, Hero, SectionCard, SectionDetail
│   ├── data/
│   │   └── siteData.json    # Announcements, sections & units, fallback news, contacts
│   ├── layouts/
│   │   └── Layout.astro     # Base HTML layout, metadata, and shared styles
│   ├── pages/               # File-based Astro routes
│   │   ├── index.astro
│   │   ├── about.astro
│   │   ├── join-us.astro
│   │   ├── contact.astro
│   │   ├── volunteering.astro
│   │   ├── our-hall.astro
│   │   └── sections/
│   │       ├── index.astro
│   │       └── [slug].astro # /sections/beavers, /cubs, /scouts, /ventures, /rovers
│   ├── styles/
│   │   └── global.css       # Brand tokens, typography, grids, buttons, and forms
│   └── utils/
│       ├── instagram.ts     # Reads synced Instagram feed with siteData fallback
│       └── mailtoForm.ts    # Client-side form validation & mailto draft helper
└── package.json
```

## Setup & Development

Requires **Node.js >= 22.23.4**.

```sh
# 1. Install dependencies
npm install

# 2. Start the development server (http://localhost:4321)
npm run dev

# Or start Astro dev in background mode:
npx astro dev --background
# Manage with: npx astro dev status | npx astro dev logs | npx astro dev stop

# 3. Build the production static site to ./dist/
npm run build

# 4. Preview the production build locally
npm run preview
```

## Updating Content & Announcements

Most recurring updates—including homepage announcements, weekly section meeting times, leader contact emails, and recent adventure highlights—are stored in [`src/data/siteData.json`](src/data/siteData.json). Edit that file and rebuild (`npm run build`) to publish updates.

## Google Sheets & Apps Script Setup (Forms)

The Youth Application, Adult Application, Scout Hall Booking, and Contact Enquiry forms can submit directly to a Google Sheet (with email notifications and automatic `mailto:` fallback):

1. Open or create a Google Sheet under your group's Google account (e.g. `apply@donnybrookleaders.com`).
2. In the Sheet, open **Extensions → Apps Script** and replace the contents of `Code.gs` with [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. Click **Deploy → New deployment**, choose **Web app**, set:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. Authorize the script when prompted and copy the deployed Web App URL (`https://script.google.com/macros/s/.../exec`).
5. Set that URL in either:
   - `.env` as `PUBLIC_APPS_SCRIPT_URL=...` (see [`.env.example`](.env.example)), or
   - [`src/data/siteData.json`](src/data/siteData.json) under `forms.appsScriptUrl`.
6. Rebuild the site (`npm run build`). Submissions will automatically create and populate the **`Youth`**, **`Adults`**, **`Hall Bookings`**, and **`Enquiries`** tabs.

## Instagram Feed Setup (Meta Graph API)

At build time, [`scripts/fetch-instagram.mjs`](scripts/fetch-instagram.mjs) fetches the latest posts from `@donnybrookscouts` via Meta's Graph API (`v26.0`), downloads and optimizes images into `public/images/instagram/` (`.webp`), prunes removed/older post images, and writes `src/data/instagram-feed.json`. Both generated paths are gitignored. If `INSTAGRAM_ACCESS_TOKEN` or `INSTAGRAM_BUSINESS_ACCOUNT_ID` is unset (e.g., local builds) or the API is unavailable, [`src/utils/instagram.ts`](src/utils/instagram.ts) automatically falls back to `news` in [`src/data/siteData.json`](src/data/siteData.json).

### One-Time Meta Setup (Least-Privilege System User Token)

1. **Create a Meta App:** In the [Meta for Developers](https://developers.facebook.com/) dashboard, create a Business app and add the **Instagram Graph API** / **Facebook Login for Business** product.
2. **Create a System User:** Open **Meta Business Manager → Settings → Users → System Users**, click **Add**, and create an **Employee** (non-admin) System User (e.g. `Website Feed Sync`). Do **not** use an Admin System User for this read-only feed sync.
3. **Assign Assets:** Assign your Meta App, your linked **Facebook Page**, and your **Instagram Business Account** to that System User with **read-only / view** permissions only—do **not** grant Full Control or Manage permissions.
4. **Generate Token:** Click **Generate New Token** for that System User, choose your app, select only the minimum read-only scopes (`instagram_basic` and `pages_show_list`), and prefer a finite expiration (e.g., 60 days or 1 year) with a calendar reminder to rotate it periodically (and revoke immediately in **Business Manager → System Users** if ever compromised). Copy the generated token immediately.
5. **Add GitHub Secrets:** In your GitHub repository, open **Settings → Secrets and variables → Actions** and add:
   - `INSTAGRAM_ACCESS_TOKEN` *(required)* — your System User token
   - `INSTAGRAM_BUSINESS_ACCOUNT_ID` *(required)* — your Instagram Business Account ID
6. **Local Testing (optional):** Copy [`.env.example`](.env.example) to `.env`, set `INSTAGRAM_ACCESS_TOKEN` and `INSTAGRAM_BUSINESS_ACCOUNT_ID`, and run:
   ```sh
   npm run fetch:instagram
   ```

### Automatic & Manual Syncs

- **Scheduled rebuilds:** [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs automatically twice daily (`07:00` and `19:00` UTC) with `INSTAGRAM_STRICT=true` to pull new posts, reflect caption edits, and drop deleted posts. If the token expires/is revoked or the Meta API fails during a scheduled run, the workflow fails (triggering GitHub notifications) instead of silently overwriting the live site with stale fallback posts.
- **Manual refresh:** In GitHub, open **Actions → Deploy to GitHub Pages → Run workflow** to publish a new Instagram post immediately.
- **GitHub 60-day cron note:** GitHub automatically pauses scheduled workflows if a repository receives no commits for 60 days (and sends a 1-click email notification to re-enable them).
