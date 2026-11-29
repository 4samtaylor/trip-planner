"""End-to-end walk of what v6 adds (Playwright), against the local fake backend and fake google.maps.
Two people deciding a route with proposals, I'm in, Change it and the lock; the Home map with picks and the nights
tray; When, Flights, Stays and Spots on the same card; Since you left; the two-screen start and the one-page invite;
moving the live trip over; Wallet and Days; reduced motion. At 390px and 1200px. Screenshots go to /tmp/v6-*.png.
Run `npm run build` first."""
import datetime, re, sys, time
sys.path.insert(0, __import__('os').path.dirname(__file__))
from harness import *
import e2e as v4
from e2e import check, tap, toast, fails, shots, errs
from playwright.sync_api import sync_playwright

OUT = '/tmp/v6-'
ONLY = sys.argv[1:]


def shot(pg, name, full=False):
    pg.wait_for_timeout(400)
    over = pg.evaluate('document.documentElement.scrollWidth - innerWidth')
    if over > 1:
        check(False, f'{name}: the page is {over}px wider than the screen')
    path = OUT + name + '.png'
    pg.screenshot(path=path, full_page=full)
    shots.append(path)


def finish(pg, name):
    v4.finish(pg, name)


def fresh(alex=True, when=True, extra=None, drop=()):
    """A v6 trip with nothing decided but (optionally) a rough when: early April, 10 nights."""
    d = {
        'trip/main': {'name': 'Japan 2027', 'nameAuto': True, 'createdBy': SAM, 'travelers': 2, 'v6': 1, 'wizard': {'done': True}, 'dest': {'name': 'Japan', 'country': 'JP', 'lat': 36.2, 'lng': 138.2}},
        'people/' + SAM: {'name': 'Samuel', 'color': 'indigo'},
        'config/maps': {'apiKey': 'test-maps-key'},
    }
    if alex:
        d['people/' + ALEX] = {'name': 'Alex', 'color': 'vermilion'}
    if when:
        d['props/pl-when-1'] = {'dec': 'when', 'by': 'planner', 'at': 1, 'basis': 'when:JP', 'note': 'Cherry blossom.', 'payload': {'month': 4, 'year': 2027, 'nights': 10, 'part': 'early'}, 'in': {SAM: 1, ALEX: 1}}
        d['decisions/when'] = {'q': 'When are we going?', 'a': 'Early April · 10 nights', 'order': 901, 'by': SAM, 'at': 1, 'lock': {'prop': 'pl-when-1', 'at': 1, 'by': SAM, 'method': 'all'}}
        d['trip/main'].update({'nights': 10, 'month': 4, 'season': 'spring', 'length': 'long'})
    for k in drop:
        d.pop(k, None)
    d.update(extra or {})
    return d


def open6(b, w, me=SAM, reduced=False, hash_=''):
    pg = open_page(b, w, me=me, reduced=reduced, hash_=hash_)
    PUMP.append(pg)
    pg.wait_for_selector('.trip6', timeout=15000)
    pg.wait_for_timeout(600)
    return pg


def step(pg):
    return pg.locator('.trip6').get_attribute('data-step')


def chip(pg, st):
    return pg.locator(f'.chip6[data-step="{st}"]')


def go_step(pg, st):
    tap(pg, f'.chip6[data-step="{st}"]')
    pg.wait_for_selector(f'[data-panel="{st}"]')
    pg.wait_for_timeout(350)


def pins(pg, like=''):
    return [t for t in pg.locator('.t6-map .fk-pin').evaluate_all('els => els.map(e => e.dataset.title)') if like in t]


def map_pin(pg, title_start):
    loc = pg.locator(f'.t6-map .fk-pin[data-title^="{title_start}"]').first
    loc.wait_for(state='attached', timeout=5000)
    loc.evaluate('el => el.click()')
    pg.wait_for_timeout(350)


def cards(pg):
    return pg.locator('[data-panel] .pcard')


def card_by(pg, who):
    return pg.locator('[data-panel] .pcard', has=pg.locator('.pc-by b', has_text=who))


PUMP = []


def wait_doc(path, pred, timeout=4.0, key=KEY):
    """Poll the fake database. Waits through a live page, so Playwright keeps routing the page's requests meanwhile."""
    end = time.time() + timeout
    while time.time() < end:
        d = docs(key).get(path)
        if d is not None and pred(d):
            return d
        pg = next((p for p in reversed(PUMP) if not p.is_closed()), None)
        if pg:
            pg.wait_for_timeout(120)
        else:
            time.sleep(0.12)
    return docs(key).get(path) or {}


def stops_now():
    d = docs()
    st = sorted([dict(v, id=k[6:]) for k, v in d.items() if k.startswith('stops/')], key=lambda s: s.get('order', 0))
    return [(s['city'], s.get('nights')) for s in st]


# ---------------------------------------------------------------- two people decide a route
def decide(b, w):
    tag = str(w)
    print(f'\n== two people decide a route at {w}px ==')
    reset(fresh())
    sam = open6(b, w)
    check(step(sam) == 'where', 'the rail opens on the first step that needs you: Where (When is already locked)')
    check('Apr · ~10n' in chip(sam, 'when').inner_text() and 'locked' in chip(sam, 'when').get_attribute('class'), 'When chip shows its answer, solid: ' + chip(sam, 'when').inner_text().replace('\n', ' '))
    check(sam.locator('.trip6.tall').count() == 1, 'Where opens with the tall map')
    check('Tap the places you’d love. Alex sees them as you go.' in sam.locator('.tray').inner_text(), 'empty Where says what to do, and that Alex sees it')
    check(len(pins(sam, 'tap to add')) >= 8, 'faint candidate labels on the map: ' + str(len(pins(sam, 'tap to add'))))
    shot(sam, f'where-empty-{tag}')

    # Samuel taps Tokyo, Hakone and Kyoto on the map
    map_pin(sam, 'Tokyo, tap')
    d = wait_doc('picks/' + SAM, lambda x: 'tokyo' in x.get('cities', {}))
    check(d and d['cities']['tokyo']['nights'] == 3, 'tapping a label adds it to your picks with the suggested nights')
    check('Tokyo' in sam.locator('.tray-t').inner_text() and '3 nights' in sam.locator('[data-nights]').inner_text(), 'the tray under the map shows the city with steppers')
    check(any(t.startswith('Tokyo: you want it') for t in pins(sam)), 'the pin pops in, ringed in your colour')
    tap(sam, '.tray .step48 button[aria-label^="One more night"]')
    check(wait_doc('picks/' + SAM, lambda x: x['cities']['tokyo']['nights'] == 4)['cities']['tokyo']['nights'] == 4, '+ in the tray: Tokyo 4 nights, saved as you touch it')
    if sam.viewport_size['width'] < 700:
        bb = sam.locator('.tray .step48 button').first.bounding_box()
        check(bb['height'] >= 47 and bb['width'] >= 47, 'steppers are 48px targets: %dx%d' % (bb['width'], bb['height']))
    map_pin(sam, 'Hakone, tap'); map_pin(sam, 'Kyoto, tap')
    wait_doc('picks/' + SAM, lambda x: len(x.get('cities', {})) == 3)
    check('8 of 10' in sam.locator('.nmeter').inner_text(), 'your nights bar fills: ' + sam.locator('.nmeter').inner_text().replace('\n', ' '))
    check(sam.locator('.byp-r[data-person="Samuel"] .cchip').count() == 3, 'By person: your row has three chips')
    shot(sam, f'where-picks-{tag}')

    # Alex sees them land live, and wants Tokyo too
    alex = open6(b, w, me=ALEX)
    check(step(alex) == 'where', 'Alex opens on Where too')
    check(any(t.startswith('Kyoto: Samuel wants it') for t in pins(alex)), 'Samuel’s pins are on Alex’s map')
    map_pin(alex, 'Tokyo: Samuel')
    check('Samuel wants Tokyo · 4 nights' in alex.locator('.tray').inner_text(), 'tapping someone else’s pin: "Samuel wants Tokyo · 4 nights"')
    tap(alex, alex.locator('.tray .btn', has_text='I want this too'))
    alex.wait_for_selector('.cel.match', timeout=3000)
    check('It’s a match!' in alex.locator('.cel.match').inner_text() and 'Tokyo' in alex.locator('.cel.match').inner_text(), 'a city everyone picked: the heart burst')
    check(wait_doc('picks/' + ALEX, lambda x: 'tokyo' in x.get('cities', {}))['cities']['tokyo']['nights'] == 4, 'I want this too copies Samuel’s nights into Alex’s picks')
    map_pin(alex, 'Osaka, tap')
    wait_doc('picks/' + ALEX, lambda x: 'osaka' in x.get('cities', {}))
    alex.wait_for_timeout(500)
    check(alex.locator('.byp-r.both .cchip').count() == 1 and 'Tokyo' in alex.locator('.byp-r.both').inner_text(), 'By person: Both row first, with Tokyo')
    sam.wait_for_timeout(800)
    check(any(t.startswith('Tokyo: you and Alex want it') for t in pins(sam)), 'on Samuel’s map, Tokyo’s ring now has two colours')
    shot(alex, f'where-both-{tag}')

    # Samuel suggests his route
    tap(sam, '.t6-cta .btn')
    sam.wait_for_selector('[data-panel="route"] .pcard')
    sam.wait_for_timeout(600)
    check(step(sam) == 'route', 'Suggest my route switches to Route')
    mine = card_by(sam, 'You suggest')
    check(mine.count() == 1, 'your route is a card: "You suggest"')
    rb = ' '.join(mine.locator('.rbody').inner_text().split())
    check(rb == 'Tokyo 4 → Hakone 1 → Kyoto 3', 'in order from where you land: ' + rb)
    check('1 of 2 in · waiting on Alex' in mine.locator('[data-status]').inner_text(), '"1 of 2 in · waiting on Alex"')
    check(sam.locator('.t6-map svg.fk-lines polyline.fk-air').count() >= 1, 'the proposed route is drawn dashed on the map')
    sam.wait_for_timeout(900)
    planner = [k for k in docs() if k.startswith('props/pl-route-')]
    check('props/pl-route-union' in planner and 'props/pl-route-overlap' in planner, 'two people have picked: the planner offers "Just what you both picked" and "Everything": ' + str(planner))
    check(docs()['props/pl-route-overlap']['payload']['legs'][0]['name'] == 'Tokyo', 'just what you both picked is Tokyo')
    check('1 of 3' in sam.locator('[data-car]').inner_text() or 'Route 1 of 3' in sam.locator('[data-car]').inner_text(), 'the carousel: ' + sam.locator('[data-car]').inner_text())
    shot(sam, f'route-mine-{tag}')
    # swiping the carousel changes the route on the map
    before = sorted(pins(sam, 'night'))
    tap(sam, '.car-h button[aria-label="Next route"]')
    sam.wait_for_timeout(700)
    after = sorted(pins(sam, 'night'))
    check(before != after, 'the next card draws its own route: ' + str(after))
    check(len(sam.locator('.t6-map svg.fk-lines polyline').all()) <= 2, 'no overlapping lines')
    tap(sam, '.car-h button[aria-label="Previous route"]')

    # Alex: a red dot, Since you left, and a change of his own
    alex.wait_for_timeout(1500)
    check(chip(alex, 'route').locator('.c6-dot').count() == 1, 'Alex sees a red dot on Route: a card he hasn’t answered')
    if alex.locator('[data-since]').count():
        check('suggested a route' in alex.locator('[data-since]').inner_text(), 'Since you left: "Samuel suggested a route"')
    go_step(alex, 'route')
    sc = card_by(alex, 'Samuel suggests')
    check(sc.count() == 1 and '1 of 2 in · waiting on you' in sc.locator('[data-status]').inner_text(), 'Alex sees Samuel’s card: "1 of 2 in · waiting on you"')
    tap(alex, sc.locator('.pc-change'))
    alex.wait_for_selector('[data-edit-sheet]')
    check(alex.locator('.es-map').count() == 1 and alex.locator('.es-list li').count() == 3, 'Change it opens the edit sheet: a small map on top, then the list')
    alex.locator('.es-list li[data-leg="Kyoto"] button[aria-label^="One more night"]').click()
    alex.locator('.es-list li[data-leg="Tokyo"] button[aria-label^="One night fewer"]').click()
    alex.locator('.es-list li[data-leg="Hakone"] button[aria-label^="Remove"]').click()
    tap(alex, alex.locator('.es-add .cchip', has_text='Osaka'))
    alex.locator('.es-list li[data-leg="Osaka"] button[aria-label^="One more night"]').click()
    alex.locator('.es-list li[data-leg="Osaka"] button[aria-label^="One more night"]').click()
    check('10 of 10' in alex.locator('.es-body .nmeter').inner_text(), 'the nights meter in the sheet: ' + alex.locator('.es-body .nmeter').inner_text().replace('\n', ' '))
    alex.locator('.es-note input').fill('Kyoto gets 4 for the temples')
    shot(alex, f'route-edit-{tag}')
    tap(alex, '.es-foot .btn')
    alex.wait_for_timeout(800)
    ac = card_by(alex, 'You suggest')
    check(ac.count() == 1, 'Alex’s version is a new card')
    check('vs Samuel’s' in ac.locator('.pc-h').inner_text(), 'it says what it changes against: "vs Samuel’s"')
    diff = ac.locator('.rdiff').inner_text() if ac.locator('.rdiff').count() else ''
    check('+1 Kyoto' in diff and '−1 Tokyo' in diff and '−Hakone' in diff, 'with the diff: ' + diff)
    check('“Kyoto gets 4 for the temples”' in ac.inner_text(), 'and the one-line note')
    alexp = [dict(v, id=k[6:]) for k, v in docs().items() if k.startswith('props/') and v.get('by') == ALEX and v.get('dec') == 'route']
    check(len(alexp) == 1 and alexp[0]['in'].get(ALEX) and alexp[0].get('parent'), 'the card is Alex’s, he is in on it, and it names its parent')
    shot(alex, f'route-alex-{tag}')

    # Samuel taps I'm in on Alex's card: everyone is in, it locks and the plan is written
    sam.wait_for_timeout(1200)
    go_step(sam, 'route')
    for _ in range(3):
        if card_by(sam, 'Alex suggests').count() and card_by(sam, 'Alex suggests').is_visible():
            break
        tap(sam, '.car-h button[aria-label="Next route"]')
    asug = card_by(sam, 'Alex suggests')
    check(asug.count() == 1, 'Samuel sees Alex’s card')
    tap(sam, asug.locator('.pc-in'))
    sam.wait_for_timeout(1200)
    dr = wait_doc('decisions/route', lambda x: (x.get('lock') or {}).get('prop') == alexp[0]['id'])
    check(dr and dr['lock']['method'] == 'all' and dr['a'] == 'Tokyo 3 → Kyoto 4 → Osaka 3', 'the tap that completes it locks it: ' + str(dr and dr.get('a')))
    check('Route locked in' in toast(sam), 'toast: "Route locked in" with Undo: ' + toast(sam))
    check(stops_now() == [('Tokyo', 3), ('Kyoto', 4), ('Osaka', 3)], 'the lock writes the stops v5 reads: ' + str(stops_now()))
    check(docs()['trip/main'].get('guide', {}).get('route') == 'done', 'and marks the route done for older screens')
    check(sam.locator('[data-panel="route"] .pcard.locked').count() == 1 and 'Locked in' in sam.locator('[data-panel="route"] .pcard.locked').inner_text(), 'the card flips to Locked in')
    check('you and Alex' in sam.locator('[data-panel="route"] .pcard.locked [data-status]').inner_text(), '"Locked in ... · you and Alex"')
    check('3 stops · 10n' in chip(sam, 'route').inner_text() and 'locked' in chip(sam, 'route').get_attribute('class'), 'the Route chip: ' + chip(sam, 'route').inner_text().replace('\n', ' '))
    check(sam.locator('.t6-map svg.fk-lines polyline.fk-route').count() >= 1, 'the map line redraws solid navy')
    check(sam.locator('.pfold-b').count() == 1 and 'other route' in sam.locator('.pfold-b').inner_text(), 'other cards fold into "N other routes"')
    shot(sam, f'route-locked-{tag}')

    # Undo puts the decision back, the plan stays as it is; tapping again locks again
    tap(sam, sam.locator('.toast button', has_text='Undo'))
    d2 = wait_doc('decisions/route', lambda x: not x.get('lock'))
    check(d2 and not d2.get('lock') and d2.get('a') == '', 'Undo within 8s: lock cleared')
    for _ in range(20):
        if not stops_now():
            break
        sam.wait_for_timeout(150)
    check(stops_now() == [], 'and what the lock wrote is put back (there were no stops before): ' + str(stops_now()))
    sam.wait_for_timeout(500)
    for _ in range(3):
        if card_by(sam, 'Alex suggests').count() and card_by(sam, 'Alex suggests').is_visible():
            break
        tap(sam, '.car-h button[aria-label="Next route"]')
    tap(sam, card_by(sam, 'Alex suggests').locator('.pc-in'))
    check((wait_doc('decisions/route', lambda x: bool(x.get('lock'))) or {}).get('lock'), 'I’m in again locks it again')
    sam.wait_for_timeout(800)
    check(stops_now() == [('Tokyo', 3), ('Kyoto', 4), ('Osaka', 3)], 'and writes the plan again')

    # A change that drops a stop asks first, and keeps the spots
    alex.wait_for_timeout(1200)
    go_step(alex, 'route')
    check(alex.locator('[data-panel="route"] .pcard.locked').count() == 1, 'Alex sees it locked too')
    tap(alex, alex.locator('[data-panel="route"] .pcard.locked .pc-change'))
    alex.wait_for_selector('[data-edit-sheet]')
    if alex.locator('.es-offer').count():
        tap(alex, alex.locator('.es-offer .btn', has_text='Start fresh'))
    alex.locator('.es-list li[data-leg="Osaka"] button[aria-label^="Remove"]').click()
    alex.locator('.es-list li[data-leg="Kyoto"] button[aria-label^="One more night"]').click()
    tap(alex, '.es-foot .btn')
    sam.wait_for_timeout(1500)
    check('1 change suggested' in chip(sam, 'route').inner_text(), 'the old answer stays the plan: "Locked · 1 change suggested"')
    check(stops_now() == [('Tokyo', 3), ('Kyoto', 4), ('Osaka', 3)], 'nothing changes until the new card locks')
    go_step(sam, 'route')
    tap(sam, '.car-h button[aria-label="Next route"]')
    ac2 = card_by(sam, 'Alex suggests')
    check('Removes Osaka' in ac2.locator('[data-removes]').inner_text(), 'the card says what it takes off before anyone taps: ' + ac2.locator('[data-removes]').inner_text())
    shot(sam, f'route-confirm-{tag}')
    tap(sam, ac2.locator('.pc-in'))
    sam.wait_for_timeout(1200)
    check(stops_now() == [('Tokyo', 3), ('Kyoto', 5)], 'then the route is written: ' + str(stops_now()))
    finish(alex, 'decide-alex'); finish(sam, 'decide-sam')


