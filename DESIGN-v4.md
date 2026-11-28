# Trip Planner v4: one harness for planning and booking

v3 (DESIGN-v3.md, source in src/) is the base: same principles (chain of beds, nights are scarce, top-down decisions with bottom-up ideas, few visual options with "Our pick", skip anything, undo, two-person collaboration, plan check, booking timeline, Today). v4 moves it off claude.ai to its own website so it can use real maps and search, generalises beyond Japan, and reshapes the flow from the user's notes.

## Guiding question
"What would make us leave the app to find something out?" Fill each gap in the app, using existing free tools (Google Maps Platform within free caps, deep links to Google Flights / Google Hotels / Booking.com / Airbnb) rather than reinventing them. Booking itself happens on the provider's site in a new tab; the result (what, when, price, confirmation code) comes back into the plan with one tap.

## Platform
- Static Vite + React + TS site, deployed to GitHub Pages at `https://4samtaylor.github.io/trip-planner/` (vite `base: '/trip-planner/'`). Normal multi-file build in dist/ (no single-file inlining needed). Keep the build script simple: `npm run build`.
- **Backend: Supabase** (`https://sqeflkzeafnxekbkgzqd.supabase.co`, publishable key `sb_publishable_1EO-7mW-w25dNf3l5vJLKg_PFk3Vb4F`, safe to ship in client code). Use `@supabase/supabase-js` v2.
  - No user accounts. A trip is opened with a secret trip key (≥ 20 chars). All data lives in one table `docs(trip_id, path, data jsonb, version, updated_at, updated_by)`, reachable only through RPCs:
    - `rpc('get_docs', {p_key, p_since?})` → rows `{path, data, version, updated_at, updated_by}` (all docs, or those changed after p_since).
    - `rpc('put_doc', {p_key, p_path, p_data, p_mode: 'set'|'update'|'merge', p_by})` → the new row. `update` = recursive merge, fails with message `not_found` if missing; `merge` = recursive merge creating if missing; `set` = replace. A field value `{"__delete__": true}` removes that key at any depth. Paths are `collection/id` (ids: letters, digits, `_ . : -`).
    - `rpc('delete_doc', {p_key, p_path})`.
    - Wrong key → error message contains `not_granted`.
  - Realtime: every change is broadcast by the database on the public channel `trip-${sha256hex(key).slice(0,32)}`, event `doc`, payload `{path, data|null, version, updated_at, updated_by, deleted}`. Subscribe with supabase-js `channel(name).on('broadcast', {event:'doc'}, cb)`. Also use that channel's **presence** for "who's here / which stop they're looking at".
  - Fallback: on load fetch all docs; refetch `get_docs(p_since=last updated_at)` every 20s while visible, on focus and on reconnect. Version numbers decide which copy wins locally.
  - Write `src/lib/backend.ts`: a shim exposing the SAME interface v3 uses for `db` (doc(path).get/set/update/delete/onSnapshot, collection(path).onSnapshot/where/orderBy/limit, snapshot `exists/data()/metadata.fromCache`, error `code`s: `not_found`, `not_granted`→read-only banner "This link doesn't open a trip", `unavailable`→offline badge with retry). Map put_doc modes: update()→'update', set()→'set'. Optimistic local apply, then reconcile with the returned row. Keep v3's get-then-set create logic working (get from local cache + server).
  - Trip key handling: invite link `https://4samtaylor.github.io/trip-planner/?t=KEY`. On load, read `t`, store in localStorage (`tp:key`), remove it from the address bar with history.replaceState. Hash routes for views stay (`#trip`, `#stop/kyoto`, `#days/kyoto`, `#book`, `#pack`, `#settings`). Settings shows "Copy invite link" (clipboard) and "Leave this trip on this device". No key → a calm landing: "Open your invite link" + a "Start a new trip" note that new trips are created by the owner (no self-serve creation in v4).
