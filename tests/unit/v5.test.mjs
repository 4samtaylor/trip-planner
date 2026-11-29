/* Unit tests for v5: the new trip functions on the fake database, the catch-up grouping rules, the budget estimate,
   the progress rings, and the trip-copy rules. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FakeDb, fakeClient } from '../fake/core.mjs'
import { createBackend } from '../../src/lib/backend.ts'
import { buildCards, capCards, digest, eventsOf, safeKey, GROUP_MS } from '../../src/lib/activity.ts'
import { estimate, progress, overall, jpFare, flightGuess, JP_RATES, JPY_PER_USD } from '../../src/lib/estimate.ts'
import { copyDocs, newKey, keyFromInvite, KEY_OK } from '../../src/lib/trips.ts'

const KEY = 'test-key-0123456789-abcdef'
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms))

test('create_trip makes an empty trip, refuses bad keys and names, and is rate limited', () => {
  const db = new FakeDb()
  const k = newKey()
  assert.match(k, /^[A-Za-z0-9_-]{32}$/); assert.ok(KEY_OK.test(k)); assert.notEqual(k, newKey())
  assert.deepEqual(db.rpc('create_trip', { p_key: k, p_name: 'Portugal' }), { ok: true })
  assert.deepEqual(db.rpc('get_docs', { p_key: k }), [])
  assert.equal(db.rpc('trip_info', { p_key: k }).name, 'Portugal')
  assert.throws(() => db.rpc('create_trip', { p_key: k, p_name: 'Again' }), /key_taken/)
  assert.throws(() => db.rpc('create_trip', { p_key: 'short', p_name: 'x' }), /invalid_key/)
  assert.throws(() => db.rpc('create_trip', { p_key: newKey(), p_name: '  ' }), /invalid_name/)
  db.createLimit = 2
  db.rpc('create_trip', { p_key: newKey(), p_name: 'Two' })
  assert.throws(() => db.rpc('create_trip', { p_key: newKey(), p_name: 'Three' }), /rate_limited/)
  assert.throws(() => db.rpc('trip_info', { p_key: 'nobody-has-this-key-at-all' }), /not_granted/)
})

test('get_activity logs every write with who, before and after, newest first, and honours since and limit', () => {
  const db = new FakeDb()
  db.grant(KEY, { 'stops/kyoto': { city: 'Kyoto', nights: 2 } }, 'sam')
  assert.deepEqual(db.rpc('get_activity', { p_key: KEY }), [], 'seeding is not activity')
  db.rpc('put_doc', { p_key: KEY, p_path: 'stops/kyoto', p_data: { nights: 3 }, p_mode: 'update', p_by: 'alex' })
  db.rpc('put_doc', { p_key: KEY, p_path: 'places/p1', p_data: { name: 'Ichiran' }, p_mode: 'set', p_by: 'alex' })
  const mid = db.rpc('get_activity', { p_key: KEY })[0].at
  db.rpc('delete_doc', { p_key: KEY, p_path: 'places/p1', p_by: 'sam' })
  db.rpc('put_doc', { p_key: KEY, p_path: 'places/p2', p_data: { name: 'Solo' }, p_mode: 'set', p_by: 'alex' })
  db.rpc('delete_doc', { p_key: KEY, p_path: 'places/p2' })
  const rows = db.rpc('get_activity', { p_key: KEY })
  assert.deepEqual(rows.map(r => [r.path, r.op, r.by]), [['places/p2', 'delete', 'alex'], ['places/p2', 'create', 'alex'], ['places/p1', 'delete', 'sam'], ['places/p1', 'create', 'alex'], ['stops/kyoto', 'update', 'alex']])
  assert.deepEqual(rows[4].before, { city: 'Kyoto', nights: 2 }); assert.deepEqual(rows[4].after, { city: 'Kyoto', nights: 3 })
  assert.equal(rows[3].before, null); assert.deepEqual(rows[2].before, { name: 'Ichiran' }); assert.equal(rows[2].after, null)
  assert.equal(db.rpc('get_activity', { p_key: KEY, p_since: mid }).length, 3)
  assert.equal(db.rpc('get_activity', { p_key: KEY, p_limit: 2 }).length, 2)
  db.rpc('put_doc', { p_key: KEY, p_path: 'days/d1', p_data: { notes: 'x'.repeat(9000) }, p_mode: 'set', p_by: 'alex' })
  const big = db.rpc('get_activity', { p_key: KEY })[0]
  assert.equal(big.after, null, 'big docs carry no before or after')
  assert.ok(Date.parse(db.rpc('trip_info', { p_key: KEY }).last_change) >= Date.parse(mid))
})

test('push subscriptions are saved per endpoint and can be removed', () => {
  const db = new FakeDb()
  db.grant(KEY, {})
  const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'k', auth: 'a' }, open: 'trip-123' }
  assert.deepEqual(db.rpc('save_push_sub', { p_key: KEY, p_person: 'sam', p_sub: sub }), { ok: true })
  db.rpc('save_push_sub', { p_key: KEY, p_person: 'sam', p_sub: sub })
  assert.equal(db.subs.get(KEY).size, 1)
  assert.equal(db.subs.get(KEY).get(sub.endpoint).sub.open, 'trip-123')
  assert.throws(() => db.rpc('save_push_sub', { p_key: KEY, p_person: 'sam', p_sub: { endpoint: 'http://x' } }), /invalid_sub/)
  db.rpc('delete_push_sub', { p_key: KEY, p_endpoint: sub.endpoint })
  assert.equal(db.subs.get(KEY).size, 0)
})

test('the backend names who deleted a doc, and passes other trip functions through', async () => {
  const fake = new FakeDb(); fake.grant(KEY, { 'checklist/c1': { text: 'Passport' } })
  const b = createBackend({ client: fakeClient(fake), key: KEY, by: () => 'sam', timers: false })
  await b.ready; await b.refresh(); await tick()
  await b.db.doc('checklist/c1').delete()
  assert.equal(fake.log.at(-1).fn, 'delete_doc'); assert.equal(fake.log.at(-1).by, 'sam')
  const rows = await b.rpc('get_activity', {})
  assert.deepEqual([rows[0].op, rows[0].by], ['delete', 'sam'])
  assert.deepEqual(Object.keys(b.all()), [])
  await b.db.doc('trip/main').set({ name: 'T' })
  assert.deepEqual(b.all(), { 'trip/main': { name: 'T' } })
  b.close()
})

/* ---- catch-up grouping ---- */
const T0 = Date.parse('2027-01-10T10:00:00Z')
let n = 0
const row = (path, op, before, after, min = 0, by = 'alex') => ({ id: ++n, path, op, by, at: new Date(T0 + min * 60000).toISOString(), before, after })
const stops = [{ id: 'tokyo', city: 'Tokyo', nights: 3 }, { id: 'hakone', city: 'Hakone', nights: 2 }, { id: 'kyoto', city: 'Kyoto', nights: 3 }, { id: 'osaka', city: 'Osaka', nights: 1 }]
const places = { p1: { id: 'p1', name: 'Fushimi Inari', city: 'Kyoto', type: 'Sight', votes: { sam: 'yes', alex: 'yes' } }, p2: { id: 'p2', name: 'Nishiki Market', city: 'Kyoto', type: 'Food', votes: { sam: 'yes', alex: 'yes' } }, p3: { id: 'p3', name: 'Gion', city: 'Kyoto', type: 'Sight', votes: { sam: 'pass', alex: 'yes' } } }
const ctx = { me: 'sam', stops, places, nameOf: id => ({ alex: 'Alex', sam: 'Samuel' })[id] || 'Friend', dayStop: d => (d <= 3 ? 'tokyo' : 'kyoto'), bookingLabel: k => (k === 'shibuya' ? 'Shibuya Sky tickets' : ''), targetLabel: t => (t === 'place:p1' ? 'Fushimi Inari' : 'something') }

