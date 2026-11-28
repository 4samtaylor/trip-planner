/* An in-memory stand-in for the Supabase side of the trip planner.
   It mimics the SQL functions (get_docs, put_doc, delete_doc, and the v5 ones: create_trip, trip_info, get_activity,
   save_push_sub, delete_push_sub), the activity log and the database broadcast, nothing more.
   Used by the unit tests directly and by server.mjs for the browser tests. Never talks to the network. */

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
const isDel = v => isObj(v) && v.__delete__ === true && Object.keys(v).length === 1
const PATH = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.:-]+$/
const BIG_DOC = 8000
const KEY_OK = /^[A-Za-z0-9_-]{20,128}$/
const realNow = Date.now.bind(Date)   // the database's own clock, whatever a test does to the client's

/* Recursive merge. {"__delete__": true} removes that key at any depth. */
export function deepMerge(target, patch) {
  const out = isObj(target) ? { ...target } : {}
  for (const k of Object.keys(patch)) {
    const v = patch[k]
    if (isDel(v)) delete out[k]
    else if (isObj(v)) out[k] = deepMerge(isObj(out[k]) ? out[k] : {}, v)
    else out[k] = v
  }
  return out
}
/* For set(): a delete marker has nothing to delete, so it just vanishes. */
function stripDeletes(v) {
  if (!isObj(v)) return v
  const out = {}
  for (const k of Object.keys(v)) { if (!isDel(v[k])) out[k] = stripDeletes(v[k]) }
  return out
}

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const channelFor = async key => 'trip-' + (await sha256hex(key)).slice(0, 32)

export class FakeDb {
  constructor() { this.trips = new Map(); this.meta = new Map(); this.activity = new Map(); this.subs = new Map(); this.listeners = new Set(); this.clock = Date.parse('2026-11-28T08:00:00Z') * 1000; this.log = []; this.failWith = null; this.created = 0; this.createLimit = 20; this.actN = 0 }
  /* Microsecond timestamps that always move forward, like now() in Postgres. */
  stamp() {
    this.clock = Math.max(this.clock + 1, realNow() * 1000)
    const ms = Math.floor(this.clock / 1000), us = String(this.clock % 1000).padStart(3, '0')
    return new Date(ms).toISOString().replace('Z', us + '+00:00')
  }
  grant(key, docs = {}, by = null) {
    const rows = new Map()
    for (const [path, data] of Object.entries(docs)) rows.set(path, { path, data: clone(data), version: 1, updated_at: this.stamp(), updated_by: by })
    this.trips.set(key, rows)
    const at = this.stamp()
    this.meta.set(key, { name: typeof docs['trip/main']?.name === 'string' ? docs['trip/main'].name : '', created_at: at, last_change: at })
    this.activity.set(key, [])
    this.subs.set(key, new Map())
  }
  /* One row per write, like the trigger on the docs table. Big docs keep no before/after. */
  record(key, path, op, by, before, after, at) {
    const small = v => (v == null || JSON.stringify(v).length <= BIG_DOC ? clone(v) ?? null : null)
    const row = { id: ++this.actN, path, op, by: by ?? null, at, before: small(before), after: small(after) }
    this.activity.get(key).push(row)
    this.meta.get(key).last_change = at
    return row
  }
  rows(key) {
    const t = typeof key === 'string' && key.length >= 20 ? this.trips.get(key) : null
    if (!t) throw new Error('not_granted')
    return t
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  emit(key, payload) { for (const fn of [...this.listeners]) { try { fn(key, clone(payload)) } catch { /* a listener's problem */ } } }
  docs(key) { return Object.fromEntries([...this.rows(key)].map(([p, r]) => [p, clone(r.data)])) }

  /* Throws Error(message) exactly where the SQL would raise. */
  rpc(fn, args = {}, opts = {}) {
    this.log.push({ fn, path: args.p_path, mode: args.p_mode, by: args.p_by })
    if (this.failWith) throw new Error(this.failWith)
    if (fn === 'create_trip') {
      if (!KEY_OK.test(args.p_key || '')) throw new Error('invalid_key')
      const name = String(args.p_name ?? '').trim()
      if (!name || name.length > 80) throw new Error('invalid_name')
      if (this.trips.has(args.p_key)) throw new Error('key_taken')
      if (++this.created > this.createLimit) throw new Error('rate_limited')
      this.grant(args.p_key, {})
      this.meta.get(args.p_key).name = name
      return { ok: true }
    }
    const t = this.rows(args.p_key)
    const key = args.p_key
    if (fn === 'trip_info') { const m = this.meta.get(key); return { name: m.name, created_at: m.created_at, last_change: m.last_change } }
    if (fn === 'get_activity') {
      const since = args.p_since ? Date.parse(args.p_since) : null
      if (args.p_since && isNaN(since)) throw new Error('invalid_since')
      const limit = Math.max(1, Math.min(500, Number(args.p_limit) || 200))
      /* p_before pages back through the log: rows strictly older than that time. Off when the test turns it off, like an older server. */
      if (args.p_before && this.noBefore) throw new Error('Could not find the function public.get_activity(p_before, p_key, p_limit, p_since) in the schema cache')
      const before = args.p_before ? String(args.p_before) : null
      return this.activity.get(key).filter(r => (since == null || Date.parse(r.at) > since || (Date.parse(r.at) === since && r.at > String(args.p_since))) && (!before || r.at < before)).slice().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id)).slice(0, limit).map(clone)
    }
    if (fn === 'save_push_sub') {
      const sub = args.p_sub
      if (!isObj(sub) || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !isObj(sub.keys)) throw new Error('invalid_sub')
      if (typeof args.p_person !== 'string' || !args.p_person) throw new Error('invalid_person')
      this.subs.get(key).set(sub.endpoint, { person: args.p_person, sub: clone(sub), last_sent: null, created_at: this.stamp() })
      return { ok: true }
    }
    if (fn === 'delete_push_sub') { this.subs.get(key).delete(String(args.p_endpoint || '')); return { ok: true } }
    if (fn === 'get_docs') {
      const since = args.p_since || null
      return [...t.values()].filter(r => !since || Date.parse(r.updated_at) > Date.parse(since) || (Date.parse(r.updated_at) === Date.parse(since) && r.updated_at > String(since))).map(clone)
    }
    if (!PATH.test(args.p_path || '')) throw new Error('invalid_path')
    if (fn === 'put_doc') {
      const mode = args.p_mode || 'set', cur = t.get(args.p_path)
      if (!isObj(args.p_data)) throw new Error('invalid_data')
      if (JSON.stringify(args.p_data).length > 200000) throw new Error('invalid_data: too large')
      if (!['set', 'update', 'merge'].includes(mode)) throw new Error('invalid_mode')
      if (mode === 'update' && !cur) throw new Error('not_found')
      const data = mode === 'set' ? stripDeletes(clone(args.p_data)) : deepMerge(cur ? cur.data : {}, clone(args.p_data))
      const row = { path: args.p_path, data, version: (cur ? cur.version : 0) + 1, updated_at: this.stamp(), updated_by: args.p_by ?? null }
      t.set(args.p_path, row)
      this.record(key, args.p_path, cur ? 'update' : 'create', args.p_by, cur ? cur.data : null, data, opts.at || row.updated_at)
      this.emit(args.p_key, { ...row, deleted: false })
      return clone(row)
    }
    if (fn === 'delete_doc') {
      const cur = t.get(args.p_path)
      if (!cur) return null
      t.delete(args.p_path)
      const at = this.stamp()
      this.record(key, args.p_path, 'delete', args.p_by || cur.updated_by, cur.data, null, opts.at || at)
      this.emit(args.p_key, { path: args.p_path, data: null, version: cur.version + 1, updated_at: at, updated_by: args.p_by ?? null, deleted: true })
      return null
    }
    throw new Error('unknown_function')
  }
}

