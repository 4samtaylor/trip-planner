/* Unit tests for v6: the lock rules, the planner cards, drift checks, and moving the live trip over (seed-export.json). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { FakeDb } from '../fake/core.mjs'
import * as D from '../../src/lib/decide.ts'

const SEED = JSON.parse(fs.readFileSync(new URL('../fixtures/trip-seed.json', import.meta.url)))
const SAM = 'u_HIT9b_bCdteN1AVYKIJlrw'
const PTS = { tokyo: { lat: 35.68, lng: 139.76 }, hakone: { lat: 35.23, lng: 139.03 }, osaka: { lat: 34.7, lng: 135.5 }, kyoto: { lat: 35.01, lng: 135.76 } }
const ctx = { suggestNights: c => ({ tokyo: 3, kyoto: 3, osaka: 1, hakone: 1 })[c.toLowerCase()] || 2, pt: c => PTS[c.toLowerCase()] || null, when: 1000 }
const prop = (id, dec, ins = {}, extra = {}) => ({ id, dec, by: 'a', at: 10, payload: { x: 1 }, in: ins, ...extra })

test('everyone in locks; a missing or cleared mark does not; the planner never counts', () => {
  const people = ['a', 'b']
  assert.equal(D.everyoneIn(prop('p', 'route', { a: 1 }), people), false)
  assert.equal(D.everyoneIn(prop('p', 'route', { a: 1, b: 2 }), people), true)
  assert.equal(D.everyoneIn(prop('p', 'route', { a: 1, b: null }), people), false, 'a cleared mark is not in')
  assert.equal(D.everyoneIn(prop('p', 'route', { a: 1, planner: 3 }), people), false)
  assert.equal(D.everyoneIn(prop('p', 'route', { a: 1 }), ['a']), true, 'alone, your own card is everyone')
  assert.equal(D.everyoneIn(prop('p', 'route', {}), []), false)
})

test('Call it: three or more people, more than half in, a day old', () => {
  const p = prop('p', 'when', { a: 1, b: 1 }, { at: 0 })
  assert.equal(D.canCall(p, ['a', 'b', 'c'], D.DAY_MS), true)
  assert.equal(D.canCall(p, ['a', 'b', 'c'], D.DAY_MS - 1), false, 'not before 24h')
  assert.equal(D.canCall(p, ['a', 'b'], D.DAY_MS * 2), false, 'two people never call it, they both tap')
  assert.equal(D.canCall(prop('p', 'when', { a: 1 }, { at: 0 }), ['a', 'b', 'c'], D.DAY_MS * 2), false, 'one of three is not more than half')
  assert.equal(D.canCall(prop('p', 'when', { a: 1, b: 1 }, { at: 0 }), ['a', 'b', 'c', 'd'], D.DAY_MS * 2), false, 'two of four is not more than half')
})

test('decState: open cards sorted by number in then newest, the locked card apart, red dots only for cards from people', () => {
  const props = [
    { id: 'p1', dec: 'route', by: 'b', at: 5, payload: { legs: [] }, in: { b: 5 } },
    { id: 'p2', dec: 'route', by: 'planner', at: 9, payload: { legs: [] }, in: {} },
    { id: 'p3', dec: 'route', by: 'b', at: 7, payload: { legs: [] }, in: {}, retired: true },
    { id: 'w1', dec: 'when', by: 'planner', at: 1, payload: { nights: 5 }, in: {} },
  ]
  const st = D.decState('route', props, [], 'a')
  assert.deepEqual(st.open.map(p => p.id), ['p1', 'p2'], 'retired cards drop out; one in beats newer')
  assert.equal(st.dot, true, 'Alex suggested something you have not answered')
  assert.equal(D.decState('when', props, [], 'a').dot, false, 'planner cards never ring the bell')
  const answered = props.map(p => (p.id === 'p1' ? { ...p, in: { b: 5, a: 6 } } : p))
  assert.equal(D.decState('route', answered, [], 'a').dot, false)
  const locked = D.decState('route', props, [{ id: 'route', lock: { prop: 'p1', at: 6, by: 'a', method: 'all' } }], 'a')
  assert.equal(locked.locked.id, 'p1'); assert.deepEqual(locked.open.map(p => p.id), ['p2']); assert.equal(locked.changes.length, 0)
  const changed = D.decState('route', [...props, { id: 'p4', dec: 'route', by: 'b', at: 8, payload: { legs: [] }, in: { b: 8 } }], [{ id: 'route', lock: { prop: 'p1', at: 6, by: 'a', method: 'all' } }], 'a')
  assert.deepEqual(changed.changes.map(p => p.id), ['p4'], 'a newer card after the lock is a change suggested'); assert.equal(changed.dot, true)
})

test('routeDiff and answers read plainly', () => {
  const a = [{ cityKey: 'tokyo', name: 'Tokyo', nights: 4 }, { cityKey: 'kyoto', name: 'Kyoto', nights: 2 }, { cityKey: 'osaka', name: 'Osaka', nights: 3 }]
  const b = [{ cityKey: 'tokyo', name: 'Tokyo', nights: 4 }, { cityKey: 'kyoto', name: 'Kyoto', nights: 3 }, { cityKey: 'osaka', name: 'Osaka', nights: 2 }]
  assert.equal(D.routeDiff(a, b), '+1 Kyoto, −1 Osaka')
  assert.equal(D.routeDiff(a, [...b, { cityKey: 'nara', name: 'Nara', nights: 1 }].filter(l => l.cityKey !== 'osaka')), '+1 Kyoto, +Nara 1, −Osaka')
  assert.equal(D.routeDiff(a, a.slice().reverse()), 'new order')
  assert.equal(D.answerOf('route', { legs: b }), 'Tokyo 4 → Kyoto 3 → Osaka 2')
  assert.equal(D.answerOf('dates', { start: '2027-04-06', end: '2027-04-16' }), 'Apr 6–16')
  assert.equal(D.answerOf('dates', { start: '2027-03-30', end: '2027-04-09' }), 'Mar 30–Apr 9')
  assert.equal(D.whenTitle({ month: 4, part: 'early', nights: 10 }), 'Early April · 10 nights')
  assert.equal(D.whenShort({ month: 4, nights: 10 }), 'Apr · ~10n')
  assert.equal(D.answerOf('when', { season: 'spring', nights: 5 }), 'Spring · ~5 nights')
  for (const t of [D.routeDiff(a, b), D.whenTitle({ month: 4, part: 'early', nights: 10 })]) assert.ok(!t.includes('—'), 'no em dashes')
})

test('planner cards: three When cards with the next sensible year, Japan and elsewhere', () => {
  const today = new Date(Date.UTC(2026, 10, 28))
  const jp = D.plannerWhen('JP', today)
  assert.deepEqual(jp.map(p => p.id), ['pl-when-1', 'pl-when-2', 'pl-when-3'])
  assert.deepEqual(jp.map(p => [p.payload.month, p.payload.year, p.payload.nights]), [[4, 2027, 10], [10, 2027, 12], [12, 2027, 10]], 'late December 2026 is too close, so 2027')
  assert.ok(jp.every(p => p.by === 'planner' && p.note && p.basis === 'when:JP'))
  const any = D.plannerWhen(null, today)
  assert.deepEqual(any.map(p => p.payload.nights), [7, 10, 14])
})

test('planner routes: just what you both picked, and everything, skipped when a person already suggested it', () => {
  const picks = [
    { id: 'a', cities: { tokyo: { name: 'Tokyo', nights: 4 }, kyoto: { name: 'Kyoto', nights: 3 }, hakone: { name: 'Hakone', nights: 1 } } },
    { id: 'b', cities: { tokyo: { name: 'Tokyo', nights: 4 }, kyoto: { name: 'Kyoto', nights: 3 }, osaka: { name: 'Osaka', nights: 2 }, nara: null } },
  ]
  const order = legs => legs.slice().sort((x, y) => ['tokyo', 'hakone', 'kyoto', 'osaka'].indexOf(x.cityKey) - ['tokyo', 'hakone', 'kyoto', 'osaka'].indexOf(y.cityKey))
  const fit = legs => legs.map(l => l.nights)
  const out = D.plannerRoutes(picks, ['a', 'b'], order, fit, [])
  assert.deepEqual(out.map(p => p.id), ['pl-route-overlap', 'pl-route-union'])
  assert.equal(D.routeText(out[0].payload.legs), 'Tokyo 4 → Kyoto 3')
  assert.equal(D.routeText(out[1].payload.legs), 'Tokyo 4 → Hakone 1 → Kyoto 3 → Osaka 2')
  const skip = D.plannerRoutes(picks, ['a', 'b'], order, fit, [out[0].payload.legs])
  assert.deepEqual(skip.map(p => p.id), ['pl-route-union'], 'identical to a person\'s card: not offered twice')
  assert.deepEqual(D.plannerRoutes(picks, ['a'], order, fit, []), [], 'alone, there is nobody to meet in the middle with')
  assert.equal(D.plannerNeedsWrite(undefined, out[0]), true)
  assert.equal(D.plannerNeedsWrite({ ...out[0], at: 1 }, out[0]), false, 'same inputs, nothing to write')
  assert.equal(D.plannerNeedsWrite({ ...out[0], basis: 'old', in: { a: 1 } }, out[0]), false, 'someone is in on it: leave it be')
  assert.equal(D.plannerNeedsWrite({ ...out[0], basis: 'old', in: {} }, out[0]), true)
})

test('planner airports: open jaw when the route ends somewhere else, always a round trip', () => {
  const ports = [{ code: 'HND', city: 'Tokyo', lat: 35.55, lng: 139.78, large: true }, { code: 'NRT', city: 'Tokyo', lat: 35.77, lng: 140.39, large: true }, { code: 'ITM', city: 'Osaka', lat: 34.78, lng: 135.44, large: true }, { code: 'KIX', city: 'Osaka', lat: 34.43, lng: 135.24, large: true }]
  const km = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * 0.82) * 111
  const hubs = ['HND', 'NRT', 'KIX', 'ITM']
  assert.equal(D.airportNear(PTS.tokyo, ports, hubs, km).code, 'HND')
  assert.equal(D.airportNear(PTS.kyoto, ports, hubs, km).code, 'KIX', 'the hub wins over a closer domestic field')
  const out = D.plannerAirports(ports[0], ports[3], '2h30 by train', 'tokyo-osaka')
  assert.deepEqual(out.map(p => [p.id, p.payload.in, p.payload.out]), [['pl-air-jaw', 'HND', 'KIX'], ['pl-air-rt', 'HND', 'HND']])
  assert.match(out[0].note, /Into Tokyo \(HND\), home from Osaka \(KIX\)\. Matches your route\./)
  assert.match(out[1].note, /Adds 2h30 by train back from Osaka/)
})

test('drift: a locked route, dates and stay are checked against the docs older screens read', () => {
  const props = [
    { id: 'r', dec: 'route', by: 'a', at: 1, payload: { legs: [{ cityKey: 'tokyo', name: 'Tokyo', nights: 3 }, { cityKey: 'osaka', name: 'Osaka', nights: 2 }] } },
    { id: 'd', dec: 'dates', by: 'a', at: 1, payload: { start: '2027-04-06', end: '2027-04-11' } },
    { id: 's', dec: 'stay:tokyo', by: 'a', at: 1, payload: { name: 'Hotel Gracery' } },
  ]
  const decisions = ['route', 'dates', 'stay:tokyo'].map((id, i) => ({ id, lock: { prop: props[i].id, at: 1, by: 'a', method: 'all' } }))
  const good = { stops: [{ id: 'tokyo', city: 'Tokyo', order: 10, nights: 3, stayName: 'Hotel Gracery' }, { id: 'osaka', city: 'Osaka', order: 20, nights: 2 }], trip: { start: '2027-04-06', end: '2027-04-11' } }
  assert.deepEqual(D.drifted(decisions, props, good), [])
  const extra = { ...good, stops: [...good.stops, { id: 'nara', city: 'Nara', order: 15, nights: 1 }] }
  assert.deepEqual(D.drifted(decisions, props, extra), [], 'a stop added on an old screen is never taken away by the healer')
  const bad = { stops: [{ id: 'tokyo', city: 'Tokyo', order: 10, nights: 4 }, { id: 'osaka', city: 'Osaka', order: 20, nights: 2 }], trip: { start: '2027-04-06', end: '2027-04-12' } }
  assert.deepEqual(D.drifted(decisions, props, bad).sort(), ['dates', 'route', 'stay:tokyo'])
})

test('migration of the live trip (seed-export.json): deterministic, nothing canonical lost, flag last', () => {
  const plan = D.migratePlan(SEED, ctx)
  assert.deepEqual(plan, D.migratePlan(SEED, ctx), 'two clients write exactly the same docs')
  const paths = plan.map(w => w.path)
  assert.equal(paths[paths.length - 1], 'trip/main'); assert.deepEqual(plan[plan.length - 1].data, { v6: 1 }, 'the v6 flag goes last')
  for (const w of plan) assert.match(w.path, /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.:-]+$/, 'every path is one the database takes: ' + w.path)
  for (const w of plan) assert.ok(!/^(stops|places|days|bookings|checklist|people)\//.test(w.path), 'never touches canonical collections: ' + w.path)
  const picks = plan.find(w => w.path === 'picks/' + SAM)
  assert.deepEqual(Object.keys(picks.data.cities).sort(), ['hakone', 'osaka', 'tokyo'])
  assert.equal(picks.data.cities.tokyo.nights, 3, 'nights come from the stop')
  const route = plan.find(w => w.path === 'props/m-route')
  assert.equal(D.routeText(route.data.payload.legs), 'Tokyo 3 → Hakone 1 → Osaka 1')
  assert.equal(route.data.label, 'Carried over from your plan')
  const dr = plan.find(w => w.path === 'decisions/route')
  assert.equal(dr.data.lock.method, 'migrated'); assert.equal(dr.data.lock.prop, 'm-route'); assert.equal(dr.data.a, 'Tokyo 3 → Hakone 1 → Osaka 1')
  const dw = plan.find(w => w.path === 'decisions/when')
  assert.equal(dw.data.a, 'Spring · ~5 nights', 'rough when from length and season')
  assert.deepEqual(plan.filter(w => w.path === 'trip/main').map(w => w.data), [{ nights: 5 }, { wizard: { done: true } }, { v6: 1 }])
  for (const id of ['tokyo', 'hakone', 'osaka']) assert.ok(paths.includes('decisions/area:' + id), 'each area locked: ' + id)
  assert.equal(plan.find(w => w.path === 'decisions/q01').data.a, 'Spring · ~5 nights')
  assert.equal(plan.find(w => w.path === 'decisions/q02').data.a, 'Tokyo 3 → Hakone 1 → Osaka 1')
  assert.ok(!paths.includes('decisions/q03'), 'other questions are untouched')
  assert.deepEqual(D.migratePlan({ ...SEED, 'trip/main': { ...SEED['trip/main'], v6: 1 } }, ctx), [], 'a migrated trip is left alone')

  /* On the fake database: applying it twice gives the same docs, and every canonical doc is byte for byte the same. */
  const KEY = 'test-key-0123456789-abcdef'
  const db = new FakeDb()
  db.grant(KEY, JSON.parse(JSON.stringify(SEED)), SAM)
  const apply = () => { for (const w of D.migratePlan(Object.fromEntries(db.rpc('get_docs', { p_key: KEY }).map(r => [r.path, r.data])), ctx)) db.rpc('put_doc', { p_key: KEY, p_path: w.path, p_data: w.data, p_mode: w.mode, p_by: SAM }) }
  apply()
  const once = Object.fromEntries(db.rpc('get_docs', { p_key: KEY }).map(r => [r.path, r.data]))
  apply()
  const twice = Object.fromEntries(db.rpc('get_docs', { p_key: KEY }).map(r => [r.path, r.data]))
  assert.deepEqual(twice, once, 'running again does nothing')
  for (const [k, v] of Object.entries(SEED)) if (k !== 'trip/main') assert.deepEqual(once[k] && Object.fromEntries(Object.entries(once[k]).filter(([f]) => !/^updated/.test(f) || f in v)), v.a === '' && once[k].a ? { ...v, a: once[k].a } : v, 'unchanged: ' + k)
  const t = once['trip/main']
  for (const [f, v] of Object.entries(SEED['trip/main'])) if (f !== 'updatedBy') assert.deepEqual(t[f], v, 'trip/main.' + f + ' kept')
  assert.equal(t.v6, 1); assert.equal(t.nights, 5); assert.equal(t.wizard.done, true)
  /* And what v6 reads back from it: the route is locked and the plan matches it, so the healer has nothing to do. */
  const props = Object.entries(once).filter(([k]) => k.startsWith('props/')).map(([k, v]) => ({ id: k.slice(6), ...v }))
  const decisions = Object.entries(once).filter(([k]) => k.startsWith('decisions/')).map(([k, v]) => ({ id: k.slice(10), ...v }))
  const stops = Object.entries(once).filter(([k]) => k.startsWith('stops/')).map(([k, v]) => ({ id: k.slice(6), ...v }))
  assert.deepEqual(D.drifted(decisions, props, { stops, trip: t }), [])
  assert.ok(D.decState('route', props, decisions, SAM).locked)
})