test('same person, same kind, within 30 minutes: one card. Later ones start a new card', () => {
  const rows = [
    row('places/a', 'create', null, { name: 'Ichiran', city: 'Kyoto', type: 'Food' }, 0),
    row('places/b', 'create', null, { name: 'Kinkaku-ji', city: 'Kyoto', type: 'Sight' }, 10),
    row('places/c', 'create', null, { name: 'Philosopher’s Path', city: 'Kyoto', type: 'Nature' }, 35),
    row('places/d', 'create', null, { name: 'Dotonbori', city: 'Osaka', type: 'Food' }, 36),
    row('places/e', 'create', null, { name: 'Late one', city: 'Kyoto', type: 'Food' }, 35 + GROUP_MS / 60000 + 1),
  ]
  const cards = buildCards(rows, ctx)
  assert.deepEqual(cards.map(c => c.title), ['suggested Late one in Kyoto', 'suggested Dotonbori in Osaka', 'added 3 spots in Kyoto'])
  const k = cards[2]
  assert.equal(k.count, 3); assert.deepEqual(k.lines.map(l => l.target), ['place:a', 'place:b', 'place:c'])
  assert.deepEqual(k.see, { tab: 'days', stop: 'kyoto', spots: true })
  assert.equal(cards[0].at, T0 + (35 + 31) * 60000, 'newest first')
})

