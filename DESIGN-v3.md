# Japan 2027 Planner v3: designed from first principles

## 0. What "first principles" means here
Reasoning from first principles means stripping a problem down to the things that are true no matter what tool you use, then building up from only those, instead of copying what other planners do (tabs for Ideas / Itinerary / Budget is reasoning by analogy). So: what is a trip, really, and how does a person actually decide one?

## 1. The fundamental truths
1. **A trip is a chain of beds.** Where you sleep each night, in what order, and how you get between them. That skeleton (places, order, nights, stays) IS a complete plan. Everything else hangs off it.
2. **Nights are the only truly scarce resource.** Every big decision is really "how do we spend our nights". The tool should always show nights used vs available.
3. **Decisions are nested and flow top-down:** when and how long → which places → in what order → nights in each → where to stay → what to do there → which day → which meal. A lower decision is wasted if a higher one changes, so ask in this order.
4. **Inspiration flows bottom-up.** A single café (Cafe Mai:lish) or an onsen can pull a whole city into the trip. So ideas must be capturable at any time, from anywhere, and filed to the right place automatically, without breaking the top-down flow.
5. **People choose well from a few visible options, and freeze in front of many** (choice overload / Hick's law). Each decision should be shown as 2–5 visual options with a sensible default marked, with "show more" for the rest. Never a blank form, never a menu tree.
6. **Depth is personal.** Some people are done when they know the cities and hotels. Others want breakfast planned. Every level must be a complete, satisfying plan on its own; going deeper is always optional and always available.
7. **Two people decide by seeing each other's leanings, then talking**, not by vote math. Show both people's picks side by side, surface disagreements as questions, and let either person settle it.
8. **Everything is a draft until it's booked.** Nothing locks. Changing a higher decision should gently show what it affects ("Kyoto drops to 2 nights: 1 day plan moves to 'unscheduled'") with Undo.
9. **Time-sensitive things must find you.** Ticket release windows and booking deadlines are the only part of planning with a real clock; they should surface on their own, at the right moment, with who's handling it.
10. **The plan is used on the trip.** At the end it becomes a pocket guide: today, tonight's bed, the codes, the next train.

## 2. The organic planning process (what a great friend would walk you through)
A friend who's planned many Japan trips would ask, in this order, and offer opinions along the way:

| Chapter | The friend asks | Options shown as | Done when |
|---|---|---|---|
| 1 When | "How much do you two like to plan?" | 3 cards: **Big picture** (places + hotels), **Balanced** (+ what to do in each place), **Every detail** (+ day by day, meals) | chosen (default Balanced) |
| 1 When | "Roughly how long?" | cards: 5–6 days / 8–10 days / 2 weeks / exact dates | set |
| 1 When | "When?" | 4 season cards (Spring sakura: busy, pricey · Early summer: green, rainy June · Autumn leaves: peak Nov · Winter: quiet, cheap, snow) + exact date picker | month or dates |
| 2 Places | "Which places call to you?" | the **map** with candidate places as tappable cards (photo-free: name, one-line vibe, "best for", suggested nights, what's on your Ideas list there). Each person taps; both-picked glow. A suggested core set for the chosen length is pre-highlighted. | ≥1 place |
| 3 Route | "Here's the order that saves the most travel. Fly into Tokyo, home from Osaka?" | the route line on the map, auto-ordered geographically, drag to reorder, flight in/out choice cards, train time on each link | confirmed |
| 4 Nights | "How do you want to split your N nights?" | steppers on each stop with a nights bar showing used/available; friend's suggestion per stop; warnings ("1 night in Hakone is perfect", "Kyoto deserves 3") | nights match |
| 5 Stays | "Where will you sleep in each place?" | per stop: 2–3 neighbourhood cards with why (e.g. Kyoto: near Kyoto Station for trains / Gion-Kawaramachi for evenings), then hotel name + link + booked + code | each stop has a stay or skipped |
| ✔ | **Big-picture planners are done here.** "You have a real plan. Want to go deeper?" | | |
| 6 Things | "What do you want to do in each place?" | per stop: idea cards (existing places) to swipe Yes/Maybe/Pass, both people's picks visible, must-have stars, "Ask for more ideas" (Claude), "Add your own" | each stop reviewed |
| ✔ | **Balanced planners are done here.** | | |
| 7 Days | "Let's shape each day." | per stop: its days with slots **Breakfast · Morning · Lunch · Afternoon · Dinner · Night**; "Draft these days for us" (Claude proposes, you accept/edit); drag picks into slots; pace + closure warnings | days filled or skipped |
| 8 Book | "Here's what to book and when." | timeline (existing v2 rules) with owner per item | all booked |
| 9 Go | "Ready to go." | pack list, Today pocket view | trip |

The friend never forces order: every chapter is reachable any time from the map, and the guide simply picks up the first unfinished thing that matters for the chosen depth. Skipped steps stay skipped (and can be un-skipped).

## 3. The interface: one canvas, three zoom levels, one guide
No tabs. Three zoom levels of the same plan, plus a guide that sits on top.

**Level 1: The Trip (big picture), the home screen.**
- Top: trip name, dates, "8 of 9 nights placed", presence avatars ("Alex is here").
- **The map**: a clean schematic of Japan (simple coastline, not a street map) with every candidate place as a dot, chosen stops as larger numbered stations joined by the route line, nights shown as small pips on each station, train time on each link. This is the user's "big picture of each place and how they link together". Tap a station to zoom in.
- Under the map: the **stop strip** (the chain of beds): one compact card per stop in order: number, city, nights (− / +), stay name or "Where to sleep?", 2–3 top picks, a small progress ring for that stop. Horizontal scroll on phone, list on desktop.
- **The guide card** (the friend), pinned at the bottom on phone / right column on desktop: shows ONE question at a time with visual option cards, a recommended choice, "Why?" (one sentence), and Skip. Progress: 9 chapter dots, filtered to the chosen depth.
- Capture button (+) always present: "Add an idea" → name/link → the app guesses the city (Claude if available, else city select) → filed to that stop or to "Somewhere in Japan".

**Level 2: A Stop (Kyoto).**
- Header: Kyoto · 3 nights · Apr 9–12 · stay. Neighbourhood cards / hotel fields.
- "What we want to do here": picks grouped **Both want · One of you · Not yet voted · Passed** with the vote buttons inline; must-have stars; "Ask for more ideas"; add own.
- If depth = Every detail: the stop's days as columns/rows with the 6 slots; drag or tap "+ add to Day 2 · Lunch". "Draft these days for us" button.
- Day trips from here (Nara from Kyoto, Miyajima from Hiroshima) shown as attached side trips.
- Train to next stop + luggage forwarding tip.

**Level 3: A Day.** Slots Breakfast → Night with the picks, notes per slot, time optional, map links, closure warnings, booking codes. On the trip this is the Today view.

**Sheets (not tabs):** Bookings & money (v2 timeline, budget, shared costs) and Pack list open as sheets from the trip header ("Book · Pack" buttons) and from guide chapters 8–9.

## 4. The intelligent friend
The intelligence lives in the design: curated options, sensible defaults, a one-line expert reason on each choice, smart route ordering, nights advice, neighbourhood advice, and rule-based checks (closures, overpacked days, missing stays, nights mismatch, deadlines, disagreements, meal gaps). It should feel like a calm professional travel agent who is flexible like a friend. Claude (via `sample`) is only a quiet optional extra:
- **Why?** explanations are static text (fast, no AI).
- **Ask for more ideas** (stop): sends stop, season, both people's yes-picks and passes, depth; asks for 5 ideas as JSON `[{name, type, note, slot?}]` → shown as cards to accept into the shared list.
- **Draft these days**: sends the stop's days, picked places, closures, pace preference; returns JSON assignments `{placeId|newIdea, day, slot}` → shown as a preview the user accepts (one write per accepted item) or discards. Never writes without accept.
- **Check our plan**: sends the skeleton + picks; returns up to 5 short observations ("Ghibli is on a Tuesday, it's closed", "You have no dinner plans in Hiroshima: Hassho is dinner only") as cards with a fix button where possible.
- Use `sample.json` with explicit schema instructions, `modelTier: "default"`, onText streaming for free answers. Call only on click. Hide all AI buttons when `use("sample")` is null; handle `not_granted` (hide), `rate_limited` (toast, no retry loop). Treat answers as untrusted text (render as text, links only if https).

## 5. Collaboration
- Both people's picks visible everywhere as two small dots (you / friend).
- Disagreements become guide questions: "Alex passed on USJ, you said yes. Keep it?" with Keep / Drop / Talk later.
- Presence via `room` (optional): avatars of who's here and which stop they're looking at. Never authority, never persisted; page works without it.
- Activity: "Since you last looked: Alex added 2 ideas in Osaka, set Kyoto to 3 nights" as the first guide card on return.
- Ownership on bookings (v2).

## 6. Data model (extend v2; must stay compatible with live data)
- `trip/main` add: `depth` ('big'|'balanced'|'detail'), `length` ('short'|'long'|'2w'|'dates'), `season` ('spring'|'summer'|'autumn'|'winter'), `month`, `flyIn`, `flyOut`, `guide {stepId: 'done'|'skipped'}`. Keep start, end, route, budget, travelers, extras.
- **New `stops/{id}`** `{ city, order, nights, area, stay, stayUrl, sideTrips: [city], notes, updatedBy, updatedAt }`. The stop chain is the source of truth for day→city. Day N maps to the stop whose cumulative nights cover it (last day = departure day at last stop).
- `places/{id}` unchanged + `slot` may now be 'bfast'|'am'|'lunch'|'pm'|'dinner'|'eve' (old 'am'|'pm'|'eve' still valid). Place's stop = stop whose city matches place.city, or whose sideTrips include it.
- `days/d{n}` keep (notes, forward); `city` ignored when stops exist.
- **Migration on load (one time, idempotent, writes only if `stops` is empty):** if trip.route set or days have cities, offer "Build your route from what you had" (guide card) rather than auto-writing. Never auto-write on render.
- Lodging bookings (`bookings/lodging-{slug}`) link to stops by city; stop.stay mirrors into the booking row.

## 7. Candidate places (static, for chapter 2)
Tokyo (3–4 nights, "Neon, food, anime, temples"), Hakone (1, "Onsen night, Fuji views"), Kawaguchiko (1 or day trip, "Fuji up close"), Kyoto (3, "Temples, gardens, old streets"), Nara (day trip from Kyoto/Osaka, "Deer and the giant Buddha"), Osaka (1–2, "Street food and nightlife"), Kobe/Arima (day trip, "Onsen town, Kobe beef"), Kinosaki (1, "Seven bathhouses in yukata"), Himeji (stop on the train, "Japan's best castle"), Hiroshima (2, "Peace Park and okonomiyaki"), Miyajima (day trip or 1, "The floating torii"). Suggested cores: short = Tokyo 3 + Kyoto 2–3 (Nara side trip); long = Tokyo 3 + Hakone 1 + Kyoto 3 + Hiroshima 2 + Osaka 1 (Himeji stop, Nara, Miyajima side trips). Neighbourhood suggestions per base: Tokyo (Shinjuku: trains + nightlife / Asakusa-Ueno: calmer, temples / Shibuya-Harajuku), Kyoto (Kyoto Station / Gion-Kawaramachi), Osaka (Namba / Umeda), Hiroshima (Hiroshima Station / Hondori-Peace Park), Hakone (Hakone-Yumoto / Gora ryokan).

## 8. Visual and interaction rules
- Keep the identity (indigo, paper white, vermilion for must-have/alerts, Zen Kaku Gothic New + Noto Sans), calmer and more spacious than v2.
- At most one primary action per screen. Option cards ≤ 5 visible, recommended one marked "Our pick" with a one-line why.
- Every change animates gently into place on the map/strip (respect reduced motion). Undo toast for every change.
- Phone first: the map fits the top of the screen; guide card is a bottom sheet that can be collapsed to a single line ("Next: where to sleep in Kyoto").
- No dialogs, no alert/confirm/prompt; plain links; values as text.


## UPDATE from the user (overrides depth modes above)
No "How much do you like to plan?" question and no depth modes. Everyone gets the same structure and chapters in the same order. Every question, step or chapter can be skipped with one tap; the plan counts as complete at whatever level they stop; skipped items stay available to revisit. After Stays and after Things to do the guide notes the plan is already usable and offers to skip ahead to booking. trip.depth is removed.
- First chapter renamed from "Shape" to "When".
