# Trip Planner v6: the map is Home, every big call is a proposal

Build brief, self-contained. v5 (DESIGN-v5.md, current `src/`) is live. v6 changes how decisions get made and how Home shows them. It keeps the stack (React, Supabase RPC doc store with realtime broadcast, Google Maps JS + Places New, static GitHub Pages) and keeps every canonical doc v5 reads.

## What the user asked for, and where v6 answers it
| Ask | v6 answer |
|---|---|
| Home sketch "doesn't tell us anything about what the stops are" | Home is a live map. Pins read "Kyoto · 3". |
| Each collaborator taps cities, + / − nights | **Where** step: tap a city on the Home map, set nights in the tray under it. One doc per person. |
| See who suggested what, by person, under the map | **By person** rows directly under the map in Where and Route. |
| Each suggested route is a poll: comment, suggest alternative, upvote | **Route** step: a carousel of route proposals. `I'm in`, `Change it`, comments. |
| Grease the wheels at each level | One mechanic everywhere: suggest, I'm in, locked. Planner seeds "Our pick" so nobody starts from blank. |
| Date and airport boxes don't bring up the keyboard, helper popup covers them | One full-screen `SearchSheet`, focused inside the tap handler. No popovers on phone. See "Input fix". |
| Flow is overwhelming | No wizard, no rings, no Up next carousel, no Map tab. One open decision on screen. |
| Clear, collaborative, fun, resumable, core first | Rail of decisions showing the answers; "Since you left" strip; core calls are When, Where, Route, everything else waits and can be skipped. |

## Three rules that hold everywhere
1. **One navigation model.** Home = map + decision rail + one panel. Tapping a rail chip changes the panel and what the map shows. Nothing else navigates decisions.
2. **One decision mechanic.** A *proposal* is a card. People tap **I'm in**. When everyone is in on the same card it is **locked** and written into the plan. To disagree you tap **Change it** (makes your own version) or comment. There is no "no" button.
3. **Two kinds of thing.** *Big calls* use proposals: `when`, `dates`, `route`, `airports`, `area:{stop}`, `stay:{stop}`. *Small stuff* (spots, day slots, bookings, costs, checklist) is edited directly with votes exactly as in v5. No proposal, no lock.

## Navigation
- **Bottom bar:** `Trip` · `+` (Save a spot) · `Days` · `Wallet`. The Map tab is gone, because Trip is the map.
- **Header (52px):** `Japan 2027 ▾` (trip switcher) · `Apr 6–16 · 129 days` · avatars (tap = people and invite sheet).
- **Rail (56px, horizontal scroll):** `When · Where · Route · Flights · Stays · Spots · Days › · Book ›`. Each chip shows its answer once there is one ("Apr 6–16", "5 places", "4 stops · 10n", "HND / KIX", "2 of 4", "7 matches"). `Days ›` and `Book ›` show state and switch to those tabs.
  - Chip states: dashed grey = not started; dashed in a person's colour = proposals open; solid navy + check = locked; small red dot = waiting on you; "Later" label = skipped.
  - On open the rail selects the first step that needs *you*; if none, the last step you had open (localStorage `v6.step.{tripKey}`).
- **Map height** is set by the step: *tall* (min(56vh, 400px)) for Where and Route, *short* (200px) for the others. A drag handle between map and panel toggles it.
- **Visual language (from the "pencil and ink" idea):** proposed = dashed line, hollow pin ringed in the proposer's colour. Locked = solid navy line, filled pin. Booked = filled pin with a small check tab.

## The proposal card (one component: `ProposalCard`)
```
┌──────────────────────────────────────┐
│ (A) Alex suggests · 2h      vs yours │  author, age, parent link
│ Tokyo 4 → Hakone 1 → Kyoto 3 → Osaka 2│  body (varies by decision)
│ 10 of 10 nights ✓   +1 Kyoto −1 Osaka│  fit + diff vs parent
│ "Kyoto gets 3 for the temples"       │  optional one-line note
│ (A)(S̶)  1 of 2 in · waiting on you   │  filled = in, dashed = waiting
│ [  I'm in  ]  [ Change it ]  [💬 2]  │  48px buttons
└──────────────────────────────────────┘
```
- `by: 'planner'` cards carry an **Our pick** ribbon and a one-line why. The planner is never "in".
- At most 3 cards expanded per decision, sorted by number in, then newest. The rest fold into "2 more".
- Each person has at most one open proposal per decision. Posting a new one retires your old one.
- Payloads are immutable. `Change it` always creates a new proposal with `parent` set.
- Double-tap the body = I'm in. Long-press = tapback reactions (existing `reactions/`).

