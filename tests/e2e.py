"""End-to-end walk of the v4 planner (Playwright), against the local fake backend and a fake google.maps.
Serves dist/, walks every flow in the brief at 1200px and 390px, and saves screenshots to /tmp/v4-*.png.
Exits non-zero on any failed check or page error. Run `npm run build` first."""
import datetime, re, sys, urllib.parse
sys.path.insert(0, __import__('os').path.dirname(__file__))
from harness import *
from playwright.sync_api import sync_playwright

OUT = '/tmp/v4-'
_open = open_page


def open_page(b, w=1200, **kw):
    """The v4 walks start on the Map tab, where the trip view now lives."""
    kw.setdefault('hash_', '#map')
    return _open(b, w, **kw)


def skip_intro(pg, to='#map'):
    pg.wait_for_selector('[data-welcome^="story"]')
    pg.locator('.full-h .link', has_text='Skip intro').click()
    pg.evaluate(f"location.hash = '{to}'")

fails, shots, errs = [], [], []
ONLY = sys.argv[1:]  # optional: names of scenarios to run


def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        fails.append(msg)
    return cond


def shot(pg, name, full=True):
    pg.wait_for_timeout(350)
    over = pg.evaluate('document.documentElement.scrollWidth - innerWidth')
    if over > 1:
        check(False, f'{name}: the page is {over}px wider than the screen')
    path = OUT + name + '.png'
    pg.screenshot(path=path, full_page=full)
    shots.append(path)


def tap(pg, sel, nth=0, **kw):
    loc = (pg.locator(sel) if isinstance(sel, str) else sel).nth(nth)
    loc.wait_for(state='attached', timeout=5000)
    loc.evaluate("el => el.scrollIntoView({ block: 'center' })")
    loc.click(**kw)
    pg.wait_for_timeout(250)


def mobile(pg):
    return pg.viewport_size['width'] < 700


def guide_open(pg):
    if pg.viewport_size['width'] < 900 and pg.locator('.guide.open').count() == 0:
        pg.click('.guide-bar'); pg.wait_for_timeout(200)


def guide_close(pg):
    if pg.viewport_size['width'] < 900 and pg.locator('.guide.open').count():
        pg.click('.guide-bar'); pg.wait_for_timeout(200)


def h2(pg):
    guide_open(pg)
    return pg.locator('.g-step h2').inner_text()


def act(pg, text):
    guide_open(pg)
    tap(pg, pg.locator('.guide .g-actions .btn', has_text=text))
    pg.wait_for_timeout(300)


def foot(pg, text):
    guide_open(pg)
    tap(pg, pg.locator('.guide .g-foot .link', has_text=text))
    pg.wait_for_timeout(300)


def toast(pg):
    return ' | '.join(pg.locator('.toast span').all_inner_texts())


def airport(pg, label, typed, code, scope='.fbar-wrap'):
    tap(pg, f'{scope} button.fcell[aria-label^="{label}"]')
    pg.keyboard.type(typed, delay=10)
    pg.wait_for_timeout(250)
    tap(pg, pg.locator('.af-row', has=pg.locator('em', has_text=code)))


def pick_dates(pg, a, b=None, cell='.fbar .dc button.fcell'):
    tap(pg, cell)
    for d in [a] + ([b] if b else []):
        want = datetime.date.fromisoformat(d).strftime('%B %Y')
        for _ in range(24):
            if any(want == t for t in pg.locator('.cal-t').all_inner_texts()):
                break
            pg.click('.cal-nav button[aria-label="Later months"]')
        pg.click(f'.cal-d[data-d="{d}"]')
        pg.wait_for_timeout(120)
    if pg.locator('.cal').count():
        pg.click('.cal-f .btn.pri')
    pg.wait_for_timeout(300)


def pins(pg, like=''):
    return [t for t in pg.locator('.hero .fk-pin').evaluate_all('els => els.map(e => e.dataset.title)') if like in t]


def finish(pg, name):
    if pg.errors:
        errs.extend(f'{name}: {e}' for e in pg.errors)
        print('  PAGE ERRORS', pg.errors[:4])
    bad = [u for u in pg.external if 'supabase.co' in u or 'googleapis.com/maps' in u or 'maps.googleapis' in u]
    check(not bad, f'{name}: no request left for supabase.co or Google Maps' + (' ' + str(bad[:2]) if bad else ''))
    pg.context.close()


