"""End-to-end walk of the v4 planner (Playwright), against the local fake backend and a fake google.maps.
Serves dist/, walks every flow in the brief at 1200px and 390px, and saves screenshots to /tmp/v4-*.png.
Exits non-zero on any failed check or page error. Run `npm run build` first."""
import datetime, re, sys, time, urllib.parse
sys.path.insert(0, __import__('os').path.dirname(__file__))
from harness import *
from playwright.sync_api import sync_playwright

OUT = '/tmp/v4-'
_open = open_page


def open_page(b, w=1200, **kw):
    """v6: the Trip tab is Home, so the walks start there unless they say otherwise."""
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
# v6 cut the Map tab (flight bar, add-a-stop search, route strip, stop page and its hotel search): routes, airports and
# stays are proposals on the Trip tab now, covered by tests/e2e_v6.py. This walk starts from a planned trip and covers
# what v4 built that v6 keeps: the days, the spot finder, the ideas bucket, the Wallet and Settings.
KYOTO_STAY = {'name': 'Garden Inn Kyoto', 'placeId': 'fk_gardeninn', 'lat': 35.0037, 'lng': 135.7788, 'address': '1-2 Higashiyama, Kyoto', 'rating': 4.4, 'ratings': 1800,
              'confirmation': 'KYO-7788', 'price': 640, 'bookedBy': SAM, 'checkin': '2027-04-11', 'checkout': '2027-04-14'}


def planned_seed():
    return seed(alex=True, extra={
        'trip/main': {'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates', 'flightPlan': [{'from': 'SFO', 'to': 'HND', 'date': '2027-04-06'}, {'from': 'KIX', 'to': 'SFO', 'date': '2027-04-16'}]},
        'people/' + SAM: {'homeAirport': 'SFO'},
        'stops/tokyo': {'nights': 4, 'lat': 35.6812, 'lng': 139.7671, 'country': 'JP'}, 'stops/hakone': {'order': 20, 'lat': 35.2324, 'lng': 139.1069, 'country': 'JP'},
        'stops/kyoto': {'city': 'Kyoto', 'nights': 3, 'order': 25, 'sideTrips': [], 'lat': 35.0116, 'lng': 135.7681, 'country': 'JP', 'area': 'Gion or Kawaramachi', 'stay': KYOTO_STAY},
        'stops/osaka': {'nights': 2, 'order': 30, 'lat': 34.6937, 'lng': 135.5023, 'country': 'JP'},
        'bookings/lodging-kyoto': {'status': 'booked', 'code': 'KYO-7788', 'cost': 640, 'owner': SAM},
        'flights/f1': {'from': 'SFO', 'to': 'HND', 'date': '2027-04-06', 'airline': 'ANA', 'number': 'NH107', 'departTime': '11:05', 'arriveTime': '14:25', 'price': 980, 'priceIsTotal': False, 'code': 'ABC123', 'bookedBy': SAM, 'order': 0},
    })


def walk(b, w):
    tag = str(w)
    print(f'\n== main walk at {w}px ==')
    reset(planned_seed())
    pg = open_page(b, w, hash_='#days/kyoto')
    name, st = KYOTO_STAY['name'], KYOTO_STAY
    cin, cout = datetime.date(2027, 4, 11), datetime.date(2027, 4, 14)
    pg.wait_for_selector('.days-page .dayc')
    check(pg.locator('.hero[data-map="live"] .fk-map').count() == 1, 'the live map sits on top of the days')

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
    pg.locator('.fold6 summary', has_text='Budget').click(); pg.wait_for_timeout(200)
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


# ---------------------------------------------------------------- no Maps key
def trip_pin(pg, title_start):
    loc = pg.locator(f'.t6-map .fk-pin[data-title^="{title_start}"]').first
    loc.wait_for(state='attached', timeout=5000)
    loc.evaluate('el => el.click()')
    pg.wait_for_timeout(350)