### Lock rules (the whole rulebook)
| Situation | What happens |
|---|---|
| Everyone in the trip is in on one card | The tap that completes it locks it. Card flips to **Locked in** (spring, 10ms haptic), toast "Route locked in · Undo" for 8s. |
| You are the only person in the trip | Suggesting is deciding. It locks at once. |
| 3 or more people, more than half are in, card is 24h old | Anyone who is in sees **Call it**. People who had not weighed in get a "Since you left" line with **Reopen**. |
| Someone wants to change a locked answer | `Change it` on the locked card makes a new proposal. The old answer stays the plan until the new card locks. Chip reads "Locked · 1 change suggested". |
| Nobody wants to decide now | `Later` in the panel's overflow. Chip goes dashed "Later". Nothing downstream is blocked; later steps use defaults labelled "assumed". |

No timers, no silence locks, no cron. Locking is a pure function of `props/*` and `people/*`, so every client computes the same thing.

### Resuming
- **Since you left** strip above the panel, at most 3 lines, built from the existing activity log, with one button: `Your turn →` (selects the step that needs you). "See all" opens the existing catch-up story viewer.
- Rail red dots = decisions with a card you have not answered.
- Everything you touch is saved as you touch it (picks, nights). The half-edited `Change it` sheet is kept in localStorage per decision and offered back: "Pick up your route edit?"
- Push copy is always one decision: "Alex suggested a route. In, or change it?" deep link `#d/route`.

## Home at 390px (Trip tab, step = Where)
```
┌──────────────────────────────────────┐
│ Japan 2027 ▾   Apr · ~10n     (A)(S) │ 52
├──────────────────────────────────────┤
│              MAP (tall, 360)         │
│   Kanazawa·2      ◌ Nagano           │  faint labels = candidates
│        (Kyoto·3)◐   (Tokyo·4)●       │  ring segments = who wants it
│   ◌ Hiroshima   (Osaka·2)○           │
├──────────────────────────────────────┤
│ When✓Apr│[Where 5]│Route •│Flights│… │ 56 rail
├──────────────────────────────────────┤
│ Kyoto · temples, gardens             │  tray: the selected city
│ [ − ]   3 nights   [ + ]      Remove │  48px steppers, thumb zone
│ Your nights ████████░░ 8 of 10       │
│ BY PERSON                            │
│ Both   (Tokyo 4)(Kyoto 3)            │
│ Samuel (Hakone 1)                    │
│ Alex   (Osaka 2)(Kanazawa 2)  +mine  │
│ 🔍 Somewhere else                    │
├──────────────────────────────────────┤
│ [      Suggest my route →          ] │ sticky CTA
│  Trip      (+)      Days     Wallet  │ 64 + safe area
└──────────────────────────────────────┘
```
The Home screen *is* this. There is no separate dashboard. Budget and Before-you-go are one quiet line at the bottom of every panel ("Est. $6,390 · Before you go 4/18") that opens Wallet.

## The steps

### 1. Start & who
**Core:** where, and who. Not a rail step.
- **Start a new trip** → full screen "Where to?" One field, focused in the tap handler so the keyboard is up, results listed under it. Six chips below (Japan, Italy, Portugal, Mexico, Iceland, "Not sure yet"). Pick → map flies there.
- → "Who's coming?" Your first name (prefilled if known) and one big button **Invite with a link** (`navigator.share`, else copy). Link under it: "Just me for now".
- Trip name is set automatically ("Japan 2027") and editable by tapping the title. Never asked.
- Lands on Home, step When. Two screens, no progress dots.
- **Invited friend:** one page. Map of the destination (or the route so far), "Samuel invited you to plan Japan 2027", name field, **I'm in**. Then one card "Where things stand" listing the locked answers and "2 things need you", button **Show me**. Lands on the first step that needs them.
- Deferred: cover, roles, home airport (asked in Flights).
- Data: `trip/main {name, nameAuto, dest, createdBy}`, `people/{id} {name, color}` as v5. No proposal.