/* A tiny object shaped like the parts of supabase-js the app uses: rpc() and channel(). For unit tests. */
export function fakeClient(db, { delay = 0 } = {}) {
  const wait = () => new Promise(r => setTimeout(r, delay))
  const presence = (db.presence ||= new Map()) // topic -> Map(clientId -> state)
  const chans = (db.chans ||= new Set())
  const client = {
    online: true,
    async rpc(fn, args) {
      await wait()
      if (!client.online) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      if (client.respond) { const r = client.respond(fn, args); if (r) return r }
      try { return { data: db.rpc(fn, args), error: null, status: 200 } } catch (e) { return { data: null, error: { message: e.message, code: 'P0001' }, status: 400 } }
    },
    channel(name, opts) {
      const handlers = []
      const key = opts?.config?.presence?.key || Math.random().toString(36).slice(2)
      const ch = {
        name, key, off: null, statusCb: null,
        on(type, filter, cb) { handlers.push({ type, event: filter.event, cb }); return ch },
        fire(type, event, payload) { handlers.filter(h => h.type === type && (h.event === '*' || h.event === event)).forEach(h => h.cb(payload)) },
        subscribe(cb) {
          ch.statusCb = cb
          ch.off = db.on(async (tripKey, payload) => { if ((await channelFor(tripKey)) === name && client.online) ch.fire('broadcast', 'doc', { type: 'broadcast', event: 'doc', payload }) })
          chans.add(ch)
          setTimeout(() => cb?.('SUBSCRIBED'), 0)
          return ch
        },
        async track(state) { if (!presence.has(name)) presence.set(name, new Map()); presence.get(name).set(key, state); chans.forEach(c => c.name === name && c.fire('presence', 'sync', {})); return 'ok' },
        presenceState() { const out = {}; for (const [k, v] of presence.get(name) || []) out[k] = [v]; return out },
        async unsubscribe() { ch.off?.(); chans.delete(ch); presence.get(name)?.delete(key); chans.forEach(c => c.name === name && c.fire('presence', 'sync', {})) },
      }
      return ch
    },
    removeChannel(ch) { return ch.unsubscribe() },
  }
  return client
}