test('migration with exact dates, a flight plan, a stay and a hotel shortlist', () => {
  const docs = JSON.parse(JSON.stringify(SEED))
  Object.assign(docs['trip/main'], { start: '2027-04-06', end: '2027-04-16', length: 'dates', flightPlan: [{ from: 'SFO', to: 'HND', date: '2027-04-06' }, { from: 'KIX', to: 'SFO', date: '2027-04-16' }] })
  docs['stops/tokyo'].stay = { name: 'Hotel Gracery Shinjuku', price: 640, placeId: 'abc' }
  docs['stops/osaka'].shortlist = { 'ChIJ_x1': { name: 'Cross Hotel', rating: 4.4, by: SAM, votes: { [SAM]: 'yes', u_alex: 'pass' } } }
  docs['trip/main'].updatedAt = 1.8e12; docs['stops/tokyo'].updatedAt = 1.81e12
  const plan = D.migratePlan(docs, ctx)
  const get = p => plan.find(w => w.path === p)
  assert.equal(get('decisions/dates').data.a, 'Apr 6–16')
  assert.equal(get('decisions/when').data.a, 'Early April · 10 nights')
  assert.equal(get('decisions/airports').data.a, 'HND / KIX')
  assert.equal(get('decisions/stay:tokyo').data.a, 'Hotel Gracery Shinjuku')
  assert.deepEqual(get('props/m-stay-osaka-ChIJ_x1').data.in, {}, 'yes votes are not taps')
  assert.deepEqual(get('props/m-stay-osaka-ChIJ_x1').data.liked, [SAM], 'yes votes become likes, a pass does not')
  assert.ok(!plan.some(w => w.path === 'trip/main' && 'nights' in w.data), 'exact dates: the nights come from the dates')
  assert.ok(plan.filter(w => w.path.startsWith('decisions/') && w.data.lock).every(w => w.data.lock.at > 1e11 && w.data.at === w.data.lock.at), 'migrated locks carry a real time')
  assert.equal(get('decisions/stay:tokyo').data.lock.at, 1.81e12, 'the time the stop was last changed')
  assert.equal(get('decisions/dates').data.lock.at, 1.8e12)
})