def legs(*xs):
    pts = {'Tokyo': (35.68, 139.76), 'Kyoto': (35.01, 135.76), 'Osaka': (34.70, 135.50), 'Hakone': (35.23, 139.03)}
    return [{'cityKey': c.lower(), 'name': c, 'nights': n, 'lat': pts[c][0], 'lng': pts[c][1]} for c, n in xs]


def planned(alex=True, dates=True, extra=None):
    """A v6 trip with the route locked (Tokyo 3, Kyoto 4, Osaka 3) and, optionally, exact dates."""
    d = fresh(alex=alex)
    L = legs(('Tokyo', 3), ('Kyoto', 4), ('Osaka', 3))
    d['props/r1'] = {'dec': 'route', 'by': SAM, 'at': 5, 'payload': {'legs': L}, 'in': {SAM: 5, ALEX: 6}}
    d['decisions/route'] = {'q': 'Which route?', 'a': 'Tokyo 3 → Kyoto 4 → Osaka 3', 'order': 903, 'by': ALEX, 'at': 6, 'lock': {'prop': 'r1', 'at': 6, 'by': ALEX, 'method': 'all'}}
    for i, l in enumerate(L):
        d['stops/' + l['cityKey']] = {'city': l['name'], 'nights': l['nights'], 'order': (i + 1) * 10, 'lat': l['lat'], 'lng': l['lng'], 'country': 'JP', 'sideTrips': []}
    if dates:
        d['props/d1'] = {'dec': 'dates', 'by': SAM, 'at': 7, 'payload': {'start': '2027-04-06', 'end': '2027-04-16'}, 'in': {SAM: 7, ALEX: 8}}
        d['decisions/dates'] = {'q': 'Which dates exactly?', 'a': 'Apr 6–16', 'order': 902, 'by': ALEX, 'at': 8, 'lock': {'prop': 'd1', 'at': 8, 'by': ALEX, 'method': 'all'}}
        d['trip/main'].update({'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates'})
    d.update(extra or {})
    return d


# ---------------------------------------------------------------- alone, suggesting is deciding
def solo(b, w):
    tag = str(w)
    print(f'\n== alone: When cards, exact dates, a route, at {w}px ==')
    reset(fresh(alex=False, when=False))
    pg = open6(b, w)
    check(step(pg) == 'when', 'a new trip opens on When')
    check(pg.locator('.trip6.short').count() == 1, 'When has the short map')
    pg.wait_for_timeout(900)
    check(pg.locator('[data-when-pick]').count() == 1 and cards(pg).count() == 0, 'your own pick comes first; no season cards until you ask')
    tap(pg, '[data-suggestions]')
    pc = cards(pg)
    picks = [x.lower() for x in pg.locator('[data-panel="when"] .pc-pick').all_inner_texts()]
    check(pc.count() == 3 and picks.count('our pick') == 1, 'Suggestions: three planner cards, one marked Our pick: ' + str(picks))
    t = ' '.join(pc.first.inner_text().split())
    check('Early April · 10 nights' in t and 'Cherry blossom' in t, 'the first: ' + t[:80])
    shot(pg, f'when-cards-{tag}')
    check(pg.locator('[data-when-pick] .mchips .cchip').count() == 12 and pg.locator('[data-when-pick] .step48 b').inner_text() == '10 nights', 'the picker: month chips and big nights steppers, no keyboard')
    tap(pg, pc.first.locator('.pc-in'))
    d = wait_doc('decisions/when', lambda x: bool(x.get('lock')))
    check(d and d['lock']['method'] == 'solo' and d['a'] == 'Early April · 10 nights', 'alone, I’m in on our pick locks it: ' + str(d and d.get('a')))
    check('Saved as the plan.' in toast(pg), 'toast: "Saved as the plan."')
    tm = docs()['trip/main']
    check(tm.get('nights') == 10 and tm.get('month') == 4 and tm.get('season') == 'spring' and tm.get('length') == 'long', 'the lock writes month, season, nights and length into trip/main')
    check('Apr · ~10n' in chip(pg, 'when').inner_text(), 'the chip: Apr · ~10n')
    check(pg.locator('[data-follow="dates"]').count() == 1, 'a follow-up card: Pick exact dates')
    shot(pg, f'when-locked-{tag}')
    tap(pg, '[data-follow="dates"] .btn')
    pg.wait_for_selector('[data-cal-sheet]')
    check('Tap the day you leave, then the day you’re back.' in pg.locator('[data-cal-sheet] .ssheet-hint').inner_text(), 'the calendar sheet says what to do, in flow')
    check(pg.locator('[data-cal-sheet] .cal-m[data-ym="2027-3"]').count() == 1, 'and opens with April 2027 in it')
    pg.locator('.cal-d[data-d="2027-04-06"]').click(); pg.locator('.cal-d[data-d="2027-04-16"]').click()
    shot(pg, f'when-calendar-{tag}')
    pg.locator('[data-cal-sheet] .cal-f .btn.pri').click()
    d = wait_doc('decisions/dates', lambda x: bool(x.get('lock')))
    check(d and d['a'] == 'Apr 6–16', 'two taps, Done: a dates card, locked at once: ' + str(d and d.get('a')))
    tm = wait_doc('trip/main', lambda x: x.get('start') == '2027-04-06')
    check(tm.get('end') == '2027-04-16' and tm.get('nights') == 10 and tm.get('length') == 'dates', 'dates write start, end, nights and length:dates')
    dw = wait_doc('decisions/when', lambda x: (x.get('lock') or {}).get('prop', '').endswith('-w'))
    check(dw and dw['a'] == 'Early April · 10 nights' and dw['lock']['prop'].endswith('-w'), 'locking dates also locks when')
    pg.wait_for_timeout(500)
    check('Apr 6–16' in chip(pg, 'when').inner_text() and 'Apr 6–16' in pg.locator('.top6 .meta').inner_text(), 'the chip and the header read Apr 6–16: ' + pg.locator('.top6 .meta').inner_text())
    go_step(pg, 'where')
    map_pin(pg, 'Tokyo, tap'); map_pin(pg, 'Kyoto, tap')
    wait_doc('picks/' + SAM, lambda x: len(x.get('cities', {})) == 2)
    tap(pg, '.t6-cta .btn')
    dr = wait_doc('decisions/route', lambda x: bool(x.get('lock')))
    check(dr and dr['lock']['method'] == 'solo', 'Suggest my route, alone: it is the plan')
    pg.wait_for_timeout(800)
    check(stops_now() == [('Tokyo', 3), ('Kyoto', 3)], 'stops written: ' + str(stops_now()))
    check(pg.locator('[data-panel="route"] .pcard.locked').count() == 1, 'the card shows locked')
    shot(pg, f'route-solo-{tag}')
    finish(pg, 'solo')


