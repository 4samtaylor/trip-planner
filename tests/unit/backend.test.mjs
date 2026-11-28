/* Unit tests for the backend shim, against an in-memory fake that mimics the SQL functions and the broadcast. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FakeDb, fakeClient, deepMerge } from '../fake/core.mjs'
import { createBackend, mergeDeep, wireNulls, stripCleared, errorCode, channelName, safeId, PATH_OK, SINCE_SLACK } from '../../src/lib/backend.ts'

const KEY = 'test-key-0123456789-abcdef'
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms))
function setup(docs = {}, opts = {}) {
  const fake = new FakeDb()
  fake.grant(KEY, docs)
  const mk = (by, o = {}) => { const client = fakeClient(fake, o); const b = createBackend({ client, key: KEY, by: () => by, timers: false, ...opts }); b.client = client; return b }
  return { fake, mk }
}
function watchCol(b, path) { const seen = []; b.db.collection(path).onSnapshot(s => seen.push(Object.fromEntries(s.docs.map(d => [d.id, d.data()])))); return seen }

test('merge helpers match the database: deep merge and delete markers', () => {
  const a = { a: 1, votes: { x: 'yes', y: 'pass' }, deep: { k: { z: 1 } } }
  const patch = { votes: { y: null, w: 'maybe' }, deep: { k: { q: 2 } }, gone: null }
  assert.deepEqual(mergeDeep(a, patch), { a: 1, votes: { x: 'yes', w: 'maybe' }, deep: { k: { z: 1, q: 2 } } })
  assert.deepEqual(deepMerge(a, wireNulls(patch)), mergeDeep(a, patch))
  assert.deepEqual(wireNulls({ a: null, b: { c: null, d: 1 } }), { a: { __delete__: true }, b: { c: { __delete__: true }, d: 1 } })
  assert.deepEqual(stripCleared({ a: null, b: { c: { __delete__: true }, d: 1 } }), { b: { d: 1 } })
  assert.deepEqual(mergeDeep({ stay: 'Old name' }, { stay: { name: 'New' } }), { stay: { name: 'New' } })
})

test('loads every doc and serves doc and collection snapshots', async () => {
  const { mk } = setup({ 'places/p1': { name: 'A', order: 2 }, 'places/p2': { name: 'B', order: 1 }, 'trip/main': { name: 'T' } })
  const b = mk('u1')
  const cols = watchCol(b, 'places')
  let trip = null
  b.db.doc('trip/main').onSnapshot(s => { trip = s })
  await b.ready; await b.refresh(); await tick()
  assert.equal(b.status(), 'ready')
  assert.deepEqual(cols.at(-1), { p1: { name: 'A', order: 2 }, p2: { name: 'B', order: 1 } })
  assert.equal(trip.exists, true); assert.deepEqual(trip.data(), { name: 'T' }); assert.equal(trip.metadata.fromCache, false)
  const q = await b.db.collection('places').where('order', '>=', 1).orderBy('order').limit(1).get()
  assert.deepEqual(q.docs.map(d => d.id), ['p2'])
  const missing = await b.db.doc('places/nope').get()
  assert.equal(missing.exists, false)
  b.close()
})

test('update merges deeply, null clears a field, and the change shows before the database answers', async () => {
  const { fake, mk } = setup({ 'places/p1': { name: 'A', votes: { u1: 'yes', u2: 'pass' } } })
  const b = mk('u1', { delay: 30 })
  const cols = watchCol(b, 'places')
  await b.ready; await b.refresh(); await tick(60)
  const w = b.db.doc('places/p1').update({ votes: { u2: null, u3: 'maybe' }, note: 'hi' })
  await tick(5)
  assert.deepEqual(cols.at(-1).p1, { name: 'A', votes: { u1: 'yes', u3: 'maybe' }, note: 'hi' }, 'optimistic')
  assert.equal(b.pending(), 1)
  await w; await tick()
  assert.equal(b.pending(), 0)
  assert.deepEqual(fake.docs(KEY)['places/p1'], { name: 'A', votes: { u1: 'yes', u3: 'maybe' }, note: 'hi' })
  assert.deepEqual(cols.at(-1).p1, fake.docs(KEY)['places/p1'])
  assert.equal(fake.log.at(-1).mode, 'update'); assert.equal(fake.log.at(-1).by, 'u1')
  b.close()
})

test('update on a missing doc fails with not_found and rolls back; set creates; merge creates or updates', async () => {
  const { fake, mk } = setup({})
  const b = mk('u1')
  const cols = watchCol(b, 'stops')
  await b.ready; await tick()
  await assert.rejects(b.db.doc('stops/kyoto').update({ nights: 2 }), e => e.code === 'not_found')
  await tick()
  assert.deepEqual(cols.at(-1), {})
  await b.db.doc('stops/kyoto').set({ city: 'Kyoto', nights: 2, area: null })
  assert.deepEqual(fake.docs(KEY)['stops/kyoto'], { city: 'Kyoto', nights: 2 })
  await b.db.doc('stops/kyoto').set({ city: 'Kyoto' })
  assert.deepEqual(fake.docs(KEY)['stops/kyoto'], { city: 'Kyoto' }, 'set replaces')
  await b.db.doc('stops/nara').merge({ city: 'Nara', stay: { name: 'Inn' } })
  await b.db.doc('stops/nara').merge({ stay: { code: 'X1' } })
  assert.deepEqual(fake.docs(KEY)['stops/nara'], { city: 'Nara', stay: { name: 'Inn', code: 'X1' } })
  assert.deepEqual(fake.log.filter(l => l.fn === 'put_doc').map(l => l.mode), ['update', 'set', 'set', 'merge', 'merge'])
  b.close()
})

test('the v3 get-then-set create path works: get sees local and server state', async () => {
  const { fake, mk } = setup({})
  const a = mk('u1'), b = mk('u2')
  await a.ready; await b.ready; await tick()
  /* b's channel is cut, so it has not heard about a's new doc. get() must still find it on the server. */
  b.client.online = true
  await a.db.doc('days/d1').set({ notes: 'from a' })
  const snap = await b.db.doc('days/d1').get()
  assert.equal(snap.exists, true)
  const snap2 = await b.db.doc('days/d2').get()
  if (snap2.exists) await b.db.doc('days/d2').update({ notes: 'x' }); else await b.db.doc('days/d2').set({ notes: 'x' })
  assert.deepEqual(fake.docs(KEY)['days/d2'], { notes: 'x' })
  a.close(); b.close()
})

