/* The shared plan, kept in Supabase. No accounts: whoever holds the trip key can read and write.
   This file gives the app the same small `db` shape v3 used (doc / collection / onSnapshot), on top of three SQL
   functions and one realtime channel. Changes show at once and settle when the database answers.
   It takes the client as an argument, so tests can hand it a fake. */

export type Row = { path: string; data: Record<string, any> | null; version: number; updated_at: string; updated_by?: string | null; deleted?: boolean; local?: boolean }
export type Client = {
  rpc: (fn: string, args: Record<string, any>) => PromiseLike<{ data: any; error: any; status?: number }>
  channel: (name: string, opts?: any) => any
  removeChannel?: (ch: any) => any
}
export type Status = 'loading' | 'ready' | 'denied' | 'offline'
export type ErrCode = 'not_found' | 'not_granted' | 'unavailable' | 'invalid_argument' | 'unknown'
export type PeerState = { id: string; name?: string; stop?: string }
type Mode = 'set' | 'update' | 'merge'
type Op = { kind: Mode | 'delete'; data?: Record<string, any> }
type Store = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void }

export class BackendError extends Error {
  code: ErrCode
  constructor(code: ErrCode, message?: string) { super(message || code); this.code = code; this.name = 'BackendError' }
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
export const DELETE = { __delete__: true }
const isDel = (v: unknown) => v === null || v === undefined || (isObj(v) && v.__delete__ === true && Object.keys(v).length === 1)

/* What the database does with update and merge: nested merge, and a delete marker removes the key. null means the same to us. */
export function mergeDeep(target: any, patch: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = isObj(target) ? { ...target } : {}
  for (const k of Object.keys(patch)) {
    const v = patch[k]
    if (isDel(v)) delete out[k]
    else if (isObj(v)) out[k] = mergeDeep(isObj(out[k]) ? out[k] : {}, v)
    else out[k] = v
  }
  return out
}
/* For set(): nothing to delete, so cleared fields are simply left out. */
export function stripCleared(v: any): any {
  if (!isObj(v)) return v
  const out: Record<string, any> = {}
  for (const k of Object.keys(v)) if (!isDel(v[k])) out[k] = stripCleared(v[k])
  return out
}
/* For update and merge: our "cleared" marker (null) becomes the database's delete marker. */
export function wireNulls(v: any): any {
  if (v === null || v === undefined) return { ...DELETE }
  if (!isObj(v)) return v
  const out: Record<string, any> = {}
  for (const k of Object.keys(v)) out[k] = wireNulls(v[k])
  return out
}

export async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const channelName = async (key: string) => 'trip-' + (await sha256hex(key)).slice(0, 32)

/* `status` is the HTTP status supabase-js reports beside the error (PostgREST errors carry none themselves).
   A status of 0, a 5xx, or an HTML error page from a proxy all mean "couldn't reach it", not "it refused". */
export function errorCode(e: any, status?: number | null): ErrCode {
  if (e instanceof BackendError) return e.code
  const msg = String(e?.message || e?.error_description || e || '').toLowerCase()
  if (msg.includes('not_granted')) return 'not_granted'
  if (msg.includes('not_found')) return 'not_found'
  if (msg.includes('invalid_') || msg.includes('too_big')) return 'invalid_argument'
  if (/fetch|network|timeout|timed out|load failed|aborted|offline|econn|socket/.test(msg) || e?.name === 'TypeError') return 'unavailable'
  if (/<!doctype|<html|bad gateway|service unavailable|gateway time/.test(msg)) return 'unavailable'
  const st = Number(status ?? e?.status ?? NaN)
  if (st >= 500 || st === 0) return 'unavailable'
  return 'unknown'
}
/* Paths are collection/id. Anything else would be refused by the database, so we stop it here. */
export const PATH_OK = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.:-]+$/
export const MAX_DOC = 190000
export const safeId = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_.:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

export const SINCE_SLACK = 5000
const at = (s?: string | null) => { const n = s ? Date.parse(s) : NaN; return isNaN(n) ? 0 : n }
/* Which of two database timestamps is later. Microseconds matter, so equal instants fall back to the text. */
const later = (a: string, b: string) => { const x = at(a), y = at(b); return x !== y ? x > y : a > b }

type DocSnap = { id: string; exists: boolean; data: () => any; metadata: { fromCache: boolean } }
type Where = [string, string, any]
type Query = { path: string; wheres: Where[]; orders: [string, 'asc' | 'desc'][]; lim: number }
const getField = (o: any, f: string) => f.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o)
const OPS: Record<string, (a: any, b: any) => boolean> = {
  '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
  in: (a, b) => Array.isArray(b) && b.includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b),
}