### 2. When
**Core:** roughly when and how many nights. Exact dates are a follow-up.
```
map short (200): destination, no pins needed
When ✓ … rail
When-ish?
┌ Our pick ───────────────────────────┐
│ Early April · 10 nights             │
│ Cherry blossom. Busiest weeks.      │
│ [ I'm in ] [ Change it ] [💬]       │
└─────────────────────────────────────┘
┌ Mid October · 12 nights … ┐ ┌ Late Dec · 10 … ┐
＋ Suggest another     We already know our dates
```
- Three planner cards from a per-country season table (`lib/expert.ts`; generic fallback: next spring / autumn / winter at 7, 10, 14 nights).
- **Suggest another** expands in place: month chips (scroll) + big − nights +, then `Suggest`. No keyboard.
- Lock writes a *rough* answer. Chip: "Apr · ~10n". Where and Route are now unblocked with a real nights total.
- Follow-up card appears after lock: **Pick exact dates**. Opens the calendar sheet (full screen on phone): static line "Tap the day you leave, then the day you're back" above a scrolling month grid, opened at the locked month. Two taps → a `dates` proposal. `Later` is fine.
- "We already know our dates" goes straight to the calendar sheet; locking `dates` also locks `when`.
- Optional, phase 2: "Weeks I can't go" (tap weeks to toggle, no drag). Conflicts print on cards: "Alex is away Apr 1–5".
- Data: `props {dec:'when', payload:{month, year, nights, why}}`, `props {dec:'dates', payload:{start, end}}`.
- Lock writes: `when` → `trip/main {month, season, nights, length}`; `dates` → `trip/main {start, end, nights, length:'dates', guide:{when:'done'}}`.

### 3. Where (the user's interactive map)
**Core:** which places each of us wants, and for how long. Never locks on its own; Route locks it.
- Layout: the Home diagram above.
- **Tap a candidate label** → it joins *your* picks with the suggested nights (existing `suggestNights`), pin pops in your colour, the tray under the map shows it with − / + steppers.
- **Tap a pin someone else added** → tray shows "Alex wants Kanazawa · 2 nights" and **I want this too** (copies it into your picks; you can change your nights).
- **Tap your own pin** → tray with steppers and Remove. Removing only removes *your* pick.
- Steppers live in the tray, not on the map. Floating steppers on a Google map at 390px are a mis-tap machine.
- A city everyone picked: pin ring closes, one "Both want Kyoto" heart burst (existing match animation).
- **By person** rows under the map: `Both` first, then one row per person, chips "City n". Tap a chip → map flies there and selects it.
- **Somewhere else** → `SearchSheet` (Places autocomplete, localities and regions).
- Candidates: curated list for known countries (`CANDS` in `lib/expert.ts`, with a vibe word); otherwise one Places Text Search for localities in the destination bounds, capped at 12, cached in `cache/cities`.
- Sticky CTA **Suggest my route →**: orders your picks by nearest neighbour from the arrival end (existing geo helper), posts it as your route proposal, switches to Route.
- Fun: pins landing live in the other person's colour; the match burst; the nights bar filling.
- Data: `picks/{personId} {cities:{[cityKey]:{name, placeId, lat, lng, nights, at}}}`. One doc per person, so two people never write the same doc.

### 4. Route
**Core:** one ordered list of stops with nights that everyone is in on.
```
┌──────────────────────────────────────┐
│ MAP (tall): focused route dashed in  │
│ author colour, others hidden;        │
│ pins "Tokyo·4", leg pills "2h15 🚄"  │
├──────────────────────────────────────┤
│ …│Where 5│[Route •]│Flights│…        │
├──────────────────────────────────────┤
│ ‹ card 1 of 3 ›   (swipe = map changes)
│ ┌ Our pick ────────────────────────┐ │
│ │ Everything you both picked       │ │
│ │ Tokyo 4 → Hakone 1 → Kyoto 3 →   │ │
│ │ Osaka 2 · 10 of 10 nights ✓      │ │
│ │ East to west, no backtracking.   │ │
│ │ ( )( ) nobody in yet             │ │
│ │ [ I'm in ] [ Change it ] [💬]    │ │
│ └──────────────────────────────────┘ │
│ BY PERSON  Both Tokyo, Kyoto · …  ▾  │
└──────────────────────────────────────┘
```
- Cards: each person's route (from `Suggest my route`), plus up to two planner cards when there are 2+ people: **Just what you both picked** (the overlap) and **Everything you both picked** (the union, nights fitted with existing `fitNights`). Planner cards are skipped when identical to a person's card.
- Swiping the carousel changes which route the map draws. Only the focused route is drawn. No overlapping lines.
- **Change it** opens the edit sheet (full screen): 160px map on top, then a list. Each row: drag handle, city, − n +, remove. "Add a place" lists every city anyone picked. Nights meter turns amber when over. Button **Suggest this**. The card shows the diff against its parent: "+1 Kyoto, −1 Osaka".
- Leg pills come from the existing rail rules table (`lib/rules.ts`); elsewhere straight-line "about 3h".
- Lock: the map line redraws solid navy, stop to stop (600ms). Other cards fold into "2 other routes".
- Lock writes: through the existing store route action (the one that already moves placed spots and day docs when order or nights change, `store.tsx` near the `stops/` + `days/d` ops): `stops/{id} {city, order, nights, placeId, lat, lng, country}` for each leg; stops no longer in the route are removed after a confirm line on the lock toast ("Removes Hakone. Its 4 spots stay saved."); `trip/main.guide {route:'done', nights:'done'}`.
- After lock, order and nights are only changed through `Change it`. The v5 nights steppers and reorder controls become that button.
- Deferred: day trips, transport mode, passes.

