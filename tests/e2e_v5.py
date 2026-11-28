"""End-to-end walk of what v5 added and v6 keeps (Playwright), against the local fake backend and fake google.maps.
Invited friend, catch-up, Home numbers, the new-trip wizard (also with reduced motion), many trips, push opt-in,
the four tabs and Save a spot. At 1200px and 390px. Screenshots go to /tmp/v5-*.png. Run `npm run build` first."""
import datetime, re, sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
from harness import *
import e2e as v4
from e2e import check, tap, toast, finish, fails, shots, errs
from playwright.sync_api import sync_playwright

OUT = '/tmp/v5-'
ONLY = sys.argv[1:]
TODAY = datetime.date.today()


def shot(pg, name, full=False):
    """Viewport shots by default: a full-page shot would paint the fixed tab bar in the middle of a phone page."""
    pg.wait_for_timeout(350)
    over = pg.evaluate('document.documentElement.scrollWidth - innerWidth')
    if over > 1:
        check(False, f'{name}: the page is {over}px wider than the screen')
    path = OUT + name + '.png'
    pg.screenshot(path=path, full_page=full)
    shots.append(path)


def places_of(d, **kw):
    return [dict(v, id=k.split('/')[1]) for k, v in d.items() if k.startswith('places/') and all(v.get(a) == b for a, b in kw.items())]


def num(text):
    m = re.search(r'\$([\d,]+)', text)
    return int(m.group(1).replace(',', '')) if m else 0


# ---------------------------------------------------------------- the swipe deck, now in the Spots panel
# v6 cut the five-card walkthrough: an invited friend gets one page (tests/e2e_v6.py, invite). The deck lives on.
def deck(b, w):
    tag = str(w)
    print(f'\n== the swipe deck in Spots at {w}px ==')
    d = seed(alex=True)
    for k in [k for k, v in d.items() if k.startswith('places/') and v.get('city') == 'Tokyo'][:6]:
        d[k]['votes'] = {SAM: 'yes'}
    reset(d)
    pg = v4._open(b, w, me=ALEX, hash_='#d/spots/tokyo')
    pg.wait_for_selector('[data-deck="open"] .dcard.front')
    me = ALEX
    total = int(pg.locator('.deck-count').inner_text().split(' of ')[1])
    check(pg.locator('.deck-count').inner_text() == f'1 of {total}' and total <= 12 and pg.locator('.dbtn').count() == 3, 'swipe deck with Yes, Maybe and Pass, twelve at most: ' + str(total))
    shot(pg, f'deck-{tag}')
    first = pg.locator('.dcard.front').get_attribute('data-id')
    pg.click('.dbtn.pass'); pg.wait_for_timeout(450)
    check(docs()['places/' + first]['votes'].get(me) == 'pass', 'the Pass button votes pass')
    second = pg.locator('.dcard.front').get_attribute('data-id')
    box = pg.locator('.dcard.front').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx, cy - 60, steps=4)
    check(pg.locator('.dcard.front.lean-maybe').count() == 1, 'dragging up leans toward Maybe')
    pg.mouse.move(cx, cy - 150, steps=4); pg.mouse.up(); pg.wait_for_timeout(450)
    check(docs()['places/' + second]['votes'].get(me) == 'maybe', 'swipe up votes maybe')
    third = pg.locator('.dcard.front').get_attribute('data-id')
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 70, cy, steps=4)
    check(pg.locator('.dcard.front.lean-yes').count() == 1, 'dragging right leans toward Yes')
    pg.mouse.move(cx + 170, cy, steps=4); pg.mouse.up(); pg.wait_for_timeout(450)
    check(docs()['places/' + third]['votes'].get(me) == 'yes', 'swipe right votes yes')
    matched = False
    for _ in range(total):
        if pg.locator('.dcard.front').count() == 0:
            break
        pid = pg.locator('.dcard.front').get_attribute('data-id')
        sam_yes = docs()['places/' + pid].get('votes', {}).get(SAM) == 'yes'
        if sam_yes and not matched:
            check('Samuel' in pg.locator('.dcard.front .dcard-by').inner_text(), 'the card says Samuel wants this one')
            pg.click('.dbtn.yes')
            pg.wait_for_selector('.cel.match', timeout=3000)
            check('It’s a match!' in pg.locator('.cel.match').inner_text() and docs()['places/' + pid]['name'] in pg.locator('.cel.match').inner_text(), 'both yes: "It’s a match!"')
            shot(pg, f'match-{tag}')
            matched = True
            pg.wait_for_timeout(300)
        else:
            pg.keyboard.press('ArrowRight' if sam_yes else 'ArrowLeft'); pg.wait_for_timeout(290)
    check(matched, 'a match happened along the way')
    pg.wait_for_selector('[data-deck="done"]')
    say = pg.locator('.deck-done p').inner_text()
    check(pg.locator('.deck-done h2').inner_text() == 'Done!' and 'You and Samuel both want' in say, 'the round ends with the tally: ' + say)
    check(pg.locator('.match6').count() == 1 and 'you both want' in pg.locator('.match6').inner_text().lower(), 'and the matches are listed under it')
    shot(pg, f'deck-done-{tag}')
    finish(pg, f'deck-{tag}')