# ---------------------------------------------------------------- since you left
def resume(b, w):
    tag = str(w)
    print(f'\n== since you left, your turn, at {w}px ==')
    now = int(time.time() * 1000)
    d = fresh(extra={'seen/' + SAM: {'at': now - 3 * 3600 * 1000}, 'picks/' + SAM: {'cities': {'tokyo': {'name': 'Tokyo', 'lat': 35.68, 'lng': 139.76, 'nights': 4}, 'kyoto': {'name': 'Kyoto', 'lat': 35.01, 'lng': 135.76, 'nights': 3}}},
                     'props/ps': {'dec': 'route', 'by': SAM, 'at': now - 4 * 3600 * 1000, 'payload': {'legs': legs(('Tokyo', 4), ('Kyoto', 3), ('Osaka', 3))}, 'in': {SAM: 1}}})
    reset(d)
    rpc('put_doc', 'picks/' + ALEX, {'cities': {'tokyo': {'name': 'Tokyo', 'lat': 35.68, 'lng': 139.76, 'nights': 4}, 'osaka': {'name': 'Osaka', 'lat': 34.7, 'lng': 135.5, 'nights': 2}}}, mode='merge', ago_min=50)
    rpc('put_doc', 'props/pa', {'dec': 'route', 'by': ALEX, 'at': now - 40 * 60000, 'parent': 'ps', 'payload': {'legs': legs(('Tokyo', 4), ('Kyoto', 4), ('Osaka', 2))}, 'in': {ALEX: now}}, mode='set', ago_min=40)
    rpc('put_doc', 'props/pl-when-1', {'note': 'x'}, mode='merge', ago_min=30)
    pg = open6(b, w)
    pg.wait_for_selector('[data-since]', timeout=6000)
    t = pg.locator('[data-since]').inner_text()
    check('Alex suggested a route: +1 Kyoto, −1 Osaka' in t, 'Since you left: "Alex suggested a route: +1 Kyoto, −1 Osaka"')
    check('Alex picked Tokyo, Osaka' in t, 'and "Alex picked Tokyo, Osaka"')
    check(pg.locator('[data-since] li').count() <= 3, 'three lines at most')
    check(step(pg) == 'route', 'the rail opened on the step with a card for you: ' + str(step(pg)))
    check(chip(pg, 'route').locator('.c6-dot').count() == 1, 'with a red dot on Route')
    shot(pg, f'since-{tag}')
    go_step(pg, 'when')
    pg.wait_for_selector('[data-since] .btn')
    tap(pg, '[data-since] .btn')
    check(step(pg) == 'route', 'Your turn → takes you to it')
    if pg.locator('[data-since]').count() == 0:
        go_step(pg, 'when')
    if pg.locator('[data-since] .link').count():
        tap(pg, '[data-since] .link')
        pg.wait_for_timeout(500)
        check(pg.locator('[data-chat]').count() == 1, 'See all opens Chat (the story viewer is gone)')
    finish(pg, 'resume')


# ---------------------------------------------------------------- flights and stays
def flights_stays(b, w):
    tag = str(w)
    print(f'\n== flights and stays on the same card at {w}px ==')
    reset(planned())
    sam = open6(b, w, hash_='#d/flights')
    pg = sam
    pg.wait_for_selector('[data-panel="flights"]')
    pg.wait_for_timeout(1200)
    pc = cards(pg)
    t = [' '.join(x.split()) for x in pc.all_inner_texts()]
    check(len(t) == 2 and 'Into Tokyo, home from Osaka' in t[0] and 'Tokyo (HND)' in t[0] and 'Osaka (KIX)' in t[0], 'our pick: into Tokyo (HND), home from Osaka (KIX)')
    check('Round trip Tokyo (HND)' in t[1] and 'Often cheaper' in t[1], 'and the round trip, with its honest why: ' + t[1][:120])
    # home airport: a full-screen search on a phone, focused in the same tick as the tap
    if pg.viewport_size['width'] < 700:
        same = pg.evaluate("""() => { document.querySelector('.from6-me button.fcell').click(); const a = document.activeElement; return !!a && a.classList.contains('ssheet-in') }""")
        check(same, 'tapping the home airport focuses the sheet’s field in the same task (keyboard comes up)')
        box = pg.locator('.ssheet-in').bounding_box()
        hit = pg.evaluate(f"document.elementFromPoint({box['x'] + box['width'] / 2}, {box['y'] + box['height'] / 2}) === document.querySelector('.ssheet-in')")
        check(hit, 'nothing covers the field')
    else:
        tap(pg, '.from6-me button.fcell')
    pg.keyboard.type('SFO', delay=15)
    pg.wait_for_timeout(300)
    tap(pg, pg.locator('.af-row', has=pg.locator('em', has_text='SFO')))
    check(wait_doc('people/' + SAM, lambda x: x.get('homeAirport') == 'SFO').get('homeAirport') == 'SFO', 'your home airport is saved on you')
    rpc('put_doc', 'people/' + ALEX, {'homeAirport': 'LAX'}, mode='merge')
    shot(pg, f'flights-cards-{tag}')
    tap(pg, cards(pg).first.locator('.pc-in'))
    alex = open6(b, w, me=ALEX, hash_='#d/flights')
    alex.wait_for_selector('[data-panel="flights"] .pcard')
    alex.wait_for_timeout(600)
    tap(alex, cards(alex).first.locator('.pc-in'))
    d = wait_doc('decisions/airports', lambda x: bool(x.get('lock')))
    check(d and d['a'] == 'HND / KIX', 'both in: airports locked, HND / KIX')
    tm = wait_doc('trip/main', lambda x: bool(x.get('flightPlan')) and len(x['flightPlan']) == 4)
    fp = tm.get('flightPlan') or []
    check(len(fp) == 4 and {(l['from'], l['to']) for l in fp} == {('SFO', 'HND'), ('KIX', 'SFO'), ('LAX', 'HND'), ('KIX', 'LAX')}, 'the flight plan has legs for each home airport: ' + str([(l['from'], l['to']) for l in fp]))
    check(tm.get('flyIn') == 'Tokyo' and tm.get('flyOut') == 'Osaka', 'flyIn and flyOut for older screens')
    alex.wait_for_timeout(600)
    check(alex.locator('.legs6 li').count() == 2 and 'LAX → HND' in alex.locator('.legs6').inner_text(), 'after the lock, a row per home airport: ' + ' '.join(alex.locator('.legs6').inner_text().split())[:120])
    check('HND / KIX' in chip(alex, 'flights').inner_text(), 'the Flights chip: HND / KIX')
    shot(alex, f'flights-locked-{tag}')
    tap(alex, alex.locator('.legs6 li[data-home="LAX"] .btn', has_text='I booked'))
    alex.wait_for_selector('.fform')
    check('LAX to HND' in alex.locator('.sheet-h').inner_text(), 'I booked opens the flight sheet for that leg')
    alex.locator('.fform input').first.fill('ANA'); alex.locator('.fform input').nth(1).fill('NH105')
    tap(alex, '.fform .btn.pri')
    alex.wait_for_timeout(800)
    check(any(k.startswith('flights/') for k in docs()), 'the booking is a flights/ doc, announced, not voted on')

    # Stays: the area first, then the place
    go_step(sam, 'stays')
    sam.wait_for_timeout(900)
    check(sam.locator('.spill.on').inner_text().startswith('Tokyo'), 'stop pills, Tokyo first')
    check('Which part of Tokyo?' in sam.locator('.p6-h').inner_text() and 'Apr 6 to Apr 9' in sam.locator('.p6-h small').inner_text(), 'header: which part, 3 nights and the dates: ' + sam.locator('.p6-h').inner_text().replace('\n', ' '))
    ac = cards(sam)
    check(ac.count() == 3 and 'Shinjuku' in ac.first.inner_text() and 'a night' in ac.first.inner_text(), 'three area cards with a why and a rough price')
    check(sam.locator('.t6-map .fk-circle').count() == 3, 'drawn as circles on the map')
    shot(sam, f'stays-areas-{tag}')
    tap(sam, ac.first.locator('.pc-in'))
    alex.wait_for_timeout(300)
    go_step(alex, 'stays')
    alex.wait_for_timeout(600)
    tap(alex, cards(alex).first.locator('.pc-in'))
    check(wait_doc('stops/tokyo', lambda x: x.get('area') == 'Shinjuku').get('area') == 'Shinjuku', 'area locked: stops/tokyo.area = Shinjuku')
    sam.wait_for_timeout(1200)
    check('Where in Tokyo?' in sam.locator('.p6-h').inner_text() and sam.locator('[data-stay-kind]').count() == 1 and sam.locator('.links6 a').count() == 1, 'then the place rung: Hotel or Airbnb, with a Booking link for hotels')
    href = sam.locator('.links6 a').first.get_attribute('href')
    check('checkin=2027-04-06' in href and 'checkout=2027-04-09' in href and 'group_adults=2' in href, 'dates and guests filled in')
    tap(sam, sam.locator('.row6 .link.strong', has_text='Add one you found'))
    sam.wait_for_selector('.sheet .capture')
    sam.locator('.sheet .capture input').first.fill('https://www.booking.com/hotel/jp/gracery-shinjuku.html')
    sam.locator('.sheet .capture input[inputmode="decimal"]').fill('200')
    tap(sam, '.sheet .capture .btn.pri')
    sam.wait_for_timeout(800)
    sc = cards(sam)
    check(sc.count() == 1 and 'Gracery Shinjuku' in sc.first.inner_text() and '$200 × 3 nights = $600' in ' '.join(sc.first.inner_text().split()), 'a pasted link and a price: a card with the total: ' + ' '.join(sc.first.inner_text().split())[:100])
    shot(sam, f'stays-place-{tag}')
    alex.wait_for_timeout(1000)
    tap(alex, cards(alex).first.locator('.pc-in'))
    st = wait_doc('stops/tokyo', lambda x: isinstance(x.get('stay'), dict))
    check(st.get('stay', {}).get('name') == 'Gracery Shinjuku' and st.get('stayUrl', '').startswith('https://www.booking.com'), 'stay locked: stops/tokyo.stay and stayUrl')
    bk = wait_doc('bookings/lodging-tokyo', lambda x: x.get('status') == 'todo')
    check(bk and bk.get('status') == 'todo' and bk.get('cost') == 600, 'and its bookings row, to do, $600')
    sam.wait_for_timeout(1000)
    tap(sam, sam.locator('[data-book6] .btn', has_text='I’ll book it'))
    check(wait_doc('bookings/lodging-tokyo', lambda x: x.get('owner') == SAM).get('owner') == SAM, 'I’ll book it sets the owner')
    tap(sam, sam.locator('[data-book6] .btn', has_text='I booked it'))
    sam.locator('.book6-f input').first.fill('GX-2231')
    tap(sam, '.book6-f .btn.pri')
    bk = wait_doc('bookings/lodging-tokyo', lambda x: x.get('status') == 'booked')
    check(bk.get('status') == 'booked' and bk.get('code') == 'GX-2231', 'I booked it: status, code')
    check('1 of 3' in chip(sam, 'stays').inner_text(), 'the Stays chip: 1 of 3')
    shot(sam, f'stays-booked-{tag}')
    finish(alex, 'flights-alex'); finish(sam, 'flights-sam')


# ---------------------------------------------------------------- the live trip moves over
def migrate(b, w):
    tag = str(w)
    print(f'\n== the live trip opens on v6 at {w}px ==')
    reset(seed(alex=True))
    before = docs()
    pg = open6(b, w)
    tm = wait_doc('trip/main', lambda x: x.get('v6') == 1, timeout=6)
    check(tm.get('v6') == 1 and tm.get('wizard', {}).get('done') is True and tm.get('nights') == 5, 'migrated: v6 flag, wizard done, nights from the length bucket')
    after = docs()
    same = all(after.get(k) == v for k, v in before.items() if k.split('/')[0] in ('stops', 'places', 'days', 'checklist', 'people', 'bookings'))
    check(same, 'nothing canonical changed: stops, places, days, checklist, people')
    check(after['decisions/route']['lock']['method'] == 'migrated' and after['props/m-route']['payload']['legs'][0]['name'] == 'Tokyo', 'the route is a locked card, carried over')
    check(set(after['picks/' + SAM]['cities']) == {'tokyo', 'hakone', 'osaka'}, 'city picks became Samuel’s picks')
    pg.wait_for_timeout(800)
    check('3 places, carried over' in chip(pg, 'where').inner_text() and 'locked' in chip(pg, 'where').get_attribute('class'), 'Where reads as answered by the carried-over route: ' + ' '.join(chip(pg, 'where').inner_text().split()))
    check('Spring · ~5n' in chip(pg, 'when').inner_text() and '3 stops · 5n' in chip(pg, 'route').inner_text(), 'the rail reads: ' + ' | '.join(' '.join(x.split()) for x in pg.locator('.chip6').all_inner_texts()[:3]))
    go_step(pg, 'route')
    check('Carried over from your plan' in pg.locator('[data-panel="route"] .pcard.locked').inner_text(), 'the locked route reads "Carried over from your plan"')
    pg.wait_for_timeout(2500)
    n0 = len(log())
    pg.reload(); pg.wait_for_selector('.trip6'); pg.wait_for_timeout(3000)
    wrote = [x['path'] for x in log()[n0:] if x.get('fn') == 'put_doc' and not x['path'].startswith('seen/')]
    check(not wrote, 'opening again writes nothing on load (besides the seen mark): ' + str(wrote))
    shot(pg, f'migrated-{tag}')
    finish(pg, 'migrate')