### 5. Flights
**Core:** which airports in and out, together. Then each person's own booking.
```
map short: route + arcs from each home airport
Flying from  (S) SFO   (A) Set yours ›
┌ Our pick ───────────────────────────┐
│ Into Tokyo (HND), home from Osaka   │
│ (KIX). Matches your route.          │
│ [ I'm in ] [ Change it ] [💬]       │
└─────────────────────────────────────┘
┌ Round trip Tokyo (HND) ─────────────┐
│ Often cheaper. Adds a 2h30 train    │
│ back from Osaka.                    │
└─────────────────────────────────────┘
— after lock —
(S) SFO → HND · Apr 6   [Google Flights ↗] [I booked]
(A) LAX → HND · Apr 6   [Google Flights ↗] [I booked]
```
- Home airport chip → `SearchSheet` over the bundled airport list (`lib/airports.ts`).
- `Change it` → the same sheet twice (arrive, leave).
- Google Flights link built in one function (`lib/flights.ts`) with origin, destination, dates, travellers; falls back to a plain search URL.
- Coming back to the tab after tapping a link (`visibilitychange`): toast "Did you book it?" `Yes, add it` opens the existing flight sheet (airline, number, code, price). Booking is announced, not voted on: "Alex booked NH107 · lands 3:20pm".
- Lock writes: `trip/main {flyIn, flyOut, flightPlan}` (legs for each distinct home airport; `Leg` gains optional `who: personId[]`, ignored by v5 readers), `people/{id}.homeAirport`. Booked flights are `flights/{id}` with `bookedBy`, as v5.

### 6. Stays
**Core, per stop:** which area, then which place.
```
map short: this stop, area circles or stay pins
(Tokyo ✓)(Hakone)(Kyoto •)(Osaka)       stop pills
Where in Kyoto?  3 nights · Apr 11–14
┌ Our pick · Kawaramachi ─────────────┐
│ Food and nightlife, walk to Gion.   │
│ About $160 a night.                 │
│ [ I'm in ] [ Change it ] [💬]       │
└─────────────────────────────────────┘
┌ Gion … ┐ ┌ Kyoto Station … ┐   Skip to places
— after area lock —
[Browse Booking ↗] [Browse Airbnb ↗]   dates and guests filled
┌ (A) Alex suggests ──────────────────┐
│ Hotel Kanra · 4.6★                  │
│ $160 × 3 nights = $480              │
│ About 8 min from Kyoto Stn          │
│ [ I'm in ] [💬]                     │
└─────────────────────────────────────┘
＋ Add one you found    Show 3 well-rated places
— after place lock —
[ I'll book it ]  →  [ I booked it ] code, price
```
- Areas: curated per city where we have them; otherwise up to 3 Places "neighborhood" results drawn as 1.2km circles; if none, the area rung is skipped.
- **Add one you found** → sheet: paste a Booking or Airbnb link *or* search the hotel by name (Places), plus price per night (numeric keypad). No link unfurling, since a static site cannot fetch those pages.
- **Show 3 well-rated places** = one Places nearby search (lodging, rating ≥ 4.3) run on tap and saved as planner cards, never run automatically.
- Lock writes: `area:{stop}` → `stops/{id}.area`; `stay:{stop}` → `stops/{id}.stay` (the v5 `Stay` object) and `stayUrl`, and the stop's row in `bookings/` (same key v5's `bookRows` uses) as `{status:'todo'}`. `I'll book it` sets `owner`; `I booked it` sets `status:'booked', code, cost` and `stay.confirmation`.