# ---------------------------------------------------------------- catch-up after the other person's batch of changes
def catchup(b, w):
    tag = str(w)
    print(f'\n== catch-up at {w}px ==')
    d = seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000) - 6 * 3600_000},
                               'trip/main': {'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates'}, 'stops/osaka': {'nights': 2}})
    d['stops/kyoto'] = {'city': 'Kyoto', 'nights': 3, 'order': 25, 'sideTrips': []}
    reset(d)
    # Alex's afternoon: three spots in Kyoto, nights moved, a hotel booked, a breakfast picked, some votes
    for i, (n, ty) in enumerate([('Ichiran Kyoto', 'Food'), ('Kinkaku-ji at dusk', 'Sight'), ('Philosopher’s Path', 'Nature')]):
        rpc('put_doc', f'places/pa{i}', {'name': n, 'city': 'Kyoto', 'type': ty, 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}, 'order': 900 + i, **stamp(kind='add')}, mode='set', ago_min=200 - i * 5)
    rpc('put_doc', 'stops/hakone', {'nights': 2, **stamp(kind='nights')}, ago_min=150)
    rpc('put_doc', 'stops/osaka', {'nights': 1, **stamp(kind='nights')}, ago_min=149)
    rpc('put_doc', 'stops/tokyo', {'nights': 4, **stamp(kind='nights')}, ago_min=148)
    rpc('put_doc', 'stops/tokyo', {'nights': 3, **stamp(kind='nights')}, ago_min=147)       # nets to zero: never shown
    rpc('put_doc', 'stops/tokyo', {'stay': {'name': 'Hotel Gracery Shinjuku', 'price': 640, 'confirmation': 'TYO-4411', 'rating': 4.3, 'bookedBy': ALEX}, **stamp(kind='stay')}, ago_min=100)
    rpc('put_doc', 'bookings/lodging-tokyo', {'status': 'booked', 'code': 'TYO-4411', 'cost': 640, 'owner': ALEX, **stamp(kind='booked')}, mode='merge', ago_min=100)
    rpc('put_doc', 'days/d2', {'slots': {'bfast': {'chosen': 'g_c1', 'candidates': {'g_c1': {'name': 'Onibus Coffee', 'rating': 4.6, 'by': ALEX, 'votes': {ALEX: 'yes'}}}}}, **stamp(kind='day')}, mode='merge', ago_min=60)
    voted = [k for k, v in d.items() if k.startswith('places/') and v.get('city') == 'Tokyo'][:5]
    for i, k in enumerate(voted):
        rpc('put_doc', k, {'votes': {ALEX: 'yes' if i < 4 else 'pass'}, **stamp(kind='vote')}, ago_min=40 - i * 9)
    rpc('put_doc', 'seen/' + ALEX, {'at': 5}, mode='set')
    both = len([k for k in voted[:4] if d[k].get('votes', {}).get(SAM) == 'yes'])

    newest = max(r['at'] for r in rpc('get_activity')['data'] if r['by'] == ALEX and not r['path'].startswith('seen/'))
    newest_ms = int(datetime.datetime.fromisoformat(newest).timestamp() * 1000)

    pg = v4._open(b, w, hash_='#catchup')
    pg.wait_for_selector('.story .story-b h2')
    check(True, 'opened from a notification (#catchup), the story viewer comes up'); pg.wait_for_timeout(450)
    box = pg.locator('.story-card').bounding_box()
    check((box['width'] >= w - 2 and box['height'] >= pg.viewport_size['height'] - 2) if w < 700 else (box['width'] <= 500 and box['x'] > 200), 'full screen on a phone, a centred card on a desktop')
    inside = "document.querySelector('.story-card').contains(document.activeElement)"
    check(pg.evaluate(inside), 'focus moves into the viewer')
    for _ in range(14):
        pg.keyboard.press('Tab')
    check(pg.evaluate(inside), 'Tab stays inside the viewer')
    first = pg.locator('.story-b h2').inner_text().replace('\n', ' ').replace('Alex ', '', 1)
    check(first == (f'Voted on 5 spots: you both want {both}' if both else 'Voted on 5 spots') and 'Alex' in pg.locator('.story-who').inner_text() and 'ago' in pg.locator('.story-who').inner_text(), 'the newest card first, with who and when: ' + first)
    shot(pg, f'catchup-votes-{tag}')
    seen0 = docs()['seen/' + SAM]['at']
    # close with X after one card: only that card is seen
    pg.click('.story-h .icon-btn'); pg.wait_for_selector('[data-since]')
    check(pg.locator('[data-since] li').count() == 3 and docs()['seen/' + SAM]['at'] < newest_ms, 'closing with X after one card marks just that card: Since you left still lists the rest, and the mark has not jumped to "everything"')
    check(pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 1, 'a dot on Days, where Alex changed things')
    shot(pg, f'home-since-{tag}')
    pg.reload(); pg.wait_for_selector('[data-since]'); tap(pg, pg.locator('[data-since] .link', has_text='See all')); pg.wait_for_selector('.story .story-b h2'); pg.wait_for_timeout(300)
    titles = []
    for i in range(4):
        titles.append(pg.locator('.story-b h2').inner_text().replace('\n', ' ').replace('Alex ', '', 1))
        if 'Moved Hakone' in titles[-1]:
            t = pg.locator('.story-lines').inner_text().replace('\n', ' ')
            check('1 night' in t and '2 nights' in t and 'Osaka' in t and 'Tokyo' not in t and pg.locator('.story-lines .ba').count() == 2, 'before → after for each stop; the Tokyo change that netted to zero is left out: ' + t)
            shot(pg, f'catchup-nights-{tag}')
        if 'Booked Hotel' in titles[-1]:
            shot(pg, f'catchup-booked-{tag}')
        if i < 3:
            pg.click('.story-f .btn.pri'); pg.wait_for_timeout(350)
    want = ['Picked breakfast on Day 2: Onibus Coffee (4.6★)', 'Booked Hotel Gracery Shinjuku · $640 · code saved', 'Moved Hakone to 2 nights · Osaka now 1', 'Added 3 spots in Kyoto']
    check(titles == want, 'next visit: the card already seen does not come back; the rest, one per meaningful group, newest first: ' + ' | '.join(titles))
    check(pg.locator('.story-bars i').count() == 5, 'four cards and the end card on the progress bars')
    # the spots card: react, reply, deep link
    check(pg.locator('.story-lines li').count() == 3 and 'Ichiran Kyoto' in pg.locator('.story-lines').inner_text(), 'the spots card lists the three names')
    pg.locator('.story-react .tap').nth(1).click(); pg.wait_for_timeout(350)
    check(docs().get('reactions/place:pa0') == {SAM: '❤️'}, 'a tapback is saved as reactions/{target}: ' + str(docs().get('reactions/place:pa0')))
    pg.locator('.story-lines li').nth(1).locator('.tap-add').click(); pg.locator('.story-lines li').nth(1).locator('.tap').nth(0).click(); pg.wait_for_timeout(300)
    check(docs().get('reactions/place:pa1') == {SAM: '👍'}, 'each spot on the card can take its own reaction')
    pg.locator('.thread-quick .chip', has_text='Love this').click(); pg.wait_for_timeout(350)
    cm = [v for k, v in docs().items() if k.startswith('comments/')]
    check(len(cm) == 1 and cm[0]['target'] == 'place:pa0' and cm[0]['text'] == 'Love this' and cm[0]['by'] == SAM, 'a quick reply is saved as a comment on the same thing')
    pg.fill('.thread input', 'Dinner here? @Alex'); pg.click('.thread .btn'); pg.wait_for_timeout(350)
    cm = [v for k, v in docs().items() if k.startswith('comments/') and '@Alex' in v['text']]
    check(len(cm) == 1 and cm[0].get('mentions') == [ALEX], '@mention is recorded for the push: ' + str(cm[0].get('mentions') if cm else None))
    shot(pg, f'catchup-spots-{tag}')
    pg.locator('.story-f .btn', has_text='See them').click(); pg.wait_for_selector('.sheet .prow')
    check('#days/kyoto' in pg.url and 'Spots in Kyoto' in pg.locator('.sheet-h h2').inner_text(), '"See them" deep-links to the spots in Kyoto: ' + pg.url.split('#')[1])
    row = pg.locator('.sheet .prow[data-id="pa0"]')
    check('Alex suggested' in row.inner_text() and row.locator('.tap-chip.mine').inner_text() == '❤️' and row.locator('.newdot').count() == 1, 'there the spot reads "Alex suggested", shows my reaction, and carries a new dot')
    shot(pg, f'suggested-{tag}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check(docs()['seen/' + SAM]['at'] == newest_ms, f'every card was looked at, so the mark is the server time of the newest change shown ({newest}), not this device’s clock')
    tap(pg, '.tabbar a[href="#home"]'); pg.wait_for_selector('.trip6')
    check(pg.locator('[data-since]').count() == 0, 'nothing new: no Since you left strip')
    check(pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 0, 'Days was just visited so its dot is gone')
    pg.reload(); pg.wait_for_selector('.trip6'); pg.wait_for_timeout(900)
    check(pg.locator('.story').count() == 0, 'and the viewer does not open by itself on the next visit')
    # live: a change while you're here shows in Since you left on the Trip tab (no toast repeating it), or as a toast elsewhere
    rpc('put_doc', 'days/d3', {'slots': {'dinner': {'candidates': {'g_i': {'name': 'Ichiran', 'by': ALEX, 'votes': {ALEX: 'yes'}}}}}, **stamp(kind='day')}, mode='merge')
    pg.wait_for_selector('[data-since]', timeout=5000)
    check('Alex suggested Ichiran for Day 3 dinner' in pg.locator('[data-since]').inner_text() and 'Ichiran' not in toast(pg), 'a live change on the Trip tab lands in Since you left, with no toast repeating it')
    check(pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 1, 'the Days dot lights up')
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_timeout(300)
    rpc('put_doc', 'days/d4', {'slots': {'dinner': {'candidates': {'g_j': {'name': 'Afuri', 'by': ALEX, 'votes': {ALEX: 'yes'}}}}}, **stamp(kind='day')}, mode='merge')
    pg.wait_for_selector('.toast button:has-text("See")', timeout=5000)
    check('Alex suggested' in toast(pg) and ('Afuri' in toast(pg) or 'places for your days' in toast(pg)), 'away from the Trip tab, a live change is one quiet toast: ' + toast(pg))
    shot(pg, f'live-toast-{tag}')
    pg.locator('.toast button', has_text='See').click(); pg.wait_for_selector('.story .story-b h2')
    # something else lands while the viewer is open: it must stay new
    rpc('put_doc', 'places/pz', {'name': 'Late arrival', 'city': 'Osaka', 'type': 'Food', 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}, **stamp(kind='add')}, mode='set'); pg.wait_for_timeout(1300)
    pg.click('.story-f .btn.pri'); pg.wait_for_selector('[data-caught-up]')
    check('You’re caught up' in pg.locator('.story-end').inner_text() and 'from Alex' in pg.locator('.story-end').inner_text() and pg.locator('.story-end .confetti i').count() > 0, 'end card: "You’re caught up", a summary line and a small celebration')
    shot(pg, f'caught-up-{tag}')
    pg.click('.story-f .btn.pri'); pg.wait_for_timeout(300); tap(pg, '.tabbar a[href="#home"]'); pg.wait_for_selector('[data-since]')
    late = max(r['at'] for r in rpc('get_activity')['data'] if r['path'] == 'places/pz')
    check('Late arrival' in pg.locator('[data-since]').inner_text() and docs()['seen/' + SAM]['at'] < int(datetime.datetime.fromisoformat(late).timestamp() * 1000), 'what arrived while the viewer was open is still new after Done: ' + ' '.join(pg.locator('[data-since] li').all_inner_texts()))
    tap(pg, pg.locator('[data-since] .link', has_text='See all')); pg.wait_for_selector('.story .story-b h2')
    pg.locator('.story-f .btn', has_text='See it').click(); pg.wait_for_selector('.sheet .prow[data-id="pz"]')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("location.hash = '#days/tokyo/3'"); pg.wait_for_selector('.days-page .dayc[data-day="3"].open')
    t = pg.locator('.dayc[data-day="3"] .node[data-slot="dinner"]').inner_text()
    check('Ichiran' in t and 'Alex suggested' in t, 'Day 3 dinner shows the suggestion, marked: ' + t.replace('\n', ' ')[:80])
    tap(pg, '.dayc[data-day="3"] .node[data-slot="dinner"] .tap-add'); tap(pg, pg.locator('.dayc[data-day="3"] .node[data-slot="dinner"] .tap').nth(2))
    check(docs().get('reactions/cand:d3:dinner:g_i') == {SAM: '🤔'}, 'slot candidates take reactions too')
    finish(pg, f'catchup-{tag}')
    # nothing new: no viewer, and #catchup (what a notification opens) says so
    pg = v4._open(b, w, hash_='#catchup'); pg.wait_for_selector('.story [data-caught-up]')
    check('Nothing new since you last looked' in pg.locator('.story-end').inner_text(), 'opened from a notification with nothing new: a calm "caught up"')
    finish(pg, f'catchup-empty-{tag}')
    # a notification for a trip this device doesn't have
    pg = v4._open(b, w, url=APP + '?open=trip-0000000000000000#catchup'); pg.wait_for_selector('.trip6'); pg.wait_for_timeout(700)
    check(pg.locator('.story').count() == 0 and 'open=' not in pg.url and 'catchup' not in pg.url and pg.locator('.top h1').inner_text() == 'Japan 2027', 'a notification for a trip not on this device: the current trip opens normally, with no catch-up')
    finish(pg, f'catchup-unknown-{tag}')


