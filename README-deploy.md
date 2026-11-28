# Trip planner v5: deploying and going live

A static site (Vite + React + TypeScript). It talks to one Supabase project for the shared plan and, once a key
is added, to Google Maps for the live map and search. No server of its own.

- Site: `https://4samtaylor.github.io/trip-planner/` (Vite `base` is `/trip-planner/`)
- Build: `npm ci && npm run build` writes `dist/`
- Unit tests: `npm test` (the backend shim against an in-memory fake)
- Browser tests: `npm run build && npm run test:e2e` (Python Playwright; needs `pip install playwright` and
  `playwright install chromium`). They run against a local fake backend and a fake Google. Nothing real is touched.

## 1. How the trip key and invite link work

There are no accounts. A trip is opened with a secret **trip key** (20 characters or more). Whoever has the key
can read and edit that trip, so treat the invite link like a house key.

- The invite link is `https://4samtaylor.github.io/trip-planner/?t=KEY`. Keys are URL-safe (letters, digits, `-` and `_`), so the link needs no escaping.
- The easy way to get it: **Settings > Copy invite link**. Use that button rather than typing the link by hand.
- On first open the site reads `t`, saves it on that device (`localStorage` `tp:key`), and removes it from the
  address bar, so it doesn't end up in screenshots or browser history suggestions.
- After that, plain `https://4samtaylor.github.io/trip-planner/` opens the same trip on that device.
- **Settings > Leave this trip on this device** forgets the key and the saved copy on that device. Nothing is
  deleted from the trip; the invite link opens it again.
- First time on a device the site asks **Who are you?** with the people already on the trip as buttons, plus
  "I'm someone new". The choice is saved on the device (`tp:me`) and stamps votes, edits and bookings.
- No key: a landing page that says "Open your invite link", with a box to paste one. New trips are created by
  the owner (in the database), not from the site.
- A wrong or cut-short key shows "This link doesn't open a trip".

The key is sent only to the Supabase functions (`get_docs`, `put_doc`, `delete_doc`). The realtime channel name
is `trip-` plus the first 32 hex characters of the key's SHA-256, so the key itself never appears in a channel
name. A copy of the plan is kept in `localStorage` on each device so it still opens with no signal.

**To invite someone to the existing trip:** open the trip yourself, go to Settings, and press **Copy invite link**.
Paste that into a message to them. (The very first time, before anyone has the link, the owner builds it once as
`https://4samtaylor.github.io/trip-planner/?t=<the trip key>`.)

## 2. Setting the Google Maps key

Everything works without a key (typed place names, the schematic Japan map, all links out). The live map, place
search, hotel search and "top nearby" need one.

1. In Google Cloud Console create a project (or reuse one) with billing on. Maps Platform has monthly free caps;
   this site is built to stay inside them.
2. Enable two APIs: **Maps JavaScript API** and **Places API (New)**.
3. Create an API key. Under **Application restrictions** choose **Websites** and add
   `https://4samtaylor.github.io/*` (add `http://localhost:5173/*` if you run `npm run dev`).
   Under **API restrictions** limit the key to the two APIs above.
4. Open the site, go to **Settings** (the gear), paste the key under **Google Maps > Maps API key**, and leave
   the field. The map turns on for both of you: the key is stored in the trip doc `config/maps`
   `{ apiKey, mapId? }`, readable by anyone with the trip link. That is why step 3 matters: the website
   restriction is what stops anyone else using it.
5. Optional: a **Map ID** for a cloud-styled map. Leave it empty to use the built-in calm style.
6. Recommended: in Google Cloud set a daily quota cap on Places API (New) as a seat belt.

How the site keeps calls low: lists ask only for the fields shown; searches are remembered for the visit;
anything you save (stop, idea, hotel, candidate) keeps its place details on the doc so later views never ask
again; photos and opening hours are fetched only when you open one place and tap; typing waits 300 ms and
needs 2 letters; autocomplete uses session tokens.

If Google rejects the key, the site falls back to the no-key mode and Settings says so.

## 3. Deploying with GitHub Pages

The workflow at `.github/workflows/pages.yml` builds with npm and deploys `dist/` on every push to `main`
(`actions/upload-pages-artifact` + `actions/deploy-pages`).

One-time setup:

1. Create the repo `4samtaylor/trip-planner` and push this folder to `main` (commit `package-lock.json`).
2. Repo **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. Push. The Actions tab shows the build; the site appears at `https://4samtaylor.github.io/trip-planner/`.

If the repo name or owner ever changes, update `base` in `vite.config.ts` and `SITE_URL` in `src/lib/cloud.ts`.

## 4. Supabase: what the site expects

The site ships the project URL and the publishable key (safe in client code) in `src/lib/cloud.ts`. It uses only:

- `rpc('get_docs', { p_key, p_since? })`
- `rpc('put_doc', { p_key, p_path, p_data, p_mode: 'set' | 'update' | 'merge', p_by })` returning the new row
- `rpc('delete_doc', { p_key, p_path })`
- Realtime: public channel `trip-<sha256(key) first 32 hex>`, broadcast event `doc`, plus presence on the same
  channel for "who's here".

Before going live, check in the Supabase dashboard:

- The three functions are executable by the `anon` role, and the `docs` table itself is not (RLS on, no policies).
- Realtime is enabled for the project, and the database broadcast is sent as a **public** message
  (the client subscribes without a token).
- The trip key for the current trip exists in whatever table the functions check, and the current trip data
  (the contents of `seed-export.json`) is loaded under it.

If live updates ever go quiet, the site still catches up: it refetches changes every 20 seconds while the tab
is visible, and fully on focus and on reconnect.

## 5. First open checklist

1. Open the invite link, choose "Samuel".
2. Settings: paste the Maps key. The map should appear within a second or two.
3. Set From, To and Dates in the bar at the top. "Find flights" should open Google Flights with the search filled.
4. Copy the invite link and send it to the other traveller.

## 6. What v5 adds to the deploy

- **More SQL functions.** The site now also calls `create_trip`, `trip_info`, `get_activity`, `save_push_sub`, `delete_push_sub`,
  and passes `p_by` to `delete_doc`. All must be executable by `anon`.
- **Notifications.** `VITE_VAPID_PUBLIC_KEY` is read at build time (it is in `.env.production`, and it is public by design).
  With it empty, every notification control is hidden. The private key lives only in the Edge Function secrets.
- **Edge Function.** `supabase/functions/notify/index.ts` sends the digest. Check the table and column names in the block at
  the top of that file against the database, then `supabase functions deploy notify` and set the secrets
  `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Schedule it with `supabase/notify-cron.sql`.
- **Installable.** `public/manifest.webmanifest`, `public/icon-192.png`, `public/icon-512.png` and `public/sw.js` ship in `dist/`.
  The worker only shows notifications; it caches nothing.
- **Many trips.** New trips are made from the site. Each device keeps its own list in `localStorage` (`tp:trips`).
  A new trip copies the Maps key from the last trip opened on that device.
- **Tests.** `npm run test:e2e` runs both `tests/e2e.py` (v4 flows) and `tests/e2e_v5.py` (v5 flows).