### 7. Spots
**Core, per stop:** yes, maybe or pass on each spot. No lock.
- Stop pills. Map short with this stop's pins; the pin of the top card bounces and the card says "12 min from your hotel" once a stay is locked.
- The v5 swipe deck in the panel, 12 cards a round, then "You both want 7" grid and `Deal 12 more`.
- Splits stay as v5 "Talk about it". Must-do stays as v5 `must`.
- `+` Save a spot is unchanged, except it uses `SearchSheet`.
- Chip: "7 matches · 9 to vote".
- Data: `places/{id}` exactly as v5.

### 8. Days (tab)
**Core, per stop:** how full, then accept a draft. Everything else is fine-tuning nobody has to do.
```
(Tokyo)(Hakone)(Kyoto)(Osaka)
How full should Kyoto days be?
( Relaxed ) ( Balanced ✓ ) ( Packed )   [Draft these days]
┌ Day 6 · Sat Apr 11 · Hotel Kanra ───┐
│ ▣ Fushimi Inari            anchor   │  one big row
│ Breakfast: open · Lunch: Nishiki ·  │  small grey rows
│ Dinner: open                        │
└─────────────────────────────────────┘
```
- Pace is three chips, last tap wins, saved on the stop. Not a group vote.
- `Draft these days` is the v5 heuristic with the pace as its item count (1 / 2 / 3 things a day). Fewer items rather than more.
- Day cards show the anchor first; slot editing, candidates and votes are v5.
- Data: `stops/{id}.pace`, `days/d{n}` as v5.

### 9. Book & go (Wallet tab)
**Core:** the next thing to book, and who has it.
```
Next to book · 4 of 7 done
┌ Kyoto · Hotel Kanra · Apr 11–14 ────┐
│ About $480 · free cancel till Apr 4 │
│ [ Book ↗ ] [ I'll book it ] [Booked]│
└─────────────────────────────────────┘
To book (3) ▾     Booked (4) ▾
Budget ▸          Shared costs ▸
```
- One card on top, sorted by deadline. The four v5 sub-tabs become two open lists and two folded rows.
- Tap-to-copy codes unchanged.
- **Go:** from the first day, the rail gains a first chip `Today` and Home opens on it: today's stop, hotel with code, next slot, `Directions ↗`.
- Data: `bookings/*`, `flights/*`, `expenses/*`, `checklist/*` as v5.

## Copy samples
- Rail: `When?` → `Apr · ~10n` → `Apr 6–16`. `Where?` → `5 places`. `Route?` → `4 stops · 10n`. `Flights?` → `HND / KIX`. `Stays 2 of 4`. `Spots · 9 to vote`.
- Waiting: "1 of 2 in · waiting on Alex" with `Nudge` (sends the push).
- Lock toast: "Route locked in · Undo". Solo: "Saved as the plan."
- Locked card: "Locked in Nov 28 · you and Alex". Button: `Change it`.
- Since you left: "Alex suggested a route: +1 Kyoto, −1 Osaka" · "Alex is in on early April" · "Kyoto stay locked in: Hotel Kanra".
- Empty Where: "Tap the places you'd love. Alex sees them as you go."
- Empty Route: "Pick a few places first, then suggest a route." `Go to Where`
- Later: "Skipped for now. We'll assume 10 nights."
- Push: "Alex suggested a route. In, or change it?"

## Data model (doc store, paths `collection/id`)
New collections. All writes are single-doc `merge` or `set`; no transactions, no schema change (paths pass `PATH_OK`), broadcast and the activity log work as they are.

| Path | Shape | Notes |
|---|---|---|
| `picks/{personId}` | `{cities:{[cityKey]:{name, placeId?, lat, lng, nights, at} \| null}}` | Only its owner writes it. |
| `props/{id}` | `{dec, by, at, parent?, payload, note?, in:{[personId]: ts \| null}, retired?: true, basis?}` | `dec` ∈ `when, dates, route, airports, area:{stopId}, stay:{stopId}`. `by` is a person id or `'planner'`. I'm in = `merge({in:{[me]: now}})`. Payload never changes after create. |
| `decisions/{dec}` | `{q, a, order, by, at, lock:{prop, at, by, method} \| null}` | Same shape as v5's `Q`, so v5's question list shows it as answered. `a` is the human answer ("Tokyo 4 → Hakone 1 → Kyoto 3"). `method` ∈ `all, solo, called, migrated`. Created at first lock. |
| `cache/cities` | `{list:[{name, placeId, lat, lng, vibe?}], at}` | Candidates for non-curated destinations. |
| `avail/{personId}` (phase 2) | `{no:{'2027-W14': true}}` | |