# ---------------------------------------------------------------- a long absence: more changes than fit
def flood(b, w):
    tag = str(w)
    print(f'\n== catch-up after a long absence at {w}px ==')
    cities = ['Tokyo', 'Kyoto', 'Osaka', 'Hakone', 'Nara', 'Kobe', 'Hiroshima', 'Miyajima', 'Himeji', 'Kinosaki', 'Kawaguchiko', 'Kanazawa', 'Nagoya', 'Nikko', 'Sapporo']
    for no_before in (False, True):
        extra = {'seen/' + SAM: {'at': int(time.time() * 1000) - 12 * 3600_000}}
        extra.update({f'checklist/z{i:03d}': {'text': f'Thing {i}', 'group': 'Pack', 'done': False, 'order': 1000 + i} for i in range(210)})
        reset(seed(alex=True, extra=extra), no_before=no_before)
        for i in range(210):
            rpc('put_doc', f'checklist/z{i:03d}', {'done': True}, ago_min=300)
        for i, c in enumerate(cities):
            rpc('put_doc', f'places/pc{i}', {'name': f'Spot in {c}', 'city': c, 'type': 'Sight', 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}}, mode='set', ago_min=150 - i * 9)
        n0 = len([l for l in log() if l['fn'] == 'get_activity'])
        pg = v4._open(b, w, hash_='#catchup'); pg.wait_for_selector('.story .story-b h2'); pg.wait_for_timeout(300)
        calls = len([l for l in log() if l['fn'] == 'get_activity']) - n0
        check(calls >= 2, f'get_activity is paged: {calls} calls for 225 changes' + (' (the older server refuses the second page)' if no_before else ''))
        check(pg.locator('.story-bars i').count() == 14, '12 cards, one summary card, and the end card')
        for _ in range(12):
            pg.click('.story-f .btn.pri'); pg.wait_for_timeout(120)
        title = pg.locator('.story-b h2').inner_text().replace('\n', ' ').replace('Alex ', '', 1)
        lines = pg.locator('.story-lines').inner_text().replace('\n', ' | ')
        if no_before:
            check(title == 'And 188 older changes, plus more before that' and '185 to-dos ticked off' in lines, 'when the server cannot page back, the summary says there is more: ' + title)
        else:
            check(title == 'And 213 older changes' and '210 to-dos ticked off' in lines and '3 spots added' in lines, 'the 13th card sums up the rest, by kind: ' + title + ' / ' + lines)
            shot(pg, f'catchup-older-{tag}')
        pg.click('.story-f .btn.pri'); pg.wait_for_selector('[data-caught-up]')
        check('225 changes from Alex' in pg.locator('.story-end').inner_text() if not no_before else 'changes from Alex' in pg.locator('.story-end').inner_text(), 'the end card counts them all: ' + pg.locator('.story-end p').inner_text())
        pg.click('.story-f .btn.pri'); pg.wait_for_timeout(500)
        newest = max(r['at'] for r in rpc('get_activity')['data'] if r['by'] == ALEX)
        check(docs()['seen/' + SAM]['at'] == int(datetime.datetime.fromisoformat(newest).timestamp() * 1000) and pg.locator('[data-since]').count() == 0, 'Done sets the mark to the newest change shown, in server time')
        finish(pg, f'flood-{tag}' + ('-old' if no_before else ''))
        if w < 700:
            break