# ---------------------------------------------------------------- spots, days and wallet
def spots_wallet(b, w):
    tag = str(w)
    print(f'\n== spots, days pace and the wallet at {w}px ==')
    reset(seed(alex=True))
    pg = open6(b, w, hash_='#d/spots')
    pg.wait_for_selector('[data-panel="spots"] .dcard.front')
    check(pg.locator('.spill.on').inner_text().startswith('Tokyo') and '1 of' in pg.locator('.deck-count').inner_text(), 'Spots: stop pills and the swipe deck in the panel')
    n = int(pg.locator('.deck-count').inner_text().split(' of ')[1])
    check(n <= 12, '12 cards a round at most: ' + str(n))
    pid = pg.locator('.dcard.front').get_attribute('data-id')
    tap(pg, '.dbtn.yes')
    check(wait_doc('places/' + pid, lambda x: x.get('votes', {}).get(SAM) == 'yes').get('votes', {}).get(SAM) == 'yes', 'Yes votes on the place, as v5')
    check('to vote' in chip(pg, 'spots').inner_text(), 'the chip: ' + chip(pg, 'spots').inner_text().replace('\n', ' '))
    shot(pg, f'spots-{tag}')
    # Days: pace chips, then a draft at that pace
    tap(pg, '.tabbar .tab:has-text("Days")')
    pg.wait_for_selector('[data-pace]')
    check(pg.locator('[data-pace]').get_attribute('data-pace') == 'balanced' and pg.locator('.pace6-r .cchip').count() == 3, 'Days: three pace chips, Balanced by default')
    tap(pg, pg.locator('.pace6-r .cchip', has_text='Relaxed'))
    check(wait_doc('stops/tokyo', lambda x: x.get('pace') == 'relaxed').get('pace') == 'relaxed', 'pace saved on the stop, last tap wins')
    tap(pg, '.pace6-r .btn')
    pg.wait_for_timeout(500)
    if pg.locator('.draft li').count():
        days = [x.split(' · ')[0] for x in pg.locator('.draft .draft-w').all_inner_texts()]
        check(max(days.count(d) for d in set(days)) <= 1, 'relaxed: one thing a day in the draft: ' + str(days))
    shot(pg, f'days-pace-{tag}')
    # Wallet: one card on top, then two lists and two folded rows
    tap(pg, '.tabbar .tab:has-text("Wallet")')
    pg.wait_for_selector('.next6')
    check('next to book' in pg.locator('.next6').inner_text().lower(), 'Wallet opens with Next to book')
    check(pg.locator('.fold6').count() >= 4 and pg.locator('.fold6 summary b').all_inner_texts()[:4] == ['To book', 'Booked', 'Budget', 'Shared costs'], 'then To book, Booked, Budget and Shared costs, folded')
    check(pg.locator('.chips.jump').count() == 0, 'no more sub-tab chips')
    shot(pg, f'wallet-{tag}')
    finish(pg, 'spots_wallet')


# ---------------------------------------------------------------- a new trip: two screens
def start(b, w):
    tag = str(w)
    print(f'\n== a new trip in two screens at {w}px ==')
    reset(trips={})
    pg = open_page(b, w, me=None, url=APP); PUMP.append(pg)
    pg.wait_for_selector('.gate.land')
    tap(pg, '.gate.land .btn.pri.big')
    pg.wait_for_selector('[data-start="where"]', timeout=10000)
    check(pg.locator('[data-start="where"] h1').inner_text() == 'Where to?', '"Where to?"')
    check(pg.evaluate("document.activeElement && document.activeElement.getAttribute('aria-label') === 'Where to?'"), 'the field has focus')
    check(pg.locator('.start6-chips .cchip').all_inner_texts() == ['Japan', 'Italy', 'Portugal', 'Mexico', 'Iceland', 'Not sure yet'], 'six chips under it')
    check(pg.locator('.wiz-dots').count() == 0, 'no progress dots')
    shot(pg, f'start-where-{tag}')
    tap(pg, pg.locator('.start6-chips .cchip', has_text='Japan'))
    pg.wait_for_selector('[data-start="who"]')
    key = pg.evaluate("localStorage.getItem('tp:key')")
    tm = wait_doc('trip/main', lambda x: (x.get('dest') or {}).get('name') == 'Japan', key=key) if False else None
    check(pg.locator('[data-start="who"] h1').inner_text() == 'Who’s coming?', '"Who’s coming?"')
    pg.locator('[data-start="who"] input').fill('Sam')
    shot(pg, f'start-who-{tag}')
    tap(pg, '.start6-solo')
    pg.wait_for_selector('.trip6')
    pg.wait_for_timeout(800)
    d = docs(key)
    check(d['trip/main'].get('name', '').startswith('Japan 20') and d['trip/main'].get('nameAuto') and d['trip/main'].get('v6') == 1, 'the trip is named for you: ' + d['trip/main'].get('name', ''))
    me = pg.evaluate("localStorage.getItem('tp:me')")
    check(d['people/' + me]['name'] == 'Sam', 'and you are on it')
    check(step(pg) == 'when', 'lands on Home, step When')
    finish(pg, 'start')


# ---------------------------------------------------------------- an invited friend: one page
def invite(b, w):
    tag = str(w)
    print(f'\n== an invited friend, one page, at {w}px ==')
    reset(planned(alex=False))
    pg = open_page(b, w, me=None); PUMP.append(pg)
    pg.wait_for_selector('[data-welcome="invite"]')
    check(pg.locator('.gate-card h1').inner_text() == 'Samuel invited you to plan Japan 2027', 'one page: "Samuel invited you to plan Japan 2027"')
    check(pg.locator('.w-map .mini-pin').count() == 3, 'with the route so far drawn')
    shot(pg, f'invite-{tag}')
    pg.locator('.gate-f input').fill('Alex')
    tap(pg, '.gate-f .btn.pri')
    pg.wait_for_selector('[data-welcome="stand"]')
    t = pg.locator('.gate-card').inner_text()
    check('Where things stand' in t and 'Apr 6–16' in t and '3 stops · 10n' in t, 'Where things stand: the locked answers')
    check('need you' in pg.locator('[data-needs]').inner_text() or 'Nothing is waiting' in pg.locator('[data-needs]').inner_text(), 'and what needs you: ' + pg.locator('[data-needs]').inner_text())
    shot(pg, f'invite-stand-{tag}')
    tap(pg, '.gate-f .btn.pri')
    pg.wait_for_selector('.trip6')
    check(pg.locator('.trip6').count() == 1, 'Show me lands on the Trip tab: ' + str(step(pg)))
    finish(pg, 'invite')


# ---------------------------------------------------------------- reduced motion, and the search sheet on a phone
def reduced(b, w):
    tag = str(w)
    print(f'\n== reduced motion at {w}px ==')
    reset(fresh(alex=False, when=False))
    pg = open6(b, w, reduced=True)
    pg.wait_for_timeout(800)
    tap(pg, '[data-suggestions]')
    tap(pg, cards(pg).first.locator('.pc-in'))
    pg.wait_for_timeout(200)
    anim = pg.evaluate("[...document.querySelectorAll('.pcard, .t6-panel, .t6-map')].map(e => getComputedStyle(e).animationName + '/' + getComputedStyle(e).transitionDuration)")
    check(all(a.startswith('none') for a in anim), 'no card flip, panel rise or map slide: ' + str(anim[:3]))
    go_step(pg, 'where')
    if pg.viewport_size['width'] < 700:
        same = pg.evaluate("""() => { document.querySelector('.find-b').click(); const a = document.activeElement; return !!a && a.classList.contains('ssheet-in') }""")
        check(same, 'Somewhere else: the search field has focus in the same task as the tap')
        check(pg.locator('.ssheet-hint').inner_text() == 'A city, a town or a region', 'one hint line, in flow')
        pg.keyboard.type('Kanaz', delay=15)
        pg.wait_for_timeout(500)
        tap(pg, pg.locator('.af-row', has_text='Kanazawa'))
        check('kanazawa' in wait_doc('picks/' + SAM, lambda x: 'kanazawa' in x.get('cities', {})).get('cities', {}), 'a place from the search joins your picks')
    shot(pg, f'reduced-{tag}')
    finish(pg, 'reduced')