def nokey(b, w):
    tag = str(w)
    print(f'\n== no Maps key at {w}px ==')
    reset(seed(maps=False))
    pg = open_page(b, w, google=False, hash_='#d/where')
    pg.wait_for_selector('.trip6 .map-nudge')
    check('Add a Google Maps key to see the live map and search.' in pg.locator('.map-nudge').inner_text(), 'one gentle banner in the map area')
    check(pg.locator('.trip6 .hero.off svg.mroute').count() == 1, 'the Trip tab falls back to a small drawing of the places')
    shot(pg, f'nokey-trip-{tag}', full=False)
    pg.locator('[data-panel="where"] .find-b').click(); pg.wait_for_timeout(200)
    pg.keyboard.type('Takayama', delay=10); pg.wait_for_timeout(400)
    tap(pg, pg.locator('.af-row', has_text='Add “Takayama”'))
    check(docs().get('picks/' + SAM, {}).get('cities', {}).get('takayama', {}).get('name') == 'Takayama', 'typed names still work without search')
    pg.locator('[data-panel="where"] .find-b').click(); pg.wait_for_timeout(200)
    pg.keyboard.type('金沢', delay=10); pg.wait_for_timeout(400)
    tap(pg, pg.locator('.af-row', has_text='Add “金沢”'))
    jid = next((k for k, v in docs().get('picks/' + SAM, {}).get('cities', {}).items() if v.get('name') == '金沢'), '')
    check(bool(re.fullmatch(r'[A-Za-z0-9_-]+', jid)), 'a place whose name has no Latin letters still gets a path-safe key: ' + jid)
    # an oversized doc is refused with its own message
    pg.evaluate("location.hash = '#days/tokyo'"); pg.wait_for_selector('.days-page textarea[aria-label^="Notes for day"]')
    pg.evaluate("document.querySelector('textarea[aria-label^=\"Notes for day\"]').focus()")
    pg.evaluate("(() => { const t = document.querySelector('textarea[aria-label^=\"Notes for day\"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'x'.repeat(195000)); t.dispatchEvent(new Event('input', { bubbles: true })) })()")
    pg.keyboard.press('Tab'); pg.wait_for_timeout(600)
    check('too big to save' in toast(pg), 'an oversized doc is refused with its own message: ' + toast(pg)[-60:])
    pg.evaluate("location.hash = '#days/osaka'"); pg.wait_for_selector('.days-page .dayc')
    tap(pg, '.dayc.open .node[data-slot="dinner"] .node-l'); pg.wait_for_selector('.finder')
    check('still add a spot by name' in pg.locator('.finder').inner_text(), 'spot finder still offers add-by-name')
    pg.fill('.finder .addrow input', 'Kushikatsu Daruma'); pg.click('.finder .addrow .btn'); pg.wait_for_timeout(400)
    day = pg.locator('.dayc.open').get_attribute('data-day')
    check(any(c['name'] == 'Kushikatsu Daruma' for c in docs()[f'days/d{day}']['slots']['dinner']['candidates'].values()), 'a typed candidate is saved')
    shot(pg, f'nokey-finder-{tag}', full=False)
    pg.keyboard.press('Escape')
    # add the key in Settings: the map turns on (the fake google is injected now)
    pg.evaluate(GOOGLE_JS)
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet .set')
    check('Add a Google Maps key' in pg.locator('.sheet').inner_text(), 'Settings carries the same gentle note')
    pg.fill('.sheet input[aria-label="Google Maps API key"]', 'AIza-test'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    check(docs().get('config/maps', {}).get('apiKey') == 'AIza-test', 'key saved in config/maps')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    tap(pg, '.tabbar a[href="#home"]'); pg.wait_for_timeout(500)
    check(pg.locator('.trip6 .hero[data-map="live"]').count() == 1, 'the live map turns on for the trip')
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
    pg.fill('.gate-f input', 'Alex'); pg.click('.gate-f .btn.pri')
    pg.wait_for_selector('[data-welcome="stand"]'); pg.click('.gate-f .btn.pri'); pg.wait_for_selector('.trip6')
    ppl = {k: v for k, v in docs().items() if k.startswith('people/')}
    check(len(ppl) == 2 and any(v['name'] == 'Alex' for v in ppl.values()), 'the invite page makes a person: ' + ', '.join(v['name'] for v in ppl.values()))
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
    pg.locator('.gate-card .btn.pri').click(); pg.wait_for_selector('.trip6', timeout=10000)
    check(True, 'Try again recovers')
    pg.wait_for_timeout(2500)   # lets the migration land and the copy on this device be saved
    if pg.locator('[data-panel="where"]').count() == 0:
        tap(pg, '.chip6[data-step="where"]')
    offline(True)
    trip_pin(pg, 'Kyoto, tap'); pg.wait_for_timeout(1500)
    check('Can’t reach the shared plan' in toast(pg), 'a write with no connection says so: ' + toast(pg))
    check(not any(t.startswith('Kyoto: you') for t in pins(pg)), 'and the change rolls back on screen')
    check(pg.locator('.sync.offline').count() == 1, 'offline badge with retry')
    pg.reload(); pg.wait_for_selector('.trip6', timeout=15000)
    check('offline' in pg.locator('.banner').inner_text().lower(), 'reopening offline shows the copy saved on this device')
    shot(pg, f'offline-{tag}', full=False)
    offline(False)
    pg.locator('.banner .link').click(); pg.wait_for_timeout(1500)
    check(pg.locator('.banner').count() == 0, 'back online after retry')
    if pg.locator('[data-panel="where"]').count() == 0:
        tap(pg, '.chip6[data-step="where"]')
    trip_pin(pg, 'Kyoto, tap'); pg.wait_for_timeout(600)
    check('kyoto' in docs().get('picks/' + SAM, {}).get('cities', {}), 'and writes save again')
    finish(pg, f'offline-{tag}')


# ---------------------------------------------------------------- two people, live
def together(b, w):
    tag = str(w)
    print(f'\n== two people live at {w}px ==')
    reset(seed(alex=True))
    a = open_page(b, w, me=SAM, hash_='#d/where')
    c = open_page(b, 1200 if w < 700 else 390, me=ALEX, hash_='#d/where')
    a.wait_for_selector('[data-panel="where"]'); c.wait_for_selector('[data-panel="where"]')
    a.wait_for_timeout(1500)
    check('Alex here now' in a.locator('.here6').get_attribute('aria-label'), 'presence: Samuel sees that Alex is here: ' + a.locator('.here6').get_attribute('aria-label'))
    # Alex picks a place; Samuel sees it land without reloading
    trip_pin(c, 'Kyoto, tap'); a.wait_for_timeout(1200)
    check(any(t.startswith('Kyoto: Alex wants it') for t in pins(a)), 'a change by one person appears for the other through the broadcast')
    a.wait_for_selector('[data-since]', timeout=5000)
    check('Alex picked Kyoto' in a.locator('[data-since]').inner_text(), 'Since you left says it in words: ' + ' '.join(a.locator('[data-since] li').all_inner_texts()))
    check('Alex picked Kyoto' not in toast(a), 'and no toast repeats what the strip already shows')
    shot(a, f'together-{tag}', full=False)
    # both edit different docs at once: one picks doc each, so nobody overwrites anybody
    trip_pin(a, 'Kyoto: Alex'); tap(a, a.locator('.tray .btn', has_text='I want this too'))
    trip_pin(c, 'Nara, tap'); a.wait_for_timeout(800)
    d = docs()
    check('kyoto' in d['picks/' + SAM]['cities'] and {'kyoto', 'nara'} <= set(d['picks/' + ALEX]['cities']), 'edits by two people at the same moment both survive')
    # a split vote shows in Spots as "you two see it differently"
    pid = 'p34' if 'places/p34' in SEED else [k for k, v in SEED.items() if v.get('city') == 'Osaka'][0].split('/')[1]
    rpc('put_doc', 'places/' + pid, {'votes': {SAM: 'yes', ALEX: 'pass'}, **stamp(kind='vote')}); a.wait_for_timeout(600)
    a.evaluate("location.hash = '#d/spots/osaka'"); a.wait_for_selector('[data-panel="spots"]'); a.wait_for_timeout(400)
    if not a.locator('.spill.on').inner_text().startswith('Osaka'):
        tap(a, a.locator('.spill', has_text='Osaka'))
    check(a.locator('.talk6').count() >= 1 and 'differently' in a.locator('.talk6').first.inner_text(), 'a split vote is offered to talk about, with Keep and Drop')
    shot(a, f'talk-{tag}', full=False)
    finish(a, f'together-a-{tag}'); finish(c, f'together-c-{tag}')
    # "since you last looked": Alex worked while Samuel was away
    reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000) - 3600_000}}))
    rpc('put_doc', 'stops/tokyo', {'nights': 4, **stamp(kind='nights', ago_ms=600_000)})
    rpc('put_doc', 'places/p01', {'votes': {ALEX: 'yes'}, **stamp(kind='vote', ago_ms=500_000)})
    a = open_page(b, w, me=SAM); a.wait_for_selector('[data-since]')
    check('Alex' in a.locator('[data-since]').inner_text(), 'welcome back: Since you left lists what Alex did: ' + ' '.join(a.locator('[data-since] li').all_inner_texts())[:100])
    before = docs()['seen/' + SAM]['at']
    a.evaluate("window.dispatchEvent(new Event('pagehide'))"); a.wait_for_timeout(400)
    check(docs()['seen/' + SAM]['at'] == before, 'leaving with things unseen keeps the old mark, so they wait for next time')
    tap(a, a.locator('[data-since] .link', has_text='See all')); a.wait_for_selector('.story')
    while a.locator('[data-caught-up]').count() == 0:
        a.click('.story-f .btn.pri'); a.wait_for_timeout(250)
    a.click('.story-f .btn.pri'); a.wait_for_timeout(400)
    check(a.locator('.story').count() == 0 and docs()['seen/' + SAM]['at'] > before, 'the story viewer: Done moves on and remembers')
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
    pg.wait_for_selector('[data-panel="today"]')
    check(pg.locator('.chip6').first.get_attribute('data-step') == 'today' and pg.locator('.chip6[data-step="today"].on').count() == 1, 'during the trip the rail gains Today, first, and Home opens on it')
    t = pg.locator('[data-panel="today"]').inner_text()
    check('Day 2 · Tokyo' in t and 'Hotel Gracery Shinjuku' in t and 'TYO-4411' in t and 'Fuglen' in t, 'today’s stop, the hotel with its code, and the next thing: ' + ' '.join(t.split())[:120])
    check('google.com/maps/dir/?api=1' in pg.locator('[data-panel="today"] a', has_text='Directions').get_attribute('href'), 'Directions to the hotel')
    shot(pg, f'today-{tag}', full=False)
    tap(pg, pg.locator('[data-panel="today"] .btn', has_text='Open the day'))
    pg.wait_for_selector('.days-page .dayc.today')
    check('#days/tokyo/2' in pg.url, 'Open the day goes to today on the Days tab: ' + pg.url.split('#')[1])
    txt = pg.locator('.dayc.today').inner_text()
    check('Sleeping at Hotel Gracery Shinjuku' in txt and '1-19-1 Kabukicho' in txt and 'TYO-4411' in txt, 'tonight\'s hotel with address and confirmation code')
    check('Fuglen' in txt and 'Senso-ji' in txt and 'min walk' in txt and pg.locator('.dayc.today .spot a', has_text='Directions').count() >= 2, 'today\'s nodes with spots and Directions links')
    check(len(pins(pg, 'Sleeping at')) == 1 and len(pins(pg, 'Breakfast: Fuglen')) == 1, 'hotel and today\'s spots on the map')
    pg.evaluate("location.hash = '#days/tokyo/1'"); pg.wait_for_timeout(400)
    check('Flight in: SFO to HND · ANA NH107' in pg.locator('.dayc[data-day="1"]').inner_text() and 'lands 14:25' in pg.locator('.dayc[data-day="1"]').inner_text(), 'flight info on the arrival day')
    pg.evaluate("location.hash = '#days/osaka/6'"); pg.wait_for_selector('.dayc[data-day="6"].open')
    check('Flight home: KIX to SFO · United UA34' in pg.locator('.dayc[data-day="6"]').inner_text() and 'ZZ9911' in pg.locator('.dayc[data-day="6"]').inner_text(), 'flight info on the day you fly home')
    pg.evaluate("location.hash = '#today'"); pg.wait_for_timeout(500)
    check(pg.locator('[data-panel="today"]').count() == 1, '#today jumps back to today')
    finish(pg, f'today-{tag}')


