# Japan 2027 Planner: redesign spec (v2)

Two friends (Samuel + one friend) plan a 5–10 day first trip to Japan in a shared page. Every person sees the same live data. Goal: the easiest possible shared trip planner, built around how people actually decide, and good enough to replace the spreadsheet and be used on the trip.

## Principles (from research)
1. Lead with **the next decision**, not a blank page. The trip has a natural order: Dream → Decide route/dates → Book → Plan days → Go. The app always shows where you are and what's next.
2. **Ideas bucket → assign to days.** Places are the bucket; days pull from it. Unscheduled ideas are always visible where you need them ("Kyoto: 6 yes-voted ideas not on a day yet").
3. **Consensus over counting.** Two people: Yes / Maybe / Pass per person, plus each person can star up to 3 **must-haves** (protected; a Pass from the other person on someone's must-have shows "talk about it" instead of dropping it). Sort: both yes → one yes → undecided → both pass. "Splits" (one yes, one pass) appear in a "Talk about these" list.
4. **Ownership.** Every booking has an owner, a book-by date, status, and confirmation code. Nobody ends up doing everything; show the split ("You 3 · Alex 4 · Nobody 2").
5. **Booking windows are the Japan-specific superpower.** Compute book-by/opens-on dates from the trip start date (rules below). Show them as a sorted timeline with countdowns and the Pacific-time equivalent of JST release times.
6. **Undo over confirm.** Every destructive or bulk action shows a toast with Undo for 6s. No confirm dialogs (and never alert/confirm/prompt).
7. **Calm density.** Compact rows (~56px) for places, details on expand. One accent colour per meaning, used the same everywhere.
8. **Pace.** Morning / Afternoon / Evening slots, not clock times (time optional). Warn when a day has more than 3 planned stops or 2+ big ticket items; nudge "leave half the day open".
9. **Visible collaboration.** Show who changed what ("Alex voted on 5 places · 2h ago"), "new since you last looked" dots, a sync indicator (Saved / Saving / Offline, will sync).
10. **Phone-first for the trip.** Bottom tab bar under 760px, 44px targets, 16px inputs, a Today view with booking codes and hotel info big and copyable.

## Information architecture (5 views, hash routes)
Desktop: top band + horizontal tabs. Mobile (<760px): compact top band, **bottom tab bar** fixed.

1. **#home "Trip"** – dashboard
   - Header band: "Japan 2027", dates/nights, route name, the rail-line of cities (keep the current indigo band + station line; stations show picked count; tap → Ideas filtered by that city).
   - **Stage tracker**: 5 steps (Dream, Decide, Book, Plan days, Go) with auto-computed state:
     - Dream done when ≥10 places have votes from 2 people.
     - Decide done when trip.start, trip.end and trip.route are set.
     - Book done when all booking items are Booked.
     - Plan days done when every day has a city and ≥1 stop.
     - Go active during the trip dates.
   - **Next up** card list (max 5, computed): e.g. "Pick your dates" (if unset, with inline date inputs), "Vote on 12 places" (my unvoted count, button → Ideas filtered), "Talk about 3 splits", "Ghibli tickets open Mar 10 · 10:00 JST (Mar 9, 5pm Pacific) · Alex", "Answer: What's our budget each?".
   - **Still to decide** questions (existing `decisions` collection) with inline answers + add.
   - **Recent activity**: last 8 changes by others (from updatedBy/updatedAt on docs), "new since you last looked".
2. **#ideas "Ideas"** – the Places bucket
   - Sticky toolbar: search, city chips with counts, filter chips: All / Needs my vote / Both want / Talk about / Must-haves / Booked / Skipped. Sort: Consensus (default) | Route order | City.
   - Compact rows: name (bold), city · type · (day chip "Day 4 · PM" if scheduled), consensus dots (me / friend: green yes, amber maybe, grey pass, hollow none), my vote segmented control (Yes / Maybe / Pass) inline, ☆ must-have star, overflow.
   - Expand row: note (editable), link + Map link, closure warning, booking fields if status Booked or type needs booking (date, time, cost, confirmation #, owner), "Add to day…" picker (day + slot), Skip / Restore, comments thread (short notes with name + time).
   - "Add a place" sheet: name, city (datalist), type, why, link. Duplicate name warning.
   - Status still exists (Idea / Must-do / Booked / Done / Skip) but is shown subtly; Skip is a one-tap action with Undo; Skipped collapsed group at the bottom.
3. **#days "Itinerary"**
   - Top: dates (start/end), nights; route options (4 static cards; once chosen, collapse to a single line with "Change"). Choosing a route when days are empty **offers "Fill day cities from this route"** (one button; Undo toast).
   - Vertical list of day sections. Each day: "Day 3 · Wed, Apr 7", base city (select/datalist), "Staying at" (text), Morning / Afternoon / Evening slots each listing scheduled places (chip with name, × to unschedule, ↑↓ to move between slots), free-text notes, pace meter, closure warnings (place closed that weekday), booking chips (code shown).
   - **Transit leg row** between days when city changes: "Kyoto → Hiroshima · Nozomi ~1h40 · Link: Google Maps transit". Plus "Forward luggage?" toggle on the day before a move where a Hakone stop is in between; shows "Send bags from hotel front desk today" on that day.
   - Under each day: **"Ideas for {city}"** tray: up to 6 unscheduled, consensus-sorted places in that city with "+ Morning / + Afternoon / + Evening".
   - Days with no dates: show 7 placeholder days.
4. **#book "Bookings & money"**
   - **Booking timeline**: rows auto-generated from rules + places with status Must-do/Booked or both-yes that have a booking rule, plus the core items (flights, lodging per base, rail). Each row: item, opens/book-by date (computed from trip.start; "set dates to see" when none), countdown ("in 34 days" / "open now" / "past"), owner select (me/friend/nobody), status (To book / Booked), confirmation # field, cost. Stored in `bookings/{key}` docs (key = rule id or place id).
   - Owner split summary.
   - **Budget**: target per person, planned, booked, per-category table (existing logic) — keep. Show per-person totals (÷ travelers).
   - **Shared costs**: expenses list (what, amount USD, paid by, split even / just me / just them), running balance "Alex owes you $42". Add row inline.
   - **Checklist** (existing, To do / Pack groups) with add/remove (Undo).
   - **Rail pass note** (static): "A 7-day JR Pass (¥50,000) costs more than single tickets for Tokyo → Kyoto → Hiroshima → Osaka (~¥36–38k). Consider single tickets, or the Kansai-Hiroshima Area Pass (5 days, ¥17,000) for the western leg. Check japanrailpass.net."
5. **#today "Today"** (show tab always; during trip dates it's the default landing view)
   - Before trip: countdown "142 days to go" + next 3 booking deadlines + checklist progress.
   - During trip: today's day card large: city, hotel (copyable), slots with Map links, bookings with codes (tap to copy), transit leg, closure warnings, "Tomorrow" preview.

## Data model (shared db; keep existing paths compatible)
- `trip/main` { start, end, route, budget (USD total), travelers?, extras {cat:num}, updatedBy, updatedAt }
- `places/{id}` existing { name, city, type, note, url, status, order, cost, date, booking, bookedBy, votes{uid:'yes'|'maybe'|'pass'} } + new { must{uid:true}, day (number), slot ('am'|'pm'|'eve'), slotOrder, updatedBy, updatedAt }
- `days/d{n}` { city, stay, notes, forward (bool), updatedBy, updatedAt }  (old field `plans` may exist: show it in notes if notes empty)
- `bookings/{key}` { owner (uid), status ('todo'|'booked'), code, cost, when, note, updatedBy, updatedAt }
- `expenses/{id}` { what, amount, paidBy (uid), split ('even'|'payer'|'other'), at }
- `comments/{id}` { placeId, by (uid), text, at }
- `checklist/{id}`, `decisions/{id}` as now.
- `seen/{uid}` { at } written once per visit (on load, and when leaving), used for "new since you last looked" (compare others' updatedAt > my previous seen.at).
- Store uids only, never names. Names come from user.profiles(ids) (name may be "" → "Friend"). The friend is identified as any uid other than mine appearing in votes/must/owner/updatedBy/seen.

Every write sets updatedBy: uid, updatedAt: Date.now(). Use `update()` with nested merge for votes/must (`{votes:{[uid]:v}}`); fall back to set() only if the doc doesn't exist. One write per user action. Never write from render.

## Booking rules (static, computed from trip.start = S)
| key | item | applies when | opens / book by | note |
|---|---|---|---|---|
| flights | Flights (into Tokyo, out of Osaka) | always | book by S−120d | Open-jaw HND/NRT in, KIX out |
| lodging | Lodging for each base | always | book by S−120d | Kyoto/Hakone fill first |
| ryokan | Hakone ryokan night (p16) | place p16 not skipped | book by S−90d | |
| rail | Shinkansen / rail tickets | always | opens S−30d | Single tickets beat the 7-day JR Pass for this route |
| romancecar | Romancecar to Hakone | any Hakone place picked | opens S−30d, 10:00 JST | |
| ghibli | Ghibli Museum (p06) | p06 not skipped | opens 10th of the month before visit month, 10:00 JST | Lawson Ticket only; closed Tuesdays |
| shibuya | Shibuya Sky (p04) | p04 not skipped | opens S−28d, 00:00 JST | Sunset slots sell out |
| teamlab | teamLab Planets (p05) | p05 | book by S−30d | Date changes allowed, no refunds |
| usj | Universal Studios Japan (p34) | p34 | opens S−60d (check usj.co.jp) | Express Pass sells out |
| peace | Peace Memorial Museum (p38) | p38 | opens S−90d | 30-min slots |
| insurance | Travel insurance | always | book by S−30d | |
| vjw | Visit Japan Web | always | by S−7d | From Nov 2026 tax-free refunds are claimed after purchase |
| esim | eSIM + Suica | always | by S−7d | |
If the place has a `date` set, use that instead of S where relevant (Ghibli uses visit date). Show JST time and the Pacific equivalent (JST−17h standard, −16h DST; compute properly with Intl, timeZone 'Asia/Tokyo' and 'America/Los_Angeles').

## Static reference data
- Station order: Tokyo, Kawaguchiko, Hakone, Kyoto, Nara, Osaka, Kobe, Kinosaki, Himeji, Hiroshima, Miyajima.
- Transit legs (approx): Tokyo–Hakone Romancecar 75–90m; Tokyo–Kyoto Nozomi ~2h15; Hakone–Kyoto via Odawara ~2h30; Kyoto–Nara ~45m; Kyoto–Osaka ~30m; Kyoto–Hiroshima Nozomi ~1h40; Hiroshima–Miyajima train + ferry ~30m; Hiroshima–Himeji ~1h; Himeji–Osaka ~30m; Hiroshima–Osaka ~1h25; Tokyo–Kawaguchiko bus ~2h; Osaka–Kobe ~25m; Kobe–Arima ~30m; Kyoto–Kinosaki ~2h30. Symmetric. Link: `https://www.google.com/maps/dir/?api=1&origin=A+Station&destination=B+Station&travelmode=transit`.
- Closures by place id (weekday 0=Sun): p02 Mon; p06 Tue; p40 Tue (and some Wed); p41 Mon (and some Tue); p05 "some Thursdays". Show as a warning chip when scheduled on that weekday; always mention "check before going".
- Routes (4 options, unchanged text) + day-city fill templates:
  - Short Tokyo+Kyoto: Tokyo×3, Kyoto×3
  - Short Kyoto+Hiroshima: Kyoto×3, Hiroshima×3
  - Long: Tokyo×4, Kyoto×3, Hiroshima×2, Osaka×1
  - Long+: Tokyo×3, Hakone×1, Kyoto×3, Hiroshima×2, Osaka×1
  Fill only up to the number of days.

## Visual design
Keep the identity: indigo band (#1d2b57), white paper, vermilion accent (#d4442a), Zen Kaku Gothic New headings, Noto Sans body, light-dark() theme. Calmer, more professional:
- Colour = meaning only: green yes/booked, amber maybe/soon, vermilion must-have / overdue, grey pass/skip, indigo navigation.
- Cards only where they group; lists elsewhere. 8px spacing scale. Radii 10px (not uniform pills everywhere).
- Clear type scale: 28/20/16/14/12. Tabular numbers for money/dates.
- Empty states teach the loop with one action.
- Focus rings visible; aria labels; prefers-reduced-motion respected.

## Runtime contract (must follow)
- `const db = await window.claude.use("db")` and `use("user")`; either may be null → banner and read-only demo.
- db: `db.doc(path)` (even segments), `db.collection(path)` (odd). `get/set/update/delete`, `onSnapshot(next, err)`, `where/orderBy/limit`. update() merges nested objects recursively and fails if doc missing. Snapshot has `exists`, `data()`, `metadata.fromCache`. Errors have `code`: invalid_argument (render read-only), resource_exhausted/quota_exceeded/unavailable (toast). Subscribe once per collection in useEffect. 10s loading timeout.
- user: `id()`, `me()`, `profiles(ids)` → {[id]:{name}}, `can("data.write")`.
- No alert/confirm/prompt, no downloads, plain `<a href target=_blank rel=noopener>` links, hash routes plain `#name`. Clipboard via navigator.clipboard.writeText in try/catch (show "Copied").
- All db values render as text.