export type BackendOpts = {
  client: Client
  key: string
  by: () => string | null
  storage?: Store | null
  pollMs?: number
  /* Set false in tests that drive refresh by hand. */
  timers?: boolean
}

export function createBackend(o: BackendOpts) {
  const { client, key } = o
  const pollMs = o.pollMs ?? 20000
  const base = new Map<string, Row>()                       // what the database last told us
  const gone = new Map<string, string>()                    // deleted paths -> when
  const ops = new Map<string, Op[]>()                       // changes on their way, per doc, in order
  const chains = new Map<string, Promise<unknown>>()
  const touched = new Map<string, number>()
  const docL = new Map<string, Set<{ fn: (s: DocSnap) => void; err?: (e: any) => void }>>()
  const colL = new Set<{ q: Query; fn: (s: any) => void; err?: (e: any) => void }>()
  const statusL = new Set<(s: Status) => void>()
  const peersL = new Set<(p: PeerState[]) => void>()
  const remoteL = new Set<(r: Row) => void>()
  let status: Status = 'loading'
  let loaded = false          // we have something to show (from the database or the saved copy)
  let fresh = false           // the database has answered at least once
  let since = ''
  let closed = false
  let channel: any = null
  let chanUp = false
  let myPresence: PeerState | null = null
  let cacheKey = ''
  let saveT: any = null

  const setStatus = (s: Status) => { if (status === s) return; status = s; statusL.forEach(fn => { try { fn(s) } catch { /* listener's problem */ } }) }

  /* ----- the view: database truth with pending changes laid on top ----- */
  function view(path: string): Record<string, any> | undefined {
    let cur: Record<string, any> | undefined = base.get(path)?.data || undefined
    for (const op of ops.get(path) || []) {
      if (op.kind === 'delete') cur = undefined
      else if (op.kind === 'set') cur = stripCleared(op.data)
      else if (op.kind === 'merge') cur = mergeDeep(cur || {}, op.data || {})
      else if (cur) cur = mergeDeep(cur, op.data || {})
    }
    return cur
  }
  const paths = () => new Set([...base.keys(), ...ops.keys()])
  const meta = () => ({ fromCache: !fresh || status !== 'ready' })
  const docSnap = (path: string): DocSnap => { const d = view(path); return { id: path.split('/').pop() || '', exists: d !== undefined, data: () => (d === undefined ? undefined : clone(d)), metadata: meta() } }
  function colSnap(q: Query) {
    const pre = q.path + '/'
    let rows = [...paths()].filter(p => p.startsWith(pre) && !p.slice(pre.length).includes('/')).map(p => ({ id: p.slice(pre.length), d: view(p) })).filter(r => r.d !== undefined) as { id: string; d: Record<string, any> }[]
    for (const [f, op, v] of q.wheres) rows = rows.filter(r => { const a = getField(r.d, f); return a !== undefined && (OPS[op] || (() => false))(a, v) })
    rows.sort((x, y) => x.id.localeCompare(y.id))
    for (const [f, dir] of q.orders.slice().reverse()) rows.sort((x, y) => { const a = getField(x.d, f), b = getField(y.d, f); return (a > b ? 1 : a < b ? -1 : 0) * (dir === 'desc' ? -1 : 1) })
    if (q.lim) rows = rows.slice(0, q.lim)
    const docs = rows.map(r => ({ id: r.id, exists: true, data: () => clone(r.d) }))
    return { docs, size: docs.length, empty: !docs.length, forEach: (f: (d: any) => void) => docs.forEach(f), metadata: meta() }
  }

  /* Listeners hear about a burst of changes once. */
  const dirtyDocs = new Set<string>(), dirtyCols = new Set<string>()
  let flushQueued = false
  function flush() {
    flushQueued = false
    if (closed || !loaded) return
    const ds = [...dirtyDocs], cs = new Set(dirtyCols)
    dirtyDocs.clear(); dirtyCols.clear()
    for (const p of ds) docL.get(p)?.forEach(l => { try { l.fn(docSnap(p)) } catch (e) { console.error(e) } })
    colL.forEach(l => { if (cs.has(l.q.path)) { try { l.fn(colSnap(l.q)) } catch (e) { console.error(e) } } })
  }
  function touch(path: string) {
    dirtyDocs.add(path); dirtyCols.add(path.split('/').slice(0, -1).join('/'))
    if (!flushQueued) { flushQueued = true; queueMicrotask(flush) }
    scheduleSave()
  }
  function touchAll() {
    docL.forEach((_v, p) => dirtyDocs.add(p)); colL.forEach(l => dirtyCols.add(l.q.path))
    if (!flushQueued) { flushQueued = true; queueMicrotask(flush) }
  }

  /* ----- a copy on this device, so the plan opens with no signal ----- */
  function scheduleSave() {
    if (!o.storage || !cacheKey || saveT) return
    saveT = setTimeout(() => { saveT = null; try { o.storage!.setItem(cacheKey, JSON.stringify({ since, rows: [...base.values()] })) } catch { /* full or blocked */ } }, 800)
  }
  function loadSaved() {
    if (!o.storage || !cacheKey) return
    try {
      const raw = o.storage.getItem(cacheKey)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (!Array.isArray(saved?.rows) || fresh) return
      for (const r of saved.rows) if (r && typeof r.path === 'string' && isObj(r.data) && !base.has(r.path)) base.set(r.path, r)
      loaded = true
      touchAll()
    } catch { /* a bad copy is no copy */ }
  }

  /* ----- rows arriving from the database ----- */
  function applyRow(r: Row, force = false): boolean {
    if (!r || typeof r.path !== 'string') return false
    const cur = base.get(r.path)
    if (r.updated_at && !r.local && (!since || later(r.updated_at, since))) since = r.updated_at
    if (r.deleted || r.data === null) {
      if (cur && !force && !(r.version >= cur.version || later(r.updated_at, cur.updated_at))) return false
      /* Only the database's clock goes in here. Ours may be minutes off. */
      const when = r.updated_at || cur?.updated_at || ''
      if (when && (!gone.get(r.path) || later(when, gone.get(r.path)!))) gone.set(r.path, when)
      if (!cur) return false
      base.delete(r.path); touched.set(r.path, Date.now()); touch(r.path)
      return true
    }
    if (cur) { if (!force && !(r.version > cur.version || later(r.updated_at, cur.updated_at))) return false }
    else { const g = gone.get(r.path); if (g && !force && !later(r.updated_at, g)) return false }
    gone.delete(r.path)
    base.set(r.path, { path: r.path, data: r.data, version: r.version, updated_at: r.updated_at, updated_by: r.updated_by ?? null })
    touched.set(r.path, Date.now()); touch(r.path)
    return true
  }

  async function call(fn: string, args: Record<string, any>): Promise<any> {
    let res: { data: any; error: any; status?: number }
    try { res = await client.rpc(fn, { p_key: key, ...args }) }
    catch (e) { res = { data: null, error: e, status: 0 } }
    if (res.error) {
      const code = errorCode(res.error, res.status)
      if (code === 'not_granted') setStatus('denied')
      else if (code === 'unavailable' && status !== 'denied') setStatus('offline')
      throw new BackendError(code, String(res.error?.message || code))
    }
    if (status !== 'denied') setStatus('ready')
    return res.data
  }

  let inflight: Promise<void> | null = null
  let lastFull = 0
  /* Ask for what changed. A full look also notices deletions we never heard about. */
  function refresh(full = false): Promise<void> {
    if (closed || status === 'denied') return Promise.resolve()
    if (inflight) return full ? inflight.then(() => refresh(true)) : inflight
    const startedAt = Date.now()
    const wasFresh = fresh
    const useSince = !full && fresh && !!since
    if (!useSince) lastFull = startedAt
    inflight = (async () => {
      try {
        /* updated_at is stamped when a write starts and the commit can land a moment later, so look back a little.
           Anything we already have is ignored by its version. */
        const from = useSince ? new Date(at(since) - SINCE_SLACK).toISOString() : ''
        const rows: Row[] = (await call('get_docs', useSince ? { p_since: from } : {})) || []
        if (!useSince) {
          const seen = new Set(rows.map(r => r.path))
          for (const p of [...base.keys()]) {
            if (seen.has(p) || (ops.get(p) || []).length) continue
            if ((touched.get(p) || 0) >= startedAt) continue
            base.delete(p); touch(p)
          }
        }
        for (const r of rows) { const took = applyRow(r, !wasFresh); if (took && wasFresh && r.updated_by && r.updated_by !== o.by()) remoteL.forEach(fn => { try { fn(r) } catch { /* listener's problem */ } }) }
        fresh = true
        if (!loaded || !wasFresh) { loaded = true; touchAll() }
      } catch (e: any) {
        if (e?.code === 'not_granted') { docL.forEach(set => set.forEach(l => l.err?.(e))); colL.forEach(l => l.err?.(e)) }
        else if (!loaded) { /* nothing saved and no signal: listeners wait, the app shows the retry */ }
        if (loaded) touchAll()
      } finally { inflight = null }
    })()
    return inflight
  }

  /* ----- realtime: the database announces every change on a public channel named after the key ----- */
  async function connect() {
    let name: string
    try { name = await channelName(key) } catch { name = '' }
    if (closed) return
    cacheKey = name ? 'tp:cache:' + name : ''
    loadSaved()
    void refresh(true)
    if (!name) return
    try {
      channel = client.channel(name, { config: { broadcast: { self: true }, presence: { key: o.by() || 'guest-' + Math.random().toString(36).slice(2, 8) } } })
      channel
        .on('broadcast', { event: 'doc' }, (msg: any) => { const p = msg?.payload ?? msg; if (isObj(p) && typeof p.path === 'string') { const took = applyRow(p as Row); if (took && p.updated_by && p.updated_by !== o.by()) remoteL.forEach(fn => { try { fn(p as Row) } catch { /* listener's problem */ } }) } })
        .on('presence', { event: 'sync' }, () => emitPeers())
        .subscribe((st: string) => {
          if (closed) return
          if (st === 'SUBSCRIBED') {
            const again = !chanUp
            chanUp = true
            if (again && fresh) void refresh(true)
            if (myPresence) void Promise.resolve(channel.track(myPresence)).catch(() => {})
          } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') chanUp = false
        })
    } catch { /* live updates are a nicety: polling still works */ }
  }
  function emitPeers() {
    if (!channel?.presenceState) return
    let list: PeerState[] = []
    try {
      const st = channel.presenceState() || {}
      const seen = new Set<string>()
      for (const k of Object.keys(st)) for (const m of st[k] || []) {
        const id = typeof m?.id === 'string' ? m.id : ''
        if (!id || seen.has(id)) continue
        seen.add(id)
        list.push({ id, name: typeof m.name === 'string' ? m.name.slice(0, 40) : '', stop: typeof m.stop === 'string' ? m.stop.slice(0, 60) : '' })
      }
    } catch { list = [] }
    peersL.forEach(fn => { try { fn(list) } catch { /* listener's problem */ } })
  }

  /* ----- writes ----- */
  function write(path: string, kind: Op['kind'], data?: Record<string, any>): Promise<void> {
    if (status === 'denied') return Promise.reject(new BackendError('not_granted'))
    if (!PATH_OK.test(path)) return Promise.reject(new BackendError('invalid_argument', 'invalid_path'))
    const op: Op = { kind, data: data ? clone(data) : undefined }
    ops.set(path, [...(ops.get(path) || []), op])
    touch(path)
    const run = async () => {
      try {
        if (kind === 'delete') {
          await call('delete_doc', { p_path: path, p_by: o.by() })
          /* Our own delete: take it off the screen now. The database's broadcast brings the real time and version. */
          const cur = base.get(path)
          applyRow({ path, data: null, version: (cur?.version || 0) + 1, updated_at: '', deleted: true, local: true }, true)
        } else {
          const sent = kind === 'set' ? stripCleared(op.data) : wireNulls(op.data)
          if (JSON.stringify(sent).length > MAX_DOC) throw new BackendError('invalid_argument', 'too_big')
          const res = await call('put_doc', { p_path: path, p_data: sent, p_mode: kind, p_by: o.by() })
          const row = Array.isArray(res) ? res[0] : res
          /* The database just told us this doc exists, so nothing we remembered about a delete can hide it. */
          if (isObj(row) && typeof row.path === 'string') { gone.delete(row.path); applyRow(row as Row, !base.has(row.path)) }
        }
      } finally {
        const rest = (ops.get(path) || []).filter(x => x !== op)
        if (rest.length) ops.set(path, rest); else ops.delete(path)
        touch(path)
      }
    }
    const prev = chains.get(path) || Promise.resolve()
    const mine = prev.catch(() => {}).then(run)
    chains.set(path, mine)
    void mine.catch(() => {}).finally(() => { if (chains.get(path) === mine) chains.delete(path) })
    return mine
  }

  const settled = async () => { if (!fresh && status !== 'denied') await (inflight || refresh(true)) }

  function doc(path: string) {
    return {
      path,
      async get(): Promise<DocSnap> {
        await settled()
        if (status === 'denied') throw new BackendError('not_granted')
        /* Not here? Someone may have made it a moment ago. Ask before saying no. */
        if (view(path) === undefined && fresh) { try { await refresh() } catch { /* answer from what we have */ } }
        if (!fresh && !loaded) throw new BackendError('unavailable')
        return docSnap(path)
      },
      set: (data: Record<string, any>) => write(path, 'set', data),
      update: (data: Record<string, any>) => write(path, 'update', data),
      /* Create or update in one step. The database does the merge, so two people can't race. */
      merge: (data: Record<string, any>) => write(path, 'merge', data),
      delete: () => write(path, 'delete'),
      onSnapshot(fn: (s: DocSnap) => void, err?: (e: any) => void) {
        const l = { fn, err }
        if (!docL.has(path)) docL.set(path, new Set())
        docL.get(path)!.add(l)
        if (status === 'denied') queueMicrotask(() => err?.(new BackendError('not_granted')))
        else if (loaded) queueMicrotask(() => { if (docL.get(path)?.has(l)) fn(docSnap(path)) })
        return () => { docL.get(path)?.delete(l) }
      },
    }
  }
  function query(q: Query) {
    return {
      where: (f: string, op: string, v: any) => query({ ...q, wheres: [...q.wheres, [f, op, v]] }),
      orderBy: (f: string, dir: 'asc' | 'desc' = 'asc') => query({ ...q, orders: [...q.orders, [f, dir]] }),
      limit: (n: number) => query({ ...q, lim: n }),
      doc: (id: string) => doc(q.path + '/' + id),
      async get() { await settled(); if (status === 'denied') throw new BackendError('not_granted'); return colSnap(q) },
      onSnapshot(fn: (s: any) => void, err?: (e: any) => void) {
        const l = { q, fn, err }
        colL.add(l)
        if (status === 'denied') queueMicrotask(() => err?.(new BackendError('not_granted')))
        else if (loaded) queueMicrotask(() => { if (colL.has(l)) fn(colSnap(q)) })
        return () => { colL.delete(l) }
      },
    }
  }

  /* ----- keeping up when live updates go quiet ----- */
  let timer: any = null
  let ticks = 0
  const wake = () => { if (!closed && Date.now() - lastFull > 4000) void refresh(true) }
  const onVis = () => { if (typeof document !== 'undefined' && document.visibilityState === 'visible') wake() }
  if (o.timers !== false) {
    timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      void refresh(++ticks % 6 === 0 || status === 'offline')
    }, pollMs)
    if (typeof addEventListener === 'function') { addEventListener('focus', wake); addEventListener('online', wake) }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis)
  }
  const ready = connect()

  return {
    db: { doc, collection: (path: string) => query({ path, wheres: [], orders: [], lim: 0 }) },
    ready,
    status: () => status,
    onStatus(fn: (s: Status) => void) { statusL.add(fn); return () => { statusL.delete(fn) } },
    refresh,
    retry: () => refresh(true),
    /* The other trip functions (activity, push subscriptions), with the same error handling as reads and writes. */
    rpc: (fn: string, args: Record<string, any> = {}) => call(fn, args),
    /* The newest time the database has stamped on anything we've seen, in ms. Never this device's clock. */
    serverAt: () => at(since),
    /* Someone else's change just arrived live. */
    onRemote(fn: (r: Row) => void) { remoteL.add(fn); return () => { remoteL.delete(fn) } },
    pending: () => [...ops.values()].reduce((n, l) => n + l.length, 0),
    /* Every doc as it looks right now, for copying a trip. */
    all: () => Object.fromEntries([...paths()].map(p => [p, view(p)]).filter(([, d]) => d !== undefined)) as Record<string, Record<string, any>>,
    presence: {
      track(state: PeerState) { myPresence = state; if (channel && chanUp) return Promise.resolve(channel.track(state)).catch(() => {}); return Promise.resolve() },
      onPeers(fn: (p: PeerState[]) => void) { peersL.add(fn); emitPeers(); return () => { peersL.delete(fn) } },
    },
    close() {
      closed = true
      if (timer) clearInterval(timer)
      if (saveT) clearTimeout(saveT)
      if (typeof removeEventListener === 'function') { removeEventListener('focus', wake); removeEventListener('online', wake) }
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis)
      try { if (channel) { if (client.removeChannel) void client.removeChannel(channel); else void channel.unsubscribe?.() } } catch { /* closing anyway */ }
    },
    /* Forget the copy saved on this device. */
    forget() { try { if (o.storage && cacheKey) o.storage.removeItem(cacheKey) } catch { /* fine */ } },
  }
}
export type Backend = ReturnType<typeof createBackend>