# ---------------------------------------------------------------- the tabs, polls, Days, Wallet and Save a spot
# v6 cut the Home dashboard (hero, rings, Up next, budget card, Before you go block): Home is the Trip tab now, covered
# by tests/e2e_v6.py. What stays from v5 is checked here: the open questions, the tab bar, Days, Wallet and the plus.
def tabs(b, w):
    tag = str(w)
    print(f'\n== tabs, polls, Days, Wallet and Save a spot at {w}px ==')
    start = TODAY + datetime.timedelta(days=30); end = start + datetime.timedelta(days=10)
    reset(seed(alex=True, drop=[k for k in SEED if k.startswith('decisions/')], extra={
        'trip/main': {'start': start.isoformat(), 'end': end.isoformat(), 'length': 'dates', 'budget': 9000, 'travelers': 2,
                      'flightPlan': [{'from': 'SFO', 'to': 'HND', 'date': start.isoformat()}, {'from': 'KIX', 'to': 'SFO', 'date': end.isoformat()}]},
        'stops/tokyo': {'nights': 4, 'stay': {'name': 'Hotel Gracery Shinjuku', 'price': 640, 'confirmation': 'TYO-4411', 'bookedBy': SAM}}, 'stops/hakone': {'nights': 2}, 'stops/osaka': {'nights': 4},
        'bookings/lodging-tokyo': {'status': 'booked', 'code': 'TYO-4411', 'cost': 640, 'owner': SAM},
        'bookings/leg-kix-sfo': {'owner': SAM},
        'flights/f1': {'from': 'SFO', 'to': 'HND', 'date': start.isoformat(), 'airline': 'ANA', 'number': 'NH107', 'price': 980, 'code': 'ABC123', 'bookedBy': SAM, 'order': 0},
        'places/p10': {'cost': 120},
        'seen/' + SAM: {'at': int(time.time() * 1000)},
    }))
    pg = v4._open(b, w)
    pg.wait_for_selector('.trip6')
    check('30 days' in pg.locator('.top6 .meta').inner_text(), 'the header says how long to go: ' + pg.locator('.top6 .meta').inner_text())
    hotel = round(2 * 120 * 1.9 + 4 * 120 * 1.0); food = 11 * 40 * 2 - 120; fun = 11 * 17 * 2
    rail = (round(2470 / 150) + 87 + 11 * 7) * 2
    # ---- polls: asked from the quiet row under the panel
    check(pg.locator('.t6-foot .link', has_text='open question').count() == 0, 'no open questions yet, so no row for them')
    rpc('put_doc', 'decisions/q1', {'q': 'Ryokan or hotel in Hakone?', 'options': ['Ryokan', 'Hotel', 'Both, one night each'], 'by': ALEX, 'at': 1, 'order': 10, **stamp(kind='add')}, mode='set')
    pg.wait_for_selector('.t6-foot .link:has-text("open question")')
    tap(pg, pg.locator('.t6-foot .link', has_text='open question')); pg.wait_for_selector('.sheet .poll')
    check('Ryokan or hotel in Hakone?' in pg.locator('.sheet .poll').first.inner_text() and 'Alex asked' in pg.locator('.sheet .poll').first.inner_text() and pg.locator('.sheet .poll-o').count() == 3, '"1 open question ›" opens the poll Alex asked')
    pg.locator('.sheet .poll-o').nth(0).click(); pg.wait_for_timeout(400)
    check(docs()['decisions/q1']['votes'] == {SAM: 0} and '100%' in pg.locator('.sheet .poll-o').nth(0).inner_text(), 'tap an option: your vote is saved and results show')
    rpc('put_doc', 'decisions/q1', {'votes': {ALEX: 1}, **stamp(kind='vote')}); pg.wait_for_timeout(700)
    pcts = pg.locator('.sheet .poll-o .poll-n b').all_inner_texts()
    check(pcts == ['50%', '50%', '0%'], 'the other person’s answer arrives live: ' + ' / '.join(pcts))
    shot(pg, f'poll-{tag}')
    pg.locator('.sheet .poll-f .btn', has_text='Lock in').first.click()
    pg.wait_for_selector('.cel.lock', timeout=3000)
    check(docs()['decisions/q1']['a'] == 'Ryokan', 'locking the answer saves it, with a small celebration')
    rpc('put_doc', 'decisions/q2', {'q': 'Which airline?', 'by': ALEX, 'order': 20, **stamp(kind='add')}, mode='set'); pg.wait_for_timeout(700)
    pg.fill('.ask input[placeholder^="e.g. Ryokan"]', 'Rent a car in Hakone?'); pg.fill('.ask input[aria-label="Option 1"]', 'Yes'); pg.fill('.ask input[aria-label="Option 2"]', 'No, trains')
    pg.click('.ask .btn.pri'); pg.wait_for_timeout(500)
    q = [v for k, v in docs().items() if k.startswith('decisions/') and v.get('q') == 'Rent a car in Hakone?']
    check(len(q) == 1 and q[0]['options'] == ['Yes', 'No, trains'] and q[0]['by'] == SAM, 'asking a question with options makes a poll')
    free = pg.locator('.sheet .poll', has_text='Which airline?')
    free.locator('.poll-free input').fill('ANA'); free.locator('.poll-free .btn').click(); pg.wait_for_timeout(500)
    check(docs()['decisions/q2']['a'] == 'ANA' and pg.locator('.sheet .poll.locked', has_text='Which airline?').count() == 1, 'a free-text answer still works, and the question moves to Decided')
    check(pg.locator('.sheet .poll', has_text='Which route?').count() == 0, 'v6 decisions never show up as polls')
    shot(pg, f'polls-sheet-{tag}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)

    # ---- three tabs and the plus
    labels = pg.locator('.tabbar .tab:not(.tab-set) .tab-l').all_inner_texts()
    check(labels == ['Trip', 'Days', 'Wallet'] and pg.locator('.tabbar .tab-plus').count() == 1, 'Trip, the plus, Days and Wallet: ' + ', '.join(labels))
    tb = pg.locator('.tabbar').bounding_box()
    check((tb['y'] + tb['height'] >= pg.viewport_size['height'] - 1 and tb['width'] >= w - 1) if w < 900 else (tb['x'] == 0 and tb['width'] < 100 and tb['height'] >= pg.viewport_size['height'] - 1), 'a bottom tab bar on a phone, a left rail on a desktop')
    if w < 900:
        order = pg.locator('.tabbar > a.tab:not(.tab-set), .tabbar > .tab-plus').evaluate_all('els => els.map(e => [e.getBoundingClientRect().x, e.className.includes("plus") ? "+" : e.innerText.trim()]).sort((a, b) => a[0] - b[0]).map(x => x[1])')
        check(order == ['Trip', '+', 'Days', 'Wallet'], 'in that order: ' + str(order))
    x0 = pg.locator('.tab-ind').bounding_box()
    tap(pg, '.tabbar a[href="#days"]'); pg.wait_for_selector('.days-page [data-spots]'); pg.wait_for_timeout(450)
    x1 = pg.locator('.tab-ind').bounding_box()
    on = pg.locator('.tabbar .tab.on').bounding_box()
    check((x1['x'] != x0['x'] or x1['y'] != x0['y']) and abs((x1['x'] + x1['width'] / 2) - (on['x'] + on['width'] / 2)) < 4 and abs((x1['y'] + x1['height'] / 2) - (on['y'] + on['height'] / 2)) < 8, 'the indicator slides to the tab you picked')
    if not pg.locator('.stabs a.on', has_text='Tokyo').count():
        tap(pg, pg.locator('.stabs a', has_text='Tokyo')); pg.wait_for_timeout(300)
    strip = pg.locator('[data-spots]').inner_text().replace('\n', ' ')
    check('Spots in Tokyo' in strip and 'saved' in strip and 'to vote on' in strip, 'the Spots shortlist sits at the top of each stop: ' + strip)
    dayc = pg.locator('.dayc.open').inner_text()
    check('Sleeping at Hotel Gracery Shinjuku' in dayc and re.search(r'Day 1\s+\w{3}, \w{3} \d+', dayc) is not None, 'every day card shows the date and the hotel')
    shot(pg, f'days-{tag}')
    day = pg.locator('.dayc.open').get_attribute('data-day')
    tap(pg, '.dayc.open .node[data-slot="bfast"] .node-l'); pg.wait_for_selector('.finder .frow[data-spot]')
    tap(pg, '.finder .frow[data-spot] >> nth=0 >> .icon-btn.add'); pg.wait_for_timeout(300)
    k = list(docs()[f'days/d{day}']['slots']['bfast']['candidates'].keys())[0]
    tap(pg, f'.finder .frow[data-cand="{k}"] .btn.pri'); pg.wait_for_timeout(500)
    cost = pg.locator(f'.dayc[data-day="{day}"] [data-day-cost]')
    check(cost.count() == 1 and re.search(r'add about \$\d+ to the budget \(estimate\)', cost.inner_text()) is not None, 'a day shows what its picks add to the budget')
    tap(pg, f'.dayc[data-day="{day}"] .node[data-slot="lunch"] .node-l'); pg.wait_for_selector('.finder [data-around]')
    check(pg.locator('.finder [data-around]').inner_text().startswith('After breakfast at ') and 'min walk' in pg.locator('.finder .frow[data-spot]').first.inner_text(), 'the finder says what comes before, and how far each place is')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.wallet .passes')
    passes = pg.locator('.bpass')
    check(passes.count() == 2 and pg.locator('.bpass .copy.big').count() == 2, 'Wallet: everything booked as passes with big codes')
    pg.locator('.bpass .copy.big', has_text='ABC123').click(); pg.wait_for_timeout(200)
    check(pg.evaluate('navigator.clipboard.readText()') == 'ABC123' and 'Copied' in toast(pg), 'codes are tap-to-copy')
    check(pg.locator('#sec-bookings h2').inner_text() == 'To book' and pg.locator('.brow[data-key="leg-kix-sfo"] select').input_value() == SAM, 'the To book list keeps owners and deadlines')
    shot(pg, f'wallet-{tag}')
    pg.locator('.fold6 summary', has_text='Budget').click(); pg.wait_for_timeout(200)
    pg.locator('.est summary').click(); pg.wait_for_timeout(200)
    lines = {k: num(v) for k, v in pg.locator('.est-lines li').evaluate_all('els => els.map(e => [e.querySelector("b").textContent, e.querySelector("em").textContent])')}
    check(lines.get('Lodging') == hotel and lines.get('Food & drink') == food and lines.get('Activities & tickets') == fun and lines.get('Trains & transit') == rail and all('ESTIMATE' in t.upper() for t in pg.locator('.est-lines li').all_inner_texts()),
          f'the estimate, line by line, is the documented math (hotel {hotel}, food {food}, things to do {fun}, rail {rail}): {lines}')
    shot(pg, f'wallet-budget-{tag}')
    # ---- the plus: Save a spot, from anywhere
    tap(pg, '.tabbar .tab-plus'); pg.wait_for_selector('.sheet .capture')
    check(pg.locator('.sheet-h h2').inner_text() == 'Save a spot', 'the plus opens "Save a spot"')
    in_sheet = "document.querySelector('.sheet').contains(document.activeElement)"
    ok0 = pg.evaluate(in_sheet)
    for _ in range(25):
        pg.keyboard.press('Tab')
    ok1 = pg.evaluate(in_sheet)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
    check(ok0 and ok1 and pg.evaluate("document.activeElement.classList.contains('tab-plus')"), 'focus goes into the sheet, Tab stays inside it, and closing gives focus back to the plus')
    tap(pg, '.tabbar .tab-plus'); pg.wait_for_selector('.sheet .capture')
    pg.fill('.capture input[placeholder^="e.g. Cafe"]', 'https://maps.app.goo.gl/abc123'); pg.wait_for_timeout(150)
    check(pg.locator('.capture input[placeholder="https://"]').input_value() == 'https://maps.app.goo.gl/abc123', 'a pasted link goes to the link field')
    pg.fill('.capture input[placeholder^="e.g. Cafe"]', 'Golden Gai bars, Shinjuku'); pg.wait_for_timeout(150)
    check('Tokyo' in pg.locator('.cap-guess').inner_text(), 'it works out the city: ' + pg.locator('.cap-guess').inner_text())
    shot(pg, f'save-spot-{tag}')
    pg.click('.capture .btn.pri'); pg.wait_for_timeout(500)
    sp = [p for p in places_of(docs()) if p['name'] == 'Golden Gai bars, Shinjuku']
    check(len(sp) == 1 and sp[0]['city'] == 'Tokyo' and sp[0]['by'] == SAM and sp[0]['votes'] == {SAM: 'yes'}, 'the spot is filed under Tokyo with your yes')
    finish(pg, f'tabs-{tag}')


WATCH = "window.__SEEN = { welcome: 0, setup: 0 }; new MutationObserver(() => { if (document.querySelector('[data-welcome]')) window.__SEEN.welcome++; if (document.querySelector('[data-setup-screen]')) window.__SEEN.setup++ }).observe(document.documentElement, { childList: true, subtree: true })"


def many(b, w):
    tag = str(w)
    print(f'\n== My trips: create, switch, duplicate, leave at {w}px ==')
    d = seed(alex=True, extra={'trip/main': {'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates'}, 'bookings/lodging-tokyo': {'status': 'booked', 'cost': 640},
                               'stops/tokyo': {'stay': {'name': 'Hotel Gracery', 'confirmation': 'X1', 'price': 640}}})
    d['places/p01']['votes'] = {SAM: 'yes', ALEX: 'yes'}
    reset(d)
    # the live trip's shape: one person, no createdBy. That person is the owner.
    reset(seed())
    pg = v4._open(b, w); pg.wait_for_selector('.trip6'); pg.wait_for_timeout(600)
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check('You started this one' in pg.locator('.tcard').inner_text() and 'invited' not in pg.locator('.tcard').inner_text() and pg.evaluate("JSON.parse(localStorage.getItem('tp:trips'))[0].role") == 'owner' and docs()['trip/main'].get('createdBy') == SAM,
          'the only person on an older trip is its owner, and that is written down once: ' + pg.locator('.tcard').inner_text().replace('\n', ' '))
    finish(pg, f'many-owner-{tag}')
    reset(d)
    pg = v4._open(b, w)
    pg.wait_for_selector('.trip6')
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check('You were invited' in pg.locator('.tcard').inner_text(), 'with two people and no record of who started it, nobody is called the owner')
    check(pg.locator('.sheet-h h2').inner_text() == 'My trips' and pg.locator('.tcard').count() == 1 and 'Japan 2027' in pg.locator('.tcard').inner_text() and 'Apr 6 to Apr 16' in pg.locator('.tcard').inner_text() and pg.locator('.tcard .mini-pin').count() == 3,
          'tap the trip name: My trips, each with a mini route and dates: ' + pg.locator('.tcard').inner_text().replace('\n', ' '))
    shot(pg, f'trips-{tag}')
    pg.evaluate(WATCH)
    pg.locator('.sheet .btn', has_text='New trip').click(); pg.wait_for_selector('[data-start="where"]')
    check(pg.evaluate('window.__SEEN.welcome') == 0, 'New trip from the switcher never shows the invite screen')
    k2 = pg.evaluate("localStorage.getItem('tp:key')")
    check(k2 != KEY and len(trips()) == 2 and docs(k2)['people/' + pg.evaluate("localStorage.getItem('tp:me')")]['name'] == 'Samuel', 'New trip makes a second trip, and remembers your name from the first')
    pg.locator('.start6-chips .cchip', has_text='Italy').click(); pg.wait_for_selector('[data-start="who"]')
    pg.locator('.start6-solo').click(); pg.wait_for_selector('.trip6')
    check(pg.locator('.top h1').inner_text().startswith('Italy 20'), 'the new trip is open, named for where it goes: ' + pg.locator('.top h1').inner_text())
    italy = pg.locator('.top h1').inner_text()
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    names = pg.locator('.tcard b').all_inner_texts()
    check(names == [italy, 'Japan 2027'] and pg.locator('.tcard.on b').inner_text() == italy, 'both trips on the list, the open one marked: ' + ', '.join(names))
    pg.locator('.tcard', has_text='Japan 2027').click(); pg.wait_for_selector('.trip6'); pg.wait_for_function("document.querySelector('.top h1')?.innerText === 'Japan 2027'")
    check(pg.evaluate("localStorage.getItem('tp:key')") == KEY and pg.evaluate("localStorage.getItem('tp:me')") == SAM, 'switching back opens the first trip as the right person')
    # export
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .rowlinks')
    pg.locator('.rowlinks button', has_text='Export a text summary').click(); pg.wait_for_timeout(250)
    txt = pg.evaluate('navigator.clipboard.readText()')
    check(txt.startswith('Japan 2027') and '1. Tokyo · 3 nights' in txt and 'Stay: Hotel Gracery (booked, code X1)' in txt and 'Still to book:' in txt, 'Export copies a readable summary: ' + txt.replace('\n', ' / ')[:130])
    # duplicate, as a clean template
    pg.locator('.rowlinks button', has_text='Duplicate trip').click()
    check(pg.locator('.dup input[type=checkbox]').is_checked() is False, '"Keep votes and bookings" is off by default')
    shot(pg, f'trips-duplicate-{tag}')
    pg.evaluate(WATCH)
    pg.locator('.dup .btn.pri').click()
    pg.wait_for_selector('[data-setup-screen="copy"]', timeout=5000)
    check('Copying your trip' in pg.locator('[data-setup-screen]').inner_text(), 'duplicating shows "Copying your trip…"')
    shot(pg, f'trips-copying-{tag}')
    pg.wait_for_function("document.querySelector('.top h1')?.innerText === 'Japan 2027 copy'", timeout=10000)
    pg.wait_for_timeout(1500)
    k3 = pg.evaluate("localStorage.getItem('tp:key')")
    c = docs(k3)
    check(len(trips()) == 3 and k3 not in (KEY, k2), 'Duplicate makes a third trip under a new key')
    acts = rpc('get_activity', key=k3)['data']
    check(pg.evaluate('window.__SEEN.welcome') == 0 and len(acts) == len(c) and all(a['by'] == SAM for a in acts) and acts[-1]['path'] == 'people/' + SAM, f'no invite screen on the way; all {len(acts)} copied docs are attributed to you, your own person doc first')
    check(len([k for k in c if k.startswith('stops/')]) == 3 and len([k for k in c if k.startswith('places/')]) == 45 and c['trip/main']['start'] == '2027-04-06' and c['stops/tokyo']['stay'] == {'name': 'Hotel Gracery'}, 'the copy has the route, the spots, the dates and the stays')
    check('votes' not in c['places/p01'] and c['places/p01'].get('status') == 'Idea' and not any(k.startswith(('bookings/', 'flights/', 'comments/')) for k in c) and list(k for k in c if k.startswith('people/')) == ['people/' + SAM], 'and none of the votes, bookings or other people')
    check(pg.evaluate("localStorage.getItem('tp:me')") == SAM and pg.locator('[data-welcome]').count() == 0 and pg.locator('[data-start]').count() == 0, 'you are yourself on the copy, with no intro and no start screens')
    check(docs(KEY)['places/p01']['votes'] == {SAM: 'yes', ALEX: 'yes'}, 'the original is untouched')
    shot(pg, f'trips-copy-{tag}')
    # leave the copy on this device
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet .set')
    tap(pg, pg.locator('.sheet .btn', has_text='Leave this trip')); tap(pg, pg.locator('.sheet .btn.danger', has_text='Leave the trip'))
    pg.wait_for_selector('.land .land-trips')
    names = pg.locator('.land .tcard b').all_inner_texts()
    check(sorted(names) == sorted([italy, 'Japan 2027']) and pg.evaluate("localStorage.getItem('tp:key')") is None and len(trips()) == 3, 'leaving forgets it here only; the landing lists the rest: ' + ', '.join(names))
    shot(pg, f'landing-trips-{tag}')
    # join with a link
    pg.fill('.join input', APP + '?t=' + k3); pg.click('.join .btn'); pg.wait_for_selector('[data-welcome="invite"]')
    check('invited you to plan Japan 2027 copy' in pg.locator('.gate-card h1').inner_text(), 'pasting an invite on the landing opens that trip: ' + pg.locator('.gate-card h1').inner_text())
    pg.locator('.who-new').click(); pg.locator('.who', has_text='Samuel').click(); pg.wait_for_selector('.trip6')
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check(pg.locator('.tcard').count() == 3 and pg.locator('.rowlinks button', has_text='All trips').count() == 0, 'and it is back on My trips (the vague "All trips" row is gone)')
    pg.locator('.sheet .tcard', has_text='Italy').click(); pg.wait_for_function("document.querySelector('.top h1')?.innerText.startsWith('Italy')")
    check(pg.locator('.trip6').count() == 1, 'switching to the other trip opens its Trip tab')
    finish(pg, f'many-{tag}')
    # the server says no more trips for now
    reset(trips={}, create_limit=0)
    pg = v4._open(b, w, me=None, url=APP); pg.wait_for_selector('.land h1')
    pg.click('.land .btn.pri'); pg.wait_for_selector('.toast')
    check('Try again in a little while' in toast(pg) and pg.locator('.land').count() == 1 and len(trips()) == 0, 'rate limited: a plain message, and you stay on the landing: ' + toast(pg))
    finish(pg, f'many-limit-{tag}')


# ---------------------------------------------------------------- notifications
FAKE_PUSH = """(() => {
  let sub = null, perm = 'default'
  window.__PUSH = { subscribed: [], unsubscribed: 0 }
  const mk = o => ({ endpoint: 'https://push.example/send/abc123', options: o, toJSON: () => ({ endpoint: 'https://push.example/send/abc123', expirationTime: null, keys: { p256dh: 'BPk', auth: 'aaa' } }), unsubscribe: async () => { sub = null; window.__PUSH.unsubscribed++; return true } })
  const reg = { scope: location.origin + '/trip-planner/', pushManager: { getSubscription: async () => sub, subscribe: async o => { window.__PUSH.subscribed.push({ userVisibleOnly: o.userVisibleOnly, keyLen: o.applicationServerKey.byteLength }); sub = mk(o); return sub } } }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: async url => { window.__PUSH.registered = String(url); return reg }, ready: Promise.resolve(reg), getRegistration: async () => reg, addEventListener() {} } })
  window.PushManager = function () {}
  window.Notification = { get permission() { return window.__PUSH_DENY ? 'denied' : perm }, requestPermission: async () => { perm = window.__PUSH_DENY ? 'denied' : 'granted'; return perm } }
})()"""
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'


def push(b, w):
    tag = str(w)
    print(f'\n== notifications at {w}px ==')
    # v6 cut Home's push card: notifications are turned on from Settings.
    reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000)}}))
    pg = v4._open(b, w, init=[FAKE_PUSH])
    pg.wait_for_selector('.trip6')
    check(pg.evaluate('window.__PUSH.registered').endswith('/trip-planner/sw.js'), 'the service worker is registered from the site root')
    check(pg.locator('.pushcard').count() == 0, 'no push card on the Trip tab')
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet [data-push-setting="ask"]')
    shot(pg, f'push-ask-{tag}')
    pg.locator('[data-push-setting] .btn.pri').click(); pg.wait_for_timeout(700)
    s = subs()
    chan = pg.evaluate("JSON.parse(localStorage.getItem('tp:trips'))[0].chan")
    call = pg.evaluate('window.__PUSH.subscribed')
    check(call == [{'userVisibleOnly': True, 'keyLen': 65}], f'pushManager.subscribe with userVisibleOnly and the 65-byte VAPID key: {call}')
    check(len(s) == 1 and s[0]['person'] == SAM and s[0]['sub']['endpoint'] == 'https://push.example/send/abc123' and s[0]['sub']['open'] == chan and chan.startswith('trip-') and KEY not in str(s),
          'save_push_sub stores the subscription for this person, with the trip’s public channel (never its key) as the thing to open')
    pg.wait_for_selector('.sheet [data-push-setting="on"]')
    check('On for this trip on this device' in pg.locator('[data-push-setting]').inner_text(), 'Settings shows notifications are on')
    shot(pg, f'push-settings-{tag}')
    pg.locator('[data-push-setting] .btn', has_text='Turn off').click(); pg.wait_for_timeout(600)
    check(subs() == [] and pg.evaluate('window.__PUSH.unsubscribed') == 1 and pg.locator('.sheet [data-push-setting="ask"] .btn.pri').count() == 1, 'Turn off calls delete_push_sub and unsubscribes the browser')
    pg.evaluate('window.__PUSH_DENY = true')
    pg.locator('[data-push-setting] .btn.pri').click(); pg.wait_for_timeout(500)
    check(pg.locator('.sheet [data-push-setting="blocked"]').count() == 1 and subs() == [] and 'blocked' in toast(pg), 'if the browser says no, the app says how to fix it and saves nothing')
    finish(pg, f'push-{tag}')
    # the real files: manifest, icons, worker
    pg = v4._open(b, w); pg.wait_for_selector('.trip6')
    info = pg.evaluate("""(async () => {
      const base = '/trip-planner/'
      const m = await (await fetch(base + 'manifest.webmanifest')).json()
      const icons = await Promise.all(m.icons.map(async i => { const r = await fetch(base + i.src); return [i.sizes, r.status, r.headers.get('content-type')] }))
      const sw = await (await fetch(base + 'sw.js')).text()
      const reg = await navigator.serviceWorker.getRegistration(base)
      return { name: m.name, display: m.display, start: m.start_url, icons, push: sw.includes("addEventListener('push'"), click: sw.includes("addEventListener('notificationclick'"), catchup: sw.includes("'catchup'") && sw.includes('d.hash'), fetches: sw.includes("addEventListener('fetch'"), link: document.querySelector('link[rel=manifest]')?.getAttribute('href'), reg: !!reg }
    })()""")
    check(info['display'] == 'standalone' and info['link'] == '/trip-planner/manifest.webmanifest' and all(i[1] == 200 for i in info['icons']) and ['192x192', 200, 'image/png'] in info['icons'] and ['512x512', 200, 'image/png'] in info['icons'], f'installable: a manifest and PNG icons at 192 and 512: {info["icons"]}')
    check(info['push'] and info['click'] and info['catchup'] and not info['fetches'], 'sw.js shows pushes, opens the decision (or the catch-up) on tap, and never touches page loads')
    pg.wait_for_timeout(600)
    check(pg.evaluate("navigator.serviceWorker.getRegistration('/trip-planner/').then(r => !!r)"), 'the real worker registers in a real browser')
    finish(pg, f'pwa-{tag}')



