# Zephyra

A black, minimal photo site. Visitors see one big masonry wall of your photos; only you can
add, edit or delete them, from `/admin`.

- **Framework:** Next.js, exported as a static site (React + TypeScript)
- **Hosting:** GitHub Pages
- **Photos, settings and your admin login:** Supabase (free tier)

## How it works

There is no server. The site is plain files on GitHub Pages, and the visitor's browser talks to
Supabase directly with a *publishable* key. Security lives in the database
([supabase/schema.sql](supabase/schema.sql)): everyone can read photos, only users listed in the
`admins` table can upload, edit or delete.

| Where | What |
| --- | --- |
| `/` | The public wall. Click a photo for the viewer (← → keys, filmstrip, slideshow, fullscreen). |
| `/admin` | Sign in with your Supabase account, upload photos, edit them, set social links. |
| `src/lib/photos-client.ts` | Every read and write to Supabase. |
| `src/lib/edit.ts` | Brightness, contrast, crop, etc., applied in your browser before upload. |
| `src/lib/resize.ts` | Shrinks each photo and strips hidden location (GPS) data. Originals are never uploaded. |

## Run it on your computer

```bash
cd zephyra
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm install
npm run dev                  # http://localhost:3000 and /admin
```

## Deploy (GitHub Pages)

The workflow in `.github/workflows/deploy.yml` builds and publishes on every push to `master`
that touches `zephyra/`. One-time setup:

1. **Repo → Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. **Repo → Settings → Secrets and variables → Actions → Variables** → add two *repository variables*:
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same values as `.env.local`).
3. **Supabase → Authentication → URL Configuration:** set *Site URL* to `https://brendaponce.github.io`.
4. Push to `master` (or run the workflow from the Actions tab).

Never put a Supabase *secret* key or the legacy `service_role` key in this repo or in these variables.

## Supabase one-time setup

Run `supabase/schema.sql` in the SQL Editor, create your user under Authentication → Users
(tick *Auto Confirm*), add yourself to `admins` with the query at the bottom of the schema, and turn
off new signups.