- **Identity without accounts:** collection `people/{id}` `{name, color}`. First open on a device: "Who are you?" with existing people as big buttons + "I'm someone new" (name field). Store the chosen id in localStorage (`tp:me`). Provide a `user` shim: `id()`, `profiles(ids)` (from people docs), `can('data.write')` = true when key works. Existing data uses person id `u_HIT9b_bCdteN1AVYKIJlrw` = Samuel.
- Remove claude.ai-only pieces: `window.claude`, `sample` AI buttons, `room` (replaced by Supabase presence). Keep everything else from v3 that still fits.

## Maps and search (Google Maps Platform, free caps)
- The API key is entered once in Settings and stored in the trip doc `config/maps` `{apiKey, mapId?}` (readable by anyone with the trip link; Google restricts the key to the site's domain). Load with `@googlemaps/js-api-loader` (`importLibrary('maps'|'places'|'marker'|'geometry')`). If `mapId` missing, use classic `google.maps.Marker` (or AdvancedMarker with `DEMO_MAP_ID` only if it works without a real id); keep it simple and reliable.
- **Without a key** (or if Google fails to load): everything still works with typed names; maps fall back to the v3 schematic Japan SVG for Japan stops, else a simple list. Show one gentle banner in Settings / map area: "Add a Google Maps key to see the live map and search."
- Use Places API (New) via the JS library: `Place.searchByText`, `Place.searchNearby`, `AutocompleteSuggestion.fetchAutocompleteSuggestions` with session tokens, `place.fetchFields`. Request only the fields needed per view to stay in cheap SKUs: lists use `id, displayName, location, formattedAddress, rating, userRatingCount, priceLevel, primaryType, googleMapsURI` (some are Enterprise tier, ~1,000 free a month: so cache!). Photos only on explicit tap ("Photos") for a single place. `regularOpeningHours` only in a detail view. Debounce typing 300ms, min 2 chars.
- **Cache everything we fetch**: when a place is saved (idea, stop, hotel, restaurant) store `{placeId, lat, lng, address, rating, ratings, price, mapsUrl, type}` on the doc so later views never re-query. Session-cache searches in memory for the visit.
- Every place card has "Open in Google Maps" (googleMapsURI) for reviews/photos; ratings and counts are shown in-app.

## Flow (same guide, same chapters, skip anything)
Chapters: **Dates & flights → Places → Route & nights → Stays → Your days → Book → Go**. The guide card shows one step at a time with "Our pick", Why?, Skip for now, Skip chapter, and follows the view (v3 behaviour). Big picture always visible: the map.

### 1. Dates & flights (top of the app, like Google Flights)
- First thing on the trip screen: a compact search-style bar: **From** [airport] → **To** [airport] · **Dates** [depart – return] · **Travelers** [2]. Return can come home from a different airport ("Fly home from" toggle, open-jaw), and "+ Add a flight" makes it multi-city (legs list).
- Airport fields: type-ahead over `public/data/airports.json` (`{countries:{code:name}, airports:[[iata,name,city,country,lat,lng,isLarge]]}` ~3.2k scheduled airports). Typing a country ("Japan") lists that country's airports, large first, with city names; typing a city or code works too. Home airport remembered per person.
- Dates: a two-month range calendar, clean and touch-friendly. Dates are the trip dates; "No dates yet" option keeps v3's length + season cards as a fallback.
- "Find flights" opens Google Flights in a new tab with the search filled: use `https://www.google.com/travel/flights?q=` + encoded natural language, e.g. `Flights from SFO to HND on 2027-04-06 returning from KIX on 2027-04-16 for 2 adults` (one link per leg for multi-city, plus one combined link). Also offer Kayak/Skyscanner deep links as quieter alternatives (`https://www.kayak.com/flights/SFO-HND/2027-04-06/KIX-SFO/2027-04-16/2adults`).
- "We booked a flight" → small form per leg: airline, flight number, depart/arrive time, price (per person or total), confirmation code, who booked. Saved under `flights/{id}` and shown on the timeline, Today, and the map (arrival/departure airports drawn as start/end of the route).
- Arrival/departure airports also set the route's start and end city suggestions.

### 2. Places (the stops), search-first, map-driven
- A **search bar** over a live Google map: "Add a place: city, town or region". Results via autocomplete (cities/regions first; attractions allowed: "Add Mt. Fuji" files as an idea near the closest stop or offers to make it a stop).
- Added places appear as **Place 1, 2, 3…** chips/cards in order and as numbered markers joined by a route line on the map; the map fits to show them.
- **Tap the map**: clicking a city label/POI on the Google map (POI click gives a placeId) or anywhere (reverse geocode is a paid call; prefer POI click + "search here") opens a card "Add Kyoto to the trip" / "Save as an idea".
- For Japan trips, keep v3's curated suggestions as "Popular stops" chips with the one-line vibe and suggested nights (and other countries just get search). The existing 45 curated ideas stay in the ideas bucket.
- Day trips still attach to a stop (v3 logic).

### 3. Route & nights (keep v3, on the live map)
- Auto-order suggestion from arrival airport to departure airport (nearest-neighbour by lat/lng with start/end fixed), drag/arrow reorder, nights steppers with nights-used bar from the flight dates, train/drive time between stops: Japan table from v3 where known, otherwise an estimate from straight-line distance labelled "about", with "Directions" deep link to Google Maps (`https://www.google.com/maps/dir/?api=1&origin=..&destination=..&travelmode=transit`).

### 4. Stays: hotel search inside the app
- Per stop: the map zooms to the stop. A **hotel search bar** ("Search hotels in Kyoto") plus quick chips from neighbourhood advice (Japan: v3 areas; elsewhere: "City centre", "Near the station"). Results from `searchByText('hotels in {area}, {city}', includedType 'lodging', locationBias stop)` show as map pins + a list: name, rating ★ and count, price level, area, distance to the stop centre / station.
- Tap a result → detail card: rating, address, website, "Reviews and photos on Google Maps", Photos (on tap), and **Check prices** buttons with dates and travelers filled: Google Hotels (`https://www.google.com/travel/search?q={hotel name} {city}&dates...` or `https://www.google.com/travel/hotels/{city}?q=` + name), Booking.com (`https://www.booking.com/searchresults.html?ss={hotel name}, {city}&checkin=YYYY-MM-DD&checkout=YYYY-MM-DD&group_adults=N&no_rooms=1`), Airbnb for the area (`https://www.airbnb.com/s/{city}/homes?checkin=..&checkout=..&adults=N`).
- Both people can **shortlist** hotels for a stop (heart + votes, v3 dots); disagreements surface like ideas.
- "We booked this" → saves the stay on the stop: `{placeId, name, lat, lng, address, rating, url, price, confirmation, bookedBy, checkin, checkout}` and the lodging booking row. "Booked an Airbnb or something not on the map?" → paste link + name + "Pick on map" (drop a pin by tapping the map).
- The hotel becomes the anchor for that stop's days.

### 5. Your days (Things + Days merged; jump straight into shaping days)
- Top: **stop tabs** (Tokyo · Hakone · Kyoto …) with dates; horizontal on phone.
- For the selected stop: **Day 1, Day 2 …** as collapsible sections (today/first unplanned open by default). Each day: a "Sleeping at {hotel}" row at the top, then nodes **Breakfast · Morning · Lunch · Afternoon · Dinner · Night**. Each node shows its chosen spot (or candidates with both people's votes), walking distance from the previous node/hotel ("8 min walk"), closure/hours warnings.
- **Tap a node → the spot finder** (sheet on phone, side panel on desktop), a Beli/Google-Maps-like view:
  - Map centred on the hotel (or the previous node's spot), hotel marker visible.
  - Section 1: "From your ideas": saved ideas in this city that fit the slot (food for meals, sights for morning/afternoon, nightlife for night), with votes.
  - Section 2: "Top nearby": `searchNearby` around the anchor (radius 800m, expandable to 2km) with slot-appropriate types (Breakfast: cafe, bakery, breakfast_restaurant, coffee_shop; Lunch/Dinner: restaurant + cuisine chips like ramen/sushi/izakaya/yakitori; Morning/Afternoon: tourist_attraction, museum, park, shrine/temple via text search; Night: bar, night_club). Sort chips: Top rated (rating weighted by count) / Closest / Popular. Each row: name, ★ rating (count), price level, walking distance, open at that time if hours known.
  - A search box ("ramen", a specific name).
  - Tap a row → detail (rating, hours, Google Maps link, Photos on tap) → **Add to Breakfast** (as a candidate) or **Pick it** (chosen). The other person sees candidates and can vote; picking one moves others to "Also considered".
- "Ideas bucket" for the stop (the old Things) stays one tap away at the top of the stop: vote Yes/Maybe/Pass, must-have stars, add from search. Ideas can be dragged/added into a node.
- "Open this day in Google Maps" builds a directions link through the day's spots in order (walking/transit).
- Big-picture people can skip this whole chapter (v3 skip rules).

### 6. Book (keep v3) + flights and stays rows come from saved flights/stays automatically; Japan release rules apply only to Japan places. Budget, shared costs, owners stay.
### 7. Go (keep v3): Today shows today's nodes with spots, hotel with address and confirmation, flight info on travel days, and "Directions" links.

## Data additions (all optional, compatible with existing docs)
- `trip/main`: `name`, `travelers`, `start`, `end` (confirmed dates), `homeAirport` per person in `people/{id}.homeAirport`.
- `flights/{id}`: `{from, to, date, airline, number, departTime, arriveTime, price, priceIsTotal, code, bookedBy, order}`; plus `trip/main.flightPlan: [{from, to, date}]` for the search legs.
- `stops/{id}`: add `placeId, lat, lng, country, stay {...}`, `shortlist {placeId: {name, lat, lng, rating, ratings, price, url, votes{}}}`.
- `places/{id}`: add `placeId, lat, lng, address, rating, ratings, price, mapsUrl` when known. Slots stay `bfast|am|lunch|pm|dinner|eve` plus `candidates` on days: `days/d{n}.slots.{slot} = {chosen: placeRef|null, candidates: {key: {name, placeId, lat, lng, rating, ratings, price, mapsUrl, by, votes{}}}}`. Keep v3's place.day/slot scheduling working (an idea scheduled to a slot is that slot's chosen spot).
- `config/maps`: `{apiKey, mapId}`.

## Design
Keep v3 identity (indigo, paper, vermilion, Zen Kaku Gothic New + Noto Sans, calm, 44px targets, light/dark) but the live Google map is now the hero picture: full-bleed on phone top half, left/main column on desktop. Style the Google map to match (light, desaturated, indigo route line) using map styles if no mapId. The flight search bar reads like Google Flights: clean, compact, obvious.

## Testing
- Unit-test the backend shim with an in-memory fake that mimics the RPC semantics above (deep merge, `__delete__`, not_found, versions, broadcast to other "clients" in the same page or across two pages).
- Playwright: serve dist/ locally (vite preview with base), intercept `**/rest/v1/rpc/*` and the realtime websocket (or inject a fake backend via a `window.__TP_FAKE_BACKEND__` test hook) and inject a fake `google.maps` (`window.__TP_FAKE_GOOGLE__`) whose Places calls return deterministic results with lat/lng, so all flows run offline. The sandbox cannot reach supabase.co or Google.
- Walk at 390 and 1200: open invite link → who are you → dates & flights (type "Japan" → airports, multi-city, Google Flights link correct) → places via search and map click → route & nights → stays search, shortlist, book with confirmation → your days: tabs, collapsible days, tap Breakfast → spot finder with hotel on map, nearby list sorted, add candidate, other person votes, pick → book sheet shows flights and stays → Today. Plus: no maps key mode, wrong trip key, offline/unavailable, two people live via the fake broadcast, undo, skip chapters.
- Seed the fake backend from `seed-export.json` (the real current trip data).