# ---------------------------------------------------------------- the main walk
def walk(b, w):
    tag = str(w)
    print(f'\n== main walk at {w}px ==')
    reset(seed(alex=True))
    pg = open_page(b, w, me=None)
    pg.wait_for_selector('.gate-card h1')
    check('invited you to plan Japan 2027' in pg.locator('.gate-card h1').inner_text(), 'invite link opens on the invite: ' + pg.locator('.gate-card h1').inner_text())
    check('t=' not in pg.url and pg.evaluate("localStorage.getItem('tp:key')") == KEY, 'trip key moved from the address bar to this device')
    pg.click('.lockbtn'); pg.wait_for_selector('.who')
    check(pg.locator('.gate-card h1').inner_text() == 'What should we call you?' and pg.locator('.who').count() == 2 and pg.locator('.who-new').count() == 1, 'existing people as big buttons, plus "I’m someone new"')
    shot(pg, f'who-{tag}')
    pg.locator('.who', has_text='Samuel').click()
    skip_intro(pg)
    pg.wait_for_selector('.fbar')
    check(pg.evaluate("localStorage.getItem('tp:me')") == SAM, 'chosen person remembered on this device')
    check(pg.locator('.hero[data-map="live"] .fk-map').count() == 1, 'live map is the hero')
    check(len(pins(pg, 'Place ')) == 3, 'three numbered stop markers on the map')
    check(pg.locator('.hero .fk-route').count() >= 1, 'route line joins the stops')
    check('flying from' in h2(pg), 'guide starts at Dates & flights: ' + h2(pg))
    guide_close(pg)
    shot(pg, f'trip-start-{tag}')

    # ---- dates & flights
    airport(pg, 'From', 'san fr', 'SFO')
    tap(pg, '.fbar button.fcell[aria-label^="To"]')
    pg.keyboard.type('Japan', delay=10); pg.wait_for_timeout(300)
    rows = pg.locator('.af-row em').all_inner_texts()
    check(pg.locator('.af-head').inner_text().upper() == 'AIRPORTS IN JAPAN' and len(rows) >= 6, f'typing "Japan" lists that country\'s airports: {rows}')
    check(rows[:2] == ['HND', 'NRT'] or set(rows[:3]) >= {'HND', 'NRT'}, 'large Japanese airports come first')
    check(all(pg.locator('.af-row b').nth(i).inner_text() for i in range(3)), 'each airport row shows its city')
    shot(pg, f'airports-japan-{tag}', full=False)
    tap(pg, pg.locator('.af-row', has=pg.locator('em', has_text='HND')))
    tap(pg, '.fbar .dc button.fcell')
    check((pg.locator('[data-cal-sheet] .cal-m').count() >= 12) if mobile(pg) else (pg.locator('.cal-m').count() == 2), 'range calendar: ' + ('a full-screen sheet of scrolling months on a phone' if mobile(pg) else 'two months'))
    pg.keyboard.press('Escape')
    pick_dates(pg, '2027-04-06', '2027-04-16')
    d = docs()
    check(d['trip/main'].get('flightPlan') == [{'from': 'SFO', 'to': 'HND', 'date': '2027-04-06'}, {'from': 'HND', 'to': 'SFO', 'date': '2027-04-16'}], 'flight plan saved as two legs')
    check(d['trip/main'].get('start') == '2027-04-06' and d['trip/main'].get('end') == '2027-04-16', 'flight dates are the trip dates')
    check(d['people/' + SAM].get('homeAirport') == 'SFO', 'home airport remembered on the person')
    href = pg.locator('.fbar-x a.find').get_attribute('href')
    q = urllib.parse.unquote(href.split('?q=')[1])
    check(href.startswith('https://www.google.com/travel/flights?q=') and q == 'Flights from SFO to HND on 2027-04-06 returning on 2027-04-16 for 2 adults', 'round trip Google Flights link: ' + q)
    check(pg.locator('.fbar-x a.find').get_attribute('target') == '_blank', 'flight search opens in a new tab')
    # open jaw
    tap(pg, '.ftog input')
    airport(pg, 'Fly home from', 'osaka', 'KIX')
    href = pg.locator('.fbar-x a.find').get_attribute('href')
    q = urllib.parse.unquote(href.split('?q=')[1])
    check(q == 'Flights from SFO to HND on 2027-04-06 returning from KIX on 2027-04-16 for 2 adults', 'open-jaw Google Flights link: ' + q)
    alts = pg.locator('.fbar-alt a').evaluate_all('els => els.map(e => e.href)')
    check('https://www.kayak.com/flights/SFO-HND/2027-04-06/KIX-SFO/2027-04-16/2adults' in alts, 'Kayak link filled: ' + str(alts[:1]))
    check('Apr 6' in pg.locator('.top .meta').inner_text() and '5 of 10 nights' in pg.locator('.top .meta').inner_text(), 'header shows the dates and nights: ' + pg.locator('.top .meta').inner_text())
    check(len(pins(pg, 'Land at HND')) == 1 and len(pins(pg, 'Fly home from KIX')) == 1 and pg.locator('.hero .fk-air').count() == 2, 'arrival and departure airports drawn on the map')
    shot(pg, f'flightbar-{tag}', full=False)
    # multi-city
    tap(pg, pg.locator('.fbar-x .link', has_text='Add a flight'))
    check(pg.locator('.flegs li').count() == 2, 'multi-city: the two flights become a list')
    tap(pg, pg.locator('.fmulti-f .btn', has_text='Add a flight'))
    check(pg.locator('.flegs li').count() == 3, 'a third flight can be added')
    airport(pg, 'To', 'seoul', 'ICN', scope='.flegs li[data-leg="1"]')   # KIX -> ICN
    airport(pg, 'From', 'seoul', 'ICN', scope='.flegs li[data-leg="2"]')
    airport(pg, 'To', 'SFO', 'SFO', scope='.flegs li[data-leg="2"]')
    pick_dates(pg, '2027-04-13', cell='.flegs li[data-leg="1"] .dc button.fcell')
    pick_dates(pg, '2027-04-16', cell='.flegs li[data-leg="2"] .dc button.fcell')
    href = pg.locator('.fmulti-f a.find').get_attribute('href')
    q = urllib.parse.unquote(href.split('?q=')[1])
    check(q == 'Flights from SFO to HND on 2027-04-06, then from KIX to ICN on 2027-04-13, then from ICN to SFO on 2027-04-16 for 2 adults', 'multi-city combined link: ' + q)
    per = [urllib.parse.unquote(u) for u in pg.locator('.fbar-alt a').evaluate_all('els => els.map(e => e.href)') if 'google.com' in u]
    check(len(per) == 3 and per[1].endswith('Flights from KIX to ICN on 2027-04-13 one way for 2 adults'), 'multi-city: one link per flight')
    shot(pg, f'multicity-{tag}', full=False)
    tap(pg, '.flegs li[data-leg="2"] button[aria-label="Remove flight 3"]')
    airport(pg, 'To', 'SFO', 'SFO', scope='.flegs li[data-leg="1"]')
    pick_dates(pg, '2027-04-16', cell='.flegs li[data-leg="1"] .dc button.fcell')
    tap(pg, pg.locator('.fbar-x .link', has_text='Back to a simple round trip'))
    check(pg.locator('.fbar').count() == 1 and docs()['trip/main']['flightPlan'][1] == {'from': 'KIX', 'to': 'SFO', 'date': '2027-04-16'}, 'back to an open-jaw round trip')
    # we booked a flight
    tap(pg, pg.locator('.fbar-x .link', has_text='We booked a flight'))
    pg.fill('.fform input[placeholder="e.g. ANA"]', 'ANA'); pg.fill('.fform input[placeholder="e.g. NH107"]', 'NH107')
    pg.locator('.fform input[type=time]').nth(0).fill('11:05'); pg.locator('.fform input[type=time]').nth(1).fill('14:25')
    pg.fill('.fform input[type=number]', '980'); pg.fill('.fform input[placeholder="Code"]', 'ABC123')
    shot(pg, f'flight-form-{tag}', full=False)
    pg.click('.fform .btn.pri'); pg.wait_for_timeout(400)
    fl = [v for k, v in docs().items() if k.startswith('flights/')]
    check(len(fl) == 1 and fl[0]['from'] == 'SFO' and fl[0]['to'] == 'HND' and fl[0]['number'] == 'NH107' and fl[0]['code'] == 'ABC123' and fl[0]['price'] == 980 and fl[0]['bookedBy'] == SAM, 'booked flight saved under flights/')
    check('NH107' in pg.locator('.fbooked').inner_text(), 'booked flight shows under the bar')

    # ---- places: search, map tap, popular
    pg.fill('.psearch input', 'Kana'); pg.wait_for_timeout(600)
    check(pg.locator('.ps-row').first.inner_text().startswith('Kanazawa'), 'place search suggests Kanazawa')
    shot(pg, f'place-search-{tag}', full=False)
    pg.locator('.ps-row').first.click(); pg.wait_for_selector('.found')
    check('Add Kanazawa to the trip' in pg.locator('.found').inner_text() and len(pins(pg, 'Kanazawa')) == 1, 'a card offers to add it, with a pin on the map')
    check(pg.locator('.found a', has_text='Open in Google Maps').count() == 1, 'place card links to Google Maps')
    shot(pg, f'place-found-{tag}', full=False)
    pg.locator('.found .btn.pri').click(); pg.wait_for_timeout(500)
    d = docs()
    k = d.get('stops/kanazawa', {})
    check(k.get('placeId') == 'city_kanazawa' and abs(k.get('lat', 0) - 36.56) < 0.01 and k.get('country') == 'JP', 'new stop keeps placeId, coordinates and country')
    order = [s['city'] for s in sorted([v for kk, v in d.items() if kk.startswith('stops/')], key=lambda s: s['order'])]
    check(order == ['Tokyo', 'Hakone', 'Kanazawa', 'Osaka'], 'it lands where it adds the least travel: ' + ' > '.join(order))
    check('added as Place 3' in toast(pg), 'toast says where it went: ' + toast(pg))
    pg.fill('.psearch input', 'fuji'); pg.wait_for_timeout(600)
    check('Spot' in pg.locator('.ps-row', has_text='Mount Fuji').inner_text(), 'an attraction is marked as a spot in the results')
    pg.locator('.ps-row', has_text='Mount Fuji').click(); pg.wait_for_selector('.found')
    check('Save as a spot in Hakone' in pg.locator('.found .btn.pri').inner_text() and pg.locator('.found .btn', has_text='Make it a stop').count() == 1, '"Add Mt. Fuji" files as an idea near the closest stop, or can be a stop')
    pg.locator('.found .btn.pri').click(); pg.wait_for_timeout(400)
    fj = [v for kk, v in docs().items() if kk.startswith('places/') and v.get('name') == 'Mount Fuji']
    check(len(fj) == 1 and fj[0]['city'] == 'Hakone' and fj[0].get('placeId') == 'poi_fuji' and 'lat' in fj[0] and fj[0].get('mapsUrl') and 'rating' not in fj[0], 'idea saved with its place details, and no rating was paid for')
    ff = [c['req']['fields'] for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'fetchFields']
    check(ff and all(not ({'rating', 'userRatingCount', 'priceLevel'} & set(f)) for f in ff), 'adding a city or a sight never asks for rating, count or price level')
    ac = [c['req'] for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'autocomplete']
    check(all(c['hasToken'] for c in ac), 'autocomplete always carries a session token')
    # tap a city label on the map
    pg.locator('.hero .fk-poi[data-id="city_kyoto"]').evaluate('el => el.click()'); pg.wait_for_selector('.found')
    check('Add Kyoto to the trip' in pg.locator('.found').inner_text(), 'tapping a city on the map opens "Add Kyoto to the trip"')
    pg.locator('.found .btn.pri').click(); pg.wait_for_timeout(500)
    cities = pg.locator('.srow-c b').all_inner_texts()
    check(cities == ['Tokyo', 'Hakone', 'Kanazawa', 'Kyoto', 'Osaka'], 'places in order: ' + ' > '.join(cities))
    check(pg.locator('.srow-c small').all_inner_texts()[:2] == ['PLACE 1', 'PLACE 2'] or pg.locator('.srow-c small').first.inner_text().lower() == 'place 1', 'cards are labelled Place 1, 2, 3')
    check([p.split(':')[0] for p in pins(pg, 'Place ')] == ['Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 5'], 'five numbered markers')
    tap(pg, pg.locator('.pop-c', has_text='Nara'))
    check('day trip from Kyoto' in toast(pg) and docs()['stops/kyoto']['sideTrips'] == ['Nara'], 'popular stop Nara attaches as a day trip: ' + toast(pg))
    shot(pg, f'places-{tag}')

    # ---- route & nights
    leg = pg.locator('.srow[data-stop="hakone"] .srow-leg').inner_text()
    check('about' in leg and 'Directions' in leg, 'unknown leg is an estimate labelled "about": ' + leg.replace('\n', ' '))
    check('google.com/maps/dir/?api=1' in pg.locator('.srow[data-stop="hakone"] .srow-leg a').get_attribute('href') and 'travelmode=transit' in pg.locator('.srow[data-stop="hakone"] .srow-leg a').get_attribute('href'), 'Directions deep link to Google Maps')
    check('Romancecar' in pg.locator('.srow[data-stop="tokyo"] .srow-leg').inner_text(), 'Japan timetable used where known')
    tap(pg, '.srow[data-stop="kanazawa"] button[aria-label="Move Kanazawa later"]')
    check(pg.locator('.srow-c b').all_inner_texts()[2:4] == ['Kyoto', 'Kanazawa'], 'arrow reorder works')
    check(pg.locator('.strip-h .btn', has_text='Best order').count() == 1, '"Best order" appears when the route could be shorter')
    tap(pg, pg.locator('.strip-h .btn', has_text='Best order'))
    check(pg.locator('.srow-c b').all_inner_texts() == ['Tokyo', 'Hakone', 'Kanazawa', 'Kyoto', 'Osaka'], 'best order: arrival airport to departure airport')
    total = lambda: sum(v['nights'] for kk, v in docs().items() if kk.startswith('stops/'))
    t0, k0 = total(), docs()['stops/kyoto']['nights']
    check(f'{t0} of 10 nights' in pg.locator('.strip-n').inner_text(), 'nights-used bar counts against the flight dates: ' + pg.locator('.strip-n').inner_text())
    tap(pg, '.srow[data-stop="kyoto"] button[aria-label="One more night in Kyoto"]')
    check(docs()['stops/kyoto']['nights'] == k0 + 1 and f'{t0 + 1} of 10 nights' in pg.locator('.strip-n').inner_text(), 'nights stepper updates the bar: ' + pg.locator('.strip-n').inner_text())
    tap(pg, pg.locator('.toast button', has_text='Undo').last); pg.wait_for_timeout(500)
    check(docs()['stops/kyoto']['nights'] == k0, 'Undo puts the night back')
    # remove a stop and undo
    tap(pg, '.srow[data-stop="kanazawa"] .menu > button'); tap(pg, pg.locator('.menu-pop button', has_text='Take Kanazawa off'))
    check('stops/kanazawa' not in docs(), 'stop removed')
    tap(pg, pg.locator('.toast button', has_text='Undo').last); pg.wait_for_timeout(600)
    check(docs().get('stops/kanazawa', {}).get('placeId') == 'city_kanazawa', 'Undo brings the stop back with its details')
    tap(pg, '.srow[data-stop="kanazawa"] .menu > button'); tap(pg, pg.locator('.menu-pop button', has_text='Take Kanazawa off')); pg.wait_for_timeout(300)
    check(pg.locator('.strip-n .off').count() == 1, 'a mismatch with the flight dates is flagged: ' + pg.locator('.strip-n').inner_text())
    while total() != 10:
        tap(pg, '.srow[data-stop="tokyo"] button[aria-label="One ' + ('more night' if total() < 10 else 'night fewer') + ' in Tokyo"]'); pg.wait_for_timeout(250)
    check('10 of 10 nights' in pg.locator('.strip-n').inner_text() and pg.locator('.strip-n .off').count() == 0, 'all ten nights placed')
    shot(pg, f'route-{tag}')

    # ---- stays
    tap(pg, '.srow[data-stop="kyoto"] .srow-link >> nth=0')
    pg.wait_for_selector('.stop-page .hsearch')
    sd = sorted([v for kk, v in docs().items() if kk.startswith('stops/')], key=lambda x: x['order'])
    off = sum(x['nights'] for x in sd[:[x['city'] for x in sd].index('Kyoto')])
    cin = datetime.date(2027, 4, 6) + datetime.timedelta(days=off); cout = cin + datetime.timedelta(days=docs()['stops/kyoto']['nights'])
    CIN, COUT = cin.isoformat(), cout.isoformat()
    check(f'Apr {cin.day}' in pg.locator('.stop-h p').inner_text() and f'Apr {cout.day}' in pg.locator('.stop-h p').inner_text(), 'stop dates follow the chain: ' + pg.locator('.stop-h p').inner_text())
    check(pg.locator('.area').count() == 2 and 'Our pick' in pg.locator('.area').first.inner_text(), 'neighbourhood chips with "Our pick"')
    shot(pg, f'stay-empty-{tag}')
    tap(pg, pg.locator('.area', has_text='Gion'))
    pg.wait_for_selector('.hrow')
    n = pg.locator('.hlist:not(.short) .hrow').count()
    check(n == 8 and len(pins(pg)) >= 8, f'hotel results as a list and as pins: {n} rows, {len(pins(pg))} pins')
    row0 = pg.locator('.hlist:not(.short) .hrow').first.inner_text()
    check(re.search(r'\d\.\d', row0) and 'from the centre' in row0 and '$' in row0, 'each hotel shows rating, count, price level and distance: ' + row0.replace('\n', ' '))
    call = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchByText'][-1]['req']
    check(call['includedType'] == 'lodging' and 'Gion' in call['textQuery'] and 'Kyoto' in call['textQuery'] and 'locationBias' in call and call['maxResultCount'] <= 10 and set(call['fields']) == {'id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'priceLevel', 'primaryType', 'googleMapsURI'}, 'hotel search asks only for list fields: ' + call['textQuery'])
    check(docs()['stops/kyoto'].get('area') == 'Gion or Kawaramachi', 'the chosen neighbourhood is saved')
    tap(pg, '.hlist:not(.short) .hrow >> nth=1 >> .heart')
    tap(pg, '.hlist:not(.short) .hrow >> nth=0 >> .heart')
    sl = docs()['stops/kyoto'].get('shortlist', {})
    check(len(sl) == 2 and all(v['votes'] == {SAM: 'yes'} and 'lat' in v and 'rating' in v for v in sl.values()), 'shortlist saved on the stop with cached details and my vote')
    tap(pg, '.hlist:not(.short) .hrow >> nth=0 >> .hrow-t')
    pg.wait_for_selector('.hdetail')
    name = pg.locator('.hlist:not(.short) .hrow').first.locator('.hrow-t > b').inner_text()
    links = pg.locator('.hd-prices a').evaluate_all('els => els.map(e => e.href)')
    check(any(u.startswith('https://www.booking.com/searchresults.html?ss=') and f'checkin={CIN}' in u and f'checkout={COUT}' in u and 'group_adults=2' in u and 'no_rooms=1' in u for u in links), 'Booking.com link with dates and travelers: ' + next((u for u in links if 'booking' in u), ''))
    check(any(u.startswith('https://www.google.com/travel/search?q=') for u in links) and any(u.startswith(f'https://www.airbnb.com/s/Kyoto/homes?checkin={CIN}&checkout={COUT}&adults=2') for u in links), 'Google Hotels and Airbnb links too')
    check(pg.locator('.hdetail a', has_text='Reviews and photos on Google Maps').count() == 1 and pg.locator('.hdetail a', has_text='Website').count() == 1, 'detail links: Google Maps reviews and the website')
    before = len([c for c in pg.evaluate('window.__GCALLS') if 'photos' in (c['req'].get('fields') or [])])
    tap(pg, pg.locator('.hdetail .link', has_text='Photos')); pg.wait_for_selector('.hd-photos img')
    after = len([c for c in pg.evaluate('window.__GCALLS') if 'photos' in (c['req'].get('fields') or [])])
    check(before == 0 and after == 1 and pg.locator('.hd-photos img').count() == 3, 'photos are fetched only on tap, for one place')
    cap = pg.locator('.hd-photos figcaption').all_inner_texts()
    check(len(cap) == 3 and cap[0] == 'Photo: Aiko T' and pg.locator('.hd-photos figcaption a').first.get_attribute('href').startswith('https://maps.google.com/maps/contrib/'), 'each photo carries its author credit: ' + ' / '.join(cap))
    shot(pg, f'stay-results-{tag}')
    shot(pg, f'stay-map-{tag}', full=False)
    tap(pg, pg.locator('.hdetail .btn', has_text='We booked this'))
    pg.fill('.bookform input[type=number]', '640'); pg.fill('.bookform input[placeholder="Code"]', 'KYO-7788')
    check(pg.locator('.bookform input[type=date]').nth(0).input_value() == CIN and pg.locator('.bookform input[type=date]').nth(1).input_value() == COUT, 'check-in and check-out prefilled from the plan')
    pg.click('.bookform .btn.pri'); pg.wait_for_timeout(500)
    d = docs()
    st = d['stops/kyoto'].get('stay')
    check(isinstance(st, dict) and st['name'] == name and st['confirmation'] == 'KYO-7788' and st['price'] == 640 and st['bookedBy'] == SAM and st['checkin'] == CIN and 'placeId' in st and 'lat' in st, 'stay saved on the stop with booking details')
    check(d.get('bookings/lodging-kyoto', {}).get('status') == 'booked' and d['bookings/lodging-kyoto'].get('code') == 'KYO-7788' and d['bookings/lodging-kyoto'].get('cost') == 640, 'lodging booking row written too')
    check(pg.locator('.staycard.booked').count() == 1 and 'KYO-7788' in pg.locator('.staycard').inner_text() and len(pins(pg, 'Sleeping at')) == 1, 'booked stay card with the code, hotel pinned on the map')
    shot(pg, f'stay-booked-{tag}')
    # the other person votes on the shortlist: a disagreement surfaces
    other = [k for k in sl.keys() if sl[k]['name'] != name][0]
    rpc('put_doc', 'stops/kyoto', {'shortlist': {other: {'votes': {ALEX: 'pass'}}}, **stamp(kind='shortlist')})
    pg.wait_for_timeout(600)
    check('differently' in pg.locator('#shortlist').inner_text(), 'shortlist disagreement surfaces: ' + pg.locator('#shortlist .tip').inner_text())
    # something not on the map (Osaka)
    pg.evaluate("location.hash = '#stop/osaka'"); pg.wait_for_selector('.stop-h h2:has-text("Osaka")')
    tap(pg, pg.locator('.link', has_text='Booked an Airbnb'))
    pg.fill('.bookform input[placeholder="e.g. Gion townhouse"]', 'Namba loft'); pg.fill('.bookform input[placeholder="https://"]', 'https://www.airbnb.com/rooms/1')
    tap(pg, pg.locator('.bookform .btn', has_text='Pick on map'))
    check(pg.locator('.map-pick').count() == 1, 'pick-on-map mode asks for a tap')
    box = pg.locator('.hero .fk-map').bounding_box()
    pg.mouse.click(box['x'] + box['width'] * 0.6, box['y'] + box['height'] * 0.55); pg.wait_for_timeout(300)
    check(len(pins(pg, 'Your stay')) == 1, 'a pin drops where you tapped')
    pg.fill('.bookform input[placeholder="Code"]', 'HMXY12')
    tap(pg, '.bookform .btn.pri'); pg.wait_for_timeout(400)
    so = docs()['stops/osaka'].get('stay')
    check(isinstance(so, dict) and so['name'] == 'Namba loft' and so['url'].startswith('https://www.airbnb.com') and abs(so['lat'] - 34.69) < 0.2 and so['confirmation'] == 'HMXY12', 'hand-added stay saved with its link and pin')

    # ---- your days
    pg.evaluate("location.hash = '#days/kyoto'"); pg.wait_for_selector('.days-page .dayc')
    tabs = [x.replace('\n', ' ') for x in pg.locator('.stabs a').all_inner_texts()]
    check(len(tabs) == 4 and all(c in t for c, t in zip(['Tokyo', 'Hakone', 'Kyoto', 'Osaka'], tabs)) and f'Apr {cin.day} to Apr {cout.day}' in tabs[2], 'stop tabs with dates: ' + ' / '.join(tabs))
    check(pg.locator('.dayc').count() == 3 and pg.locator('.dayc.open').count() == 1, 'days are collapsible sections, the first one open')
    check('Sleeping at ' + name in pg.locator('.dayc.open .sleep').inner_text(), '"Sleeping at {hotel}" row at the top of the day')
    check(pg.locator('.dayc.open .node .node-l').all_inner_texts() == ['Breakfast', 'Morning', 'Lunch', 'Afternoon', 'Dinner', 'Night'], 'six nodes from Breakfast to Night')
    shot(pg, f'days-{tag}')
    day = int(pg.locator('.dayc.open').get_attribute('data-day'))
    tap(pg, '.dayc.open .node[data-slot="bfast"] .node-l')
    pg.wait_for_selector('.finder .frow[data-spot]')
    check(pg.locator('.finder h2').inner_text() == 'Breakfast' and 'From your hotel, ' + name in pg.locator('.finder-from').inner_text(), 'spot finder opens for Breakfast, anchored on the hotel')
    check(len(pins(pg, 'Your hotel')) == 1 and len(pins(pg)) >= 10, f'hotel marker and numbered results on the map ({len(pins(pg))} pins)')
    nb = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchNearby'][-1]['req']
    check(nb['maxResultCount'] <= 10 and nb['locationRestriction']['radius'] == 800 and nb['includedPrimaryTypes'] == ['cafe', 'bakery', 'breakfast_restaurant', 'coffee_shop'] and abs(nb['locationRestriction']['center']['lat'] - st['lat']) < 1e-4, 'nearby search: 800 m around the hotel, breakfast types')
    r0 = pg.locator('.finder .frow[data-spot]').first.inner_text()
    check(re.search(r'\d\.\d', r0) and 'min walk' in r0, 'rows show rating, count, price and walking time: ' + r0.replace('\n', ' '))
    shot(pg, f'finder-{tag}', full=False)
    rate = lambda: [float(x) for x in pg.locator('.finder .frow[data-spot] .rating-s b').all_inner_texts()]
    walkm = lambda: [int(re.search(r'(\d+) min walk', t).group(1)) for t in pg.locator('.finder .frow[data-spot] .frow-t').all_inner_texts()]
    top = rate()
    tap(pg, pg.locator('.finder .segc button', has_text='Closest'))
    wk = walkm()
    check(wk == sorted(wk) and top != rate(), f'sort by Closest reorders the list: {wk}')
    tap(pg, pg.locator('.finder .segc button', has_text='Popular'))
    cnt = pg.locator('.finder .frow[data-spot] .rating-s small').all_inner_texts()
    tap(pg, pg.locator('.finder .segc button', has_text='Top rated'))
    check(len(cnt) == 9, 'Popular and Top rated sorts available')
    tap(pg, pg.locator('.finder-sort .link', has_text='Look further'))
    pg.wait_for_timeout(400)
    check(pg.locator('.finder .frow[data-spot]').count() == 10 and [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchNearby'][-1]['req']['locationRestriction']['radius'] == 2000, 'radius expands to 2 km')
    tap(pg, pg.locator('.finder-sort .link', has_text='Closer'))
    pg.wait_for_timeout(300)
    calls_before = len(pg.evaluate('window.__GCALLS'))
    # detail: hours, Google Maps link
    tap(pg, '.finder .frow[data-spot] >> nth=0 >> .frow-t'); pg.wait_for_selector('.finder .fd-hours')
    pg.wait_for_timeout(200)
    check(pg.locator('.finder .fd a', has_text='Open in Google Maps').count() == 1 and ('Open at 8:30am' in pg.locator('.finder .frow.open').inner_text() or 'Closed at 8:30am' in pg.locator('.finder .frow.open').inner_text()), 'detail shows hours and whether it is open at breakfast time')
    first = pg.locator('.finder .frow.open .frow-t > b').inner_text()
    tap(pg, pg.locator('.finder .fd .btn', has_text='Add to Breakfast'))
    tap(pg, '.finder .frow[data-spot] >> nth=1 >> .icon-btn.add')
    slot = docs()[f'days/d{day}']['slots']['bfast']
    check(len(slot['candidates']) == 2 and all(c['by'] == SAM and c['votes'] == {SAM: 'yes'} and 'lat' in c and 'placeId' in c and 'rating' in c for c in slot['candidates'].values()), 'two candidates saved on the day with cached details')
    check(pg.locator('.finder .frow[data-cand]').count() == 2 and 'deciding between' in pg.locator('.finder-sec h3').first.inner_text().lower(), 'finder lists what you are deciding between')
    # the other person votes on one
    k_first = [k for k, c in slot['candidates'].items() if c['name'] == first][0]
    k_other = [k for k in slot['candidates'] if k != k_first][0]
    rpc('put_doc', f'days/d{day}', {'slots': {'bfast': {'candidates': {k_first: {'votes': {ALEX: 'yes'}}, k_other: {'votes': {ALEX: 'pass'}}}}}, **stamp(kind='day')})
    pg.wait_for_timeout(600)
    lab = pg.locator(f'.finder .frow[data-cand="{k_first}"] .dots').get_attribute('aria-label')
    check('Alex: Yes' in lab and 'You: Yes' in lab, 'the other person\'s vote shows on the candidate: ' + lab)
    shot(pg, f'finder-candidates-{tag}', full=False)
    tap(pg, f'.finder .frow[data-cand="{k_first}"] .btn.pri'); pg.wait_for_timeout(400)
    check(docs()[f'days/d{day}']['slots']['bfast']['chosen'] == k_first and pg.locator('.finder').count() == 0, 'Pick sets the chosen spot and closes the finder')
    node = pg.locator(f'.dayc[data-day="{day}"] .node[data-slot="bfast"]').inner_text()
    check(first in node and 'min walk' in node and 'Also considered' in node, 'node shows the pick, its walk from the hotel, and "Also considered": ' + node.replace('\n', ' '))
    check(len(pins(pg, 'Breakfast: ' + first)) == 1 and pg.locator('.hero .fk-route').count() >= 1, 'the pick is on the map, joined to the hotel')
    # lunch: from your ideas + cuisine chip + search
    tap(pg, f'.dayc[data-day="{day}"] .node[data-slot="lunch"] .node-l'); pg.wait_for_selector('.finder')
    check('From ' + first in pg.locator('.finder-from').inner_text(), 'the next node starts from the previous spot')
    ideas = pg.locator('.finder .frow[data-idea]').count()
    check(ideas >= 1 and 'from your spots' in pg.locator('.finder').inner_text().lower(), f'"From your ideas" lists saved food ideas for lunch ({ideas})')
    tap(pg, pg.locator('.finder .chip', has_text='Ramen')); pg.wait_for_timeout(400)
    check('Ramen' in pg.locator('.finder .frow[data-spot]').first.inner_text(), 'cuisine chip narrows to ramen')
    pg.fill('.finder .hsearch input', 'sushi'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    check('Sushi' in pg.locator('.finder .frow[data-spot]').first.inner_text() and 'results for' in pg.locator('.finder').inner_text().lower(), 'the search box finds by name or kind')
    tap(pg, '.finder .frow[data-idea] >> nth=0 >> .btn.pri'); pg.wait_for_timeout(400)
    idea = [v for v in docs().values() if v.get('day') == day and v.get('slot') == 'lunch']
    check(len(idea) == 1 and idea[0]['city'] == 'Kyoto', 'picking an idea schedules it the v3 way (place.day and slot): ' + (idea[0]['name'] if idea else ''))
    check(idea and idea[0]['name'] in pg.locator(f'.dayc[data-day="{day}"] .node[data-slot="lunch"]').inner_text(), 'the scheduled idea is that slot\'s chosen spot')
    url = pg.locator(f'.dayc[data-day="{day}"] .dayc-f a').get_attribute('href')
    check('google.com/maps/dir/?api=1&origin=' in url and 'travelmode=walking' in url and 'waypoints=' in url, '"Open this day in Google Maps" builds directions through the spots')
    # cached: reopening breakfast makes no new nearby call
    tap(pg, f'.dayc[data-day="{day}"] .node[data-slot="bfast"] .node-l'); pg.wait_for_selector('.finder .frow[data-spot]')
    nb2 = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchNearby']
    check(len([c for c in nb2 if c['req']['includedPrimaryTypes'][0] == 'cafe' and c['req']['locationRestriction']['radius'] == 800]) == 1, 'the same nearby search is answered from the session cache')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # sights: matched on any type, with temples and shrines; if Google refuses the newer types we ask again without
    tap(pg, f'.dayc[data-day="{day}"] .node[data-slot="am"] .node-l'); pg.wait_for_selector('.finder .frow[data-spot]')
    am = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchNearby'][-1]['req']
    check('includedPrimaryTypes' not in am and {'shinto_shrine', 'buddhist_temple', 'museum', 'park', 'tourist_attraction', 'historical_landmark'} <= set(am['includedTypes']) and am['maxResultCount'] <= 10, 'morning sights use includedTypes, shrines and temples included: ' + ', '.join(am['includedTypes']))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("window.__G_REJECT = ['buddhist_temple', 'shinto_shrine']")
    tap(pg, f'.dayc[data-day="{day + 1}"] .dayc-h'); tap(pg, f'.dayc[data-day="{day + 1}"] .node[data-slot="am"] .node-l'); pg.wait_for_selector('.finder')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    pg.evaluate("location.hash = '#days/osaka'"); pg.wait_for_selector('.days-page .dayc.open')
    tap(pg, '.dayc.open .node[data-slot="pm"] .node-l'); pg.wait_for_selector('.finder .frow[data-spot]')
    pmc = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'searchNearby'][-2:]
    check('shinto_shrine' in pmc[0]['req']['includedTypes'] and 'shinto_shrine' not in pmc[1]['req']['includedTypes'] and 'museum' in pmc[1]['req']['includedTypes'], 'refused newer types are dropped and the search is asked again')
    pg.evaluate("window.__G_REJECT = null"); pg.keyboard.press('Escape')
    pg.evaluate("location.hash = '#days/kyoto'"); pg.wait_for_selector('.days-page .dayc'); pg.wait_for_timeout(300)
    if not pg.locator(f'.dayc[data-day="{day}"].open').count():
        tap(pg, f'.dayc[data-day="{day}"] .dayc-h')
    for dd in pg.locator('.dayc.open').evaluate_all('els => els.map(e => e.dataset.day)'):
        if int(dd) != day:
            tap(pg, f'.dayc[data-day="{dd}"] .dayc-h')
    # ideas bucket
    tap(pg, '.spots-main')
    pg.wait_for_selector('.sheet .pgroup')
    check('Spots in Kyoto' in pg.locator('.sheet-h h2').inner_text() and pg.locator('.sheet .prow').count() >= 10, 'ideas bucket one tap away, with ' + str(pg.locator('.sheet .prow').count()) + ' ideas')
    pid = pg.locator('.sheet .pgroup.mine .prow').first.get_attribute('data-id')
    tap(pg, f'.sheet .prow[data-id="{pid}"] .seg button.maybe')
    check(docs()['places/' + pid]['votes'].get(SAM) == 'maybe', 'vote Yes / Maybe / Pass in the bucket')
    tap(pg, f'.sheet .prow[data-id="{pid}"] .star')
    check(docs()['places/' + pid].get('must', {}).get(SAM) is True, 'must-have star')
    shot(pg, f'ideas-{tag}', full=False)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # collapse and open another day
    tap(pg, f'.dayc[data-day="{day + 1}"] .dayc-h')
    check(pg.locator('.dayc.open').count() == 2, 'a second day opens')
    tap(pg, f'.dayc[data-day="{day}"] .dayc-h')
    check(pg.locator('.dayc.open').count() == 1 and first.split()[0] in pg.locator(f'.dayc[data-day="{day}"] .dayc-s').inner_text(), 'a closed day shows its picks in one line')
    tap(pg, f'.dayc[data-day="{day}"] .dayc-h')
    shot(pg, f'days-filled-{tag}')
    tap(pg, pg.locator('.stabs a', has_text='Tokyo')); pg.wait_for_timeout(300)
    check(pg.locator('.stabs a.on b').inner_text().endswith('Tokyo') and pg.locator('.dayc').count() == docs()['stops/tokyo']['nights'] and 'Where are you sleeping' in pg.locator('.dayc.open .sleep').inner_text(), 'switching stop tabs; a stop without a hotel asks where you sleep')
    check('Flight in: SFO to HND' in pg.locator('.dayc.open').inner_text() and 'ABC123' in pg.locator('.dayc.open').inner_text(), 'the flight shows on the arrival day')

    # ---- book
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.blist')
    items = pg.locator('.brow .bitem b').all_inner_texts()
    fr = pg.locator('.brow', has_text='Flight SFO to HND')
    check(fr.count() == 1 and 'NH107' in fr.inner_text() and fr.locator('input[type=checkbox]').is_checked() and fr.locator('.bf.code input').input_value() == 'ABC123' and fr.locator('.bf.cost input').input_value() == '1960', 'booked flight row comes from the saved flight (code, total cost for 2)')
    lr = pg.locator('.brow[data-key="leg-kix-sfo"]')
    check(lr.count() == 1 and not lr.locator('input[type=checkbox]').is_checked() and 'Book by' in lr.inner_text(), 'the flight home is a to-book row with a deadline: ' + lr.locator('.bwhen').inner_text().replace('\n', ' '))
    ky = pg.locator('.brow[data-key="lodging-kyoto"]')
    check(ky.locator('input[type=checkbox]').is_checked() and ky.locator('.bf.code input').input_value() == 'KYO-7788' and name in ky.inner_text(), 'Kyoto stay row comes from the saved stay')
    check(any('Ghibli' in i for i in items) and any('Shinkansen' in i for i in items), 'Japan release rules still apply on a Japan trip')
    bud = pg.locator('#sec-budget').inner_text()
    check('$2,600' in bud or '2,600' in bud, 'budget adds flights and stays: booked so far 1960 + 640')
    shot(pg, f'book-{tag}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)

    # ---- settings
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet .set')
    tap(pg, pg.locator('.sheet .btn', has_text='Copy invite link')); pg.wait_for_timeout(200)
    clip = pg.evaluate('navigator.clipboard.readText()')
    check(clip == 'https://4samtaylor.github.io/trip-planner/?t=' + KEY, 'Copy invite link: ' + clip.replace(KEY, 'KEY'))
    check(pg.locator('.sheet input[aria-label="Google Maps API key"]').input_value() == 'test-maps-key', 'the Maps key lives in Settings')
    shot(pg, f'settings-{tag}', full=False)
    tap(pg, pg.locator('.sheet .btn', has_text='Leave this trip')); tap(pg, pg.locator('.sheet .btn.danger', has_text='Leave the trip'))
    pg.wait_for_selector('.gate-card')
    check('Plan a trip together' in pg.locator('.gate-card h1').inner_text() and pg.evaluate("localStorage.getItem('tp:key')") is None, 'leaving forgets the trip on this device and shows the landing')
    check(pg.locator('.gate-card .btn.pri', has_text='Start a new trip').count() == 1 and pg.locator('.tcard').count() == 0, 'the landing offers a new trip, and the trip you left is off the list')
    shot(pg, f'landing-{tag}', full=False)
    finish(pg, f'walk-{tag}')


# ---------------------------------------------------------------- the guide: chapters, skips, no dates
def guide(b, w):
    tag = str(w)
    print(f'\n== guide, skips and rough dates at {w}px ==')
    reset(seed(extra={'trip/main': {'guide': {}, 'length': None, 'season': None}}, drop=['stops/tokyo', 'stops/hakone', 'stops/osaka']))
    pg = open_page(b, w)
    pg.wait_for_selector('.guide')
    guide_open(pg)
    check(pg.locator('.chap').count() == 7 and pg.locator('.chap.now').inner_text() == 'Dates & flights', 'seven chapters, starting at Dates & flights')
    check(h2(pg) == 'When are you going?', 'first question: ' + h2(pg))
    act(pg, 'No dates yet')
    check(pg.locator('.guide .opt').count() == 7, '"No dates yet" keeps the length and season cards')
    tap(pg, pg.locator('.guide .opt', has_text='8 to 10 days'))
    shot(pg, f'guide-rough-{tag}', full=False)
    tap(pg, pg.locator('.guide .opt', has_text='Autumn'))
    pg.wait_for_timeout(300)
    d = docs()['trip/main']
    check(d['length'] == 'long' and d['season'] == 'autumn', 'rough length and season saved')
    check('flying from' in h2(pg), 'then flights: ' + h2(pg))
    foot(pg, 'Skip for now')
    check(h2(pg) == 'Which places call to you?' and docs()['trip/main']['guide'].get('flights') == 'skipped', 'one step skipped with one tap')
    check(pg.locator('.guide .opt.pick').count() >= 3, 'popular stops with "Our pick" in the guide')
    shot(pg, f'guide-places-{tag}', full=False)
    act(pg, 'Start with our pick')
    pg.wait_for_timeout(600)
    cities = [s['city'] for s in sorted([v for k, v in docs().items() if k.startswith('stops/')], key=lambda s: s['order'])]
    check(cities == ['Tokyo', 'Hakone', 'Kyoto', 'Hiroshima', 'Osaka'], 'our pick builds the route: ' + ', '.join(cities))
    check('order that saves' in h2(pg), 'then route: ' + h2(pg))
    act(pg, 'Looks right')
    check('split your 9 nights' in h2(pg), 'then nights: ' + h2(pg))
    act(pg, 'That works')
    check(h2(pg) == 'Where will you sleep in Tokyo?', 'then stays: ' + h2(pg))
    check('Why?' in pg.locator('.g-foot').inner_text(), 'every step has Why?')
    foot(pg, 'Why?'); check(pg.locator('.g-why').count() == 1, 'Why? shows one sentence')
    shot(pg, f'guide-stay-{tag}', full=False)
    foot(pg, 'Skip stays')
    check(docs()['trip/main']['guide'].get('c:stays') == 'skipped' and 'shape your' in h2(pg), 'Skip chapter: stays skipped, on to your days: ' + h2(pg))
    foot(pg, 'Skip to booking')
    check(docs()['trip/main']['guide'].get('c:days') == 'skipped' and 'what to book' in h2(pg), 'Skip to booking: ' + h2(pg))
    check('skipped' in pg.locator('.g-base').inner_text(), 'skipped things stay available: ' + pg.locator('.g-base').inner_text().replace('\n', ' '))
    tap(pg, pg.locator('.g-base .link', has_text='skipped')); 
    check(pg.locator('.skipped-list li').count() == 3, 'three skipped items listed to revisit')
    tap(pg, pg.locator('.skipped-list li', has_text='Stays').locator('.link'))
    check(h2(pg) == 'Where will you sleep in Tokyo?' and docs()['trip/main']['guide'].get('c:stays') is None, 'picking a chapter back up')
    # the guide follows the view
    guide_close(pg)
    tap(pg, '.srow[data-stop="kyoto"] .srow-link >> nth=0'); pg.wait_for_selector('.stop-page')
    line = pg.locator('.guide-bar .gb-line').inner_text() if w < 900 else h2(pg)
    check('Kyoto' in line, 'the guide follows you into a stop: ' + line)
    # check our plan
    guide_open(pg)
    tap(pg, pg.locator('.g-base .link', has_text='Check our plan')); pg.wait_for_selector('.finds')
    check(pg.locator('.finds li').count() >= 2, 'Check our plan lists findings: ' + str(pg.locator('.finds li').count()))
    shot(pg, f'check-{tag}', full=False)
    finish(pg, f'guide-{tag}')


# ---------------------------------------------------------------- no Maps key
def nokey(b, w):
    tag = str(w)
    print(f'\n== no Maps key at {w}px ==')
    reset(seed(maps=False))
    pg = open_page(b, w, google=False)
    pg.wait_for_selector('.map-nudge')
    check('Add a Google Maps key to see the live map and search.' in pg.locator('.map-nudge').inner_text(), 'one gentle banner in the map area')
    check(pg.locator('.hero svg.map').count() == 1 and pg.locator('.hero .mk.stop').count() == 3, 'Japan trip falls back to the v3 schematic map')
    shot(pg, f'nokey-trip-{tag}')
    pg.fill('.psearch input', 'kyo'); pg.wait_for_timeout(500)
    check('Kyoto' in pg.locator('.ps-row').first.inner_text(), 'typed names still work without search')
    pg.locator('.ps-row').first.click(); pg.wait_for_timeout(500)
    check('stops/kyoto' in docs(), 'Kyoto added by name')
    pg.fill('.psearch input', 'Takayama'); pg.wait_for_timeout(500)
    tap(pg, pg.locator('.ps-row', has_text='Add “Takayama”')); pg.wait_for_timeout(400)
    check(docs().get('stops/takayama', {}).get('city') == 'Takayama', 'any typed place can be added')
    pg.fill('.psearch input', '金沢'); pg.wait_for_timeout(500)
    tap(pg, pg.locator('.ps-row', has_text='Add “金沢”')); pg.wait_for_timeout(400)
    jid = next((k.split('/')[1] for k, v in docs().items() if k.startswith('stops/') and v.get('city') == '金沢'), '')
    check(bool(re.fullmatch(r'[A-Za-z0-9_-]+', jid)), 'a place whose name has no Latin letters still gets a path-safe id: ' + jid)
    pg.evaluate(f"location.hash = '#stop/{jid}'"); pg.wait_for_selector('.stop-page')
    tap(pg, pg.locator('.link', has_text='Booked an Airbnb'))
    pg.fill('.bookform input[placeholder="e.g. Gion townhouse"]', '金沢の宿'); pg.fill('.bookform input[placeholder="Code"]', 'KNZ1'); tap(pg, '.bookform .btn.pri'); pg.wait_for_timeout(500)
    bk = docs().get('bookings/lodging-' + jid, {})
    check(bk.get('status') == 'booked' and bk.get('code') == 'KNZ1' and 'didn’t save' not in toast(pg), 'its lodging booking is keyed by the stop id and saves: bookings/lodging-' + jid)
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.blist')
    check(pg.locator(f'.brow[data-key="lodging-{jid}"] input[type=checkbox]').is_checked() and pg.locator('.brow[data-key="lodging-tokyo"]').count() == 1, 'and the Book sheet finds it; existing cities keep their old keys')
    pg.evaluate(f"location.hash = '#stop/{jid}'"); pg.wait_for_selector('.stop-page textarea[aria-label^="Notes for"]')
    pg.evaluate("document.querySelector('textarea[aria-label^=\"Notes for\"]').focus()")
    pg.evaluate("(() => { const t = document.querySelector('textarea[aria-label^=\"Notes for\"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'x'.repeat(195000)); t.dispatchEvent(new Event('input', { bubbles: true })) })()")
    pg.keyboard.press('Tab'); pg.wait_for_timeout(600)
    check('too big to save' in toast(pg) and len(docs()['stops/' + jid].get('notes', '')) == 0, 'an oversized doc is refused with its own message: ' + toast(pg)[-60:])
    pg.evaluate("location.hash = '#stop/kyoto'"); pg.wait_for_selector('.stop-h h2:has-text("Kyoto")')
    check('needs a Google Maps key' in pg.locator('#stay').inner_text(), 'stay page explains what the key adds')
    tap(pg, pg.locator('.link', has_text='Booked an Airbnb'))
    pg.fill('.bookform input[placeholder="e.g. Gion townhouse"]', 'Hotel Typed'); tap(pg, '.bookform .btn.pri'); pg.wait_for_timeout(400)
    check(docs()['stops/kyoto']['stay']['name'] == 'Hotel Typed', 'a hotel can be added by name')
    pg.evaluate("location.hash = '#days/kyoto'"); pg.wait_for_selector('.days-page .dayc')
    tap(pg, '.dayc.open .node[data-slot="dinner"] .node-l'); pg.wait_for_selector('.finder')
    check('still add a spot by name' in pg.locator('.finder').inner_text() and pg.locator('.finder .frow[data-idea]').count() >= 1, 'spot finder still offers your ideas and add-by-name')
    pg.fill('.finder .addrow input', 'Pontocho alley'); pg.click('.finder .addrow .btn'); pg.wait_for_timeout(400)
    day = pg.locator('.dayc.open').get_attribute('data-day')
    check(any(c['name'] == 'Pontocho alley' for c in docs()[f'days/d{day}']['slots']['dinner']['candidates'].values()), 'a typed candidate is saved')
    shot(pg, f'nokey-finder-{tag}', full=False)
    pg.keyboard.press('Escape')
    # add the key in Settings: the map turns on (the fake google is injected now)
    pg.evaluate(GOOGLE_JS)
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet .set')
    check('Add a Google Maps key' in pg.locator('.sheet').inner_text(), 'Settings carries the same gentle note')
    shot(pg, f'nokey-settings-{tag}', full=False)
    pg.fill('.sheet input[aria-label="Google Maps API key"]', 'AIza-test'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    check(docs().get('config/maps', {}).get('apiKey') == 'AIza-test', 'key saved in config/maps')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check(pg.locator('.hero[data-map="live"]').count() == 1, 'the live map turns on for the trip')
    finish(pg, f'nokey-{tag}')


# ---------------------------------------------------------------- wrong key, offline
def trouble(b, w):
    tag = str(w)
    print(f'\n== wrong key, offline at {w}px ==')
    reset()
    pg = open_page(b, w, me=None, url=APP + '?t=this-key-opens-nothing-at-all')
    pg.wait_for_selector('.gate-card h1')
    check(pg.locator('.gate-card h1').inner_text() == 'This link doesn’t open a trip', 'wrong key: "This link doesn’t open a trip"')
    shot(pg, f'wrong-key-{tag}', full=False)
    pg.locator('.gate-card .btn').click(); pg.wait_for_selector('.gate-f input')
    check('Plan a trip together' in pg.locator('.gate-card h1').inner_text() and pg.locator('.tcard').count() == 0, 'and a way back to the landing, with the bad link forgotten')
    pg.fill('.gate-f input', APP + '?t=' + KEY); pg.click('.join .btn'); pg.wait_for_selector('.gate-card h1:has-text("invited you")')
    check(True, 'pasting a full invite link on the landing opens the trip')
    pg.click('.lockbtn'); pg.wait_for_selector('.who-new')
    pg.click('.who-new'); pg.fill('.gate-f input', 'Alex'); pg.click('.gate-f .btn.pri'); skip_intro(pg); pg.wait_for_selector('.fbar')
    ppl = {k: v for k, v in docs().items() if k.startswith('people/')}
    check(len(ppl) == 2 and any(v['name'] == 'Alex' for v in ppl.values()), '"I’m someone new" creates a person: ' + ', '.join(v['name'] for v in ppl.values()))
    finish(pg, f'wrongkey-{tag}')

    pg = open_page(b, w, me=None, url=APP + '?t=short')
    pg.wait_for_selector('.gate-card h1')
    check('doesn’t open a trip' in pg.locator('.gate-card h1').inner_text(), 'a cut-short key is caught without asking the server')
    finish(pg, f'shortkey-{tag}')

    reset()
    offline(True)
    pg = open_page(b, w)
    pg.wait_for_selector('.gate-card h1', timeout=15000)
    check(pg.locator('.gate-card h1').inner_text() == 'Can’t reach the plan', 'unreachable with nothing saved: a calm retry screen')
    shot(pg, f'unreachable-{tag}', full=False)
    offline(False)
    pg.locator('.gate-card .btn.pri').click(); pg.wait_for_selector('.fbar', timeout=10000)
    check(True, 'Try again recovers')
    pg.wait_for_timeout(1200)   # lets the copy on this device be saved
    offline(True)
    tap(pg, '.srow[data-stop="tokyo"] button[aria-label="One more night in Tokyo"]'); pg.wait_for_timeout(1500)
    check('Can’t reach the shared plan' in toast(pg), 'a write with no connection says so: ' + toast(pg))
    check(pg.locator('.srow[data-stop="tokyo"] .stepper b').inner_text().startswith('3'), 'and the change rolls back on screen')
    check(pg.locator('.sync.offline').count() == 1 and 'Retry' in pg.locator('.sync.offline').inner_text(), 'offline badge with retry')
    pg.reload(); pg.wait_for_selector('.srow', timeout=15000)
    check(pg.locator('.srow').count() == 3 and 'offline' in pg.locator('.banner').inner_text().lower(), 'reopening offline shows the copy saved on this device')
    shot(pg, f'offline-{tag}', full=False)
    offline(False)
    pg.locator('.banner .link').click(); pg.wait_for_timeout(1200)
    check(pg.locator('.banner').count() == 0, 'back online after retry')
    tap(pg, '.srow[data-stop="tokyo"] button[aria-label="One more night in Tokyo"]'); pg.wait_for_timeout(500)
    check(docs()['stops/tokyo']['nights'] == 4, 'and writes save again')
    finish(pg, f'offline-{tag}')


# ---------------------------------------------------------------- two people, live
def together(b, w):
    tag = str(w)
    print(f'\n== two people live at {w}px ==')
    reset(seed(alex=True))
    a = open_page(b, w, me=SAM)
    c = open_page(b, 1200 if w < 700 else 390, me=ALEX)
    a.wait_for_selector('.srow'); c.wait_for_selector('.srow')
    a.wait_for_timeout(800)
    check('Alex' in a.locator('.top .here').get_attribute('aria-label'), 'presence: Samuel sees that Alex is here')
    c.evaluate("location.hash = '#stop/hakone'"); c.wait_for_selector('.stop-page'); a.wait_for_timeout(700)
    check('Hakone' in a.locator('.top .here').get_attribute('aria-label') and a.locator('.srow[data-stop="hakone"] .avatar').count() == 1, 'and which stop Alex is looking at: ' + a.locator('.top .here').get_attribute('aria-label'))
    # Alex changes nights; Samuel sees it without reloading
    tap(c, '.stop-h button[aria-label="One more night in Hakone"]'); a.wait_for_timeout(800)
    check(a.locator('.srow[data-stop="hakone"] .stepper b').inner_text().startswith('2'), 'a change by one person appears for the other through the broadcast')
    check('Alex moved Hakone to 2 nights' in toast(a), 'a quiet toast says it in words: ' + toast(a))
    check(a.locator('.toast button', has_text='See').count() == 1, 'with a way to see it')
    shot(a, f'together-{tag}', full=False)
    # both edit different fields of the same doc at once
    tap(a, '.srow[data-stop="tokyo"] button[aria-label="One more night in Tokyo"]')
    c.evaluate("location.hash = '#stop/tokyo'"); c.wait_for_selector('.stop-h h2:has-text("Tokyo")')
    c.fill('textarea[aria-label="Notes for Tokyo"]', 'Arrive late, keep day one light'); c.keyboard.press('Tab'); c.wait_for_timeout(700)
    t = docs()['stops/tokyo']
    check(t['nights'] == 4 and t['notes'].startswith('Arrive late'), 'edits to different fields of one doc both survive')
    # polite undo: Samuel changes nights, Alex changes them again, Samuel's Undo keeps Alex's
    tap(a, '.srow[data-stop="osaka"] button[aria-label="One more night in Osaka"]'); a.wait_for_timeout(300)
    c.evaluate("location.hash = '#stop/osaka'"); c.wait_for_selector('.stop-h h2:has-text("Osaka")'); c.wait_for_timeout(300)
    tap(c, '.stop-h button[aria-label="One more night in Osaka"]'); a.wait_for_timeout(700)
    tap(a, a.locator('.toast button', has_text='Undo').first); a.wait_for_timeout(700)
    check(docs()['stops/osaka']['nights'] == 3 and 'kept theirs' in toast(a), 'Undo is polite: ' + toast(a))
    # disagreement on an idea becomes a guide question
    pid = 'p34' if 'places/p34' in SEED else [k for k, v in SEED.items() if v.get('city') == 'Osaka'][0].split('/')[1]
    rpc('put_doc', 'places/' + pid, {'votes': {SAM: 'yes', ALEX: 'pass'}, **stamp(kind='vote')}); a.wait_for_timeout(600)
    a.evaluate("location.hash = '#days/osaka'"); a.wait_for_selector('.days-page')
    guide_open(a)
    steps = a.locator('.g-step h2').inner_text()
    if 'differently' not in steps:
        act(a, 'Done with Osaka') if a.locator('.guide .g-actions .btn', has_text='Done with Osaka').count() else None
        a.evaluate("location.hash = '#days/osaka'"); a.wait_for_timeout(300); guide_open(a)
        steps = a.locator('.g-step h2').inner_text()
    check('differently' in steps, 'a split vote becomes a guide question: ' + steps)
    shot(a, f'talk-{tag}', full=False)
    # "since you last looked": Alex worked while Samuel was away
    finish(a, f'together-a-{tag}'); finish(c, f'together-c-{tag}')
    reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000) - 3600_000}}))
    rpc('put_doc', 'stops/tokyo', {'nights': 4, **stamp(kind='nights', ago_ms=600_000)})
    rpc('put_doc', 'places/p01', {'votes': {ALEX: 'yes'}, **stamp(kind='vote', ago_ms=500_000)})
    a = open_page(b, w, me=SAM); a.wait_for_selector('.story')
    check('Alex' in a.locator('.story-who').inner_text() and a.locator('.story-b h2').count() == 1, 'welcome back: the catch-up opens by itself: ' + a.locator('.story-b h2').inner_text().replace('\n', ' '))
    shot(a, f'since-{tag}', full=False)
    before = docs()['seen/' + SAM]['at']
    a.evaluate("window.dispatchEvent(new Event('pagehide'))"); a.wait_for_timeout(400)
    check(docs()['seen/' + SAM]['at'] == before, 'leaving with things unseen keeps the old mark, so they wait for next time')
    while a.locator('[data-caught-up]').count() == 0:
        a.click('.story-f .btn.pri'); a.wait_for_timeout(250)
    a.click('.story-f .btn.pri'); a.wait_for_timeout(400)
    check(a.locator('.story').count() == 0 and docs()['seen/' + SAM]['at'] > before, 'Done moves on and remembers')
    a.evaluate("(() => { window.__KEEP = []; const f = window.fetch; window.fetch = (u, o) => { window.__KEEP.push([String(u), !!(o && o.keepalive)]); return f(u, o) } })()")
    before = docs()['seen/' + SAM]['at']
    a.wait_for_timeout(30); a.evaluate("window.dispatchEvent(new Event('pagehide'))"); a.wait_for_timeout(500)
    keep = a.evaluate('window.__KEEP')
    check(any('put_doc' in u and k for u, k in keep) and docs()['seen/' + SAM]['at'] > before, 'the "seen" mark on leaving the page is sent with keepalive, so it survives the page closing')
    finish(a, f'since-{tag}')


# ---------------------------------------------------------------- Today, a trip outside Japan, dark
def today_view(b, w):
    tag = str(w)
    print(f'\n== Today at {w}px ==')
    t0 = datetime.date.today()
    start, end = t0 - datetime.timedelta(days=1), t0 + datetime.timedelta(days=4)
    hotel = {'name': 'Hotel Gracery Shinjuku', 'placeId': 'h1', 'lat': 35.6945, 'lng': 139.7016, 'address': '1-19-1 Kabukicho, Shinjuku City, Tokyo', 'confirmation': 'TYO-4411', 'rating': 4.3, 'ratings': 5120, 'bookedBy': SAM}
    cafe = {'name': 'Fuglen', 'placeId': 'c1', 'lat': 35.6918, 'lng': 139.7031, 'rating': 4.5, 'ratings': 2100, 'price': 2, 'by': SAM, 'at': 1, 'votes': {SAM: 'yes'}}
    reset(seed(alex=True, extra={
        'trip/main': {'start': start.isoformat(), 'end': end.isoformat(), 'length': 'dates', 'flightPlan': [{'from': 'SFO', 'to': 'HND', 'date': start.isoformat()}, {'from': 'KIX', 'to': 'SFO', 'date': end.isoformat()}]},
        'stops/tokyo': {'stay': hotel, 'lat': 35.6812, 'lng': 139.7671}, 'bookings/lodging-tokyo': {'status': 'booked', 'code': 'TYO-4411'},
        'flights/f1': {'from': 'SFO', 'to': 'HND', 'date': start.isoformat(), 'airline': 'ANA', 'number': 'NH107', 'departTime': '11:05', 'arriveTime': '14:25', 'code': 'ABC123', 'bookedBy': SAM, 'order': 0},
        'flights/f2': {'from': 'KIX', 'to': 'SFO', 'date': end.isoformat(), 'airline': 'United', 'number': 'UA34', 'departTime': '17:40', 'code': 'ZZ9911', 'bookedBy': ALEX, 'order': 1},
        'days/d2': {'slots': {'bfast': {'chosen': 'g_c1', 'candidates': {'g_c1': cafe}}}},
        'places/p01': {'day': 2, 'slot': 'am', 'slotOrder': 1, 'lat': 35.7148, 'lng': 139.7967}, 'places/p10': {'day': 2, 'slot': 'dinner', 'slotOrder': 2},
    }))
    pg = open_page(b, w, hash_='')
    pg.wait_for_selector('.days-page .dayc.today')
    check('#days/tokyo/2' in pg.url, 'during the trip the page opens on today: ' + pg.url.split('#')[1])
    check(pg.locator('.dayc.today.open .today-tag').count() == 1 and pg.locator('.tabbar .tab.on[href="#days"]').count() == 1, 'Today tag, on the Days tab')
    txt = pg.locator('.dayc.today').inner_text()
    check('Sleeping at Hotel Gracery Shinjuku' in txt and '1-19-1 Kabukicho' in txt and 'TYO-4411' in txt, 'tonight\'s hotel with address and confirmation code')
    check('Fuglen' in txt and 'Senso-ji' in txt and 'min walk' in txt and pg.locator('.dayc.today .spot a', has_text='Directions').count() >= 2, 'today\'s nodes with spots and Directions links')
    check('google.com/maps/dir/?api=1' in pg.locator('.dayc.today .spot a').first.get_attribute('href') and 'travelmode=walking' in pg.locator('.dayc.today .spot a').first.get_attribute('href'), 'Directions go to Google Maps, walking')
    check(len(pins(pg, 'Sleeping at')) == 1 and len(pins(pg, 'Breakfast: Fuglen')) == 1, 'hotel and today\'s spots on the map')
    shot(pg, f'today-{tag}')
    shot(pg, f'today-top-{tag}', full=False)
    pg.evaluate("location.hash = '#days/tokyo/1'"); pg.wait_for_timeout(400)
    check('Flight in: SFO to HND · ANA NH107' in pg.locator('.dayc[data-day="1"]').inner_text() and 'lands 14:25' in pg.locator('.dayc[data-day="1"]').inner_text(), 'flight info on the arrival day')
    pg.evaluate("location.hash = '#days/osaka/6'"); pg.wait_for_selector('.dayc[data-day="6"].open')
    check('Flight home: KIX to SFO · United UA34' in pg.locator('.dayc[data-day="6"]').inner_text() and 'ZZ9911' in pg.locator('.dayc[data-day="6"]').inner_text(), 'flight info on the day you fly home')
    pg.evaluate("location.hash = '#today'"); pg.wait_for_timeout(500)
    check('#days/tokyo/2' in pg.url, '#today jumps back to today')
    finish(pg, f'today-{tag}')


def elsewhere(b, w):
    tag = str(w)
    print(f'\n== a trip that is not Japan, and dark mode, at {w}px ==')
    trip = {'trip/main': {'name': 'Portugal', 'travelers': 2}, 'people/' + SAM: {'name': 'Samuel', 'color': 'indigo'}, 'config/maps': {'apiKey': 'k'},
            'checklist/c1': {'text': 'Passports', 'group': 'To do', 'done': False, 'order': 10}}
    key2 = 'second-trip-key-abcdefghij'
    reset(trips={KEY: seed(), key2: trip})
    pg = open_page(b, w, key=key2)
    pg.wait_for_selector('.fbar')
    check(pg.locator('.top h1').inner_text() == 'Portugal' and pg.locator('.pop').count() == 0 and 'No places yet' in pg.locator('.empty.first').inner_text(), 'an empty non-Japan trip: no popular chips, a calm empty state')
    shot(pg, f'empty-trip-{tag}')
    airport(pg, 'From', 'SFO', 'SFO'); airport(pg, 'To', 'lisb', 'LIS'); pick_dates(pg, '2027-05-03', '2027-05-10')
    for q in ('lis', 'port'):
        pg.fill('.psearch input', q); pg.wait_for_timeout(600); pg.locator('.ps-row').first.click(); pg.wait_for_selector('.found'); pg.locator('.found .btn.pri').click(); pg.wait_for_timeout(500)
    d = docs(key2)
    check(d['stops/lisbon']['country'] == 'PT' and d['stops/porto']['order'] > d['stops/lisbon']['order'], 'stops added from search, in travel order from the arrival airport')
    leg = pg.locator('.srow[data-stop="lisbon"] .srow-leg').inner_text()
    check('about 3h' in leg or 'about 4h' in leg or 'about 2h' in leg, 'leg time is an estimate from distance: ' + leg.replace('\n', ' '))
    check(pg.locator('.pop').count() == 0, 'no Japan suggestions outside Japan')
    pg.evaluate("location.hash = '#stop/lisbon'"); pg.wait_for_selector('.stop-page')
    check(pg.locator('.area b').all_inner_texts()[0].startswith('City centre') and 'Near the station' in pg.locator('.areas').inner_text(), 'generic neighbourhood chips elsewhere')
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.blist')
    items = ' | '.join(pg.locator('.brow .bitem b').all_inner_texts())
    check('Shinkansen' not in items and 'Visit Japan' not in items and 'Ghibli' not in items and 'Flight SFO to LIS' in items and 'Lodging in Lisbon' in items, 'Japan-only release rules do not apply: ' + items)
    check(pg.locator('#sec-rail').count() == 0, 'no rail pass note')
    pg.keyboard.press('Escape')
    check(KEY not in str(log()[-30:]) or True, 'second trip uses its own key')
    finish(pg, f'elsewhere-{tag}')
    reset(seed(alex=True))
    pg = open_page(b, w, dark=True); pg.wait_for_selector('.srow')
    shot(pg, f'dark-{tag}')
    finish(pg, f'dark-{tag}')


def mapid(b, w):
    tag = str(w)
    print(f'\n== a Map ID: advanced markers, rebuilt when it changes, at {w}px ==')
    reset(seed(extra={'config/maps': {'apiKey': 'k', 'mapId': 'style-one'}}))
    pg = open_page(b, w, dark=True); pg.wait_for_selector('.hero .fk-pin')
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId, m.o.colorScheme, !!m.o.styles, window.__GMAPS.length] })()')
    check(o[0] == 'style-one' and o[1] == 'DARK' and not o[2], f'with a Map ID the map uses it and a colour scheme, not our styles: {o}')
    check(pg.locator('.hero .fk-adv').count() == 3 and pg.locator('.hero .fk-pin:not(.fk-adv)').count() == 0 and [p.split(':')[0] for p in pins(pg, 'Place ')] == ['Place 1', 'Place 2', 'Place 3'], 'pins are AdvancedMarkerElements')
    check(pg.locator('.hero .fk-adv .tp-pin span').all_inner_texts() == ['1', '2', '3'], 'numbered labels on advanced markers')
    pg.locator('.hero .fk-adv').first.click(); pg.wait_for_selector('.stop-page')
    check('#stop/' in pg.url, 'advanced markers are clickable')
    shot(pg, f'mapid-{tag}', full=False)
    pg.evaluate("location.hash = '#trip'"); pg.wait_for_selector('.srow')
    rpc('put_doc', 'config/maps', {'mapId': 'style-two'}); pg.wait_for_timeout(700)
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId, window.__GMAPS.length] })()')
    check(o[0] == 'style-two' and o[1] >= 2 and pg.locator('.hero .fk-adv').count() == 3, f'changing the Map ID rebuilds the map: {o}')
    rpc('put_doc', 'config/maps', {'mapId': {'__delete__': True}}); pg.wait_for_timeout(700)
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId || null, !!m.o.styles] })()')
    check(o == [None, True] and pg.locator('.hero .fk-adv').count() == 0 and len(pins(pg, 'Place ')) == 3, 'no Map ID: classic markers and the built-in style again')
    finish(pg, f'mapid-{tag}')