test('nights: before and after, several taps are one change, and a change that nets to zero is dropped', () => {
  const cards = buildCards([
    row('stops/hakone', 'update', { city: 'Hakone', nights: 1 }, { city: 'Hakone', nights: 3 }, 0),
    row('stops/hakone', 'update', { city: 'Hakone', nights: 3 }, { city: 'Hakone', nights: 2 }, 1),
    row('stops/osaka', 'update', { city: 'Osaka', nights: 2 }, { city: 'Osaka', nights: 1 }, 2),
    row('stops/tokyo', 'update', { city: 'Tokyo', nights: 3 }, { city: 'Tokyo', nights: 4 }, 3),
    row('stops/tokyo', 'update', { city: 'Tokyo', nights: 4 }, { city: 'Tokyo', nights: 3 }, 4),
  ], ctx)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].title, 'moved Hakone to 2 nights · Osaka now 1')
  assert.deepEqual(cards[0].lines.map(l => [l.text, l.before, l.after]), [['Hakone', '1 night', '2 nights'], ['Osaka', '2 nights', '1 night']])
  assert.deepEqual(buildCards([row('stops/tokyo', 'update', { nights: 3, order: 10 }, { nights: 3, order: 20 }, 0), row('stops/tokyo', 'update', { nights: 3, order: 20 }, { nights: 3, order: 10 }, 1)], ctx), [], 'a reorder that nets to zero is noise')
})

test('votes fold into one card whatever the time, and count what you both want', () => {
  const v = (id, vote, min) => row('places/' + id, 'update', { ...places[id], votes: { sam: places[id].votes.sam } }, { ...places[id], votes: { ...places[id].votes, alex: vote } }, min)
  const cards = buildCards([v('p1', 'yes', 0), v('p2', 'yes', 90), v('p3', 'yes', 400)], ctx)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].title, 'voted on 3 spots: you both want 2')
  assert.equal(cards[0].lines[0].text, 'Yes to 3')
})

test('booking a stay merges the stop and the booking row into one card', () => {
  const stay = { name: 'Hotel Gracery Shinjuku', price: 640, confirmation: 'TYO-1', rating: 4.3 }
  const cards = buildCards([
    row('stops/tokyo', 'update', { city: 'Tokyo', nights: 3 }, { city: 'Tokyo', nights: 3, stay }, 0),
    row('bookings/lodging-tokyo', 'create', null, { status: 'booked', code: 'TYO-1', cost: 640 }, 0),
  ], ctx)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].title, 'booked Hotel Gracery Shinjuku · $640 · code saved')
  assert.deepEqual(cards[0].see, { tab: 'map', stop: 'tokyo' })
  const picked = buildCards([row('stops/kyoto', 'update', { city: 'Kyoto' }, { city: 'Kyoto', stay: { name: 'Ryokan Sakura' } }, 0)], ctx)
  assert.equal(picked[0].title, 'picked Ryokan Sakura in Kyoto')
})

test('a day pick reads like a sentence and links to the day', () => {
  const c = buildCards([row('days/d2', 'update', { slots: {} }, { slots: { bfast: { chosen: 'g1', candidates: { g1: { name: 'Onibus Coffee', rating: 4.6 } } } } }, 0)], ctx)
  assert.equal(c.length, 1)
  assert.equal(c[0].title, 'picked breakfast on Day 2: Onibus Coffee (4.6★)')
  assert.deepEqual(c[0].see, { tab: 'days', stop: 'tokyo', day: 2 })
  const s2 = buildCards([row('days/d5', 'update', { slots: {} }, { slots: { dinner: { candidates: { g2: { name: 'Ichiran' } } } } }, 0)], ctx)
  assert.equal(s2[0].title, 'suggested Ichiran for Day 5 dinner')
})