def elsewhere(b, w):
    tag = str(w)
    print(f'\n== a trip that is not Japan, and dark mode, at {w}px ==')
    trip = {'trip/main': {'name': 'Portugal', 'travelers': 2, 'v6': 1, 'dest': {'name': 'Portugal', 'country': 'PT', 'lat': 39.6, 'lng': -8}}, 'people/' + SAM: {'name': 'Samuel', 'color': 'indigo', 'homeAirport': 'SFO'}, 'config/maps': {'apiKey': 'k'},
            'checklist/c1': {'text': 'Passports', 'group': 'To do', 'done': False, 'order': 10}}
    key2 = 'second-trip-key-abcdefghij'
    reset(trips={KEY: seed(), key2: trip})
    pg = open_page(b, w, key=key2, hash_='#d/where')
    pg.wait_for_selector('[data-panel="where"]')
    check(pg.locator('.top h1').inner_text() == 'Portugal' and not any('Tokyo' in t for t in pins(pg)), 'a non-Japan trip: no Japan candidates on the map')
    shot(pg, f'empty-trip-{tag}', full=False)
    for q, name in (('lis', 'Lisbon'), ('port', 'Porto')):
        pg.locator('[data-panel="where"] .find-b').click(); pg.wait_for_timeout(150)
        pg.keyboard.type(q, delay=10); pg.wait_for_timeout(600)
        tap(pg, pg.locator('.af-row', has_text=name))
    d = docs(key2)
    check({'lisbon', 'porto'} <= set(d.get('picks/' + SAM, {}).get('cities', {})), 'places picked from search')
    tap(pg, '.t6-cta .btn'); pg.wait_for_timeout(1200)
    d = docs(key2)
    check(d.get('stops/lisbon', {}).get('country') == 'PT' and 'stops/porto' in d, 'alone, my route is the plan: stops with their country')
    pg.wait_for_timeout(400)
    legp = [t for t in pins(pg) if ' to ' in t]
    check(any('about' in t for t in legp), 'leg time is an estimate from distance: ' + str(legp[:1]))
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.next6')
    items = ' | '.join(pg.locator('.brow .bitem b').all_inner_texts())
    check('Shinkansen' not in items and 'Visit Japan' not in items and 'Ghibli' not in items and 'Lodging in Lisbon' in items, 'Japan-only release rules do not apply: ' + items)
    check(pg.locator('#sec-rail').count() == 0, 'no rail pass note')
    finish(pg, f'elsewhere-{tag}')
    reset(seed(alex=True))
    pg = open_page(b, w, dark=True); pg.wait_for_selector('.trip6'); pg.wait_for_timeout(800)
    shot(pg, f'dark-{tag}', full=False)
    finish(pg, f'dark-{tag}')