# ---------------------------------------------------------------- review fixes: report-only drift, converging locks, undo, reopen
def review(b, w):
    tag = str(w)
    print(f'\n== review fixes at {w}px ==')
    # 1. drift is reported, never fixed behind anyone's back
    reset(planned())
    sam = open6(b, w, hash_='#d/route')
    rpc('put_doc', 'stops/kyoto', {'nights': 6, 'notes': 'Alex on an old phone'}, mode='merge')
    sam.wait_for_timeout(3500)
    check(docs()['stops/kyoto']['nights'] == 6, 'an old client changed Kyoto to 6 nights: nobody writes it back')
    check(sam.locator('[data-drift="route"]').count() == 1 and 'differs from the locked route' in sam.locator('[data-drift="route"]').inner_text(), 'a calm line says the plan differs')
    check('plan differs' in chip(sam, 'route').inner_text(), 'and the Route chip says so: ' + ' '.join(chip(sam, 'route').inner_text().split()))
    shot(sam, f'drift-{tag}')
    tap(sam, sam.locator('[data-drift="route"] .btn', has_text='Keep as is'))
    check(sam.locator('[data-drift="route"]').count() == 0 and docs()['stops/kyoto']['nights'] == 6, 'Keep as is: the line goes, the plan stays')
    rpc('put_doc', 'stops/osaka', {'nights': 1}, mode='merge'); sam.reload(); sam.wait_for_selector('.trip6'); sam.wait_for_timeout(1500)
    if sam.locator('[data-drift="route"]').count():
        tap(sam, sam.locator('[data-drift="route"] .btn', has_text='Keep as is'))
    finish(sam, 'drift-keep')
    reset(planned())
    sam = open6(b, w, hash_='#d/route')
    rpc('put_doc', 'stops/kyoto', {'nights': 6}, mode='merge')
    sam.wait_for_selector('[data-drift="route"]', timeout=6000)
    tap(sam, sam.locator('[data-drift="route"] .btn', has_text='Update plan'))
    check(wait_doc('stops/kyoto', lambda x: x.get('nights') == 4).get('nights') == 4, 'Update plan writes the locked route back, only when asked')
    finish(sam, 'drift-update')

    # 2. two taps at the same moment end in one lock, written by every client the same way
    now = int(time.time() * 1000)
    reset(fresh(extra={'props/pa': {'dec': 'route', 'by': ALEX, 'at': now - 9000, 'payload': {'legs': legs(('Tokyo', 4), ('Kyoto', 3), ('Osaka', 3))}, 'in': {ALEX: now - 9000}}}))
    sam = open6(b, w, hash_='#d/route'); alex = open6(b, w, me=ALEX, hash_='#d/route')
    rpc('put_doc', 'props/pa', {'in': {SAM: now - 1000}}, mode='merge', by=SAM)
    d = wait_doc('decisions/route', lambda x: bool(x.get('lock')), timeout=6)
    check(d.get('lock', {}).get('prop') == 'pa' and d['lock']['by'] == SAM and d['lock']['at'] == now - 1000, 'a card that is all in with nobody having locked it: every client locks it, identically: ' + str({k: d.get('lock', {}).get(k) for k in ('prop', 'by', 'at')}))
    alex.wait_for_timeout(1500)
    check(stops_now() == [('Tokyo', 4), ('Kyoto', 3), ('Osaka', 3)], 'and the plan is written once: ' + str(stops_now()))
    check(sam.locator('[data-panel="route"] .pcard.locked').count() == 1 and alex.locator('[data-panel="route"] .pcard.locked').count() == 1, 'both see it locked; no card sits all in and unlocked')
    # 4. Reopen (no longer a link on the card: a lock is undone from its toast): the card stands again with nobody in, the plan stays
    rpc('put_doc', 'props/pa', {'in': {SAM: None, ALEX: None}}, mode='merge', by=ALEX)
    rpc('put_doc', 'decisions/route', {'lock': None, 'a': ''}, mode='merge', by=ALEX)
    d = wait_doc('decisions/route', lambda x: not x.get('lock'))
    alex.wait_for_timeout(1500)
    pa = docs()['props/pa']
    check(not d.get('lock') and not any(pa.get('in', {}).values()) and not pa.get('retired'), 'Reopen: unlocked, the old plan stands as a card with nobody in')
    check(stops_now() == [('Tokyo', 4), ('Kyoto', 3), ('Osaka', 3)] and not docs()['decisions/route'].get('lock'), 'the plan stays, and nothing locks it again by itself')
    # 8. getting in on a new card never takes you off the locked one
    rpc('put_doc', 'props/pa', {'in': {SAM: now + 1, ALEX: now + 2}}, mode='merge', by=ALEX)
    wait_doc('decisions/route', lambda x: bool(x.get('lock')))
    rpc('put_doc', 'props/pl-x', {'dec': 'route', 'by': 'planner', 'at': now, 'payload': {'legs': legs(('Tokyo', 5), ('Kyoto', 5))}, 'in': {}}, mode='set', by=ALEX)
    sam.wait_for_timeout(1200)
    if not sam.locator('[data-prop="pl-x"]').count():
        tap(sam, '.pfold-b')
    tap(sam, sam.locator('[data-prop="pl-x"] .pc-in'))
    sam.wait_for_timeout(800)
    check(docs()['props/pa']['in'].get(SAM) and docs()['props/pl-x']['in'].get(SAM), 'I’m in on a new card keeps your mark on the locked one')
    pc = sam.locator('[data-prop="pl-x"]')
    check(pc.locator('[data-in] .pc-chip').count() == 1 and pc.locator('.pc-back').inner_text() == 'Take back' and pc.locator('.pc-in').count() == 0, '"You’re in" is a quiet chip with a separate Take back link')
    shot(sam, f'youre-in-{tag}')
    tap(sam, pc.locator('.pc-back'))
    check(not wait_doc('props/pl-x', lambda x: not x.get('in', {}).get(SAM)).get('in', {}).get(SAM), 'Take back takes your mark off')
    finish(alex, 'concurrent-alex'); finish(sam, 'concurrent-sam')

    # 4. undoing dates puts the trip's dates back and unlocks the "when" that came with them
    reset(fresh(alex=False, when=False, extra={'trip/main': {**fresh()['trip/main'], 'start': '2027-05-01', 'end': '2027-05-08', 'length': 'dates'}}))
    pg = open6(b, w, hash_='#d/when')
    tap(pg, '[data-when-dates]')
    pg.wait_for_selector('[data-cal-sheet]')
    pg.locator('.cal-d[data-d="2027-04-06"]').click(); pg.locator('.cal-d[data-d="2027-04-16"]').click(); pg.locator('[data-cal-sheet] .cal-f .btn.pri').click()
    wait_doc('trip/main', lambda x: x.get('start') == '2027-04-06')
    check((wait_doc('decisions/when', lambda x: bool(x.get('lock'))) or {}).get('lock'), 'dates locked, when with them')
    tap(pg, pg.locator('.toast button', has_text='Undo'))
    tm = wait_doc('trip/main', lambda x: x.get('start') == '2027-05-01')
    check(tm.get('start') == '2027-05-01' and tm.get('end') == '2027-05-08', 'Undo puts the old dates back: ' + str((tm.get('start'), tm.get('end'))))
    check(not wait_doc('decisions/when', lambda x: not x.get('lock')).get('lock') and not docs()['decisions/dates'].get('lock'), 'and unlocks both dates and when')
    # UX: a rail tap brings the map back into view; toasts sit at the top on a phone
    pg.evaluate('window.scrollTo(0, 600)'); pg.wait_for_timeout(100)
    pg.locator('.chip6[data-step="where"]').click(); pg.wait_for_timeout(300)
    check(pg.evaluate('window.scrollY') == 0, 'changing step scrolls to the top, so the map shows')
    if w < 700:
        pg.locator('[data-panel="where"] .find-b').click(); pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        pg.evaluate("location.hash = '#d/route'"); pg.wait_for_timeout(300)
        tap(pg, '.chip6[data-step="when"]')
        pg.evaluate("document.querySelector('.tab-plus').click()"); pg.keyboard.press('Escape')
        tap(pg, pg.locator('[data-panel="when"] .link', has_text='Decide later') if pg.locator('[data-panel="when"] .link', has_text='Decide later').count() else '.chip6[data-step="when"]')
        if pg.locator('.toast').count():
            check(pg.locator('.toast').first.bounding_box()['y'] < 200, 'on a phone, toasts sit at the top, clear of the panel’s buttons')
    finish(pg, 'undo-dates')

    # 6. the move from v5 is claimed: someone else is doing it, so this client waits
    reset(seed(alex=True, extra={'meta/migration': {'by': ALEX, 'at': int(time.time() * 1000)}}))
    pg = open6(b, w)
    pg.wait_for_timeout(3000)
    d = docs()
    check(not d['trip/main'].get('v6') and 'props/m-route' not in d, 'another client has claimed the move: this one writes nothing and waits for the flag')
    rpc('put_doc', 'trip/main', {'v6': 1}, mode='merge')
    finish(pg, 'claim')
    # 7. planner cards never overwrite anyone's mark
    reset(fresh(when=False, extra={'props/pl-when-2': {'dec': 'when', 'by': 'planner', 'at': 1, 'basis': 'old', 'payload': {'month': 7, 'year': 2027, 'nights': 4}, 'in': {ALEX: 5}}}))
    pg = open6(b, w, hash_='#d/when'); pg.wait_for_timeout(1500)
    p2 = docs()['props/pl-when-2']
    check(p2['in'] == {ALEX: 5} and p2['payload']['month'] == 7 and p2['basis'] == 'old', 'a planner card someone is in on keeps its words and its marks')
    check('props/pl-when-1' in docs() and docs()['props/pl-when-1'].get('in') == {}, 'missing planner cards are created')
    finish(pg, 'planner')


# ---------------------------------------------------------------- final review: changes to a locked answer, and one move per trip
def final(b, w):
    tag = str(w)
    print(f'\n== final review fixes at {w}px ==')
    CLICK = "([sel, t]) => { setTimeout(() => document.querySelector(sel).click(), Math.max(0, t - Date.now())) }"
    def find(pg, pid):
        loc = pg.locator(f'[data-prop="{pid}"]')
        for _ in range(6):
            if loc.count() and loc.first.is_visible():
                return loc
            if pg.locator('.pfold-b').count() and pg.locator('.pfold-b').first.is_visible():
                tap(pg, '.pfold-b'); continue
            tap(pg, '.car-h button[aria-label="Next route"]')
        return loc
    # 1. the same person on two devices: still one move from v5
    reset(seed())
    one = open_page(b, w, url='about:blank'); two = open_page(b, 1200 if w < 700 else 390, url='about:blank'); PUMP.extend([one, two])
    one.evaluate(f"location.href = '{APP}'"); two.evaluate(f"location.href = '{APP}'")
    one.wait_for_selector('.trip6', timeout=15000); two.wait_for_selector('.trip6', timeout=15000)
    wait_doc('trip/main', lambda x: x.get('v6') == 1, timeout=8)
    one.wait_for_timeout(2500)
    wr = [x['path'] for x in log() if x.get('fn') == 'put_doc']
    check(wr.count('props/m-route') == 1 and wr.count('decisions/route') == 1 and wr.count('picks/' + SAM) == 1 and wr.count('decisions/q02') == 1, 'Samuel on a phone and a laptop at once: the trip is moved over once, not twice: ' + str({k: wr.count(k) for k in ('meta/migration', 'props/m-route', 'decisions/route', 'picks/' + SAM)}))
    finish(one, 'one-move-a'); finish(two, 'one-move-b')

    # 2. a change to a locked answer, both in at the same moment: one lock, the plan written once, Undo goes back to the answer before
    for off in (0, 60, -60):
        now = int(time.time() * 1000)
        reset(planned(dates=False, extra={'props/pb': {'dec': 'route', 'by': ALEX, 'at': now - 5000, 'parent': 'r1', 'payload': {'legs': legs(('Tokyo', 3), ('Kyoto', 5), ('Osaka', 2))}, 'in': {}}}))
        was = docs()['decisions/route']['lock']['prop']
        plan0 = stops_now()
        sam = open6(b, w, hash_='#d/route'); alex = open6(b, w, me=ALEX, hash_='#d/route')
        find(sam, 'pb'); find(alex, 'pb')
        n0 = len(log())
        T = int(time.time() * 1000) + 600
        sam.evaluate(CLICK, ['[data-prop="pb"] .pc-in', T]); alex.evaluate(CLICK, ['[data-prop="pb"] .pc-in', T + off])
        d = wait_doc('decisions/route', lambda x: (x.get('lock') or {}).get('prop') == 'pb', timeout=6)
        sam.wait_for_timeout(2500); alex.wait_for_timeout(800)
        check((d.get('lock') or {}).get('prop') == 'pb' and d['lock'].get('method') == 'all', f'both tap I’m in on a change {off}ms apart: it locks (it used to sit all in, unlocked)')
        check(stops_now() == [('Tokyo', 3), ('Kyoto', 5), ('Osaka', 2)], 'and the plan is written: ' + str(stops_now()))
        who = {x.get('by') for x in log()[n0:] if x.get('fn') in ('put_doc', 'delete_doc') and x['path'].split('/')[0] == 'stops'}
        check(len(who) == 1, 'by one client only: ' + str(who))
        check(sam.locator('[data-drift]').count() == 0 and alex.locator('[data-drift]').count() == 0, 'nobody is told the plan differs')
        holder = [pg for pg in (sam, alex) if pg.locator('.toast button', has_text='Undo').count()]
        check(len(holder) == 1, 'exactly one of them holds the Undo')
        if holder and off == 0:
            if w < 700:
                shot(holder[0], f'final-locked-{tag}')
            tap(holder[0], holder[0].locator('.toast button', has_text='Undo'))
            d2 = wait_doc('decisions/route', lambda x: (x.get('lock') or {}).get('prop') == was, timeout=5)
            for _ in range(20):
                if stops_now() == plan0:
                    break
                sam.wait_for_timeout(150)
            check((d2.get('lock') or {}).get('prop') == was and d2.get('a'), 'Undo goes back to the answer that was locked before, still locked: ' + str(d2.get('a')))
            check(stops_now() == plan0, 'and to its plan: ' + str(stops_now()))
            sam.wait_for_timeout(2500)
            check((docs()['decisions/route'].get('lock') or {}).get('prop') == was and stops_now() == plan0, 'and it stays that way')
            check('change' in chip(sam, 'route').inner_text(), 'the Route chip reads locked with a change suggested: ' + ' '.join(chip(sam, 'route').inner_text().split()))
        finish(alex, 'final-alex'); finish(sam, 'final-sam')


# ---------------------------------------------------------------- round 3: the phone fold, nights, reopen, toasts
VISIBLE = """sel => { const el = document.querySelector(sel); if (!el) return 'missing'; const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) return 'off screen: ' + Math.round(r.top) + '-' + Math.round(r.bottom);
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit && el.contains(hit) ? 'ok' : 'covered by ' + (hit ? hit.className : '?') }"""