test('noise is ignored: your own changes, seen marks, guide flags, stamps', () => {
  const rows = [
    row('stops/kyoto', 'update', { nights: 2 }, { nights: 3 }, 0, 'sam'),
    row('seen/alex', 'update', { at: 1 }, { at: 2 }, 1),
    row('trip/main', 'update', { name: 'J', guide: {} }, { name: 'J', guide: { dates: 'done' }, updatedAt: 5 }, 2),
    row('places/p1', 'update', { ...places.p1, updatedAt: 1 }, { ...places.p1, updatedAt: 2 }, 3),
    row('people/alex', 'update', { name: 'Alex' }, { name: 'Alex', onboarded: true }, 4),
    row('config/maps', 'update', {}, { apiKey: 'k' }, 5),
    row('stops/kyoto', 'update', { nights: 2 }, { nights: 3 }, 6, null),
  ]
  assert.deepEqual(buildCards(rows, ctx), [])
  assert.equal(rows.flatMap(r => eventsOf(r, ctx)).length, 0)
})

test('flights, bookings, polls, comments and reactions each get a card; the digest sums them up', () => {
  const rows = [
    row('flights/f1', 'create', null, { from: 'SFO', to: 'HND', price: 980, code: 'ABC' }, 0),
    row('bookings/shibuya', 'update', { status: 'todo' }, { status: 'booked', cost: 30 }, 1),
    row('decisions/q1', 'create', null, { q: 'Ryokan or hotel?', options: ['Ryokan', 'Hotel'] }, 2),
    row('comments/c1', 'create', null, { target: 'place:p1', text: 'Love this @Samuel', mentions: ['sam'] }, 3),
    row('reactions/place:p1', 'update', {}, { alex: '❤️' }, 4),
    row('trip/main', 'update', { start: '2027-04-06', end: '2027-04-16' }, { start: '2027-04-07', end: '2027-04-17' }, 5),
  ]
  const cards = buildCards(rows, ctx)
  const t = Object.fromEntries(cards.map(c => [c.kind, c.title]))
  assert.equal(t.flight, 'booked the SFO to HND flight · $980 · code saved')
  assert.equal(t.booked, 'booked Shibuya Sky tickets · $30')
  assert.equal(t['poll-new'], 'asked: Ryokan or hotel?')
  assert.equal(t.comment, 'mentioned you on Fushimi Inari')
  assert.equal(t.reaction, 'reacted ❤️ to Fushimi Inari')
  assert.equal(t.dates, 'set the dates: Apr 7 to Apr 17')
  assert.equal(cards.find(c => c.kind === 'comment').target, 'place:p1')
  assert.match(digest(cards, 'Japan 2027', ctx.nameOf), /^Alex made 6 changes to Japan 2027: /)
  assert.equal(digest(cards.slice(0, 1), 'Japan 2027', ctx.nameOf), 'Alex set the dates: Apr 7 to Apr 17')
  const blind = buildCards([row('places/p1', 'update', null, null, 0)], ctx)
  assert.equal(blind[0].title, 'updated Fushimi Inari', 'a big doc with no before or after still says something')
})