test('delete removes the doc everywhere, and a later re-create is accepted', async () => {
  const { fake, mk } = setup({ 'checklist/c1': { text: 'Passport' } })
  const a = mk('u1'), b = mk('u2')
  const seenB = watchCol(b, 'checklist')
  await a.ready; await b.ready; await tick()
  await a.db.doc('checklist/c1').delete(); await tick()
  assert.deepEqual(fake.docs(KEY), {})
  assert.deepEqual(seenB.at(-1), {})
  await a.db.doc('checklist/c1').set({ text: 'Again' }); await tick()
  assert.deepEqual(seenB.at(-1), { c1: { text: 'Again' } }, 'version restarts at 1 after a delete and is still taken')
  a.close(); b.close()
})

test('two people: a write by one arrives at the other through the broadcast', async () => {
  const { mk } = setup({ 'places/p1': { name: 'A', votes: {} } })
  const a = mk('sam'), b = mk('alex')
  const seenB = watchCol(b, 'places')
  await a.ready; await b.ready; await tick()
  const before = b.client // no polling in this test: timers are off
  await a.db.doc('places/p1').update({ votes: { sam: 'yes' } })
  await a.db.doc('places/p9').set({ name: 'New from Sam' })
  await tick(30)
  assert.deepEqual(seenB.at(-1), { p1: { name: 'A', votes: { sam: 'yes' } }, p9: { name: 'New from Sam' } })
  assert.ok(before)
  a.close(); b.close()
})