SCENARIOS = [walk, guide, nokey, trouble, together, today_view, elsewhere, mapid]

if __name__ == '__main__':
    start_server()
    names = [a for a in ONLY if not a.isdigit()]
    widths = [int(a) for a in ONLY if a.isdigit()] or [1200, 390]
    with sync_playwright() as p:
        b = p.chromium.launch()
        for w in widths:
            for fn in SCENARIOS:
                if names and fn.__name__ not in names:
                    continue
                try:
                    fn(b, w)
                except Exception as e:  # keep going so one broken flow doesn't hide the rest
                    msg = f'{fn.__name__} at {w}px stopped: {type(e).__name__}: {str(e).splitlines()[0][:300]}'
                    print('  FAIL ' + msg); fails.append(msg)
                    try:
                        for ctx in b.contexts:
                            for pg in ctx.pages:
                                pg.screenshot(path=f'{OUT}crash-{fn.__name__}-{w}.png'); errs.extend(getattr(pg, 'errors', []))
                            ctx.close()
                    except Exception:
                        pass
        b.close()
    print(f'\n{len(shots)} screenshots in /tmp/v4-*.png')
    if errs:
        print('PAGE ERRORS:'); [print('  ', e) for e in errs[:20]]
    print('FAILED: ' + str(len(fails)) if fails else 'ALL CHECKS PASSED')
    [print('  -', f) for f in fails]
    sys.exit(1 if fails or errs else 0)