/* ---- budget and progress ---- */
test('budget estimate: Japan defaults, booked and planned kept apart, and your own numbers win', () => {
  const base = { japan: true, travelers: 2, nights: 10, target: 7000, extras: {}, byCat: {},
    stops: [{ id: 'tokyo', city: 'Tokyo', nights: 4, hasCost: false }, { id: 'kyoto', city: 'Kyoto', nights: 4, hasCost: false }, { id: 'osaka', city: 'Osaka', nights: 2, hasCost: false }],
    legs: [{ km: 8270, booked: false, hasCost: false }, { km: 8270, booked: false, hasCost: false }] }
  assert.equal(JP_RATES.hotel, 18000 / JPY_PER_USD); assert.equal(JP_RATES.food, 6000 / JPY_PER_USD)
  const e = estimate(base)
  const line = c => e.lines.find(l => l.cat === c)
  assert.equal(line('Lodging').estimated, Math.round(4 * 120 * 1.2 + 4 * 120 * 1.15 + 2 * 120), 'one room, city by city')
  assert.equal(line('Food & drink').estimated, 11 * 40 * 2)
  assert.equal(line('Trains & transit').estimated, (Math.round(14170 / 150) + Math.round(580 / 150) + 11 * Math.round(1000 / 150)) * 2, 'fares from the table plus local rides')
  assert.equal(line('Flights').estimated, flightGuess(8270) * 2 * 2)
  assert.equal(e.booked, 0); assert.equal(e.planned, 0); assert.equal(e.total, e.estimated); assert.equal(e.perPerson, e.total / 2)
  assert.equal(e.left, 7000 - e.total)
  assert.equal(jpFare('Kyoto', 'Tokyo'), 14170); assert.equal(jpFare('Tokyo', 'Lisbon'), null)
  /* Tokyo is booked for $700, one flight is saved, and they typed $500 of spending money. */
  const e2 = estimate({ ...base, extras: { 'Spending money': 500 }, byCat: { Lodging: { plan: 700, booked: 700 }, Flights: { plan: 1960, booked: 1960 } },
    stops: base.stops.map(s => (s.id === 'tokyo' ? { ...s, hasCost: true } : s)), legs: [{ km: 8270, booked: true, hasCost: true }, base.legs[1]] })
  const l2 = c => e2.lines.find(l => l.cat === c)
  assert.equal(e2.booked, 2660); assert.equal(e2.planned, 500)
  assert.equal(l2('Lodging').estimated, Math.round(4 * 120 * 1.15 + 2 * 120)); assert.equal(l2('Flights').estimated, flightGuess(8270) * 2)
  assert.equal(e2.total, 2660 + 500 + e2.estimated)
  /* Their own hotel number replaces ours everywhere; an Extra on food turns that guess off. */
  const e3 = estimate({ ...base, rates: { hotel: 200 }, extras: { 'Food & drink': 900 } })
  assert.equal(e3.lines.find(l => l.cat === 'Lodging').estimated, 10 * 200)
  assert.deepEqual([e3.lines.find(l => l.cat === 'Food & drink').estimated, e3.lines.find(l => l.cat === 'Food & drink').planned], [0, 900])
  const world = estimate({ ...base, japan: false, stops: [{ id: 'lisbon', city: 'Lisbon', nights: 7, hasCost: false, lat: 38.72, lng: -9.14 }, { id: 'porto', city: 'Porto', nights: 3, hasCost: false, lat: 41.16, lng: -8.63 }] })
  assert.equal(world.lines.find(l => l.cat === 'Lodging').estimated, 10 * 140)
  assert.equal(estimate({ ...base, travelers: 3 }).rooms, 2)
})

test('progress rings: five of them, each from 0 to 1', () => {
  const none = progress({ datesSet: false, legs: 0, legsBooked: 0, stops: 0, nightsPlaced: 0, nightsAvail: null, stays: [], days: 0, daysShaped: 0, toBook: 0, booked: 0 })
  assert.deepEqual(none.map(r => r.id), ['dates', 'stops', 'stays', 'days', 'booked']); assert.equal(overall(none), 0)
  const mid = progress({ datesSet: true, legs: 2, legsBooked: 1, stops: 3, nightsPlaced: 8, nightsAvail: 10, stays: [{ picked: true, booked: true }, { picked: true, booked: false }, { picked: false, booked: false }], days: 11, daysShaped: 4, toBook: 6, booked: 2 })
  assert.deepEqual(mid.map(r => Math.round(r.value * 100)), [75, 90, 50, 36, 25])
  assert.equal(mid[0].text, '1 of 2 flights booked'); assert.equal(mid[2].text, '1 of 3 booked')
  const done = progress({ datesSet: true, legs: 2, legsBooked: 2, stops: 3, nightsPlaced: 10, nightsAvail: 10, stays: [{ picked: true, booked: true }], days: 11, daysShaped: 11, toBook: 0, booked: 5 })
  assert.equal(overall(done), 1)
})