def round3(b, w):
    tag = str(w)
    print(f'\n== round 3: fold, nights, reopen, toasts at {w}px ==')
    now = int(time.time() * 1000)
    # 1. a card waiting on you: the short map, and I'm in on the first screen (390x664), after Your turn and after a reload
    d = fresh(extra={'seen/' + SAM: {'at': now - 3 * 3600 * 1000}, 'picks/' + SAM: {'cities': {'tokyo': {'name': 'Tokyo', 'lat': 35.68, 'lng': 139.76, 'nights': 4}, 'kyoto': {'name': 'Kyoto', 'lat': 35.01, 'lng': 135.76, 'nights': 3}}},
                     'props/ps': {'dec': 'route', 'by': SAM, 'at': now - 4 * 3600 * 1000, 'payload': {'legs': legs(('Tokyo', 4), ('Kyoto', 3), ('Osaka', 3))}, 'in': {SAM: 1}}})
    reset(d)
    rpc('put_doc', 'props/pa', {'dec': 'route', 'by': ALEX, 'at': now - 40 * 60000, 'parent': 'ps', 'payload': {'legs': legs(('Tokyo', 4), ('Kyoto', 4), ('Osaka', 2))}, 'in': {ALEX: now}}, mode='set', ago_min=40)
    h = 664 if w < 700 else 800
    pg = open_page(b, w, height=h, hash_='#d/when'); PUMP.append(pg)
    pg.wait_for_selector('.trip6', timeout=15000); pg.wait_for_timeout(800)
    pg.wait_for_selector('[data-since] .btn', timeout=6000)
    tap(pg, '[data-since] .btn')
    pg.wait_for_selector('[data-prop="pa"] .pc-in'); pg.wait_for_timeout(700)
    if w < 700:
        check(pg.locator('.trip6.short.wait').count() == 1, 'a card waiting on you: the short map')
        v = pg.evaluate(VISIBLE, '[data-prop="pa"] .pc-in')
        check(v == 'ok' and pg.evaluate('scrollY') == 0, f'390x664 after Your turn: I’m in is on the first screen without scrolling ({v})')
        shot(pg, f'r3-fold-{tag}')
    if pg.locator('[data-since]').count():
        check(pg.evaluate("() => !!(document.querySelector('.t6-panel').compareDocumentPosition(document.querySelector('[data-since]')) & 4)"), 'Since you left sits under the open card when it points here')
    pg.reload(); pg.wait_for_selector('.trip6', timeout=15000); pg.wait_for_timeout(1200)
    pg.wait_for_selector('[data-prop="pa"] .pc-in', timeout=6000); pg.wait_for_timeout(400)
    check(step(pg) == 'route', 'after a reload it opens on Route again')
    if w < 700:
        v = pg.evaluate(VISIBLE, '[data-prop="pa"] .pc-in')
        check(v == 'ok' and pg.evaluate('scrollY') == 0, f'390x664 after a reload: I’m in is on the first screen without scrolling ({v})')
    if pg.locator('[data-since]').count():
        check(pg.evaluate("() => !!(document.querySelector('.t6-panel').compareDocumentPosition(document.querySelector('[data-since]')) & 4)"), 'and Since you left is under it after a reload too')
    # 8. a toast on a phone never covers the rail
    tap(pg, '[data-prop="pa"] .pc-in')
    pg.wait_for_timeout(300)
    if w < 700 and pg.locator('.toast').count():
        tb, rb = pg.locator('.toasts').bounding_box(), pg.locator('.rail').bounding_box()
        check(tb['y'] >= rb['y'] + rb['height'] - 1 or tb['y'] + tb['height'] <= rb['y'], f'the toast sits below the rail, not on it (toast {round(tb["y"])}, rail ends {round(rb["y"] + rb["height"])})')
        shot(pg, f'r3-toast-{tag}')
    finish(pg, 'r3-fold')

    # 2. the route locks at 8 nights on a 10-night trip: one tap to make the trip fit
    for dates in (True, False):
        d = planned(dates=dates)
        L8 = legs(('Tokyo', 3), ('Kyoto', 3), ('Osaka', 2))
        d['props/r1']['payload'] = {'legs': L8}
        d['decisions/route']['a'] = 'Tokyo 3 → Kyoto 3 → Osaka 2'
        d['stops/kyoto']['nights'] = 3; d['stops/osaka']['nights'] = 2
        reset(d)
        pg = open6(b, w, hash_='#d/route')
        pg.wait_for_selector('[data-nights-fit]', timeout=5000)
        t = pg.locator('[data-nights-fit]').inner_text()
        check('Make it 8 nights?' in t, 'the route locked at 8 of 10 nights: "Make it 8 nights?"')
        check(' of 10' not in pg.locator('[data-panel="route"] .rmeta').first.inner_text(), 'no standing amber "8 of 10 nights" on the plan')
        btn = pg.locator('[data-fit]').inner_text()
        check(btn == ('Move end date to Apr 14' if dates else 'Make it 8 nights'), 'the one tap: ' + btn)
        if dates and w < 700:
            shot(pg, f'r3-nights-{tag}')
        tap(pg, '[data-fit]')
        if dates:
            dd = wait_doc('decisions/dates', lambda x: (x.get('lock') or {}).get('prop') not in (None, 'd1'), timeout=5)
            tm = wait_doc('trip/main', lambda x: x.get('end') == '2027-04-14', timeout=5)
            check(tm.get('end') == '2027-04-14' and tm.get('nights') == 8 and dd.get('a') == 'Apr 6–14', 'the dates lock moves the end to Apr 14: ' + str((dd.get('a'), tm.get('end'), tm.get('nights'))))
            wd = wait_doc('decisions/when', lambda x: '8 nights' in str(x.get('a')), timeout=5)
            check('8 nights' in str(wd.get('a')) and (wd.get('lock') or {}).get('prop') != 'pl-when-1', 'and the when lock follows: ' + str(wd.get('a')))
        else:
            wd = wait_doc('decisions/when', lambda x: (x.get('lock') or {}).get('prop') != 'pl-when-1', timeout=5)
            tm = wait_doc('trip/main', lambda x: x.get('nights') == 8, timeout=5)
            check('8 nights' in str(wd.get('a')) and tm.get('nights') == 8, 'no dates: the when lock takes 8 nights: ' + str((wd.get('a'), tm.get('nights'))))
        pg.wait_for_timeout(600)
        check(pg.locator('[data-nights-fit]').count() == 0, 'and the question goes away')
        check(pg.locator('.toast button', has_text='Undo').count() == 1, 'with an Undo')
        finish(pg, 'r3-nights')

    # 3. reopen: the plan that stands, the newest card per person; our picks wait under More options
    d = planned(dates=False, extra={
        'picks/' + SAM: {'cities': {'tokyo': {'name': 'Tokyo', 'lat': 35.68, 'lng': 139.76, 'nights': 3}, 'kyoto': {'name': 'Kyoto', 'lat': 35.01, 'lng': 135.76, 'nights': 4}}},
        'picks/' + ALEX: {'cities': {'tokyo': {'name': 'Tokyo', 'lat': 35.68, 'lng': 139.76, 'nights': 3}, 'osaka': {'name': 'Osaka', 'lat': 34.7, 'lng': 135.5, 'nights': 3}}},
        'props/pa1': {'dec': 'route', 'by': ALEX, 'at': 20, 'payload': {'legs': legs(('Tokyo', 4), ('Osaka', 6))}, 'in': {ALEX: 20}},
        'props/pa2': {'dec': 'route', 'by': ALEX, 'at': 30, 'payload': {'legs': legs(('Tokyo', 5), ('Osaka', 5))}, 'in': {ALEX: 30}},
        'props/ps1': {'dec': 'route', 'by': SAM, 'at': 25, 'payload': {'legs': legs(('Tokyo', 2), ('Kyoto', 8))}, 'in': {}},
        'props/plx1': {'dec': 'route', 'by': 'planner', 'at': 3, 'label': 'Fewest moves', 'payload': {'legs': legs(('Tokyo', 5), ('Kyoto', 5))}, 'in': {ALEX: 3}},
        'props/plx2': {'dec': 'route', 'by': 'planner', 'at': 2, 'label': 'See more', 'payload': {'legs': legs(('Tokyo', 2), ('Hakone', 2), ('Kyoto', 6))}, 'in': {ALEX: 2}},
    })
    reset(d)
    pg = open6(b, w, hash_='#d/route')
    pg.wait_for_selector('[data-prop="r1"].locked')
    rpc('put_doc', 'props/r1', {'in': {SAM: None, ALEX: None}}, mode='merge')
    rpc('put_doc', 'decisions/route', {'lock': None, 'a': ''}, mode='merge')
    wait_doc('decisions/route', lambda x: not x.get('lock'), timeout=5)
    pg.wait_for_timeout(1200)
    ids = pg.locator('.car .pcard').evaluate_all('els => els.map(e => e.dataset.prop)')
    check(ids[:1] == ['r1'] and set(ids[1:]) == {'pa2', 'ps1'} and len(ids) == 3, 'reopened: the plan that stands, then the newest card per person: ' + str(ids))
    check(pg.locator('.car [data-prop="r1"] .pc-t').inner_text() == 'The plan now', 'the standing plan says so')
    check(pg.locator('.car .pcard.planner').count() == 0, 'our picks are not in the carousel')
    check('more options' in pg.locator('[data-panel="route"] .pfold-b').inner_text(), 'they wait under More options: ' + pg.locator('[data-panel="route"] .pfold-b').inner_text())
    finish(pg, 'r3-reopen')

    # 6. one "Our pick" per carousel; after Suggest this the carousel goes to the new card
    d = fresh(extra={
        'props/plx1': {'dec': 'route', 'by': 'planner', 'at': 3, 'label': 'Fewest moves', 'payload': {'legs': legs(('Tokyo', 5), ('Kyoto', 5))}, 'in': {ALEX: 3}},
        'props/plx2': {'dec': 'route', 'by': 'planner', 'at': 2, 'label': 'See more', 'payload': {'legs': legs(('Tokyo', 2), ('Hakone', 2), ('Kyoto', 6))}, 'in': {ALEX: 2}},
    })
    reset(d)
    pg = open6(b, w, hash_='#d/route')
    pg.wait_for_selector('.car [data-prop="plx2"]')
    picks = [x.lower() for x in pg.locator('.car .pc-pick').all_inner_texts()]
    check(picks.count('our pick') == 1 and len(picks) == 2, 'one "Our pick" in the carousel, the other is another idea: ' + str(picks))
    check(pg.locator('.car .pc-t', has_text='Our pick').count() == 0, 'and no second "Our pick" as a title')
    tap(pg, pg.locator('.car [data-prop="plx2"] .pc-change'))
    pg.wait_for_selector('[data-edit-sheet]')
    pg.locator('.es-list li[data-leg="Kyoto"] button[aria-label^="One more night"]').click()
    tap(pg, '.es-foot .btn')
    pg.wait_for_timeout(1500)
    foc = pg.locator('.car .pcard.focus')
    mine = foc.get_attribute('data-prop') if foc.count() else ''
    by = docs().get('props/' + (mine or 'x'), {}).get('by')
    check(by == SAM and mine not in ('plx1', 'plx2'), 'after Suggest this the carousel is on the new card: ' + str(mine))
    vis = pg.evaluate("() => { const c = document.querySelector('.car').getBoundingClientRect(), f = document.querySelector('.car .pcard.focus').getBoundingClientRect(); return f.left >= c.left - 2 && f.right <= c.right + 2 }")
    check(vis, 'and it is the one in view')
    finish(pg, 'r3-carousel')


# ---------------------------------------------------------------- A-F: save a spot, photos, stays, the tab bar, When, Chat
AIRBNB = """Reservation confirmed
You're going to Tokyo!
Shibuya Loft Apartment
Check-in
Tue, Apr 6
4:00 PM
Checkout
Fri, Apr 9
11:00 AM
Address
2-1 Dogenzaka, Shibuya-ku, Tokyo
Confirmation code
HMXYZ98765
Total (USD) $612.40
https://www.airbnb.com/rooms/555"""


