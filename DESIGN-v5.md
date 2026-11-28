# Trip Planner v5: home, onboarding, catch-up, many trips, and joy

v4 (DESIGN-v4.md, current src/) is live at https://4samtaylor.github.io/trip-planner/ with Supabase + Google Maps. v5 adds what a real shared planning product needs around the planner, and makes moving through it feel good. Keep everything that works; restructure navigation.

## Problems to solve (from the user)
1. A friend who opens an invite has no context: what's this trip, what's decided, where do I go.
2. When someone changes things, the other person can't quickly see what changed or what's being suggested.
3. No notifications.
4. Only one trip; can't create a new one or keep a list of trips (also needed to test the from-scratch experience).
5. No home dashboard: overall progress, what's left, estimated budget.
6. New trips should start with a guided "get started" wizard that feels great: clean animations, satisfying lock-ins.
7. Navigation should feel tactile and fun. Borrow what works in social apps.
8. "Idea" is a vague name. "Book" rolls up too much. Cut menu fatigue and the need to cross-reference tabs.

## Principles
- **One home, four places.** Everything is reachable in two taps, and every screen shows the context you'd otherwise go look for (dates, nights, hotel, budget impact) inline.
- **Changes come to you.** Never make people hunt for what's new: stories, badges, a catch-up screen, push.
- **Every decision is a small win.** Locking in a date, a stop, a hotel or a breakfast spot gets a tiny celebration (spring + check + haptic) and moves a progress ring.
- **Suggest, don't overwrite.** Anything added by one person shows up for the other as a suggestion with quick reactions; nothing feels like someone else silently changed your plan.

## Information architecture
Bottom tab bar on phone, left rail on desktop. Four tabs plus a center action:

| Tab | What lives here (absorbs) |
|---|---|
| **Home** | Trip dashboard: hero, progress, Up next, What's new, budget snapshot, Before you go checklist (to-dos + packing), countdown. |
| **Map** | Big picture: stops on the live map, route & nights, flights (start/end), stays per stop. (Was: flight bar, Places, Route, Stays.) |
| **Days** | Day-by-day per stop with meal/activity nodes and the spot finder; the Spots shortlist per city sits at the top of each stop. (Was: Your days + Ideas bucket.) |
| **Wallet** | Money and bookings together: "To book" timeline with owners and deadlines, everything booked with confirmation codes (flights, stays, tickets), budget vs estimate, shared costs/who owes whom. (Was: Book sheet.) Codes are tap-to-copy; this is also what you open at the airport. |
| **center (+)** | **Save a spot**: the universal capture (search Google or paste a link/name), filed to the right city. |

Naming: "Idea" → **Spot** ("Save a spot", "Spots in Kyoto", "12 spots to vote on"). A spot is any place you might go: food, sight, bar, onsen. "Book" → **Wallet**. The checklist is **Before you go** on Home.

The guide (chapters) stays, but lives as the **Up next** card stack on Home and inline "next step" cards on Map and Days, not as a floating panel everywhere. Header keeps trip name + people avatars (presence ring when online) + trip switcher.