test('duplicating a trip: a clean template by default, everything when asked', () => {
  const docs = {
    'trip/main': { name: 'Japan 2027', start: '2027-04-06', guide: { dates: 'done' }, updatedBy: 'alex' },
    'people/sam': { name: 'Samuel' }, 'people/alex': { name: 'Alex' }, 'seen/sam': { at: 1 },
    'places/p1': { name: 'Ichiran', votes: { sam: 'yes' }, must: { sam: true }, status: 'Booked', cost: 30, day: 2 },
    'stops/kyoto': { city: 'Kyoto', nights: 3, stay: { name: 'Inn', confirmation: 'X', price: 600 }, shortlist: { h1: { name: 'H', votes: { sam: 'yes' } } } },
    'days/d2': { slots: { bfast: { chosen: 'g', candidates: { g: { name: 'Cafe', votes: { sam: 'yes' } } } } } },
    'bookings/lodging-kyoto': { status: 'booked' }, 'flights/f1': { from: 'SFO', to: 'HND' }, 'expenses/e1': { amount: 5 }, 'comments/c1': { text: 'hi' }, 'reactions/place:p1': { alex: '👍' },
    'checklist/c1': { text: 'Passport', done: true },
  }
  const c = copyDocs(docs, { keep: false, me: 'sam', name: 'Japan 2027 copy' })
  assert.deepEqual(Object.keys(c).sort(), ['checklist/c1', 'days/d2', 'people/sam', 'places/p1', 'stops/kyoto', 'trip/main'])
  assert.deepEqual(c['places/p1'], { name: 'Ichiran', status: 'Idea', day: 2 })
  assert.deepEqual(c['stops/kyoto'], { city: 'Kyoto', nights: 3, stay: { name: 'Inn' }, shortlist: { h1: { name: 'H' } } })
  assert.deepEqual(c['days/d2'].slots.bfast.candidates.g, { name: 'Cafe' })
  assert.equal(c['trip/main'].name, 'Japan 2027 copy'); assert.equal(c['trip/main'].createdBy, 'sam'); assert.equal(c['trip/main'].guide, undefined); assert.equal(c['trip/main'].updatedBy, undefined)
  assert.equal(c['checklist/c1'].done, false); assert.equal(c['people/sam'].onboarded, true)
  const k = copyDocs(docs, { keep: true, me: 'sam', name: 'Copy' })
  assert.equal(Object.keys(k).length, Object.keys(docs).length - 1, 'everything but the seen mark')
  assert.deepEqual(k['places/p1'].votes, { sam: 'yes' }); assert.equal(k['bookings/lodging-kyoto'].status, 'booked')
  assert.equal(docs['places/p1'].status, 'Booked', 'the original is untouched')
})

test('an invite can be a whole link or a bare key', () => {
  assert.equal(keyFromInvite('https://x.github.io/trip-planner/?t=' + KEY), KEY)
  assert.equal(keyFromInvite('  ' + KEY + ' '), KEY)
  assert.equal(keyFromInvite('x.github.io/trip-planner/?t=' + KEY + '#home'), KEY)
  assert.equal(keyFromInvite('too-short'), null); assert.equal(keyFromInvite('https://example.com/'), null)
})

test('get_activity pages back with p_before, and an older server that lacks it says so', () => {
  const db = new FakeDb(); db.grant(KEY, {})
  for (let i = 0; i < 7; i++) db.rpc('put_doc', { p_key: KEY, p_path: 'checklist/c' + i, p_data: { text: 't' + i }, p_mode: 'set', p_by: 'alex' })
  const p1 = db.rpc('get_activity', { p_key: KEY, p_limit: 3 })
  const p2 = db.rpc('get_activity', { p_key: KEY, p_limit: 3, p_before: p1.at(-1).at })
  const p3 = db.rpc('get_activity', { p_key: KEY, p_limit: 3, p_before: p2.at(-1).at })
  assert.deepEqual([...p1, ...p2, ...p3].map(r => r.path), ['c6', 'c5', 'c4', 'c3', 'c2', 'c1', 'c0'].map(x => 'checklist/' + x))
  db.noBefore = true
  assert.throws(() => db.rpc('get_activity', { p_key: KEY, p_before: p1.at(-1).at }), /Could not find the function/)
})