test('migration: a hotel shortlist both people voted yes on stays an open card', () => {
  const docs = JSON.parse(JSON.stringify(SEED))
  docs['people/u_alex'] = { name: 'Alex' }
  const people = Object.keys(docs).filter(k => k.startsWith('people/')).map(k => k.slice(7)).sort()
  assert.ok(people.length >= 2)
  delete docs['stops/osaka'].stay
  docs['stops/osaka'].shortlist = { 'ChIJ_both': { name: 'Both Liked Inn', rating: 4.6, by: SAM, votes: Object.fromEntries(people.map(id => [id, 'yes'])) } }
  const plan = D.migratePlan(docs, ctx)
  const card = plan.find(w => w.path === 'props/m-stay-osaka-ChIJ_both')
  assert.ok(card, 'the shortlist comes over as a card')
  assert.deepEqual(card.data.in, {}, 'nobody is in yet')
  assert.deepEqual(card.data.liked, people)
  assert.ok(!plan.some(w => w.path === 'decisions/stay:osaka'), 'no lock on the stay')
  assert.ok(!plan.some(w => w.path.startsWith('stops/')), 'no stop is written')
  const props = plan.filter(w => w.path.startsWith('props/')).map(w => ({ id: w.path.slice(6), ...w.data }))
  const decisions = plan.filter(w => w.path.startsWith('decisions/')).map(w => ({ id: w.path.slice(10), ...w.data }))
  assert.deepEqual(D.readyToLock(props, decisions, people).map(p => p.id), [], 'nothing auto-locks')
  const st = D.decState('stay:osaka', props, decisions, people[0])
  assert.ok(!st.locked && st.open.some(p => p.id === 'm-stay-osaka-ChIJ_both'), 'an open card')
  /* A trip migrated before this fix: old votes sit in "in" at the card's own time. Still not a lock. */
  const old = { ...props.find(p => p.id === 'm-stay-osaka-ChIJ_both'), in: Object.fromEntries(people.map(id => [id, card.data.at])) }
  assert.deepEqual(D.readyToLock([old], decisions, people), [], 'old carried-over marks do not lock either')
  assert.equal(D.readyToLock([{ ...old, in: { ...old.in, [people[0]]: card.data.at + 5 } }], decisions, people).length, 1, 'a real tap still locks it')
})