test('versions decide which copy wins: an older row never replaces a newer one', async () => {
  const { fake, mk } = setup({ 'trip/main': { name: 'T' } })
  const b = mk('u1')
  let last = null
  b.db.doc('trip/main').onSnapshot(s => { last = s.data() })
  await b.ready; await tick()
  await b.db.doc('trip/main').update({ name: 'Two' })      // version 2
  await b.db.doc('trip/main').update({ name: 'Three' })    // version 3
  await tick()
  /* A late, out-of-order broadcast of version 2 shows up. */
  const stale = { path: 'trip/main', data: { name: 'Two' }, version: 2, updated_at: '2020-01-01T00:00:00.000000+00:00', deleted: false }
  fake.emit(KEY, stale); await tick()
  assert.deepEqual(last, { name: 'Three' })
  b.close()
})

test('concurrent edits to different fields both survive (the database merges)', async () => {
  const { fake, mk } = setup({ 'stops/tokyo': { city: 'Tokyo', nights: 3 } })
  const a = mk('sam', { delay: 10 }), b = mk('alex', { delay: 10 })
  await a.ready; await b.ready; await tick(40)
  await Promise.all([a.db.doc('stops/tokyo').update({ nights: 4 }), b.db.doc('stops/tokyo').update({ area: 'Shinjuku' })])
  await tick(40)
  assert.deepEqual(fake.docs(KEY)['stops/tokyo'], { city: 'Tokyo', nights: 4, area: 'Shinjuku' })
  const sa = await a.db.doc('stops/tokyo').get(), sb = await b.db.doc('stops/tokyo').get()
  assert.deepEqual(sa.data(), sb.data())
  a.close(); b.close()
})

test('missed broadcasts are picked up by the p_since refresh, deletions by a full refresh', async () => {
  const { fake, mk } = setup({ 'places/p1': { name: 'A' }, 'places/p2': { name: 'B' } })
  const b = mk('u1')
  const seen = watchCol(b, 'places')
  await b.ready; await tick()
  /* Changes made while this client was not listening. */
  b.client.online = false
  fake.rpc('put_doc', { p_key: KEY, p_path: 'places/p1', p_data: { note: 'changed' }, p_mode: 'update', p_by: 'other' })
  fake.rpc('delete_doc', { p_key: KEY, p_path: 'places/p2' })
  await tick()
  b.client.online = true
  assert.deepEqual(seen.at(-1).p1, { name: 'A' }, 'not heard yet')
  fake.log.length = 0
  await b.refresh(); await tick()
  assert.equal(fake.log.length, 1)
  assert.deepEqual(seen.at(-1).p1, { name: 'A', note: 'changed' })
  assert.ok(seen.at(-1).p2, 'a since-refresh cannot see a deletion')
  await b.refresh(true); await tick()
  assert.equal(seen.at(-1).p2, undefined)
  b.close()
})

test('a wrong key is not_granted: status denied, listeners told, writes refused', async () => {
  const fake = new FakeDb(); fake.grant(KEY, {})
  const b = createBackend({ client: fakeClient(fake), key: 'some-other-key-that-is-long-enough', by: () => 'u1', timers: false })
  let err = null
  b.db.collection('places').onSnapshot(() => {}, e => { err = e })
  await b.ready; await b.refresh(); await tick()
  assert.equal(b.status(), 'denied'); assert.equal(err?.code, 'not_granted')
  await assert.rejects(b.db.doc('places/p1').set({ name: 'x' }), e => e.code === 'not_granted')
  await assert.rejects(b.db.doc('places/p1').get(), e => e.code === 'not_granted')
  b.close()
})

test('no connection: unavailable, offline status, the saved copy still opens, and retry recovers', async () => {
  const mem = new Map()
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) }
  const { fake, mk } = setup({ 'trip/main': { name: 'Japan 2027' } }, { storage })
  const a = mk('u1')
  await a.ready; await a.refresh(); await tick(900)   // lets the saved copy be written
  a.close()
  assert.ok(mem.get('tp:cache:' + await channelName(KEY)))
  const client = fakeClient(fake); client.online = false
  const b = createBackend({ client, key: KEY, by: () => 'u1', timers: false, storage })
  const statuses = []; b.onStatus(s => statuses.push(s))
  let snap = null
  b.db.doc('trip/main').onSnapshot(s => { snap = s })
  await b.ready; await b.refresh(); await tick()
  assert.equal(b.status(), 'offline')
  assert.deepEqual(snap?.data(), { name: 'Japan 2027' }); assert.equal(snap.metadata.fromCache, true)
  await assert.rejects(b.db.doc('trip/main').update({ name: 'x' }), e => e.code === 'unavailable')
  await tick()
  assert.deepEqual(snap.data(), { name: 'Japan 2027' }, 'a failed write rolls back')
  client.online = true
  await b.retry(); await tick()
  assert.equal(b.status(), 'ready'); assert.equal(snap.metadata.fromCache, false)
  assert.deepEqual(statuses, ['offline', 'ready'])
  b.close()
})