## 1. Home dashboard
Top to bottom (phone):
- **Hero**: trip name, dates, "142 days to go" countdown, a mini map of the route (static render of stops + line), people avatars.
- **Stories row** (What's new): one bubble per person with a ring when they have unseen changes ("Alex · 6"). Tap → catch-up viewer (below).
- **Progress**: 5 small rings or a segmented bar: Dates & flights · Stops & nights · Stays · Days · Booked. Tap a ring → jumps to that place.
- **Up next** (max 3 cards, swipeable): the guide's next steps, each one-tap actionable inline ("Vote on 12 spots" → swipe deck; "Pick a hotel in Kyoto" → Map/Kyoto stays; "Shibuya Sky tickets open in 3 days, nobody owns it" → Assign me).
- **Budget snapshot**: estimated total vs target, per person, with booked (solid) / planned (striped) / estimated (light) bar. Estimates for unbooked items use smart defaults per category and city (Japan: hotel ¥18k/night per room mid, food ¥6k/person/day, rail from the rules table; elsewhere generic USD defaults), clearly labeled "estimate", editable.
- **Before you go**: checklist progress with the next 3 items inline (check them right here).
- Quiet footer: "Trip settings · Invite · My trips".

## 2. First open for an invited friend (welcome walkthrough)
Shown once per person per trip (remember in `people/{id}.onboarded` and localStorage).
1. **Invite screen**: "Samuel invited you to plan Japan 2027" with the route map animating in (line draws stop to stop), dates, people. Button: "I'm in". Then "What should we call you?" (or pick existing person).
2. **The trip so far** (3 swipeable cards, story-style with progress bars at top, auto-advance optional):
   - Where & when: route with nights per stop, dates/flights status.
   - What's decided: stays booked/picked, must-do spots, days planned count.
   - What needs you: e.g. "12 spots waiting for your vote · 2 questions to answer · Hotels in Kyoto to pick".
3. **How to get around**: one screen showing the 4 tabs and the + button with one line each (no coach-mark maze).
4. **First action**: "Start by voting on 12 spots" → swipe deck (Yes / Maybe / Pass with swipe right/up/left and buttons). Ends with "Done! You and Samuel both want 7 of these."
Skippable at every step ("Skip intro").

## 3. Catch-up: what changed while you were away
- Data: `activity` log from the server (see Backend): every create/update/delete with who, when, before/after.
- On open (or tapping a story bubble), if others made changes since your last seen time: a **story viewer** (full-screen on phone, centered card on desktop) with one card per *meaningful group* of changes, newest first, e.g.:
  - "Alex added 3 spots in Kyoto" (thumbnails/names, each with quick reactions)
  - "Alex moved Hakone to 2 nights · Osaka now 1" (before → after)
  - "Alex booked Hotel Gracery Shinjuku · $640 · code saved"
  - "Alex picked breakfast on Day 2: Onibus Coffee (4.6★)"
  - "Alex voted on 14 spots: you both want 6"
  Each card: who + time, a clear before → after, a "See it" button that deep-links to the exact place, and **reactions** (👍 ❤️ 🤔 👎 as tapbacks) + reply ("Love this", short text). Reactions/replies show on the item for both.
- Group/merge rules: same person + same kind + within 30 min → one card; votes collapse into one card; ignore noise (seen marks, reorders that net to zero, own changes).
- End card: "You're caught up" with a small celebratory animation, and a summary line.
- Afterwards, changed items carry a small dot until viewed; Home stories ring clears.

## 4. Suggestions and reactions (social layer)
- Every spot, stay candidate, slot candidate, and route/nights change can receive **reactions** (tapbacks) and a short **comment thread**: `reactions/{targetKey}` doc `{ [personId]: emoji }`, `comments/{id}` `{target, by, text, at}`.
- Spots added by someone appear to others as **"Alex suggested"** until the other person votes; disagreements still surface as "Talk about it".
- **Polls** for open questions (the old "Still to decide"): a question with 2–4 options, each person taps; shows results like an Instagram poll; locking the answer = celebration. Free-text answer still allowed.
- **@mention** in comments sends a push to that person.
- Presence: avatars glow when someone is online; "Alex is looking at Kyoto" shown subtly on that stop.

## 5. Notifications
- In-app: tab badges (Home stories count, Days/Map dots on changed items), a toast when the other person makes a change while you're here ("Alex added Ichiran to Day 3 dinner · See").
- **Web push** (opt-in from Home after the first change you receive, or Settings): the site becomes an installable PWA (manifest, icons, service worker). Push is sent by a Supabase Edge Function on a 2-minute digest so it doesn't spam: "Alex made 5 changes to Japan 2027: added 3 spots in Kyoto, booked a hotel". Tapping opens the catch-up viewer. On iPhone, push only works after "Add to Home Screen" (iOS 16.4+), so the opt-in explains that with a 2-step visual.
- Client: register `sw.js`, `pushManager.subscribe({userVisibleOnly:true, applicationServerKey: VAPID_PUBLIC})`, save with `rpc('save_push_sub', {p_key, p_person, p_sub})`; unsubscribe → `delete_push_sub`. VAPID public key comes from `config` constant in code (coordinator will provide; use placeholder `VITE_VAPID_PUBLIC_KEY` env at build, and hide push UI if empty).
- Write the Edge Function source at `supabase/functions/notify/index.ts` (Deno): every run, for each trip with activity in the last N minutes not yet notified, for each subscription whose person didn't make those changes and whose `last_sent` < newest change, send one digest push (Web Push with VAPID via `jsr:@negrel/webpush` or `npm:web-push`), update `last_sent`, delete subs that return 404/410. Reads tables with the service role (env `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). The coordinator deploys it and schedules it with pg_cron every 2 minutes.

## 6. Many trips: My trips, new trip, save
- Trips are opened by key. The device keeps **My trips** in localStorage: `[{key, name, lastOpened, role}]`; names refresh via `rpc('trip_info', {p_key})`.
- Trip switcher (tap trip name in header): list of my trips with mini route + dates, "+ New trip", "Join with a link" (paste invite).
- **New trip**: client generates a 32-char URL-safe key (crypto.getRandomValues), calls `rpc('create_trip', {p_key, p_name})`, then writes the first docs (trip/main, people/{me}) and launches the wizard.
- **Save / copy**: "Duplicate trip" (copy all docs to a new key, optional "keep votes/bookings" off by default) for templates or testing; "Export" = copy a text summary to clipboard.
- Landing page (no key): hero "Plan a trip together", "Start a new trip", "My trips" (if any on device), "Have an invite link? Paste it".

## 7. Get started wizard (new trips)
Full-screen, one question per screen, big type, progress dots, back/skip on each, springy transitions (slide + fade, 220–320ms), and a **lock-in moment** on each answer (button morphs to a check, light haptic `navigator.vibrate(10)` where supported, progress dot fills with a pop).
1. "Where to?" country/region search (Google autocomplete with types `country`/`administrative_area_level_1`, or free text) → map flies there.
2. "Who's coming?" your name, then "Invite your friend" (Copy invite link / Share sheet via `navigator.share` when available) – can skip.
3. "When?" dates calendar or "Not sure yet" (length + season cards).
4. "Flying from?" home airport + arrival/departure airports suggested for the destination (largest airports) → "Find flights" link, "Booked already?" optional.
5. "Where do you want to go?" search + map tap to add stops, with popular stops for known countries (Japan list), each add pops a numbered pin onto the map.
6. "How many nights each?" steppers with the nights bar filling to the total; "Our pick" suggestion button.
7. "Where will you stay?" per stop: quick choose neighbourhood or "Later".
8. Finale: a **trip card** reveal (route line drawing, stats: X stops, Y nights, Z spots), confetti-lite (CSS, 1.2s, reduced-motion safe), buttons "Go to my trip" and "Invite friend".
Every step writes immediately (so a friend joining mid-wizard sees progress). Leaving the wizard keeps answers; Home shows "Finish setting up (4 of 8)".

## 8. Feel: navigation and micro-interactions
- Pressable everything: `:active` scale(.97) with 120ms ease-out, spring back; tab switch with sliding indicator; sheets slide up with velocity-aware drag-to-dismiss and backdrop fade; View Transitions API between tabs where supported (fallback: crossfade 160ms).
- Lists animate insertions/removals (FLIP); votes animate the card off (swipe deck) and bump counters.
- Celebrations are small and rare: lock-ins, "both want this" match ("It's a match!" heart burst for spots you both say yes to – Hinge/Tinder inspiration), chapter complete, trip fully booked.
- Skeletons instead of spinners; optimistic everything; undo toasts stay.
- All motion respects prefers-reduced-motion; haptics only on supported devices.
- Social inspirations used deliberately: Stories (catch-up), swipe deck (voting), tapbacks (reactions), polls (decisions), match moment (consensus), activity badges (what's new), presence rings (who's here), progress rings (Apple Fitness) for planning progress, share card (finale).

## Cross-referencing killers (no backtracking)
- Every day card shows the hotel, the date, weather-free basics (sunrise not needed), and the budget delta of picks.
- Every stay result shows nights, dates and total estimated cost for this stop.
- Every booking/deadline shows who owns it and links to the item; every item shows its booking status.
- Map stop sheet shows its stay, spot count, days planned, and next action.
- The spot finder shows distance from the hotel and the slot before/after.

## Backend (coordinator provides; already designed)
- `rpc('create_trip', {p_key, p_name})` → `{ok:true}`; rate limited (`rate_limited`).
- `rpc('get_activity', {p_key, p_since?, p_limit?})` → rows `{id, path, op:'create'|'update'|'delete', by, at, before, after}` newest first (before/after null for big docs).
- `rpc('delete_doc', {p_key, p_path, p_by})` now takes `p_by` so deletes are attributed.
- `rpc('trip_info', {p_key})` → `{name, created_at, last_change}`.
- `rpc('save_push_sub', {p_key, p_person, p_sub})`, `rpc('delete_push_sub', {p_key, p_endpoint})`.
- Trip name lives in `trips.name` (set at creation) and `trip/main.name` (editable; show the doc value).

## Testing
Extend the fake server (tests/fake) with the new RPCs and activity log. E2E at 390 and 1200: invited friend first open (welcome → story cards → swipe votes → match), catch-up viewer after the other person's batch of changes (grouping, reactions, deep links, caught-up end card), Home dashboard numbers (budget estimate math, progress), new trip wizard end to end with animations (reduced-motion run too), trip switcher (create, switch, duplicate, leave), push opt-in UI with a fake PushManager, all four tabs, + Save a spot. Keep all v4 tests passing. Look at screenshots and iterate until it feels polished and joyful, not busy.