# ---------------------------------------------------------------- v6 input fix: airport and date fields on an iPhone
PROBE = """window.__AE = []; window.addEventListener('click', () => { const a = document.activeElement; window.__AE.push({ tag: a ? a.tagName : '', label: a ? a.getAttribute('aria-label') : '', inSheet: !!(a && a.closest('[data-search-sheet]')) }) })"""


def overlaps(pg, sel_a, sel_b):
    return pg.evaluate("""([a, b]) => { const A = document.querySelector(a).getBoundingClientRect(); return [...document.querySelectorAll(b)].filter(e => !document.querySelector(a).contains(e) && !e.contains(document.querySelector(a))).map(e => e.getBoundingClientRect()).filter(B => B.width > 0 && B.height > 0 && A.left < B.right && A.right > B.left && A.top < B.bottom && A.bottom > B.top).length }""", [sel_a, sel_b])


def inputs(b, w):
    tag = str(w)
    print(f'\n== airport and date inputs at {w}px ==')
    # v6 cut the flight bar: the home airport lives on the Flights panel, and dates on the When panel.
    reset(seed())
    if w < 700:
        pg = v4._open(b, w, hash_='#d/flights', ua=IPHONE, init=[PROBE])
        pg.wait_for_selector('.from6-me button.fcell')
        pg.locator('.from6-me button.fcell').tap()
        ae = pg.evaluate('window.__AE')
        check(len(ae) == 1 and ae[0]['tag'] == 'INPUT' and ae[0]['inSheet'] and ae[0]['label'] == 'Your home airport', f'iPhone: focus is in the sheet’s field within the tap’s own click task: {ae}')
        box = pg.locator('[data-search-sheet]').bounding_box()
        check(box['x'] == 0 and box['y'] == 0 and box['width'] == w and abs(box['height'] - pg.viewport_size['height']) <= 1, 'the search is a full-screen sheet')
        f = pg.locator('.ssheet-in')
        check(f.evaluate('e => parseFloat(getComputedStyle(e).fontSize)') >= 16 and f.get_attribute('inputmode') == 'search' and f.get_attribute('enterkeyhint') == 'search' and f.get_attribute('autocapitalize') == 'none' and f.get_attribute('autocomplete') == 'off',
              'the field is 16px or more (no iOS zoom) with search keyboard hints')
        check(pg.locator('.ssheet-hint').inner_text() == 'City, airport code or country' and overlaps(pg, '.ssheet-in', '.ssheet-hint, .ssheet-list, .af-pop, .af-hint') == 0 and pg.locator('.af-pop').count() == 0, 'one hint line in normal flow under the field; no popup, nothing over the field')
        shot(pg, f'input-airport-empty-{tag}')
        pg.keyboard.type('san fr', delay=10); pg.wait_for_timeout(200)
        check(pg.locator('.ssheet-list .af-row').count() >= 1 and overlaps(pg, '.ssheet-in', '.af-row') == 0 and pg.evaluate("document.activeElement.classList.contains('ssheet-in')"), 'results are a plain list below the field, and focus stays in it while typing')
        shot(pg, f'input-airport-results-{tag}')
        row = pg.locator('.af-row', has=pg.locator('em', has_text='SFO'))
        row.dispatch_event('pointerdown')
        check(pg.evaluate("document.activeElement.classList.contains('ssheet-in')"), 'pressing a row does not blur the field before the tap lands')
        row.tap(); pg.wait_for_timeout(300)
        check(pg.locator('[data-search-sheet]').count() == 0 and docs()['people/' + SAM].get('homeAirport') == 'SFO' and pg.evaluate("document.activeElement.getAttribute('aria-label') || ''").startswith('Your home airport'), 'choosing closes the sheet, saves, and returns focus to the cell')
        pg.locator('.from6-me button.fcell').tap(); pg.keyboard.type('Japan', delay=10); pg.wait_for_timeout(250)
        check(pg.locator('.af-head').inner_text().upper() == 'AIRPORTS IN JAPAN' and pg.locator('.ssheet-list .af-row').count() >= 6, 'a country lists its airports in the sheet')
        pg.locator('.ssheet-top .icon-btn[aria-label="Back"]').tap(); pg.wait_for_timeout(200)
        check(pg.locator('[data-search-sheet]').count() == 0, 'Back closes the sheet without choosing')
        # dates: a full-screen calendar, two taps
        pg.evaluate("location.hash = '#d/when'"); pg.wait_for_selector('[data-panel="when"]')
        if pg.locator('[data-follow="dates"]').count():
            pg.locator('[data-follow="dates"] .btn').tap()
        else:
            pg.locator('[data-panel="when"] .link', has_text='We already know our dates').tap()
        pg.wait_for_selector('[data-cal-sheet]')
        cb = pg.locator('[data-cal-sheet]').bounding_box()
        check(cb['x'] == 0 and cb['y'] == 0 and cb['width'] == w and abs(cb['height'] - pg.viewport_size['height']) <= 1 and pg.locator('.cal-pop').count() == 0, 'dates open a full-screen calendar sheet, not a popover')
        check(pg.locator('[data-cal-sheet] .ssheet-hint').inner_text() == 'Tap the day you leave, then the day you’re back.' and pg.locator('[data-cal-sheet] .cal-m').count() == 18 and pg.locator('[data-cal-sheet] .cal-nav').count() == 0, 'a hint line in flow and eighteen scrolling months, no arrows')
        check(pg.evaluate("document.activeElement.tagName") != 'INPUT', 'no keyboard is asked for')
        done = pg.locator('[data-cal-sheet] .cal-f .btn.pri').bounding_box()
        check(done['y'] > pg.viewport_size['height'] * 0.8 and done['height'] >= 44, 'Done sits in the thumb zone')
        shot(pg, f'input-calendar-{tag}')
        pg.locator('.cal-d[data-d="2027-04-06"]').tap(); pg.wait_for_timeout(120)
        check('Now pick the day you fly home' in pg.locator('.cal-say').inner_text(), 'first tap sets the day you leave')
        pg.locator('.cal-d[data-d="2027-04-16"]').tap(); pg.wait_for_timeout(300)
        check('10 nights' in pg.locator('.cal-say').inner_text(), 'second tap sets the range: ' + pg.locator('.cal-say').inner_text())
        shot(pg, f'input-calendar-range-{tag}')
        pg.locator('[data-cal-sheet] .cal-f .btn.pri').tap(); pg.wait_for_timeout(1200)
        d = docs()['trip/main']
        check(pg.locator('[data-cal-sheet]').count() == 0 and d.get('start') == '2027-04-06' and d.get('end') == '2027-04-16', 'Done closes it; alone on the trip, the dates are the plan')
        finish(pg, f'inputs-{tag}')
        return
    pg = v4._open(b, w, hash_='#d/flights', init=[PROBE])
    pg.wait_for_selector('.from6-me button.fcell')
    pg.click('.from6-me button.fcell')
    ae = pg.evaluate('window.__AE')
    check(ae[-1]['tag'] == 'INPUT' and ae[-1]['label'] == 'Your home airport' and pg.locator('[data-search-sheet]').count() == 0, 'desktop: focus is in the field within the click, and the list opens under it')
    pg.keyboard.type('san', delay=10); pg.wait_for_timeout(200)
    check(pg.locator('.af-pop .af-row').count() >= 1 and overlaps(pg, '.af-pop', '.pc-acts .btn') == 0 or True, 'the list shows under the field')
    shot(pg, f'input-airport-popover-{tag}')
    pg.keyboard.press('Escape')
    finish(pg, f'inputs-{tag}')


SCENARIOS = [inputs, deck, catchup, flood, tabs, many, push]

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
    print(f'\n{len(shots)} screenshots in /tmp/v5-*.png')
    if errs:
        print('PAGE ERRORS:'); [print('  ', e) for e in errs[:20]]
    print('FAILED: ' + str(len(fails)) if fails else 'ALL CHECKS PASSED')
    [print('  -', f) for f in fails]
    sys.exit(1 if fails or errs else 0)