Extended docs: `trip/main` + `nights: number` (the `avail` line in `store.tsx` prefers it over the `length` bucket), `v6: 1`; `Leg` + `who?`; `Stop` + `pace?`; `seen/{personId}` + `d:{[dec]: ts}`; comments and reactions use target `prop:{id}`.

Payloads:
- `when` `{month, year, nights, why?}` · `dates` `{start, end}`
- `route` `{legs:[{cityKey, name, placeId?, lat, lng, nights}]}`
- `airports` `{in, out}` · `area:{stop}` `{name, lat, lng, radius, why?, est?}`
- `stay:{stop}` the v5 `Stay` fields `{placeId?, name, lat?, lng?, rating?, url?, price?}`

Planner proposals have deterministic ids (`pl-route-union`, `pl-route-overlap`, `pl-when-1..3`, `pl-air-jaw`, `pl-air-rt`, `pl-area-{stop}-1..3`) and a `basis` hash of their inputs. Whoever opens the step first writes them; a second client writes the same doc. They are regenerated only when the basis changes and nobody is in on them.

### Lock = commit into the docs v5 already reads
| Decision | Writes |
|---|---|
| `when` | `trip/main {month, season, nights, length}` |
| `dates` | `trip/main {start, end, nights, length:'dates', guide.when:'done'}` |
| `route` | `stops/*` (order, nights, place fields), moved `places/*` and `days/d*` via the existing store action, `trip/main.guide {route, nights}` |
| `airports` | `trip/main {flyIn, flyOut, flightPlan}`, `people/*.homeAirport` |
| `area:{stop}` | `stops/{id}.area` |
| `stay:{stop}` | `stops/{id}.stay, stayUrl`, the stop's `bookings/*` row |
| every lock | `decisions/{dec}` with `a` and `lock` |
Spots write `places/*`, days write `days/d*`, bookings write `bookings/*` and `flights/*` directly, as today.

Concurrency: the locking client writes `decisions/{dec}` first, then commits only if the stored row still names its proposal. On every load a reconciler checks that each locked proposal's payload matches the canonical docs for the fields it owns and re-commits if not, so a lost race or a closed tab heals itself. Undo within 8s sets `lock: null, a: ''`; canonical docs are left as they are.

## Migrating the live trip
Runs once in the first v6 client that opens a trip without `trip/main.v6`. Deterministic ids, `set` writes, flag written last, so two clients doing it at once produce the same docs. Nothing canonical is changed or deleted, so a phone still running cached v5 keeps working.
1. `trip/main.cityPicks` → `picks/{personId}` (nights from the matching stop, else `suggestNights`).
2. Stops exist → `props/m-route` (legs from `stops/*` by `order`, `by: createdBy`) and `decisions/route` locked with `method:'migrated'`. Card reads "Carried over from your plan".
3. Exact dates → `decisions/dates` and `decisions/when` locked. Only `length` + `season` → `decisions/when` locked with `a: "Spring · ~5 nights"`, and `trip/main.nights` set from the bucket.
4. Valid `flightPlan` → `decisions/airports` locked.
5. Per stop: `area` set → `decisions/area:{id}` locked; `stay` set → `decisions/stay:{id}` locked; each `shortlist` entry → `props/m-stay-{id}-{key}` with `in` taken from its yes votes.
6. Seed questions `decisions/q01` ("When are we going?") and `q02` ("Which route: short or long?"): fill `a` from the matching lock if still blank. Other questions are untouched and live behind a "3 open questions ›" row at the bottom of the panel.
7. `trip/main.wizard.done = true`, then `trip/main.v6 = 1`. Bump the service worker cache name.

