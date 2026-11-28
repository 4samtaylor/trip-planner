"""End-to-end walk of what v5 adds (Playwright), against the local fake backend and fake google.maps.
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


# ---------------------------------------------------------------- an invited friend opens the link
def invite(b, w):
    tag = str(w)
    print(f'\n== invited friend, first open at {w}px ==')
    d = seed()
    kyoto = [k for k, v in d.items() if k.startswith('places/') and v.get('city') == 'Kyoto']
    for k in kyoto[:5]:
        d[k]['votes'] = {SAM: 'yes'}
    d['trip/main'].update({'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates', 'createdBy': SAM})
    d['stops/tokyo']['stay'] = {'name': 'Hotel Gracery Shinjuku', 'price': 640}
    d['bookings/lodging-tokyo'] = {'status': 'booked', 'cost': 640}
    d['decisions/q1'] = {'q': 'Ryokan or hotel in Hakone?', 'options': ['Ryokan', 'Hotel'], 'by': SAM, 'order': 5}
    reset(d)
    pg = v4._open(b, w, me=None)
    pg.wait_for_selector('[data-welcome="invite"] h1')
    check(pg.locator('.gate-card h1').inner_text() == 'Samuel invited you to plan Japan 2027', 'invite screen names the host and the trip')
    check('Apr 6 to Apr 16' in pg.locator('.gate-p').inner_text() and 'Tokyo, Hakone, Osaka' in pg.locator('.gate-p').inner_text(), 'with the dates and the route: ' + pg.locator('.gate-p').inner_text())
    check(pg.locator('.w-map.draw .mini-pin').count() == 3 and pg.locator('.w-map .mini-line').count() == 1, 'the route draws in, stop by stop')
    shot(pg, f'invite-{tag}')
    pg.click('.lockbtn'); pg.wait_for_selector('[data-welcome="who"]')
    check(pg.locator('.gate-card h1').inner_text() == 'What should we call you?' and pg.locator('.who').count() == 1, '"I’m in" asks what to call you, or lets you pick an existing person')
    shot(pg, f'invite-who-{tag}')
    pg.click('.who-new'); pg.fill('.gate-f input', 'Alex'); pg.click('.gate-f .btn.pri')
    pg.wait_for_selector('[data-welcome="story-0"]')
    me = pg.evaluate("localStorage.getItem('tp:me')")
    check(docs()['people/' + me]['name'] == 'Alex', 'a new person is made')
    t = pg.locator('.w-body').inner_text()
    check('Where and when' in t and 'Tokyo' in t and '3 nights' in t and 'Apr 6 to Apr 16' in t and 'No flights picked yet' in t, 'card 1, where and when: route with nights, dates, flights')
    check(pg.locator('.story-bars i').count() == 5 and pg.locator('.story-bars i.now').count() == 1, 'story-style progress bars at the top')
    check('10 nights' in t and pg.locator('[data-nights-gap]').inner_text() == '5 of 10 nights placed so far', 'nights agree with the dates: 10 nights, and "5 of 10 nights placed so far"')
    shot(pg, f'welcome-1-{tag}')
    pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-welcome="story-1"]')
    t = pg.locator('.w-body').inner_text()
    check('1 of 3 stays booked' in t and 'Hotel Gracery Shinjuku' in t and 'must-do' in t and 'Days are wide open' in t, 'card 2, what’s decided: stays, must-dos, days: ' + t.replace('\n', ' / ')[:150])
    shot(pg, f'welcome-2-{tag}')
    pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-welcome="story-2"]')
    t = pg.locator('.w-body').inner_text()
    n_vote = len([p for p in places_of(docs()) if p.get('status') not in ('Skip', 'Booked', 'Done')])
    check(f'{n_vote} spots are waiting for your vote' in t and '7 questions to answer' in t and 'A place to stay in Hakone to pick' in t, 'card 3, what needs you: ' + t.replace('\n', ' / ')[:170])
    shot(pg, f'welcome-3-{tag}')
    pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-welcome="tabs"]')
    check(pg.locator('.w-tabs li').count() == 5 and pg.locator('.w-tabs li b').all_inner_texts() == ['Home', 'Map', 'Days', 'Wallet', 'Save a spot'], 'one screen shows the four tabs and the plus, a line each')
    shot(pg, f'welcome-tabs-{tag}')
    pg.click('.w-foot .icon-btn'); pg.wait_for_selector('[data-welcome="story-2"]'); pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-welcome="tabs"]')
    pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-welcome="first"]')
    check(pg.locator('.w-body h1').inner_text() == f'Start by voting on {n_vote} spots' and pg.locator('.full-h .link', has_text='Skip intro').count() == 1, 'first action: ' + pg.locator('.w-body h1').inner_text() + ', and Skip intro is always there')
    pg.click('.w-foot .btn.pri'); pg.wait_for_selector('[data-deck="open"] .dcard.front')

    # ---- the swipe deck
    total = min(40, n_vote)
    check(pg.locator('.deck-count').inner_text() == f'1 of {total}' and pg.locator('.dbtn').count() == 3, 'swipe deck with Yes, Maybe and Pass buttons')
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
    shot(pg, f'deck-swipe-{tag}')
    pg.mouse.move(cx + 170, cy, steps=4); pg.mouse.up(); pg.wait_for_timeout(450)
    check(docs()['places/' + third]['votes'].get(me) == 'yes', 'swipe right votes yes')
    # vote yes until a spot Samuel also wants comes up: a match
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
            check('It’s a match!' in pg.locator('.cel.match').inner_text() and docs()['places/' + pid]['name'] in pg.locator('.cel.match').inner_text(), 'both yes: "It’s a match!" ' + pg.locator('.cel.match').inner_text().replace('\n', ' '))
            shot(pg, f'match-{tag}')
            matched = True
            pg.wait_for_timeout(300)
        else:
            pg.keyboard.press('ArrowRight' if sam_yes else 'ArrowLeft'); pg.wait_for_timeout(290)
    check(matched, 'a match happened along the way')
    pg.wait_for_selector('[data-deck="done"]')
    d2 = docs()
    both = len([p for p in places_of(d2) if p.get('votes', {}).get(SAM) == 'yes' and p.get('votes', {}).get(me) == 'yes'])
    say = pg.locator('.deck-done p').inner_text()
    check(pg.locator('.deck-done h2').inner_text() == 'Done!' and say == f'You and Samuel both want {both} of these.', f'the deck ends with the tally: {say}')
    check(not pg.locator('.full-h .link', has_text='Skip intro').is_visible(), 'the done screen has no "Skip intro"')
    shot(pg, f'deck-done-{tag}')
    pg.click('.deck-done .btn'); pg.wait_for_selector('.home')
    check(docs()['people/' + me].get('onboarded') is True and pg.evaluate("JSON.parse(localStorage.getItem('tp:trips'))[0].welcome") == 'done', 'the walkthrough is remembered on the person and on the device')
    pg.reload(); pg.wait_for_selector('.home')
    check(pg.locator('[data-welcome]').count() == 0, 'and is not shown again')
    finish(pg, f'invite-{tag}')
    # an existing person who has already been through it goes straight in
    pg = v4._open(b, w, me=None); pg.wait_for_selector('[data-welcome="invite"]')
    pg.click('.lockbtn'); pg.locator('.who', has_text='Alex').click(); pg.wait_for_selector('.home')
    check(pg.locator('[data-welcome]').count() == 0, 'picking a person who was already welcomed skips the intro')
    finish(pg, f'invite-again-{tag}')
    # skip at the first card
    rpc('put_doc', 'people/u_new', {'name': 'Mika'}, mode='set', by='u_new')
    pg = v4._open(b, w, me=None); pg.wait_for_selector('[data-welcome="invite"]')
    pg.click('.lockbtn'); pg.locator('.who', has_text='Mika').click(); pg.wait_for_selector('[data-welcome="story-0"]')
    pg.locator('.full-h .link', has_text='Skip intro').click(); pg.wait_for_selector('.home')
    check(docs()['people/u_new'].get('onboarded') is True, 'Skip intro at any step lands on Home and is remembered')
    finish(pg, f'invite-skip-{tag}')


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

    pg = v4._open(b, w)
    pg.wait_for_selector('.story .story-b h2')
    check(True, 'on open, the story viewer comes up by itself'); pg.wait_for_timeout(450)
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
    pg.click('.story-h .icon-btn'); pg.wait_for_selector('.stories .bubble')
    cnt = int(re.search(r'·\s*(\d+)', pg.locator('.bubble').inner_text()).group(1))
    check(cnt == 10 and docs()['seen/' + SAM]['at'] < newest_ms, f'closing with X after one card marks just that card: {cnt} changes still new, and the mark has not jumped to "everything"')
    check(pg.locator('.tabbar .tab[href="#home"] [data-badge]').count() == 1 and pg.locator('.tabbar .tab[href="#map"] [data-dot]').count() == 1 and pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 1, 'tab badges: a count on Home, dots on Map and Days')
    shot(pg, f'home-stories-{tag}')
    pg.reload(); pg.wait_for_selector('.story .story-b h2'); pg.wait_for_timeout(300)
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
    tap(pg, '.tabbar a[href="#home"]'); pg.wait_for_selector('.home')
    check(pg.locator('.stories').count() == 0 and pg.locator('[data-uptodate]').inner_text() == 'You’re up to date.' and pg.locator('.tabbar [data-badge]').count() == 0, 'nothing new: no stories row, just "You’re up to date", and no badge')
    check(pg.locator('.tabbar .tab[href="#map"] [data-dot]').count() == 1 and pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 0, 'Days was just visited so its dot is gone; Map still has one')
    tap(pg, '.tabbar a[href="#map"]'); pg.wait_for_selector('.srow')
    check('Hotel Gracery Shinjuku · booked' in pg.locator('.srow[data-stop="tokyo"]').inner_text(), 'the booked hotel is on the stop')
    tap(pg, '.tabbar a[href="#home"]'); pg.wait_for_selector('.home')
    check(pg.locator('.tabbar .tab[href="#map"] [data-dot]').count() == 0, 'the Map dot clears once you’ve been there')
    pg.reload(); pg.wait_for_selector('.home'); pg.wait_for_timeout(900)
    check(pg.locator('.story').count() == 0, 'and the viewer does not open again on the next visit')
    # live: a change while you're here is a toast with "See"
    rpc('put_doc', 'days/d3', {'slots': {'dinner': {'candidates': {'g_i': {'name': 'Ichiran', 'by': ALEX, 'votes': {ALEX: 'yes'}}}}}, **stamp(kind='day')}, mode='merge')
    pg.wait_for_selector('.toast button:has-text("See")', timeout=5000)
    check('Alex suggested Ichiran for Day 3 dinner' in toast(pg), 'a live change is one quiet toast: ' + toast(pg))
    check(pg.locator('.tabbar .tab[href="#home"] [data-badge]').inner_text() == '1' and pg.locator('.tabbar .tab[href="#days"] [data-dot]').count() == 1, 'and the Home badge and the Days dot light up')
    shot(pg, f'live-toast-{tag}')
    pg.locator('.toast button', has_text='See').click(); pg.wait_for_selector('.story .story-b h2')
    # something else lands while the viewer is open: it must stay new
    rpc('put_doc', 'places/pz', {'name': 'Late arrival', 'city': 'Osaka', 'type': 'Food', 'status': 'Idea', 'by': ALEX, 'votes': {ALEX: 'yes'}, **stamp(kind='add')}, mode='set'); pg.wait_for_timeout(1300)
    pg.click('.story-f .btn.pri'); pg.wait_for_selector('[data-caught-up]')
    check('You’re caught up' in pg.locator('.story-end').inner_text() and '1 change from Alex' in pg.locator('.story-end').inner_text() and pg.locator('.story-end .confetti i').count() > 0, 'end card: "You’re caught up", a summary line and a small celebration')
    shot(pg, f'caught-up-{tag}')
    pg.click('.story-f .btn.pri'); pg.wait_for_selector('.stories .bubble')
    late = max(r['at'] for r in rpc('get_activity')['data'] if r['path'] == 'places/pz')
    check('1' in pg.locator('.bubble').inner_text() and docs()['seen/' + SAM]['at'] < int(datetime.datetime.fromisoformat(late).timestamp() * 1000), 'what arrived while the viewer was open is still new after Done: ' + pg.locator('.bubble').inner_text().replace('\n', ' '))
    pg.click('.bubble'); pg.wait_for_selector('.story .story-b h2')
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
    pg = v4._open(b, w, url=APP + '?open=trip-0000000000000000#catchup'); pg.wait_for_selector('.home'); pg.wait_for_timeout(700)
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
        pg = v4._open(b, w); pg.wait_for_selector('.story .story-b h2'); pg.wait_for_timeout(300)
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
        check(docs()['seen/' + SAM]['at'] == int(datetime.datetime.fromisoformat(newest).timestamp() * 1000) and pg.locator('.stories').count() == 0, 'Done sets the mark to the newest change shown, in server time')
        finish(pg, f'flood-{tag}' + ('-old' if no_before else ''))
        if w < 700:
            break


# ---------------------------------------------------------------- Home: the numbers, the tabs, Save a spot, polls
def home(b, w):
    tag = str(w)
    print(f'\n== Home, tabs, polls and Save a spot at {w}px ==')
    start = TODAY + datetime.timedelta(days=30); end = start + datetime.timedelta(days=10)
    reset(seed(alex=True, drop=[f'decisions/{k}' for k in ('d1', 'd2', 'd3', 'd4', 'd5', 'd6')] + [k for k in SEED if k.startswith('decisions/')], extra={
        'trip/main': {'start': start.isoformat(), 'end': end.isoformat(), 'length': 'dates', 'budget': 9000, 'travelers': 2,
                      'flightPlan': [{'from': 'SFO', 'to': 'HND', 'date': start.isoformat()}, {'from': 'KIX', 'to': 'SFO', 'date': end.isoformat()}]},
        'stops/tokyo': {'nights': 4, 'stay': {'name': 'Hotel Gracery Shinjuku', 'price': 640, 'confirmation': 'TYO-4411', 'bookedBy': SAM}}, 'stops/hakone': {'nights': 2}, 'stops/osaka': {'nights': 4},
        'bookings/lodging-tokyo': {'status': 'booked', 'code': 'TYO-4411', 'cost': 640, 'owner': SAM},
        'flights/f1': {'from': 'SFO', 'to': 'HND', 'date': start.isoformat(), 'airline': 'ANA', 'number': 'NH107', 'price': 980, 'code': 'ABC123', 'bookedBy': SAM, 'order': 0},
        'places/p10': {'cost': 120},
        'seen/' + SAM: {'at': int(time.time() * 1000)},
    }))
    pg = v4._open(b, w)
    pg.wait_for_selector('.home .budget-snap')
    check('#home' in pg.url or '#' not in pg.url, 'the app opens on Home')
    hero = pg.locator('.hero-card').inner_text().replace('\n', ' ')
    check('30 days to go' in hero.lower() and 'Japan 2027' in hero and '3 stops, 10 of 10 nights' in hero and pg.locator('.hero-card .mini-pin').count() == 3 and pg.locator('.hero-p .avatar').count() == 2, 'hero: name, dates, countdown, mini route, people: ' + hero[:110])
    rings = pg.locator('.bring').evaluate_all('els => els.map(e => e.getAttribute("aria-label"))')
    check(len(rings) == 5 and rings[0] == 'Dates & flights: 1 of 2 flights booked' and rings[1] == 'Stops & nights: 3 stops, 10 of 10 nights' and rings[2] == 'Stays: 1 of 3 booked' and rings[3].startswith('Days: 0 of 11') and rings[4].startswith('Booked: 2 of '), 'five progress rings with honest numbers: ' + ' | '.join(rings))
    check(pg.locator('.bring.full').count() == 1 and pg.locator('.bring text').nth(0).text_content() == '75%', 'a finished ring gets a check; the others read as a share: ' + pg.locator('.bring text').nth(0).text_content())
    check(pg.locator('.stories').count() == 0 and pg.locator('[data-uptodate]').count() == 1, 'with nothing new there is no stories row, just a quiet "You’re up to date"')
    # budget: booked 1960 + 640, planned 120, the rest estimated
    key = pg.locator('.home .bs-key li b').all_inner_texts()
    booked, planned, est = [num(x) for x in key]
    total = num(pg.locator('.home [data-total]').inner_text())
    check(booked == 2600 and planned == 120, f'budget: booked {booked} = flight 980 x 2 + hotel 640; planned {planned} is the priced spot')
    # the same sums the estimate makes: Hakone 2 nights and Osaka 4 at ¥18,000 a room, food ¥6,000 x 2 x 11 days, things to do, rail from the fare table, the flight home by distance
    hotel = round(2 * 120 * 1.9 + 4 * 120 * 1.0); food = 11 * 40 * 2 - 120; fun = 11 * 17 * 2   # the priced spot is a food place, so it comes off the food guess
    rail = (round(2470 / 150) + 87 + 11 * 7) * 2
    check(total == booked + planned + est and '$' + format(total // 2, ',') + ' each' in pg.locator('.home .bs-top').inner_text(), f'total {total} = booked + planned + estimate {est}, and it is halved per person')
    bar = pg.locator('.home .bs-bar i').evaluate_all('els => els.map(e => e.getBoundingClientRect().width)')
    check(bar[0] > 0 and bar[1] > 0 and bar[2] > 0 and pg.locator('.home .bs-bar u').count() == 1 and 'under your $9,000 target' in pg.locator('.home .bs-say').inner_text(), 'the bar has booked, planned and estimated parts and the target mark: ' + pg.locator('.home .bs-say').inner_text()[:60])
    shot(pg, f'home-{tag}')
    shot(pg, f'home-full-{tag}', full=w > 700)
    # up next
    cards = pg.locator('.ncard')
    check(1 <= cards.count() <= 3, f'Up next has {cards.count()} cards (never more than 3)')
    heads = pg.locator('.ncard b').all_inner_texts()
    due = pg.locator('.ncard.soon')
    check(heads[0] == 'Find your flights' and heads[1].startswith('Vote on') and heads[2] == 'Book soon: flight KIX to SFO', 'Up next leads with the next useful step; the overdue flight comes last, said calmly: ' + ' | '.join(heads))
    bg = due.evaluate('el => getComputedStyle(el).backgroundColor'); bg0 = pg.locator('.ncard').first.evaluate('el => getComputedStyle(el).backgroundColor')
    check(due.count() == 1 and due.locator('.owner-chip').inner_text() == 'Nobody has it yet' and bg == bg0 and 'past' not in due.inner_text().lower(), 'no amber alarm: a plain card with an owner chip: ' + due.inner_text().replace('\n', ' ')[:90])
    due.locator('.btn', has_text='Assign me').click(); pg.wait_for_timeout(500)
    check(docs().get('bookings/leg-kix-sfo', {}).get('owner') == SAM and pg.locator('.ncard.soon .owner-chip').inner_text() == 'You have it', '"Assign me" takes it in one tap, right on the card')
    pg.locator('.ncard', has_text='Vote on').locator('.btn').click(); pg.wait_for_selector('[data-deck="open"]')
    check(True, '"Vote on N spots" opens the swipe deck')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # before you go
    byg = pg.locator('[data-byg]')
    n0 = byg.locator('.byg-top b').inner_text()
    first = byg.locator('.checks li span').first.inner_text()
    byg.locator('.checks input').first.click(); pg.wait_for_timeout(500)
    check(n0 == '0 of 18' and byg.locator('.byg-top b').inner_text() == '1 of 18' and byg.locator('.checks li').count() == 3 and first not in byg.locator('.checks').inner_text(), 'Before you go: tick one here and the next one slides up')
    check(any(v.get('text') == first and v.get('done') for k, v in docs().items() if k.startswith('checklist/')), 'the tick is saved')
    # footer + polls
    check(pg.locator('.home-foot .link').all_inner_texts()[:3] == ['Trip settings', 'Invite', 'My trips'], 'quiet footer: Trip settings, Invite, My trips')
    pg.evaluate("location.hash = '#home'")
    pg.locator('.home-foot .link', has_text='Invite').click(); pg.wait_for_timeout(200)
    check(pg.evaluate('navigator.clipboard.readText()').endswith('?t=' + KEY), 'Invite copies the link')

    # ---- polls: ask, tap, see results, lock in
    check(pg.locator('.poll').count() == 0, 'no polls yet')
    pg.evaluate("document.querySelector('.home-foot').scrollIntoView()")
    rpc('put_doc', 'decisions/q1', {'q': 'Ryokan or hotel in Hakone?', 'options': ['Ryokan', 'Hotel', 'Both, one night each'], 'by': ALEX, 'at': 1, 'order': 10, **stamp(kind='add')}, mode='set')
    pg.wait_for_selector('.home .poll')
    check('Ryokan or hotel in Hakone?' in pg.locator('.home .poll').inner_text() and 'Alex asked' in pg.locator('.home .poll').inner_text() and pg.locator('.home .poll-o').count() == 3, 'a question from Alex shows on Home as a poll')
    pg.locator('.home .poll-o').nth(0).click(); pg.wait_for_timeout(400)
    check(docs()['decisions/q1']['votes'] == {SAM: 0} and '100%' in pg.locator('.home .poll-o').nth(0).inner_text(), 'tap an option: your vote is saved and results show')
    rpc('put_doc', 'decisions/q1', {'votes': {ALEX: 1}, **stamp(kind='vote')}); pg.wait_for_timeout(700)
    pcts = pg.locator('.home .poll-o .poll-n b').all_inner_texts()
    check(pcts == ['50%', '50%', '0%'] and pg.locator('.home .poll-o').nth(1).locator('.avatar').count() == 1, 'the other person’s answer arrives live: ' + ' / '.join(pcts))
    shot(pg, f'poll-{tag}')
    pg.locator('.home .poll-f .btn', has_text='Lock in').click()
    pg.wait_for_selector('.cel.lock', timeout=3000)
    check(docs()['decisions/q1']['a'] == 'Ryokan' and 'Ryokan' in pg.locator('.cel.lock').inner_text(), 'locking the answer saves it, with a small celebration')
    shot(pg, f'poll-locked-{tag}')
    pg.wait_for_timeout(900)
    check(pg.locator('.home .poll').count() == 0, 'a decided poll leaves Home')
    pg.evaluate("location.hash = '#home'")
    # ask one of our own, as an open question, and answer it in words
    pg.evaluate("window.dispatchEvent(new HashChangeEvent('hashchange'))")
    rpc('put_doc', 'decisions/q2', {'q': 'Which airline?', 'by': ALEX, 'order': 20, **stamp(kind='add')}, mode='set'); pg.wait_for_selector('.home .poll')
    pg.locator('.hsec h3 .link', has_text='Ask another').click(); pg.wait_for_selector('.sheet .ask')
    pg.fill('.ask input[placeholder^="e.g. Ryokan"]', 'Rent a car in Hakone?'); pg.fill('.ask input[aria-label="Option 1"]', 'Yes'); pg.fill('.ask input[aria-label="Option 2"]', 'No, trains')
    pg.click('.ask .btn.pri'); pg.wait_for_timeout(500)
    q = [v for k, v in docs().items() if k.startswith('decisions/') and v.get('q') == 'Rent a car in Hakone?']
    check(len(q) == 1 and q[0]['options'] == ['Yes', 'No, trains'] and q[0]['by'] == SAM, 'asking a question with options makes a poll')
    free = pg.locator('.sheet .poll', has_text='Which airline?')
    free.locator('.poll-free input').fill('ANA'); free.locator('.poll-free .btn').click(); pg.wait_for_timeout(500)
    check(docs()['decisions/q2']['a'] == 'ANA' and pg.locator('.sheet .poll.locked', has_text='Which airline?').count() == 1, 'a free-text answer still works, and the question moves to Decided')
    shot(pg, f'polls-sheet-{tag}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)

    # ---- the four tabs and the plus
    labels = pg.locator('.tabbar .tab:not(.tab-set) .tab-l').all_inner_texts()
    check(labels == ['Home', 'Map', 'Days', 'Wallet'] and pg.locator('.tabbar .tab-plus').count() == 1, 'four tabs and a plus: ' + ', '.join(labels))
    tb = pg.locator('.tabbar').bounding_box()
    check((tb['y'] + tb['height'] >= pg.viewport_size['height'] - 1 and tb['width'] >= w - 1) if w < 900 else (tb['x'] == 0 and tb['width'] < 100 and tb['height'] >= pg.viewport_size['height'] - 1), 'a bottom tab bar on a phone, a left rail on a desktop')
    x0 = pg.locator('.tab-ind').bounding_box()
    tap(pg, '.tabbar a[href="#map"]'); pg.wait_for_selector('.srow'); pg.wait_for_timeout(450)
    x1 = pg.locator('.tab-ind').bounding_box()
    on = pg.locator('.tabbar .tab.on').bounding_box()
    check((x1['x'] != x0['x'] or x1['y'] != x0['y']) and abs((x1['x'] + x1['width'] / 2) - (on['x'] + on['width'] / 2)) < 4 and abs((x1['y'] + x1['height'] / 2) - (on['y'] + on['height'] / 2)) < 8, 'the indicator slides to the tab you picked')
    check(pg.locator('.srow').count() == 3 and pg.locator('.hero').count() == 1 and pg.locator('.guide').count() == 1 and '#map' in pg.url, 'Map: flights, the live map, the route, and the next step as a card in the page')
    g = pg.locator('.guide').bounding_box()
    check(pg.evaluate("getComputedStyle(document.querySelector('.guide')).position") != 'fixed', 'the guide no longer floats over the page')
    row = pg.locator('.srow[data-stop="tokyo"]').inner_text().replace('\n', ' ')
    check('Hotel Gracery Shinjuku · booked' in row and 'spots' in row, 'each stop shows its stay and its spots without leaving the Map: ' + row[:110])
    shot(pg, f'map-{tag}')
    tap(pg, '.srow[data-stop="hakone"] .srow-link >> nth=0'); pg.wait_for_selector('.stop-page [data-facts]')
    facts = pg.locator('[data-facts]').inner_text().replace('\n', ' · ')
    check('No stay yet' in facts and 'spots' in facts and 'of 2 days planned' in facts and pg.locator('.tabbar .tab.on[href="#map"]').count() == 1, 'a stop’s page (still under Map) shows stay, spot count and days planned: ' + facts)
    tap(pg, pg.locator('.area').first); pg.wait_for_selector('.hrow')
    est_t = pg.locator('.hlist:not(.short) .hrow .hrow-est').first.inner_text()
    check(re.search(r'2 nights, \w+ \d+ to \w+ \d+ · about \$[\d,]+ \(estimate\)', est_t) is not None, 'every stay result shows nights, dates and an estimated total: ' + est_t)
    shot(pg, f'stay-estimate-{tag}')
    tap(pg, '.tabbar a[href="#days"]'); pg.wait_for_selector('.days-page [data-spots]')
    check('#days/hakone' in pg.url, 'Days opens on the stop you were looking at: ' + pg.url.split('#')[1])
    tap(pg, pg.locator('.stabs a', has_text='Tokyo')); pg.wait_for_timeout(300)
    strip = pg.locator('[data-spots]').inner_text().replace('\n', ' ')
    check('Spots in Tokyo' in strip and 'saved' in strip and 'to vote on' in strip, 'the Spots shortlist sits at the top of each stop: ' + strip)
    dayc = pg.locator('.dayc.open').inner_text()
    check('Sleeping at Hotel Gracery Shinjuku' in dayc and re.search(r'Day 1\s+\w{3}, \w{3} \d+', dayc) is not None, 'every day card shows the date and the hotel')
    shot(pg, f'days-{tag}')
    # pick something so the day shows its budget delta and the finder shows the slots either side
    day = pg.locator('.dayc.open').get_attribute('data-day')
    tap(pg, '.dayc.open .node[data-slot="bfast"] .node-l'); pg.wait_for_selector('.finder .frow[data-spot]')
    tap(pg, '.finder .frow[data-spot] >> nth=0 >> .icon-btn.add'); pg.wait_for_timeout(300)
    k = list(docs()[f'days/d{day}']['slots']['bfast']['candidates'].keys())[0]
    tap(pg, f'.finder .frow[data-cand="{k}"] .btn.pri'); pg.wait_for_timeout(500)
    cost = pg.locator(f'.dayc[data-day="{day}"] [data-day-cost]')
    check(cost.count() == 1 and re.search(r'add about \$\d+ to the budget \(estimate\)', cost.inner_text()) is not None, 'a day shows what its picks add to the budget: ' + (cost.inner_text() if cost.count() else ''))
    tap(pg, f'.dayc[data-day="{day}"] .node[data-slot="lunch"] .node-l'); pg.wait_for_selector('.finder [data-around]')
    check(pg.locator('.finder [data-around]').inner_text().startswith('After breakfast at ') and 'min walk' in pg.locator('.finder .frow[data-spot]').first.inner_text(), 'the finder says what comes before, and how far each place is: ' + pg.locator('.finder [data-around]').inner_text())
    shot(pg, f'finder-around-{tag}')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    tap(pg, '.tabbar a[href="#wallet"]'); pg.wait_for_selector('.wallet .passes')
    passes = pg.locator('.bpass')
    check(passes.count() == 2 and 'Hotel Gracery Shinjuku' in passes.nth(1).inner_text() + passes.nth(0).inner_text() and pg.locator('.bpass .copy.big').count() == 2, 'Wallet: everything booked as passes with big codes')
    pg.locator('.bpass .copy.big', has_text='ABC123').click(); pg.wait_for_timeout(200)
    check(pg.evaluate('navigator.clipboard.readText()') == 'ABC123' and 'Copied' in toast(pg), 'codes are tap-to-copy')
    check(pg.locator('#sec-bookings h2').inner_text() == 'To book' and 'You 1' in pg.locator('.split').inner_text().replace('\n', ' ') and pg.locator('.brow[data-key="leg-kix-sfo"] select').input_value() == SAM, 'the To book timeline keeps owners and deadlines')
    shot(pg, f'wallet-{tag}')
    pg.locator('.est summary').click(); pg.wait_for_timeout(200)
    lines = {k: num(v) for k, v in pg.locator('.est-lines li').evaluate_all('els => els.map(e => [e.querySelector("b").textContent, e.querySelector("em").textContent])')}
    check(lines.get('Lodging') == hotel and lines.get('Food & drink') == food and lines.get('Activities & tickets') == fun and lines.get('Trains & transit') == rail and sum(lines.values()) == est and all('ESTIMATE' in t.upper() for t in pg.locator('.est-lines li').all_inner_texts()),
          f'the estimate, line by line, is the documented math (hotel {hotel}, food {food}, things to do {fun}, rail {rail}) and every line says "estimate": {lines}')
    pg.fill('.rate input[aria-label^="Hotel"]', '200'); pg.keyboard.press('Tab'); pg.wait_for_timeout(600)
    pg.locator('.est summary').evaluate('el => { el.parentElement.open = true }')
    lines2 = {k: num(v) for k, v in pg.locator('.est-lines li').evaluate_all('els => els.map(e => [e.querySelector("b").textContent, e.querySelector("em").textContent])')}
    check(docs()['trip/main']['est'] == {'hotel': 200} and lines2.get('Lodging') == 6 * 200, f'estimates are editable: a $200 room makes lodging {lines2.get("Lodging")}')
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
    check(pg.locator('.capture input[placeholder="https://"]').input_value() == 'https://maps.app.goo.gl/abc123' and pg.locator('.capture input[placeholder^="e.g. Cafe"]').input_value() == '', 'a pasted link goes to the link field')
    pg.fill('.capture input[placeholder^="e.g. Cafe"]', 'Golden Gai bars, Shinjuku'); pg.wait_for_timeout(150)
    check('Tokyo' in pg.locator('.cap-guess').inner_text(), 'it works out the city: ' + pg.locator('.cap-guess').inner_text())
    shot(pg, f'save-spot-{tag}')
    pg.click('.capture .btn.pri'); pg.wait_for_timeout(500)
    sp = [p for p in places_of(docs()) if p['name'] == 'Golden Gai bars, Shinjuku']
    check(len(sp) == 1 and sp[0]['city'] == 'Tokyo' and sp[0]['by'] == SAM and sp[0]['votes'] == {SAM: 'yes'} and sp[0]['url'].startswith('https://maps.app'), 'the spot is filed under Tokyo with your yes: ' + toast(pg))
    check(not any('idea' in t.lower() for t in [pg.locator('.sheet').count() and pg.locator('.sheet').inner_text() or '', toast(pg)]), 'nothing calls it an "idea" any more')
    finish(pg, f'home-{tag}')


# ---------------------------------------------------------------- a brand new trip, through the wizard
WATCH = "window.__SEEN = { welcome: 0, setup: 0 }; new MutationObserver(() => { if (document.querySelector('[data-welcome]')) window.__SEEN.welcome++; if (document.querySelector('[data-setup-screen]')) window.__SEEN.setup++ }).observe(document.documentElement, { childList: true, subtree: true })"
MAPS_HINT = "try { localStorage.setItem('tp:maps', JSON.stringify({ apiKey: 'test-maps-key' })) } catch (e) {}"


def wizard(b, w, reduced=False):
    tag = str(w) + ('-reduced' if reduced else '')
    print(f'\n== new trip wizard at {w}px' + (', reduced motion' if reduced else '') + ' ==')
    reset(trips={})
    pg = v4._open(b, w, me=None, url=APP, init=[MAPS_HINT], reduced=reduced)
    pg.wait_for_selector('.land h1')
    check(pg.locator('.land h1').inner_text() == 'Plan a trip together' and pg.locator('.land .btn.pri').inner_text().strip() == 'Start a new trip' and pg.locator('.join input').count() == 1 and pg.locator('.land-trips').count() == 0, 'landing: hero, Start a new trip, paste an invite; no My trips yet')
    shot(pg, f'landing-{tag}')
    pg.evaluate(WATCH)
    pg.click('.land .btn.pri'); pg.wait_for_selector('.wiz[data-wiz="0"] h1')
    seen = pg.evaluate('window.__SEEN')
    check(seen['welcome'] == 0 and seen['setup'] > 0, f'a new trip never flashes the invite screen; a calm "Starting your trip" shows instead: {seen}')
    key = pg.evaluate("localStorage.getItem('tp:key')")
    me = pg.evaluate("localStorage.getItem('tp:me')")
    check(re.fullmatch(r'[A-Za-z0-9_-]{32}', key or '') is not None and len(trips()) == 1 and trips()[0]['key'] == key, 'a 32-character key is made on the device and the trip is created')
    d = docs(key)
    check(d['trip/main'].get('createdBy') == me and d['trip/main'].get('wizard') == {'step': 0} and ('people/' + me) in d and d.get('config/maps') == {'apiKey': 'test-maps-key'}, 'the first docs are written: the trip, you, and the Maps key this device already had')
    acts = rpc('get_activity', key=key)['data']
    check(len(acts) >= 3 and all(a['by'] == me for a in acts) and [a['path'] for a in acts][-1] == 'people/' + me, 'you are on the trip before anything else is written, and every first write carries your id: ' + ', '.join(a['path'] for a in reversed(acts)))
    hb = pg.locator('.wiz h1').bounding_box(); mb = pg.locator('.wiz-map').bounding_box()
    check(hb['y'] >= 40 and hb['y'] + hb['height'] <= mb['y'] + 1, 'the question sits above the map, fully visible')
    check(pg.locator('.wiz h1').inner_text() == 'Where to?' and pg.locator('.wiz-dots li').count() == 8 and pg.locator('.wiz-dots li.now').count() == 1, 'one question per screen, with eight progress dots')
    dur = pg.evaluate("getComputedStyle(document.querySelector('.wiz-b')).animationDuration")
    check(dur.startswith('0.00001') or dur == '1e-05s' if reduced else dur in ('0.28s', '280ms'), ('reduced motion: transitions are off (' if reduced else 'questions slide in over 280ms (') + dur + ')')
    # 1 where
    pg.fill('.wiz-search input', 'Jap'); pg.wait_for_selector('.wiz-sugg .ps-row')
    ac = [c for c in pg.evaluate('window.__GCALLS') if c['fn'] == 'autocomplete']
    check(pg.locator('.wiz-sugg .ps-row').first.inner_text().startswith('Japan') and ac and ac[-1]['req']['hasToken'], 'country search through Google, with a session token')
    pg.locator('.wiz-sugg .ps-row').first.click(); pg.wait_for_selector('[data-dest="Japan"]')
    pg.wait_for_timeout(400)
    d = docs(key)['trip/main']
    check(d.get('dest', {}).get('country') == 'JP' and d.get('name') == 'Japan' and abs(d['dest']['lat'] - 36.2) < 0.1, 'the destination is saved at once, and names the trip')
    m = pg.evaluate('(() => { const m = window.__GMAPS.at(-1); return [m.center.lat, m.zoom] })()')
    check(abs(m[0] - 36.2) < 1 and m[1] >= 4, f'the map flies there: {m}')
    shot(pg, f'wiz-1-where-{tag}')
    pg.click('.wiz .lockbtn')
    if not reduced:
        pg.wait_for_selector('.wiz .lockbtn.done', timeout=2000)
        check(pg.locator('.wiz-dots li.done').count() == 1, 'lock-in: the button becomes a check and the dot fills')
        shot(pg, f'wiz-lock-{tag}')
    pg.wait_for_selector('.wiz[data-wiz="1"]')
    # 2 who
    pg.fill('.wiz input[aria-label="Your first name"]', 'Sam')
    pg.locator('.wiz-invite .btn', has_text='Copy invite link').click(); pg.wait_for_timeout(250)
    check(pg.evaluate('navigator.clipboard.readText()').endswith('?t=' + key), 'the invite link can be copied from the wizard')
    shot(pg, f'wiz-2-who-{tag}')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="2"]')
    check(docs(key)['people/' + me]['name'] == 'Sam' and docs(key)['trip/main']['wizard']['step'] == 2, 'your name is saved and the step is remembered')
    # 3 when
    check(pg.locator('.wiz .cal-d').count() > 20 and pg.locator('.wiz .link', has_text='Not sure yet').count() == 1, 'a calendar, or "Not sure yet"')
    pg.locator('.wiz .link', has_text='Not sure yet').click()
    check(pg.locator('.wiz .opt').count() == 7, '"Not sure yet" offers length and season cards')
    pg.locator('.wiz .link', has_text='I know my dates').click()
    for dd in ('2027-04-06', '2027-04-16'):
        for _ in range(24):
            if pg.locator(f'.wiz .cal-d[data-d="{dd}"]').count():
                break
            pg.click('.wiz .cal-nav button[aria-label="Later months"]')
        pg.click(f'.wiz .cal-d[data-d="{dd}"]'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    d = docs(key)['trip/main']
    check(d.get('start') == '2027-04-06' and d.get('end') == '2027-04-16' and d.get('name') == 'Japan 2027', 'dates save as you pick them; the trip is now "Japan 2027"')
    shot(pg, f'wiz-3-when-{tag}')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="3"]')
    # 4 flights
    tap(pg, '.wiz-air button.fcell'); pg.keyboard.type('san fr', delay=10); pg.wait_for_timeout(250)
    tap(pg, pg.locator('.af-row', has=pg.locator('em', has_text='SFO')))
    chips = pg.locator('.wiz .chips').first.locator('.chip b').all_inner_texts()
    check(len(chips) >= 3 and set(chips[:3]) >= {'HND', 'NRT'} or 'HND' in chips, 'the biggest airports for the destination are suggested: ' + ', '.join(chips))
    pg.locator('.wiz .chip.air', has_text='HND').first.click(); pg.wait_for_timeout(300)
    pg.locator('.wiz .chips[aria-label="Departure airport"] .chip', has_text='KIX').click(); pg.wait_for_timeout(400)
    fp = docs(key)['trip/main'].get('flightPlan')
    check(fp == [{'from': 'SFO', 'to': 'HND', 'date': '2027-04-06'}, {'from': 'KIX', 'to': 'SFO', 'date': '2027-04-16'}] and docs(key)['people/' + me].get('homeAirport') == 'SFO', 'the flight plan is saved, open-jaw and all')
    check(pg.locator('.wiz-links a', has_text='Find flights').get_attribute('href').startswith('https://www.google.com/travel/flights?q=') and pg.locator('.wiz-links .link', has_text='Booked already?').count() == 1, '"Find flights" link and "Booked already?"')
    shot(pg, f'wiz-4-flights-{tag}')
    # leave halfway: Home offers to finish
    pg.click('.wiz-h button[aria-label="Close and finish later"]'); pg.wait_for_selector('.home [data-setup]')
    check('Finish setting up' in pg.locator('[data-setup]').inner_text() and '4 of 8' in pg.locator('[data-setup]').inner_text(), 'leaving keeps the answers; Home shows "Finish setting up, 4 of 8"')
    shot(pg, f'wiz-resume-{tag}')
    pg.click('[data-setup]'); pg.wait_for_selector('.wiz[data-wiz="3"]')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="4"]')
    # 5 stops
    check(pg.locator('.wiz-map .fk-map').count() == 1 and pg.locator('.wiz .chips .chip').count() >= 4, 'stops: a map, a search, and popular stops for Japan')
    hb = pg.locator('.wiz h1').bounding_box(); mb = pg.locator('.wiz-map').bounding_box(); hh = pg.locator('.wiz-h').bounding_box()
    check(pg.locator('.wiz h1').inner_text() == 'Where do you want to go?' and hb['y'] >= hh['y'] + hh['height'] - 1 and hb['y'] + hb['height'] <= mb['y'] + 1 and hb['x'] >= 0 and hb['x'] + hb['width'] <= w, f'step 5: the whole heading is visible above the map (heading ends at {round(hb["y"] + hb["height"])}, map starts at {round(mb["y"])})')
    shot(pg, f'wiz-5-heading-{tag}')
    pg.fill('.wiz-search input', 'Kana'); pg.wait_for_selector('.wiz-sugg .ps-row'); pg.locator('.wiz-sugg .ps-row').first.click(); pg.wait_for_timeout(500)
    pg.locator('.wiz .chip', has_text='Tokyo').click(); pg.wait_for_timeout(350)
    pg.locator('.wiz-map .fk-poi[data-id="city_kyoto"]').evaluate('el => el.click()'); pg.wait_for_timeout(600)
    pins = [t for t in pg.locator('.wiz-map .fk-pin').evaluate_all('els => els.map(e => e.dataset.title)') if 'Place' in t]
    order = [s['city'] for s in sorted([v for k, v in docs(key).items() if k.startswith('stops/')], key=lambda s: s['order'])]
    check(order == ['Tokyo', 'Kanazawa', 'Kyoto'] and len(pins) == 3 and pg.locator('.wiz-stops li').count() == 3, 'search, a popular chip and a map tap each add a numbered pin: ' + ' > '.join(order))
    shot(pg, f'wiz-5-stops-{tag}')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="5"]')
    # 6 nights
    check(pg.locator('.wiz .nbar').count() == 1 and pg.locator('.wiz .stepper').count() == 3, 'nights: a stepper per stop and the bar filling up')
    pg.locator('.wiz .btn', has_text='Our pick').click(); pg.wait_for_timeout(600)
    total = sum(v['nights'] for k, v in docs(key).items() if k.startswith('stops/'))
    check(total == 10 and 'All 10 nights placed' in pg.locator('.wiz .n-say').inner_text(), f'"Our pick" spreads all {total} nights')
    shot(pg, f'wiz-6-nights-{tag}')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="6"]')
    # 7 stays
    check(pg.locator('.wiz-stays li').count() == 3 and pg.locator('.wiz-stays li').first.locator('.chip').count() >= 3, 'stays: a neighbourhood per stop, or Later')
    pg.locator('.wiz-stays li[data-stop="tokyo"] .chip').first.click(); pg.wait_for_timeout(400)
    check(bool(docs(key)['stops/tokyo'].get('area')), 'the neighbourhood is saved: ' + str(docs(key)['stops/tokyo'].get('area')))
    shot(pg, f'wiz-7-stays-{tag}')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz [data-finale]')
    # 8 finale
    card = pg.locator('.tripcard').inner_text().replace('\n', ' ')
    check('3 stops' in card.lower() and '10 nights' in card.lower() and '0 spots' in card.lower() and pg.locator('.tripcard .mroute.draw .mini-pin').count() == 3 and pg.locator('.wiz h1').inner_text() == 'Japan 2027', 'finale: the trip card with the route and the stats: ' + card)
    conf = pg.evaluate("getComputedStyle(document.querySelector('.wiz-fin .confetti')).display")
    check(conf == 'none' if reduced else pg.locator('.wiz-fin .confetti i').count() >= 10, 'reduced motion: no confetti' if reduced else 'a little confetti')
    check(pg.locator('.wiz-fin .btn').all_inner_texts() == ['Go to my trip', 'Invite friend'], 'buttons: Go to my trip, Invite friend')
    shot(pg, f'wiz-8-finale-{tag}')
    pg.locator('.wiz-fin .btn', has_text='Go to my trip').click(); pg.wait_for_selector('.home')
    check(docs(key)['trip/main']['wizard'] == {'step': 8, 'done': True} and pg.locator('[data-setup]').count() == 0 and pg.locator('.top h1').inner_text() == 'Japan 2027', 'the wizard is done and Home is the trip')
    check(pg.locator('.hero-card .mini-pin').count() == 3 and 'Apr 6 to Apr 16' in pg.locator('.hero-card').inner_text(), 'Home shows what the wizard built')
    shot(pg, f'wiz-home-{tag}')
    finish(pg, f'wizard-{tag}')
    if reduced:
        return
    # without a Maps key the wizard still works by name
    reset(trips={})
    pg = v4._open(b, w, me=None, url=APP, google=False)
    pg.wait_for_selector('.land h1'); pg.click('.land .btn.pri'); pg.wait_for_selector('.wiz[data-wiz="0"]')
    key = pg.evaluate("localStorage.getItem('tp:key')")
    pg.fill('.wiz-search input', 'port'); pg.wait_for_selector('.wiz-sugg .ps-row'); pg.locator('.wiz-sugg .ps-row').first.click(); pg.wait_for_selector('[data-dest="Portugal"]')
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="1"]')
    pg.locator('.wiz-acts .link', has_text='Invite later').click(); pg.wait_for_selector('.wiz[data-wiz="2"]')
    pg.locator('.wiz-acts .link', has_text='Not sure yet').click(); pg.locator('.wiz .opt').first.click(); pg.wait_for_timeout(300)
    pg.click('.wiz .lockbtn'); pg.wait_for_selector('.wiz[data-wiz="3"]')
    check(docs(key)['trip/main'].get('length') == 'short', 'rough length saved from "Not sure yet"')
    pg.locator('.wiz-acts .link', has_text='Skip for now').click(); pg.wait_for_selector('.wiz[data-wiz="4"]')
    pg.fill('.wiz-search input', 'lisbon'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    d = docs(key)
    check(d['trip/main']['dest'].get('country') == 'PT' and 'stops/lisbon' in d and pg.locator('.wiz-map').count() == 0, 'no Maps key: a country by name, stops by name, and no empty map')
    finish(pg, f'wizard-nokey-{tag}')


def wizard_reduced(b, w):
    wizard(b, w, reduced=True)


# ---------------------------------------------------------------- many trips
def many(b, w):
    tag = str(w)
    print(f'\n== My trips: create, switch, duplicate, leave at {w}px ==')
    d = seed(alex=True, extra={'trip/main': {'start': '2027-04-06', 'end': '2027-04-16', 'length': 'dates'}, 'bookings/lodging-tokyo': {'status': 'booked', 'cost': 640},
                               'stops/tokyo': {'stay': {'name': 'Hotel Gracery', 'confirmation': 'X1', 'price': 640}}})
    d['places/p01']['votes'] = {SAM: 'yes', ALEX: 'yes'}
    reset(d)
    # the live trip's shape: one person, no createdBy. That person is the owner.
    reset(seed())
    pg = v4._open(b, w); pg.wait_for_selector('.home'); pg.wait_for_timeout(600)
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check('You started this one' in pg.locator('.tcard').inner_text() and 'invited' not in pg.locator('.tcard').inner_text() and pg.evaluate("JSON.parse(localStorage.getItem('tp:trips'))[0].role") == 'owner' and docs()['trip/main'].get('createdBy') == SAM,
          'the only person on an older trip is its owner, and that is written down once: ' + pg.locator('.tcard').inner_text().replace('\n', ' '))
    finish(pg, f'many-owner-{tag}')
    reset(d)
    pg = v4._open(b, w)
    pg.wait_for_selector('.home')
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check('You were invited' in pg.locator('.tcard').inner_text(), 'with two people and no record of who started it, nobody is called the owner')
    check(pg.locator('.sheet-h h2').inner_text() == 'My trips' and pg.locator('.tcard').count() == 1 and 'Japan 2027' in pg.locator('.tcard').inner_text() and 'Apr 6 to Apr 16' in pg.locator('.tcard').inner_text() and pg.locator('.tcard .mini-pin').count() == 3,
          'tap the trip name: My trips, each with a mini route and dates: ' + pg.locator('.tcard').inner_text().replace('\n', ' '))
    shot(pg, f'trips-{tag}')
    pg.evaluate(WATCH)
    pg.locator('.sheet .btn', has_text='New trip').click(); pg.wait_for_selector('.wiz[data-wiz="0"]')
    check(pg.evaluate('window.__SEEN.welcome') == 0, 'New trip from the switcher never shows the invite screen')
    k2 = pg.evaluate("localStorage.getItem('tp:key')")
    check(k2 != KEY and len(trips()) == 2 and docs(k2)['people/' + pg.evaluate("localStorage.getItem('tp:me')")]['name'] == 'Samuel', 'New trip makes a second trip, and remembers your name from the first')
    pg.fill('.wiz-search input', 'Italy'); pg.wait_for_selector('.wiz-sugg .ps-row'); pg.locator('.wiz-sugg .ps-row').first.click(); pg.wait_for_selector('[data-dest="Italy"]'); pg.wait_for_timeout(300)
    pg.click('.wiz-h button[aria-label="Close and finish later"]'); pg.wait_for_selector('.home')
    check(pg.locator('.top h1').inner_text() == 'Italy', 'the new trip is open: ' + pg.locator('.top h1').inner_text())
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    names = pg.locator('.tcard b').all_inner_texts()
    check(names == ['Italy', 'Japan 2027'] and pg.locator('.tcard.on b').inner_text() == 'Italy', 'both trips on the list, the open one marked: ' + ', '.join(names))
    pg.locator('.tcard', has_text='Japan 2027').click(); pg.wait_for_selector('.home'); pg.wait_for_function("document.querySelector('.top h1')?.innerText === 'Japan 2027'")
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
    check(pg.evaluate("localStorage.getItem('tp:me')") == SAM and pg.locator('[data-welcome]').count() == 0 and pg.locator('.wiz').count() == 0, 'you are yourself on the copy, with no intro and no wizard')
    check(docs(KEY)['places/p01']['votes'] == {SAM: 'yes', ALEX: 'yes'}, 'the original is untouched')
    shot(pg, f'trips-copy-{tag}')
    # leave the copy on this device
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet .set')
    tap(pg, pg.locator('.sheet .btn', has_text='Leave this trip')); tap(pg, pg.locator('.sheet .btn.danger', has_text='Leave the trip'))
    pg.wait_for_selector('.land .land-trips')
    names = pg.locator('.land .tcard b').all_inner_texts()
    check(sorted(names) == ['Italy', 'Japan 2027'] and pg.evaluate("localStorage.getItem('tp:key')") is None and len(trips()) == 3, 'leaving forgets it here only; the landing lists the rest: ' + ', '.join(names))
    shot(pg, f'landing-trips-{tag}')
    # join with a link
    pg.fill('.join input', APP + '?t=' + k3); pg.click('.join .btn'); pg.wait_for_selector('[data-welcome="invite"]')
    check('invited you to plan Japan 2027 copy' in pg.locator('.gate-card h1').inner_text(), 'pasting an invite on the landing opens that trip: ' + pg.locator('.gate-card h1').inner_text())
    pg.click('.lockbtn'); pg.locator('.who', has_text='Samuel').click(); pg.wait_for_selector('.home')
    pg.click('.top .brand'); pg.wait_for_selector('.sheet .tcard')
    check(pg.locator('.tcard').count() == 3 and pg.locator('.rowlinks button', has_text='All trips').count() == 0, 'and it is back on My trips (the vague "All trips" row is gone)')
    pg.locator('.sheet .tcard', has_text='Italy').click(); pg.wait_for_function("document.querySelector('.top h1')?.innerText === 'Italy'")
    check(pg.locator('[data-setup]').count() == 1, 'the half-set-up trip still offers to finish')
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
    reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000)}}))
    pg = v4._open(b, w, init=[FAKE_PUSH])
    pg.wait_for_selector('.home')
    check(pg.evaluate('window.__PUSH.registered').endswith('/trip-planner/sw.js'), 'the service worker is registered from the site root')
    check(pg.locator('.pushcard').count() == 0, 'no push prompt until someone else has changed something')
    rpc('put_doc', 'stops/hakone', {'nights': 2, **stamp(kind='nights')})
    pg.wait_for_selector('.toast button:has-text("See")', timeout=6000); pg.wait_for_timeout(500)
    check(pg.locator('.pushcard').count() == 0, 'and not on the same visit as that first change')
    pg.reload(); pg.wait_for_selector('.story'); pg.click('.story-f .btn.pri'); pg.wait_for_selector('[data-caught-up]'); pg.click('.story-f .btn.pri')
    pg.wait_for_selector('.home .pushcard', timeout=6000)
    t = pg.locator('.pushcard').inner_text()
    order = pg.evaluate("(() => { const u = document.querySelector('.upnext'), p = document.querySelector('.pushcard'); return !!(u.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING) })()")
    hgt = pg.locator('.pushcard').bounding_box()['height']
    check('Know when Alex changes something' in t and 'One short summary' in t and pg.locator('.pushcard .btn.pri').inner_text() == 'Turn on' and order and hgt < (150 if w < 700 else 110), f'on the next visit Home offers notifications in a compact card ({round(hgt)}px) below Up next')
    shot(pg, f'push-ask-{tag}')
    pg.click('.pushcard .btn.pri'); pg.wait_for_timeout(700)
    s = subs()
    chan = pg.evaluate("JSON.parse(localStorage.getItem('tp:trips'))[0].chan")
    call = pg.evaluate('window.__PUSH.subscribed')
    check(call == [{'userVisibleOnly': True, 'keyLen': 65}], f'pushManager.subscribe with userVisibleOnly and the 65-byte VAPID key: {call}')
    check(len(s) == 1 and s[0]['person'] == SAM and s[0]['sub']['endpoint'] == 'https://push.example/send/abc123' and s[0]['sub']['keys'] == {'p256dh': 'BPk', 'auth': 'aaa'} and s[0]['sub']['open'] == chan and chan.startswith('trip-') and KEY not in str(s),
          'save_push_sub stores the subscription for this person, with the trip’s public channel (never its key) as the thing to open')
    check(pg.locator('.pushcard').count() == 0, 'the card goes away once it is on')
    pg.evaluate("location.hash = '#settings'"); pg.wait_for_selector('.sheet [data-push-setting="on"]')
    check('On for this trip on this device' in pg.locator('[data-push-setting]').inner_text(), 'Settings shows notifications are on')
    shot(pg, f'push-settings-{tag}')
    pg.locator('[data-push-setting] .btn', has_text='Turn off').click(); pg.wait_for_timeout(600)
    check(subs() == [] and pg.evaluate('window.__PUSH.unsubscribed') == 1 and pg.locator('.sheet [data-push-setting="ask"] .btn.pri').count() == 1, 'Turn off calls delete_push_sub and unsubscribes the browser')
    # blocked
    pg.evaluate('window.__PUSH_DENY = true')
    pg.locator('[data-push-setting] .btn.pri').click(); pg.wait_for_timeout(500)
    check(pg.locator('.sheet [data-push-setting="blocked"]').count() == 1 and subs() == [] and 'blocked' in toast(pg), 'if the browser says no, the app says how to fix it and saves nothing')
    finish(pg, f'push-{tag}')
    # "Not now" is remembered
    reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000)}}))
    pg = v4._open(b, w, init=[FAKE_PUSH, "localStorage.setItem('tp:gotchange', '1')"]); pg.wait_for_selector('.home .pushcard', timeout=6000)
    pg.locator('.pushcard .btn', has_text='Not now').click(); pg.wait_for_timeout(200)
    pg.reload(); pg.wait_for_selector('.home'); pg.wait_for_timeout(600)
    check(pg.locator('.pushcard').count() == 0 and pg.locator('.home-foot .link', has_text='Notifications').count() == 1, '"Not now" is respected; a quiet Notifications link stays in the footer')
    finish(pg, f'push-later-{tag}')
    # iPhone in Safari: explain Add to Home Screen
    if w < 700:
        reset(seed(alex=True, extra={'seen/' + SAM: {'at': int(time.time() * 1000)}}))
        pg = v4._open(b, w, init=[FAKE_PUSH, "localStorage.setItem('tp:gotchange', '1')"], ua=IPHONE); pg.wait_for_selector('.pushcard[data-push="needs-install"]', timeout=6000)
        check(pg.locator('.pushcard .install').count() == 0 and pg.locator('.pushcard').bounding_box()['height'] < 150, 'the iPhone card is compact, with the steps behind "How?"')
        pg.locator('.pushcard .btn', has_text='How?').click()
        steps = pg.locator('.pushcard .install li b').all_inner_texts()
        check(steps == ['1. Tap Share', '2. Add to Home Screen'] and 'iOS 16.4' in pg.locator('.pushcard').inner_text() and pg.locator('.pushcard .btn.pri').count() == 0, 'on an iPhone in Safari the card explains Add to Home Screen in two steps: ' + ' / '.join(steps))
        shot(pg, f'push-iphone-{tag}')
        finish(pg, f'push-iphone-{tag}')
    # the real files: manifest, icons, worker
    pg = v4._open(b, w); pg.wait_for_selector('.home')
    info = pg.evaluate("""(async () => {
      const base = '/trip-planner/'
      const m = await (await fetch(base + 'manifest.webmanifest')).json()
      const icons = await Promise.all(m.icons.map(async i => { const r = await fetch(base + i.src); return [i.sizes, r.status, r.headers.get('content-type')] }))
      const sw = await (await fetch(base + 'sw.js')).text()
      const reg = await navigator.serviceWorker.getRegistration(base)
      return { name: m.name, display: m.display, start: m.start_url, icons, push: sw.includes("addEventListener('push'"), click: sw.includes("addEventListener('notificationclick'"), catchup: sw.includes('#catchup'), fetches: sw.includes("addEventListener('fetch'"), link: document.querySelector('link[rel=manifest]')?.getAttribute('href'), reg: !!reg }
    })()""")
    check(info['display'] == 'standalone' and info['link'] == '/trip-planner/manifest.webmanifest' and all(i[1] == 200 for i in info['icons']) and ['192x192', 200, 'image/png'] in info['icons'] and ['512x512', 200, 'image/png'] in info['icons'], f'installable: a manifest and PNG icons at 192 and 512: {info["icons"]}')
    check(info['push'] and info['click'] and info['catchup'] and not info['fetches'], 'sw.js shows pushes, opens the catch-up on tap, and never touches page loads')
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
    reset(seed())
    if w < 700:
        ctx_ua = IPHONE
        pg = v4._open(b, w, hash_='#map', ua=ctx_ua, init=[PROBE])
        pg.wait_for_selector('.fbar button.fcell[aria-label^="From"]')
        # the tap itself must leave focus in the sheet's field: that is what makes iOS raise the keyboard
        pg.locator('.fbar button.fcell[aria-label^="From"]').tap()
        ae = pg.evaluate('window.__AE')
        check(len(ae) == 1 and ae[0]['tag'] == 'INPUT' and ae[0]['inSheet'] and ae[0]['label'] == 'From', f'iPhone: focus is in the sheet’s field within the tap’s own click task: {ae}')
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
        row.dispatch_event('pointerdown'); 
        check(pg.evaluate("document.activeElement.classList.contains('ssheet-in')"), 'pressing a row does not blur the field before the tap lands')
        row.tap(); pg.wait_for_timeout(300)
        check(pg.locator('[data-search-sheet]').count() == 0 and docs()['people/' + SAM].get('homeAirport') == 'SFO' and pg.evaluate("document.activeElement.getAttribute('aria-label') || ''").startswith('From'), 'choosing closes the sheet, saves, and returns focus to the cell')
        pg.evaluate('window.__AE = []')
        pg.locator('.fbar button.fcell[aria-label^="To"]').tap(); pg.keyboard.type('Japan', delay=10); pg.wait_for_timeout(250)
        check(pg.locator('.af-head').inner_text().upper() == 'AIRPORTS IN JAPAN' and pg.locator('.ssheet-list .af-row').count() >= 6, 'a country lists its airports in the sheet')
        pg.locator('.ssheet-top .icon-btn[aria-label="Back"]').tap(); pg.wait_for_timeout(200)
        check(pg.locator('[data-search-sheet]').count() == 0, 'Back closes the sheet without choosing')
        pg.locator('.fbar button.fcell[aria-label^="To"]').tap(); pg.keyboard.type('HND', delay=10); pg.wait_for_timeout(200); pg.locator('.af-row').first.tap(); pg.wait_for_timeout(300)
        # dates: a full-screen calendar, two taps
        pg.locator('.fbar .dc button.fcell').tap(); pg.wait_for_selector('[data-cal-sheet]')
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
        d = docs()['trip/main']
        check(d.get('start') == '2027-04-06' and d.get('end') == '2027-04-16' and '10 nights' in pg.locator('.cal-say').inner_text(), 'second tap sets the range and saves it: ' + pg.locator('.cal-say').inner_text())
        shot(pg, f'input-calendar-range-{tag}')
        pg.locator('[data-cal-sheet] .cal-f .btn.pri').tap(); pg.wait_for_timeout(250)
        check(pg.locator('[data-cal-sheet]').count() == 0 and 'Apr 6' in pg.locator('.fsum, .fbar').first.inner_text(), 'Done closes it and the bar shows the dates')
        # the guide's "Set airports" hands focus over without a timeout gap
        reset(seed()); pg.reload(); pg.wait_for_selector('.guide'); pg.evaluate('window.__AE = []')
        if pg.locator('.guide.open').count() == 0:
            pg.locator('.guide-bar').tap()
        pg.locator('.guide .g-actions .btn', has_text='Set airports').tap()
        ae = pg.evaluate('window.__AE')
        check(ae and ae[-1]['tag'] == 'INPUT', f'opened from the guide: the tap puts focus in a field at once, so the keyboard is already up: {ae[-1] if ae else None}')
        pg.wait_for_selector('[data-search-sheet]'); pg.wait_for_timeout(200)
        check(pg.evaluate("document.activeElement.classList.contains('ssheet-in')"), 'and focus then moves into the sheet’s field')
        finish(pg, f'inputs-{tag}')
        return
    pg = v4._open(b, w, hash_='#map', init=[PROBE])
    pg.wait_for_selector('.fbar button.fcell[aria-label^="From"]')
    tap(pg, '.ftog input'); pg.wait_for_selector('.fbar-wrap button.fcell[aria-label^="Fly home from"]')
    pg.click('.fbar button.fcell[aria-label^="From"]')
    ae = pg.evaluate('window.__AE')
    check(ae[-1]['tag'] == 'INPUT' and ae[-1]['label'] == 'From' and pg.locator('[data-search-sheet]').count() == 0, 'desktop: focus is in the field within the click, and the popover is kept')
    pg.keyboard.type('san', delay=10); pg.wait_for_timeout(200)
    check(pg.locator('.af-pop .af-row').count() >= 1 and overlaps(pg, '.af-pop', '.fcell') == 0, 'the popover covers no other field (it moves below the "Fly home from" row)')
    shot(pg, f'input-airport-popover-{tag}')
    pg.keyboard.press('Escape')
    pg.click('.fbar .dc button.fcell'); pg.wait_for_selector('.cal-pop')
    check(pg.locator('.cal-m').count() == 2 and overlaps(pg, '.cal-pop', '.fcell') == 0 and pg.locator('[data-cal-sheet]').count() == 0, 'the calendar popover covers no field either')
    shot(pg, f'input-calendar-popover-{tag}')
    finish(pg, f'inputs-{tag}')


SCENARIOS = [inputs, invite, catchup, flood, home, wizard, wizard_reduced, many, push]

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