def batch_af(b, w):
    tag = str(w)
    print(f'\n== A-F at {w}px ==')
    # D. the tab bar: Trip · Days · (+) · Wallet · Chat
    reset(planned(extra={'decisions/q01': {'q': 'When are we going?', 'a': '', 'order': 10}, 'decisions/q03': {'q': 'What’s our budget each?', 'a': '$3k', 'order': 30}}))
    pg = open6(b, w)
    if w < 700:
        boxes = [pg.locator(sel).bounding_box() for sel in ('.tab.t0', '.tab.t1', '.tab-plus', '.tab.t2', '.tab.t3')]
        labels = [pg.locator(f'.tab.t{i} .tab-l').inner_text() for i in range(4)]
        check(labels == ['Trip', 'Days', 'Wallet', 'Chat'], 'tabs: ' + str(labels))
        xs = [round(x['x'] + x['width'] / 2) for x in boxes]
        check(xs == sorted(xs) and abs(xs[2] - w / 2) <= 1, f'Trip · Days · (+) · Wallet · Chat, the + exactly centred: {xs}')
        ws = [round(boxes[i]['width']) for i in (0, 1, 3, 4)]
        check(max(ws) - min(ws) <= 1, 'equal widths: ' + str(ws))
        shot(pg, f'af-tabbar-{tag}')

    # A. save a spot: suggestions, a preview, the nearest stop, nothing written until Save
    tap(pg, '.tab-plus')
    pg.locator('.capture input').first.fill('Fushimi')
    pg.wait_for_selector('[data-sp-sug] .ps-row', timeout=5000)
    tap(pg, pg.locator('[data-sp-sug] .ps-row', has_text='Fushimi Inari'))
    pg.wait_for_selector('[data-spot-preview]')
    pv = pg.locator('[data-spot-preview]').inner_text()
    check('Fushimi Inari Taisha' in pv and 'Website' in pv and 'Google Maps' in pv and pg.locator('[data-spot-preview] img').count() == 1, 'the preview: name, photo, links')
    check(re.search(r'Near Kyoto · \d+ km', pv) is not None, 'with the nearest stop: ' + (pg.locator('[data-near]').inner_text() if pg.locator('[data-near]').count() else '?'))
    check(not any(k.startswith('places/') for k in docs()), 'nothing is saved before Save')
    tap(pg, '[data-spot-preview] [data-save]')
    pl = wait_doc('places/x', lambda x: True, timeout=0.5)
    pl = next((v for k, v in docs().items() if k.startswith('places/') and v.get('name') == 'Fushimi Inari Taisha'), {})
    for _ in range(20):
        if pl: break
        pg.wait_for_timeout(150); pl = next((v for k, v in docs().items() if k.startswith('places/') and v.get('name') == 'Fushimi Inari Taisha'), {})
    check(pl.get('city') == 'Kyoto' and pl.get('placeId') == 'poi_fushimi' and pl.get('website') and pl.get('mapsUrl') and 'lat' in pl, 'saved to Kyoto with placeId, lat/lng, website and Maps link: ' + str({k: pl.get(k) for k in ('city', 'placeId', 'website')}))
    if w < 700:
        shot(pg, f'af-saved-{tag}')
    # far from every stop
    tap(pg, '.tab-plus')
    pg.locator('.capture input').first.fill('hike Mount Fuji')
    pg.wait_for_selector('[data-sp-sug] .ps-row', timeout=5000)
    tap(pg, pg.locator('[data-sp-sug] .ps-row', has_text='Mount Fuji'))
    pg.wait_for_selector('[data-far]')
    far = pg.locator('[data-far]').inner_text()
    check('Not near any stop on your route. Closest: Tokyo' in far, 'far away, said calmly: ' + far.splitlines()[0])
    check('Add as a day trip from Tokyo' in far and 'Add Fujinomiya as a stop' in far and 'Save to Somewhere in' in far, 'with three ways to keep it')
    check('Japan’s highest mountain' in pg.locator('[data-spot-preview]').inner_text(), 'and the summary from Google')
    if w < 700:
        shot(pg, f'af-far-{tag}')
    tap(pg, pg.locator('[data-far] .btn', has_text='Add Fujinomiya as a stop'))
    pr = None
    for _ in range(25):
        pr = next((v for k, v in docs().items() if k.startswith('props/') and v.get('dec') == 'route' and any(l.get('name') == 'Fujinomiya' for l in v.get('payload', {}).get('legs', []))), None)
        if pr: break
        pg.wait_for_timeout(150)
    check(pr is not None and pr.get('by') == SAM, 'a route card with Fujinomiya added, for Alex to say yes to')
    fuji = next((v for k, v in docs().items() if k.startswith('places/') and v.get('name') == 'Mount Fuji'), {})
    check(fuji.get('city') == 'Fujinomiya' and fuji.get('summary'), 'and Mount Fuji saved there, with its summary')
    finish(pg, 'af-spot')

    # B. photos on spot cards: a spot without a placeId gets one, once; tap for the detail sheet
    d = planned(extra={'places/old1': {'name': 'Kinkaku-ji', 'city': 'Kyoto', 'type': 'Historic', 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}, 'order': 10}})
    reset(d)
    pg = open6(b, w, hash_='#d/spots/kyoto')
    pg.wait_for_selector('.dcard.front .sphoto.on img', timeout=8000)
    check(True, 'the vote deck shows a photo')
    check(pg.locator('.dcard.front .ph-by').count() == 1 and 'Photo:' in pg.locator('.dcard.front .ph-by').inner_text(), 'credited to its author')
    o = wait_doc('places/old1', lambda x: x.get('placeId'), timeout=5)
    check(bool(o.get('placeId')), 'an old spot gets its placeId, found once: ' + str(o.get('placeId')))
    check(not any('url' in str(v.get('photo', '')) for k, v in docs().items() if k.startswith('places/')), 'no photo URL is stored')
    if w < 700:
        shot(pg, f'af-deck-{tag}')
    pg.locator('.dcard.front .sphoto-b').evaluate('el => el.click()')
    pg.wait_for_selector('[data-spot-sheet]')
    check('Google Maps and reviews' in pg.locator('[data-spot-sheet]').inner_text(), 'tapping the photo opens the detail sheet')
    tap(pg, '[data-more-photos]')
    pg.wait_for_selector('.sp-more img')
    check(pg.locator('.sp-more img').count() >= 1, 'with more photos on tap')
    finish(pg, 'af-photos')

    # C. stays: Hotel or Airbnb, and Add your booking from a pasted confirmation
    reset(planned())
    pg = open6(b, w, hash_='#d/stays/tokyo')
    if pg.locator('.row6 .link', has_text='Skip to places').count():
        tap(pg, pg.locator('.row6 .link', has_text='Skip to places'))
    pg.wait_for_selector('[data-stay-kind]')
    tap(pg, pg.locator('[data-stay-kind] button', has_text='Airbnb'))
    href = pg.locator('[data-airbnb]').get_attribute('href')
    check('airbnb.com/s/' in href and 'checkin=2027-04-06' in href and 'adults=' in href, 'Airbnb: a link with the dates and guests: ' + href)
    tap(pg, '[data-add-booking]')
    pg.wait_for_selector('[data-booking-sheet]')
    pg.locator('[data-booking-sheet] textarea').fill(AIRBNB)
    pg.wait_for_timeout(200)
    vals = {n: pg.locator(f'[data-booking-sheet] input[name="{n}"]').input_value() for n in ('bname', 'bfrom', 'bto', 'bamount', 'bcur', 'bcode', 'btime', 'burl')}
    check(vals['bfrom'] == '2027-04-06' and vals['bto'] == '2027-04-09' and vals['bcode'] == 'HMXYZ98765' and vals['bamount'] == '612.4' and vals['bcur'] == 'USD' and vals['btime'] == '4:00 PM', 'the paste fills in what it can: ' + str(vals))
    pg.locator('[data-booking-sheet] input[name="bname"]').fill('Shibuya Loft Apartment')
    if w < 700:
        shot(pg, f'af-paste-{tag}')
    tap(pg, '[data-booking-sheet] .btn.pri')
    bk = wait_doc('bookings/lodging-tokyo', lambda x: x.get('status') == 'booked', timeout=5)
    check(bk.get('name') == 'Shibuya Loft Apartment' and bk.get('code') == 'HMXYZ98765' and bk.get('kind') == 'airbnb' and bk.get('cost') == 612.4, 'saved as booked: ' + str({k: bk.get(k) for k in ('name', 'code', 'kind', 'cost')}))
    dl = wait_doc('decisions/stay:tokyo', lambda x: (x.get('lock') or {}).get('prop'), timeout=5)
    check(bool((dl.get('lock') or {}).get('prop')), 'and it is the stay for Tokyo now')
    pg.wait_for_selector('[data-panel="stays"] [data-booked-stay]', timeout=5000)
    check('HMXYZ98765' in pg.locator('[data-panel="stays"] [data-booked-stay]').inner_text(), 'a booked stay card on the stop')
    if w < 700:
        shot(pg, f'af-booked-{tag}')
    tap(pg, '.tab.t2')
    pg.wait_for_selector('[data-wallet-stays] [data-booked-stay]', timeout=5000)
    check('Shibuya Loft Apartment' in pg.locator('[data-wallet-stays]').inner_text(), 'and in Wallet')
    finish(pg, 'af-stays')

    # E. When: your own pick first, our season ideas only on Suggestions
    reset(fresh(when=False))
    pg = open6(b, w, hash_='#d/when')
    pg.wait_for_selector('[data-when-pick]')
    pg.wait_for_timeout(800)
    first = pg.locator('[data-panel="when"] > *:not(.drift)').evaluate_all('els => els.map(e => e.matches("[data-when-pick]") ? "pick" : e.className)')
    check(pg.locator('[data-panel="when"] .pcard.planner').count() == 0, 'no season cards until you ask')
    check(first.index('pick') <= 1, 'the month and nights picker is the top option: ' + str(first[:3]))
    tap(pg, '[data-suggestions]')
    pg.wait_for_selector('[data-panel="when"] .pcard.planner')
    check(pg.locator('[data-panel="when"] .pcard.planner').count() >= 1, 'Suggestions shows them')
    if w < 700:
        shot(pg, f'af-when-{tag}')
    finish(pg, 'af-when')

    # F. Chat: messages, @mentions, polls, live; seeded questions nobody answered stay hidden
    reset(planned(extra={'decisions/q01': {'q': 'When are we going?', 'a': '', 'order': 10}, 'decisions/q03': {'q': 'What’s our budget each?', 'a': '$3k', 'order': 30}}))
    sam = open6(b, w); alex = open6(b, w, me=ALEX)
    tap(sam, '.tabbar a[href="#chat"]'); tap(alex, '.tabbar a[href="#chat"]')
    sam.wait_for_selector('[data-chat]'); alex.wait_for_selector('[data-chat]')
    t = sam.locator('[data-chat]').inner_text()
    check('What’s our budget each?' in t and '$3k' in t, 'an answered question shows as a past poll')
    check('When are we going?' not in t, 'a seeded question nobody answered stays hidden (not deleted): ' + str('decisions/q01' in docs()))
    check(sam.locator('.t6-foot', has_text='open question').count() == 0, 'no "open questions" link anywhere')
    sam.locator('[data-chat-input]').fill('Ramen night in Osaka? @Al')
    check(sam.locator('.cat .chip', has_text='@Alex').count() == 1, 'typing @ offers Alex')
    tap(sam, sam.locator('.cat .chip', has_text='@Alex'))
    tap(sam, '.cin .btn.pri')
    m = None
    for _ in range(25):
        m = next((v for k, v in docs().items() if k.startswith('chat/') and 'Ramen' in v.get('text', '')), None)
        if m: break
        sam.wait_for_timeout(150)
    check(m is not None and m.get('mentions') == [ALEX], 'the message is saved with the mention: ' + str(m and m.get('text')))
    alex.wait_for_selector('.cmsg-t:has-text("Ramen night")', timeout=8000)
    check(alex.locator('.cmsg-t .mention').count() >= 1, 'Alex sees it live, with the mention in bold')
    tap(sam, '[data-poll-open]')
    sam.locator('[data-poll-form] input').nth(0).fill('Hakone: ryokan or hotel?')
    sam.locator('[data-poll-form] input').nth(1).fill('Ryokan')
    sam.locator('[data-poll-form] input').nth(2).fill('Hotel')
    sam.locator('[data-poll-form] select').select_option('stays')
    tap(sam, '[data-poll-form] .btn.pri')
    alex.wait_for_selector('.cpoll .poll-o:has-text("Ryokan")', timeout=8000)
    tap(alex, alex.locator('.cpoll .poll-o', has_text='Ryokan'))
    q = None
    for _ in range(25):
        q = next((v for k, v in docs().items() if k.startswith('decisions/q') and v.get('q') == 'Hakone: ryokan or hotel?'), None)
        if q and (q.get('votes') or {}).get(ALEX) == 0: break
        alex.wait_for_timeout(150)
    check(q is not None and q.get('dec') == 'stays' and (q.get('votes') or {}).get(ALEX) == 0, 'a poll in chat, linked to Stays, with live votes')
    sam.wait_for_selector('.cpoll .poll-o.on, .cpoll .avatar', timeout=6000)
    if w < 700:
        shot(sam, f'af-chat-{tag}')
    finish(alex, 'af-chat-alex'); finish(sam, 'af-chat')