## What to cut from v5
- Home hero card, MiniRoute sketch, five progress rings, Up next carousel, budget card, Before-you-go block, stories row, push card. Replaced by map + rail + one panel, the Since-you-left strip, and one quiet footer line.
- The Map tab and StopView as a destination (its stay half becomes the Stays panel).
- The 8-step new-trip wizard and its finale. Replaced by two screens.
- The floating Guide panel and chapters (`lib/steps.ts` becomes the rail state function).
- Welcome walkthrough cards 2 and 3 (trip so far ×3, tabs explainer). One card.
- FlightBar's inline editing cells and every `.af-pop` / `.psearch-pop` / `.cal-pop` popover on phone.
- Wallet's four sub-tabs. The "Saved" pill in the header.
- From the entries, deliberately not built: live cursors and animated replay (A); Daily Drop, flair chips, roses, three endorsement states, silence locks, part-comments (B); coin flip, decider tickets, bundles vote, budget and pace as group votes, the cascade of "Still OK?" cards (C).

## Input fix: airports, places and dates on iPhone
**Cause.** `FlightBar` opens its field with `setTimeout(() => input.current?.focus(), 30)`. iOS Safari only raises the keyboard when `focus()` runs synchronously inside the tap's own event handler; after a timeout or an effect the field gets a caret and no keyboard. Then `.af-pop` (absolute, 340px wide, 420px tall) shows its hint over the neighbouring cells. The date popover has the same covering problem.

**Fix: one component, `SearchSheet`, for every search (airport, city, hotel, spot).**
```tsx
function openSearch(kind) {            // called directly from onClick
  flushSync(() => setSheet(kind))      // sheet and its <input> are in the DOM now
  inputRef.current?.focus()            // same tick as the tap: keyboard opens
}
```
- If a caller cannot use `flushSync` (the sheet is lazy-loaded), focus a permanently mounted 1px `<input>` in the handler and move focus to the real field when it mounts; iOS keeps the keyboard up across that hand-off.
- Never `autoFocus`, `useEffect` or `setTimeout` to open a keyboard.
- **Phone (< 720px):** the sheet is `position: fixed; inset: 0`, height tracked to `visualViewport.height` so the list ends at the keyboard. Row 1: back arrow, the field, clear. Row 2: one grey hint line in normal flow ("City, airport code or country"). Then the results as a plain scrolling list. Nothing floats over anything.
- **Desktop:** the same list rendered in flow under the field.
- Field: `font-size: 16px` minimum (stops iOS zoom), `inputMode="search"`, `enterKeyHint="search"`, `autoComplete="off"`, `autoCapitalize="none"`, `spellCheck={false}`.
- Result rows select on `click` and call `preventDefault` on `pointerdown` so the field does not blur before the tap lands.
- Trigger cells stay `<button>`s that show the current value. Closing returns focus to the trigger.
- **Dates:** tapping the dates cell opens the calendar sheet (full screen on phone): hint line in flow, scrolling months, two taps for a range, `Done` in the thumb zone. No keyboard is needed and none is expected. Single dates and times elsewhere keep native `<input type="date|time">` behind a visible label.
- Tests: Playwright WebKit at 390 asserts `document.activeElement` is the sheet's field in the same task as the tap, and that no element overlaps the field's rect. Then check on a real iPhone, since emulators do not show the keyboard.

## Build order
1. `SearchSheet` + calendar sheet; swap into FlightBar, PlaceSearch, Wizard. Ships the bug fix alone.
2. Data layer: `picks`, `props`, `decisions` lock, reconciler, migration. Unit tests on the lock function and on migration with `seed-export.json`.
3. Home: map + rail + panel shell, Where and Route panels, `ProposalCard`, edit sheet. This is the user's request; ship it.
4. When, Flights, Stays panels on the same card. Since-you-left strip. Activity grouping for `props/` and `picks/`.
5. Two-screen start, one-page invite, Wallet "Next to book", Days pace chips. Delete the cut v5 code.

## Risks
- **Map cost and first paint.** Home now always loads Maps JS. Show the last route as a static SVG (keep `MiniRoute` for this) until the map is ready.
- **Planner credibility outside Japan.** Generic season cards and Places-derived candidates are weaker. Every planner card is labelled, never counted as a vote, and `Suggest another` is always there.
- **Removing a stop on route lock** is the one destructive commit. It asks first and keeps the stop's spots.
- **Two people, one in on A and the other on B.** No tie-breaker by design; the planner's "Just what you both picked" card is the offered middle. Watch whether pairs stall here before adding anything.
- **Old clients.** A cached v5 client can still edit `stops/*` directly; the reconciler would put the locked route back. Bump the service worker so v5 is replaced on next open.