test('review: every client writes the same lock row for a card everyone is in on', () => {
  const p = { id: 'p1', dec: 'route', by: 'a', at: 1, payload: { legs: [] }, in: { a: 5, b: 9 } }
  assert.deepEqual(D.lockFor(p, ['a', 'b'], 'all'), { prop: 'p1', at: 9, by: 'b', method: 'all' })
  assert.deepEqual(D.lockFor(p, ['b', 'a'], 'all'), D.lockFor(p, ['a', 'b'], 'all'), 'order of people does not matter')
  const ready = D.readyToLock([p, { ...p, id: 'p2', in: { a: 1 } }, { ...p, id: 'w', dec: 'when' }], [{ id: 'when', lock: { prop: 'x', at: 9, by: 'a', method: 'all' } }], ['a', 'b'])
  assert.deepEqual(ready.map(x => x.id), ['p1'], 'only all-in cards, and none whose marks are older than the lock that stands')
  assert.deepEqual(D.readyToLock([p], [], ['a']), [], 'alone, the tap itself locks')
  /* A change to a locked answer that both got in on at the same moment: locked by every client too. */
  const lk = at => [{ id: 'route', lock: { prop: 'old', at, by: 'a', method: 'all' } }]
  const old = { ...p, id: 'old', in: { a: 2, b: 3 } }
  assert.deepEqual(D.readyToLock([old, p], lk(3), ['a', 'b']).map(x => x.id), ['p1'], 'a newer all-in card replaces the lock')
  assert.deepEqual(D.readyToLock([old], lk(3), ['a', 'b']), [], 'the locked card itself is left alone')
  assert.deepEqual(D.readyToLock([old, p], lk(9), ['a', 'b']), [], 'a card whose marks are no newer than the lock does not take it back')
  assert.deepEqual(D.readyToLock([old, { ...p, in: { a: 5 } }], lk(3), ['a', 'b']), [], 'and it still takes everyone')
  assert.deepEqual(D.routeRemoves([{ cityKey: 'tokyo', name: 'Tokyo', nights: 3 }], [{ id: 'tokyo', city: 'Tokyo' }, { id: 'hakone', city: 'Hakone' }]).map(x => x.id), ['hakone'])
})