test('presence: each person sees who is here and which stop they are on', async () => {
  const { mk } = setup({})
  const a = mk('sam'), b = mk('alex')
  let peers = []
  a.presence.onPeers(p => { peers = p })
  await a.ready; await b.ready; await tick()
  await a.presence.track({ id: 'sam', name: 'Samuel', stop: 'trip' })
  await b.presence.track({ id: 'alex', name: 'Alex', stop: 'kyoto' })
  await tick()
  assert.deepEqual(peers.map(p => p.id + ':' + p.stop).sort(), ['alex:kyoto', 'sam:trip'])
  b.close(); await tick()
  assert.deepEqual(peers.map(p => p.id), ['sam'])
  a.close()
})

test('error messages map to the codes the app understands', () => {
  assert.equal(errorCode({ message: 'not_granted' }), 'not_granted')
  assert.equal(errorCode({ message: 'P0001: not_found' }), 'not_found')
  assert.equal(errorCode({ message: 'TypeError: Failed to fetch' }), 'unavailable')
  assert.equal(errorCode({ message: 'invalid_path' }), 'invalid_argument')
  assert.equal(errorCode({ message: 'something odd', code: 'XX000', status: 400 }), 'unknown')
})

/* ---- fixes from the review against the real SQL ---- */

test('a delete broadcast with the same version as our copy is accepted (defensive)', async () => {
  const { fake, mk } = setup({ 'checklist/c1': { text: 'Passport' } })
  const b = mk('u1')
  const seen = watchCol(b, 'checklist')
  await b.ready; await tick()
  fake.emit(KEY, { path: 'checklist/c1', data: null, version: 1, updated_at: '2020-01-01T00:00:00.000000+00:00', deleted: true }); await tick()
  assert.deepEqual(seen.at(-1), {}, 'version equal to ours, older timestamp: still a delete')
  b.close()
})

test('the client clock never decides anything: undo of a removal shows again, and polling still sees later changes', async () => {
  const { fake, mk } = setup({ 'stops/kanazawa': { city: 'Kanazawa', nights: 2 }, 'places/p1': { name: 'A' } })
  const a = mk('sam'), b = mk('alex')
  const seenA = watchCol(a, 'stops'), placesA = watchCol(a, 'places')
  await a.ready; await b.ready; await tick()
  /* This device's clock is an hour fast. */
  const Real = Date
  globalThis.Date = class extends Real { constructor(...x) { if (x.length) super(...x); else super(Real.now() + 3600e3) } static now() { return Real.now() + 3600e3 } }
  try {
    await a.db.doc('stops/kanazawa').delete(); await tick()
    assert.deepEqual(seenA.at(-1), {})
    /* Undo: the same doc comes back through put_doc. It must not be hidden by what we remembered about the delete. */
    await a.db.doc('stops/kanazawa').merge({ city: 'Kanazawa', nights: 2 }); await tick()
    assert.deepEqual(seenA.at(-1), { kanazawa: { city: 'Kanazawa', nights: 2 } }, 'restored doc is visible to the person who undid')
    /* And when it is the other person who restores it, the broadcast is taken too. */
    await a.db.doc('stops/kanazawa').delete(); await tick()
    await b.db.doc('stops/kanazawa').set({ city: 'Kanazawa', nights: 3 }); await tick(30)
    assert.deepEqual(seenA.at(-1), { kanazawa: { city: 'Kanazawa', nights: 3 } })
    /* `since` was not pushed an hour ahead: a change we missed is still found by the next poll. */
    a.client.online = false
    fake.rpc('put_doc', { p_key: KEY, p_path: 'places/p1', p_data: { note: 'missed' }, p_mode: 'update', p_by: 'x' }); await tick()
    a.client.online = true
    await a.refresh(); await tick()
    assert.deepEqual(placesA.at(-1).p1, { name: 'A', note: 'missed' })
  } finally { globalThis.Date = Real }
  a.close(); b.close()
})