# ---------------------------------------------------------------- the benchmark list: ADOPT 1-10, CUT, review checks
def bench(b, w):
    tag = str(w)
    print(f'\n== benchmark adopt and cut at {w}px ==')
    d = planned(extra={'places/k1': {'name': 'Kinkaku-ji', 'city': 'Kyoto', 'type': 'Historic', 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}, 'order': 10, 'placeId': 'poi_fushimi'}})
    reset(d)
    pg = open6(b, w, hash_='#d/route')
    # CUT: rail holds decisions only, no footer, one verb on a locked card
    steps = pg.locator('.rail .chip6').evaluate_all('els => els.map(e => e.dataset.step)')
    check('days' not in steps and 'book' not in steps, 'the rail holds decisions only: ' + str(steps))
    check(pg.locator('.t6-foot').count() == 0, 'no footer line under the panel')
    check(pg.locator('[data-prop="r1"] .pc-reopen').count() == 0 and pg.locator('[data-prop="r1"] .pc-change').count() == 1, 'a locked card has one verb: Change it')
    check(pg.locator('.tabbar .tab:not(.tab-set)').count() == 4 and pg.locator('.tabbar .tab-plus').count() == 1, 'five items in the bottom bar, no More menu')
    # ADOPT 8: proposals and locks live in Chat; a card's comment button opens Chat at that card
    tap(pg, pg.locator('[data-prop="r1"] .pc-talk'))
    pg.wait_for_selector('[data-chat] [data-chat-card="r1"]', timeout=6000)
    check(pg.locator('[data-chat] [data-sys]', has_text='locked in').count() >= 1, 'locks show as grey lines in Chat')
    check(pg.locator('[data-chat] [data-chat-card="r1"] .pcard').count() == 1, 'the card is in Chat, and the comment button opened it there')
    # ADOPT 9: paste a Google Maps link into (+)
    tap(pg, '.tab-plus')
    pg.locator('.capture input').first.fill('https://www.google.com/maps/place/Tokyo+Skytree/@35.71,139.81,17z')
    pg.wait_for_selector('[data-spot-preview]', timeout=6000)
    check('Near Tokyo' in pg.locator('[data-spot-preview]').inner_text() and docs() and not any(k.startswith('places/') and v.get('city') == 'Tokyo' and v.get('by') == SAM for k, v in docs().items()), 'a Google Maps link goes straight to the preview (one Text Search), near Tokyo, nothing saved yet')
    # ADOPT 1: Saved to Tokyo · View in Days · Undo, and you stay where you were
    tap(pg, '[data-spot-preview] [data-save]')
    pg.wait_for_selector('.toast', timeout=4000)
    t = pg.locator('.toast').last.inner_text()
    check('Saved to Tokyo' in t and 'View in Days' in t and 'Undo' in t, 'the save toast: ' + ' '.join(t.split()))
    check(pg.locator('[data-chat]').count() == 1, 'and you stay where you saved from')
    tap(pg, pg.locator('.toast button', has_text='Undo'))
    pg.wait_for_timeout(800)
    check(not any(v.get('name') == 'Tokyo Skytree' for k, v in docs().items() if k.startswith('places/')), 'Undo deletes the spot')
    # a Booking link becomes a stay card on a stop
    tap(pg, '.tab-plus')
    pg.locator('.capture input').first.fill('https://www.booking.com/hotel/jp/hotel-kanra-kyoto.html')
    pg.wait_for_selector('[data-pasted-stay]')
    tap(pg, pg.locator('[data-pasted-stay] .chip', has_text='Kyoto'))
    tap(pg, '[data-pasted-stay] .btn.pri')
    pr = None
    for _ in range(20):
        pr = next((v for k, v in docs().items() if k.startswith('props/') and v.get('dec') == 'stay:kyoto'), None)
        if pr: break
        pg.wait_for_timeout(150)
    check(pr is not None and pr['payload'].get('name') == 'Hotel Kanra Kyoto' and 'booking.com' in pr['payload'].get('url', ''), 'a Booking link becomes a stay card for Kyoto: ' + str(pr and pr['payload'].get('name')))
    finish(pg, 'bench-a')

    # Spots: one counter. Days: no second stay decision, no second Save a spot. Wallet: no form controls.
    pg = open6(b, w, hash_='#d/spots/kyoto')
    check(re.match(r'^\d+ left in Kyoto$', pg.locator('[data-spots-sum]').inner_text().strip()) is not None, 'Spots: one counter: ' + pg.locator('[data-spots-sum]').inner_text())
    tap(pg, '.tabbar a[href="#days"]'); pg.wait_for_selector('[data-spots]')
    check('Where are you sleeping?' not in pg.locator('.canvas').inner_text() and pg.locator('[data-spots] .btn', has_text='Save a spot').count() == 0, 'Days: no stay question, no second Save a spot')
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.blist6')
    check(pg.locator('.blist6 select, .blist6 input').count() == 0, 'Wallet: no selects or bare inputs in the list')
    check(pg.locator('.blist6 .bsteps').count() >= 1 and 'To book' in pg.locator('.blist6 .bsteps').first.inner_text(), 'each booking has a status line')
    row = pg.locator('.brow6', has=pg.locator('[data-advance]')).first
    key = row.get_attribute('data-key')
    tap(pg, row.locator('[data-advance]'))
    check(wait_doc('bookings/' + key, lambda x: x.get('owner') == SAM).get('owner') == SAM, 'one button moves it on: I’ll book it')
    if w < 700:
        shot(pg, f'bench-wallet-{tag}')
    # ADOPT 10: offline Wallet shows codes and says so; writes wait
    pg.context.set_offline(True)
    pg.evaluate("window.dispatchEvent(new Event('offline'))")
    pg.wait_for_selector('[data-offline-line]', timeout=6000)
    check('Offline' in pg.locator('[data-offline-line]').inner_text(), 'offline: ' + pg.locator('[data-offline-line]').inner_text())
    pg.context.set_offline(False)
    finish(pg, 'bench-b')

    # ADOPT 7: from 48h before the first flight, the trip opens on Today with one Plan chip
    start = (datetime.date.today() + datetime.timedelta(days=1)).isoformat(); end = (datetime.date.today() + datetime.timedelta(days=11)).isoformat()
    d = planned(dates=False, extra={'flights/f1': {'from': 'SFO', 'to': 'HND', 'date': start, 'departTime': '11:05', 'airline': 'ANA', 'number': 'NH7', 'code': 'QX7P2L', 'bookedBy': SAM, 'order': 0}})
    d['trip/main'].update({'start': start, 'end': end, 'length': 'dates'})
    d['props/d1'] = {'dec': 'dates', 'by': SAM, 'at': 7, 'payload': {'start': start, 'end': end}, 'in': {SAM: 7, ALEX: 8}}
    d['decisions/dates'] = {'q': 'Which dates exactly?', 'a': 'x', 'order': 902, 'by': ALEX, 'at': 8, 'lock': {'prop': 'd1', 'at': 8, 'by': ALEX, 'method': 'all'}}
    reset(d)
    pg = open6(b, w)
    check(step(pg) == 'today', 'a day before the flight, the trip opens on Today: ' + str(step(pg)))
    check(pg.locator('.chip6[data-step="plan"]').count() == 1 and pg.locator('.rail .chip6').count() == 2, 'the rail folds to Today and one Plan chip')
    check('QX7P2L' in pg.locator('[data-next-flight]').inner_text(), 'with the next flight and its code')
    if w < 700:
        shot(pg, f'bench-today-{tag}')
    tap(pg, '.chip6[data-step="plan"]')
    check(pg.locator('.rail .chip6[data-step="route"]').count() == 1, 'planning is one tap away')
    finish(pg, 'bench-today')

    # ADOPT 3: the stay link-out says what it fills in
    reset(planned())
    pg = open6(b, w, hash_='#d/stays/tokyo')
    if pg.locator('.row6 .link', has_text='Skip to places').count():
        tap(pg, pg.locator('.row6 .link', has_text='Skip to places'))
    pg.wait_for_selector('[data-handoff]')
    h = pg.locator('[data-handoff]').inner_text()
    check('Tokyo' in h and 'Apr 6 to Apr 9' in h.replace('Apr 6 to Apr 9', 'Apr 6 to Apr 9') and 'guests' in h and 'prices may differ' in h, 'the link-out says what is prefilled: ' + h)
    finish(pg, 'bench-stays')

# ---------------------------------------------------------------- the live trip, as it is today (v6.4 final review)
def ship(b, w):
    """The real trip's snapshot: nothing is written on load, a vote can only be taken back on purpose, and the
    carried-over data reads sensibly (no ages from 1970, no repeated no-dates line)."""
    import copy, json, os
    tag = str(w)
    print(f'\n== the live trip, final review at {w}px ==')
    live = json.load(open(os.path.join(ROOT, 'tests/fixtures/live-v2.json')))
    live['config/maps'] = {'apiKey': 'test-maps-key'}
    live['places/p02']['votes'] = {SAM: 'yes'}; live['places/p04']['votes'] = {SAM: 'pass'}
    reset(copy.deepcopy(live))
    writes = lambda: [l for l in log() if l.get('fn') in ('put_doc', 'delete_doc')]
    pg = open_page(b, w, height=664 if w < 700 else None); PUMP.append(pg)
    pg.wait_for_selector('.trip6', timeout=15000); pg.wait_for_timeout(2500)
    check(writes() == [] and docs() == live, 'opening the live trip writes nothing: ' + str(writes()))
    check(not re.search(r'\d{3,}d\b', pg.locator('[data-panel]').first.inner_text()), 'a carried-over card shows no age counted from 1970')
    # the swipe deck: answering the same way keeps the vote, and never clears it
    go_step(pg, 'spots')
    front = pg.locator('.dcard.front').get_attribute('data-id')
    rpc('put_doc', 'places/' + front, {'votes': {SAM: 'yes'}}, by=SAM); pg.wait_for_timeout(700)
    n0 = len(writes())
    tap(pg, '.dbtn.yes'); pg.wait_for_timeout(600)
    check(docs()['places/' + front]['votes'].get(SAM) == 'yes' and len([x for x in writes()[n0:] if x['path'] == 'places/' + front and x['mode'] == 'update']) == 0, 'deck: Yes on a spot you already said yes to keeps the yes (no write)')
    front = pg.locator('.dcard.front').get_attribute('data-id')
    rpc('put_doc', 'places/' + front, {'votes': {SAM: 'pass'}}, by=SAM); pg.wait_for_timeout(700)
    pg.locator('.dcard.front').scroll_into_view_if_needed(); box = pg.locator('.dcard.front .dcard-b').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx - 70, cy, steps=4); pg.mouse.move(cx - 170, cy, steps=4); pg.mouse.up()
    pg.wait_for_timeout(700)
    check(docs()['places/' + front]['votes'].get(SAM) == 'pass' and pg.locator('.dcard.front').get_attribute('data-id') != front, 'deck: swiping left on a spot you already passed keeps the pass')
    # the Spots list: tapping your own answer keeps it; taking it back is a named action with an Undo
    tap(pg, '.tabbar a[href="#days"]'); pg.wait_for_selector('[data-spots]')
    check(pg.locator('.btn.pri:visible').count() == 1, 'Days: one filled button: ' + str(pg.locator('.btn.pri:visible').all_inner_texts()))
    tap(pg, '.spots-main'); pg.wait_for_selector('.sheet .prow[data-id="p02"]')
    for pid, v in (('p02', 'yes'), ('p04', 'pass')):
        tap(pg, f'.sheet .prow[data-id="{pid}"] .seg button.{v}'); pg.wait_for_timeout(400)
        check(docs()['places/' + pid]['votes'].get(SAM) == v, f'list: tapping your own {v} again keeps it')
    tap(pg, '.sheet .prow[data-id="p02"] .seg button.maybe')
    check(wait_doc('places/p02', lambda x: x['votes'].get(SAM) == 'maybe')['votes'].get(SAM) == 'maybe', 'list: a different answer changes the vote')
    tap(pg, '.sheet .prow[data-id="p02"] .prow-name'); tap(pg, '.sheet .prow[data-id="p02"] .menu .icon-btn')
    tap(pg, pg.locator('.sheet .prow[data-id="p02"] .menu-pop button', has_text='Take back my vote'))
    check(not wait_doc('places/p02', lambda x: not x['votes'].get(SAM))['votes'].get(SAM), 'list: Take back my vote clears it, on purpose')
    tap(pg, pg.locator('.toast button', has_text='Undo'))
    check(wait_doc('places/p02', lambda x: x['votes'].get(SAM) == 'maybe')['votes'].get(SAM) == 'maybe', 'and Undo puts it back')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # Wallet with no dates: one line about dates, not one per row
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.blist6')
    wl = pg.locator('.blist6').inner_text()
    check('Set your dates' not in wl and wl.count('Pick dates to see deadlines') == 1 and pg.locator('.blist6 .brow6').count() >= 5, 'Wallet, no dates yet: one "Pick dates to see deadlines", no line repeated per row')
    # Chat: an answered question from before chat existed has no date from 1969
    tap(pg, '.tabbar a[href="#chat"]'); pg.wait_for_selector('[data-chat]')
    check(pg.locator('[data-past-poll]').count() == 2 and pg.locator('.cday').count() == 0, 'Chat: old answered questions show without a made-up date')
    if w < 700:
        shot(pg, f'ship-chat-{tag}')
    # the service worker keeps the whole shell from the first visit, so the app opens with no connection
    pg.evaluate("navigator.serviceWorker.ready"); pg.wait_for_timeout(1200)
    kept = pg.evaluate("(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(k + ' ' + new URL(r.url).pathname); return out })()")
    check(any(x.endswith('.js') and '/assets/' in x for x in kept) and any(x.endswith('.css') for x in kept) and all(x.startswith('trip-planner-shell-') for x in kept), 'first visit: page, script and styles are kept for offline: ' + str(len(kept)) + ' files')
    pg.context.set_offline(True); offline(True)
    try:
        pg.reload(); pg.wait_for_selector('.tabbar', timeout=10000)
        tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('[data-offline-line]', timeout=6000)
        check(pg.locator('.blist6 .brow6').count() >= 5, 'reloaded with no connection: the app opens and Wallet shows the saved trip')
    except Exception as e:
        check(False, 'reloaded with no connection: ' + str(e).splitlines()[0][:160])
    finally:
        offline(False); pg.context.set_offline(False)
    pg.errors[:] = [e for e in pg.errors if 'offline' not in e.lower() and 'fetch' not in e.lower() and 'network' not in e.lower()]
    finish(pg, 'ship')


SCENARIOS = [decide, solo, resume, flights_stays, migrate, spots_wallet, start, invite, reduced, review, final, round3, batch_af, bench, ship]

if __name__ == '__main__':
    start_server()
    names = [a for a in ONLY if not a.isdigit()]
    widths = [int(a) for a in ONLY if a.isdigit()] or [390, 1200]
    with sync_playwright() as p:
        b = p.chromium.launch()
        for w in widths:
            for fn in SCENARIOS:
                if names and fn.__name__ not in names:
                    continue
                try:
                    fn(b, w)
                except Exception as e:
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
    print(f'\n{len(shots)} screenshots in /tmp/v6-*.png')
    if errs:
        print('PAGE ERRORS:'); [print('  ', e) for e in errs[:20]]
    print('FAILED: ' + str(len(fails)) if fails else 'ALL CHECKS PASSED')
    [print('  -', f) for f in fails]
    sys.exit(1 if fails or errs else 0)