test('more cards than fit: the newest 12, then one summary of the rest with counts by kind', () => {
  const rows = []
  for (let i = 0; i < 15; i++) rows.push(row('places/c' + i, 'create', null, { name: 'Spot ' + i, city: 'City' + i, type: 'Sight' }, 600 - i * 40))
  for (let i = 0; i < 20; i++) rows.push(row('checklist/z' + i, 'update', { text: 't', done: false }, { text: 't', done: true }, 0))
  const cards = buildCards(rows, ctx)
  assert.equal(cards.length, 16)
  const capped = capCards(cards, 12)
  assert.equal(capped.length, 13)
  const last = capped.at(-1)
  assert.equal(last.kind, 'older'); assert.equal(last.title, 'and 23 older changes'); assert.equal(last.count, 23)
  assert.deepEqual(last.lines.map(l => l.text), ['20 to-dos ticked off', '3 spots added'])
  assert.equal(last.at, Math.max(...cards.slice(12).map(c => c.at))); assert.equal(last.first, Math.min(...cards.slice(12).map(c => c.first)))
  assert.equal(capCards(cards.slice(0, 12), 12).length, 12, 'nothing to sum up when everything fits')
  assert.match(capCards(cards, 12, true).at(-1).title, /plus more before that$/)
  assert.equal(capCards(cards.slice(0, 3), 12, true).at(-1).title, 'and more changes before these')
  assert.ok(cards.every(c => c.first <= c.at))
})

test('keys made from non-ASCII names stay apart', async () => {
  const { candKey } = await import('../../src/lib/keys.ts')
  const a = candKey({ name: '東京ラーメン' }), b = candKey({ name: '京都ラーメン' })
  assert.notEqual(a, b); assert.match(a, /^[A-Za-z0-9_-]+$/); assert.match(a, /-[0-9a-f]{8}$/)
  assert.equal(candKey({ name: '東京ラーメン' }), a, 'the same name always gives the same key')
  assert.equal(candKey({ name: 'Pontocho alley' }), 'n_pontocho-alley', 'plain names keep the keys they always had')
  assert.equal(candKey({ placeId: 'ChIJ123' }), 'g_ChIJ123')
  assert.notEqual(candKey({ name: 'Café A' }), candKey({ name: 'Cafe A' }))
  assert.notEqual(safeKey('cand:d1:am:n_東京'), safeKey('cand:d1:am:n_京都')); assert.match(safeKey('cand:d1:am:n_東京'), /^[A-Za-z0-9_.:-]+$/)
  assert.equal(safeKey('place:p1'), 'place:p1')
})

test('a clean copy also resets Must-do', () => {
  const c = copyDocs({ 'places/a': { name: 'A', status: 'Must-do' }, 'places/b': { name: 'B', status: 'Skip' } }, { keep: false, me: 'sam', name: 'x' })
  assert.equal(c['places/a'].status, 'Idea'); assert.equal(c['places/b'].status, 'Skip')
  assert.equal(copyDocs({ 'places/a': { name: 'A', status: 'Must-do' } }, { keep: true, me: 'sam', name: 'x' })['places/a'].status, 'Must-do')
})

test('v6: a lock and the stop writes it made are one "locked in the route" line, credited to whoever completed it', () => {
  const lock = { prop: 'p1', at: T0, by: 'alex', completedBy: 'alex', method: 'all' }
  const rows = [
    /* Sam's client happened to write the lock row; Alex's tap completed it. */
    row('decisions/route', 'create', null, { a: 'Tokyo 3 → Kyoto 3', lock }, 0, 'sam'),
    row('stops/kyoto', 'update', { city: 'Kyoto', nights: 2 }, { city: 'Kyoto', nights: 3 }, 0.2, 'alex'),
    row('stops/nara', 'create', null, { city: 'Nara', nights: 1 }, 0.3, 'alex'),
    row('stops/hakone', 'delete', { city: 'Hakone', nights: 2 }, null, 0.4, 'alex'),
    row('trip/main', 'update', { guide: {} }, { guide: { route: 'done' } }, 0.5, 'alex'),
  ]
  const cards = buildCards(rows, ctx)
  assert.equal(cards.length, 1, cards.map(c => c.title).join(' | '))
  assert.equal(cards[0].by, 'alex')
  assert.match(cards[0].title, /^locked in the route/)
  /* My own tap: nothing to tell me, even when another client wrote the row. */
  assert.equal(buildCards([row('decisions/route', 'create', null, { a: 'x', lock: { ...lock, by: 'sam', completedBy: 'sam' } }, 0, 'alex')], ctx).length, 0)
  /* A stop change well after the lock is news again. */
  assert.equal(buildCards([...rows, row('stops/kyoto', 'update', { city: 'Kyoto', nights: 3 }, { city: 'Kyoto', nights: 4 }, 20, 'alex')], ctx).length, 2)
})