test('incremental polls look back a few seconds, and what we already have is ignored', async () => {
  const { fake, mk } = setup({ 'places/p1': { name: 'A' } })
  const b = mk('u1')
  const seen = watchCol(b, 'places')
  await b.ready; await tick()
  await b.db.doc('places/p1').update({ note: 'mine' }); await tick()
  const emits = seen.length
  let asked = null
  const real = fake.rpc.bind(fake)
  fake.rpc = (fn, args) => { if (fn === 'get_docs') asked = args.p_since; return real(fn, args) }
  await b.refresh(); await tick()
  const newest = Math.max(...[...fake.rows(KEY).values()].map(r => Date.parse(r.updated_at)))
  assert.ok(asked, 'a since value was sent')
  assert.equal(Date.parse(asked), newest - SINCE_SLACK, 'p_since is the newest row we know, minus the slack')
  assert.ok(real('get_docs', { p_key: KEY, p_since: asked }).length >= 1, 'so the server sends the recent rows again')
  assert.equal(seen.length, emits, 'and duplicates change nothing on screen')
  b.close()
})

test('server trouble is "unavailable", not "did not save": 5xx, status 0 and HTML error pages', async () => {
  assert.equal(errorCode({ message: 'whatever' }, 503), 'unavailable')
  assert.equal(errorCode({ message: '' }, 0), 'unavailable')
  assert.equal(errorCode({ message: '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>' }, 502), 'unavailable')
  assert.equal(errorCode({ message: '<html><head><title>Service Unavailable</title>' }), 'unavailable')
  assert.equal(errorCode({ message: 'not_found', code: 'P0001' }, 400), 'not_found')
  assert.equal(errorCode({ message: 'not_granted', code: 'P0001' }, 400), 'not_granted')
  assert.equal(errorCode({ message: 'something odd', code: 'XX000' }, 400), 'unknown')
  const { mk } = setup({ 'trip/main': { name: 'T' } })
  const b = mk('u1')
  await b.ready; await tick()
  b.client.respond = fn => (fn === 'put_doc' ? { data: null, error: { message: 'upstream connect error' }, status: 503 } : null)
  await assert.rejects(b.db.doc('trip/main').update({ name: 'x' }), e => e.code === 'unavailable')
  assert.equal(b.status(), 'offline', 'the offline badge shows')
  b.client.respond = null
  await b.retry()
  assert.equal(b.status(), 'ready')
  b.close()
})

test('bad paths and oversized docs are stopped before they are sent, as invalid_argument', async () => {
  const { fake, mk } = setup({})
  const b = mk('u1')
  await b.ready; await tick()
  fake.log.length = 0
  for (const bad of ['bookings/lodging-東京', 'stops/a b', 'stops/x/y', 'my.col/id', 'stops/'])
    await assert.rejects(b.db.doc(bad).set({ a: 1 }), e => e.code === 'invalid_argument', bad)
  await assert.rejects(b.db.doc('days/d1').set({ notes: 'x'.repeat(200000) }), e => e.code === 'invalid_argument' && /too_big/.test(e.message))
  assert.equal(fake.log.filter(l => l.fn === 'put_doc').length, 0, 'nothing reached the database')
  await b.db.doc('days/d1').set({ notes: 'x'.repeat(150000) })
  assert.equal(fake.docs(KEY)['days/d1'].notes.length, 150000)
  assert.equal(errorCode({ message: 'invalid_data: too large' }, 400), 'invalid_argument')
  assert.equal(safeId('東京'), ''); assert.equal(safeId('São Paulo!'), 'Sao-Paulo'); assert.ok(PATH_OK.test('bookings/lodging-' + safeId('s1a2b3')))
  b.close()
})