def mapid(b, w):
    tag = str(w)
    print(f'\n== a Map ID: advanced markers, rebuilt when it changes, at {w}px ==')
    reset(seed(extra={'config/maps': {'apiKey': 'k', 'mapId': 'style-one'}}))
    pg = open_page(b, w, dark=True, hash_='#d/route'); pg.wait_for_selector('.t6-map .fk-pin')
    pg.wait_for_timeout(600)
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId, m.o.colorScheme, !!m.o.styles, window.__GMAPS.length] })()')
    check(o[0] == 'style-one' and o[1] == 'DARK' and not o[2], f'with a Map ID the map uses it and a colour scheme, not our styles: {o}')
    stopsn = len(pins(pg, 'night'))
    check(stopsn == 3 and pg.locator('.t6-map .fk-pin:not(.fk-adv)').count() == 0, 'pins are AdvancedMarkerElements: %d stops' % stopsn)
    check(pg.locator('.t6-map .fk-adv .tp-pin img').count() >= 3, 'each advanced marker carries its picture, words included')
    tap(pg, '.chip6[data-step="where"]'); pg.wait_for_timeout(500)
    trip_pin(pg, 'Tokyo: you')
    check('Tokyo' in pg.locator('.tray-t').inner_text(), 'advanced markers are clickable')
    shot(pg, f'mapid-{tag}', full=False)
    rpc('put_doc', 'config/maps', {'mapId': 'style-two'}); pg.wait_for_timeout(700)
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId, window.__GMAPS.length] })()')
    check(o[0] == 'style-two' and o[1] >= 2 and pg.locator('.t6-map .fk-adv').count() >= 3, f'changing the Map ID rebuilds the map: {o}')
    rpc('put_doc', 'config/maps', {'mapId': {'__delete__': True}}); pg.wait_for_timeout(700)
    o = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.o.mapId || null, !!m.o.styles] })()')
    check(o == [None, True] and pg.locator('.t6-map .fk-adv').count() == 0 and len(pins(pg, 'Tokyo')) >= 1, 'no Map ID: classic markers and the built-in style again')
    finish(pg, f'mapid-{tag}')


SCENARIOS = [walk, nokey, trouble, together, today_view, elsewhere, mapid]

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