test('review: drift is a report; carried-over locks are not second-guessed on fields they did not derive', () => {
  const props = [{ id: 'm-when', dec: 'when', by: 'a', at: 1, payload: { season: 'spring', nights: 5 } }, { id: 'm-air', dec: 'airports', by: 'a', at: 1, payload: { in: 'HND', out: 'KIX' } },
    { id: 'm-route', dec: 'route', by: 'a', at: 1, payload: { legs: [{ cityKey: 'tokyo', name: 'Tokyo', nights: 2.5 }, { cityKey: 'osaka', name: 'Osaka', nights: 0 }] } }]
  const decisions = props.map(p => ({ id: p.dec, lock: { prop: p.id, at: 1, by: 'a', method: 'migrated' } }))
  const canon = { stops: [{ id: 'tokyo', city: 'Tokyo', order: 1, nights: 2.5 }, { id: 'osaka', city: 'Osaka', order: 2 }], trip: { nights: 9, flightPlan: [] } }
  assert.deepEqual(D.drifted(decisions, props, canon), [], 'fractional and missing nights match as stored; when and airports are not checked')
})

test('review: migration adopts the plan as it is', () => {
  const docs = JSON.parse(JSON.stringify(SEED))
  Object.assign(docs['trip/main'], { nights: 7, flightPlan: [{ from: 'SFO', to: 'HND', date: '2027-04-06' }, { from: 'KIX', to: 'SFO', date: '2027-04-16' }] })
  docs['stops/hakone'].nights = 1.5; delete docs['stops/osaka'].nights
  const plan = D.migratePlan(docs, ctx)
  const get = p => plan.find(w => w.path === p)
  assert.equal(get('props/m-when').data.payload.nights, 7, 'trip.nights wins over the length bucket')
  assert.ok(!plan.some(w => w.path === 'trip/main' && 'nights' in w.data), 'and trip.nights is left alone')
  assert.deepEqual(get('props/m-air').data.payload.legs, docs['trip/main'].flightPlan, 'the whole flight plan, origins included')
  assert.deepEqual(get('props/m-route').data.payload.legs.map(l => l.nights), [3, 1.5, 0], 'stop nights as stored')
  assert.equal(D.plannerNeedsWrite({ id: 'x', dec: 'when', by: 'planner', at: 1, payload: {}, basis: 'old', in: {}, retired: true }, { id: 'x', dec: 'when', by: 'planner', payload: {}, basis: 'new' }), false, 'a retired planner card is not revived')
})
