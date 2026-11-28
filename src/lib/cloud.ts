/* Opens the shared plan: the trip key from the invite link, the Supabase client, and who you are on this device. */
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { channelName, createBackend } from './backend'
import type { Backend, Client, Status } from './backend'
import { forgetTrip, loadTrips, newKey, tripEntry, upsertTrip } from './trips'
import type { TripEntry } from './trips'

/* Safe to ship: this key can only call the trip functions, and those need the trip key. */
const SUPABASE_URL = 'https://sqeflkzeafnxekbkgzqd.supabase.co'
const SUPABASE_KEY = 'sb_publishable_1EO-7mW-w25dNf3l5vJLKg_PFk3Vb4F'
export const SITE_URL = 'https://4samtaylor.github.io/trip-planner/'
const K_KEY = 'tp:key', K_ME = 'tp:me'

declare global { interface Window { __TP_FAKE_BACKEND__?: { url?: string } | Client } }

const ls = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* private mode */ } },
  del(k: string) { try { localStorage.removeItem(k) } catch { /* private mode */ } },
}
const storage = (() => { try { localStorage.getItem('x'); return localStorage } catch { return null } })()

/* Move to a trip on this device: remember who you were on the one you leave, and who you are on the one you open. */
function rememberMe() { const k = ls.get(K_KEY); if (k && k.length >= 20) upsertTrip(k, { me: ls.get(K_ME), lastOpened: tripEntry(k)?.lastOpened || Date.now() }) }
function openOnDevice(key: string, patch: Partial<TripEntry> = {}) {
  if (ls.get(K_KEY) !== key) {
    rememberMe()
    const e = tripEntry(key)
    if (e?.me) ls.set(K_ME, e.me); else ls.del(K_ME)
    ls.set(K_KEY, key)
  }
  /* A trip made on this device already knows who you are, before anything is written to it. */
  if (patch.me) ls.set(K_ME, patch.me)
  const known = !!tripEntry(key)
  upsertTrip(key, { lastOpened: Date.now(), me: ls.get(K_ME), ...(known ? {} : { role: 'guest', welcome: ls.get(K_ME) ? 'done' : 'pending' }), ...patch })
}
/* The invite link carries the key as ?t=. Keep it on this device and take it out of the address bar.
   A notification opens ?open=<channel>, which names one of the trips already on this device without showing its key. */
function takeKey(): string | null {
  try {
    const u = new URL(location.href)
    const t = u.searchParams.get('t'), open = u.searchParams.get('open')
    if (t !== null || open !== null) {
      u.searchParams.delete('t'); u.searchParams.delete('open')
      history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
    }
    if (open) {
      const e = loadTrips().find(x => x.chan === open)
      if (e) { openOnDevice(e.key); return e.key }
      /* A notification for a trip this device doesn't have: open normally, and don't pretend there is something to catch up on. */
      if (location.hash === '#catchup') history.replaceState(null, '', u.pathname + (u.search || ''))
    }
    if (t !== null) {
      const key = t.trim()
      if (key.length >= 20) { openOnDevice(key); return key }
      /* Too short to be a key: treat it as a bad link rather than opening someone's older trip. */
      return key ? key : ls.get(K_KEY)
    }
  } catch { /* odd URL: fall back to what we have */ }
  const k = ls.get(K_KEY)
  if (k && k.length >= 20 && !tripEntry(k)) upsertTrip(k, { me: ls.get(K_ME), welcome: ls.get(K_ME) ? 'done' : 'pending' })
  return k
}
let firstKey: string | null | undefined

export function inviteLink(key: string): string {
  const here = typeof location !== 'undefined' && /^https?:/.test(location.origin) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname : SITE_URL
  return here + '?t=' + encodeURIComponent(key)
}

let shared: Client | null = null
/* Trip functions that don't need a trip to be open: making one, or asking about one on the My trips list. */
export async function tripRpc(fn: string, args: Record<string, any>): Promise<any> {
  shared ||= makeClient()
  let res: { data: any; error: any }
  try { res = await shared.rpc(fn, args) } catch (e) { res = { data: null, error: e } }
  if (res.error) throw new Error(String(res.error?.message || res.error || 'failed'))
  return res.data
}
/* Make a trip on the server and put it on this device. The first docs are written once it is open. */
export async function createTripOnServer(name: string): Promise<string> {
  const key = newKey()
  await tripRpc('create_trip', { p_key: key, p_name: name.slice(0, 80) || 'New trip' })
  return key
}

function makeClient(): Client {
  const fake = window.__TP_FAKE_BACKEND__
  if (fake && typeof (fake as Client).rpc === 'function') return fake as Client
  const url = (fake as { url?: string } | undefined)?.url || SUPABASE_URL
  /* Small requests are marked keepalive, so the last one ("seen up to here") still goes out as the page closes.
     Browsers cap keepalive bodies at 64 KB in total, so bigger writes go the normal way. */
  const keepFetch: typeof fetch = (input, init) => globalThis.fetch(input, typeof init?.body === 'string' && init.body.length < 8000 ? { ...init, keepalive: true } : init)
  return createClient(url, SUPABASE_KEY, { global: { fetch: keepFetch }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, realtime: { params: { eventsPerSecond: 10 } } }) as unknown as Client
}

export type CloudState = 'nokey' | 'loading' | 'ready' | 'denied' | 'unreachable'

export function useCloud() {
  const [key, setKey] = useState<string | null>(() => { if (firstKey === undefined) firstKey = takeKey(); return firstKey })
  const [uid, setUid] = useState<string | null>(() => ls.get(K_ME))
  const [status, setStatus] = useState<Status>('loading')
  const [hasData, setHasData] = useState(false)
  const badKey = !!key && key.length < 20

  const [backend, setBackend] = useState<Backend | null>(null)
  useEffect(() => {
    if (!key || badKey) { setBackend(null); return }
    const b = createBackend({ client: makeClient(), key, by: () => ls.get(K_ME), storage })
    setBackend(b); setStatus(b.status()); setHasData(false)
    const un = b.onStatus(setStatus)
    /* The first snapshot of anything tells us there is a plan to show, live or saved. */
    const un2 = b.db.doc('trip/main').onSnapshot(() => setHasData(true), () => {})
    return () => { un(); un2(); b.close() }
  }, [key, badKey])

  const [trips, setTrips] = useState<TripEntry[]>(() => loadTrips())
  const chooseMe = useCallback((id: string) => { ls.set(K_ME, id); setUid(id); if (key) setTrips(upsertTrip(key, { me: id })) }, [key])
  const patchTrip = useCallback((k: string, patch: Partial<TripEntry>) => { setTrips(upsertTrip(k, patch)) }, [])
  /* Open another trip on this device (one already on the list, a pasted invite, or one just made). */
  const openTrip = useCallback((k: string, patch: Partial<TripEntry> = {}) => {
    openOnDevice(k, patch)
    firstKey = k
    setHasData(false); setStatus('loading')
    setUid(ls.get(K_ME)); setKey(k); setTrips(loadTrips())
    try { history.replaceState(null, '', location.pathname) } catch { /* fine */ }
  }, [])
  /* Back to the landing, keeping every trip on the list. */
  const home = useCallback(() => { rememberMe(); ls.del(K_KEY); ls.del(K_ME); firstKey = null; setUid(null); setKey(null); setTrips(loadTrips()); try { history.replaceState(null, '', location.pathname) } catch { /* fine */ } }, [])
  const leave = useCallback(() => {
    backend?.forget()
    if (key) forgetTrip(key)
    ls.del(K_KEY); ls.del(K_ME); firstKey = null; setUid(null); setKey(null); setTrips(loadTrips())
    try { history.replaceState(null, '', location.pathname) } catch { /* fine */ }
  }, [backend, key])
  const forget = useCallback((k: string) => { setTrips(forgetTrip(k)) }, [])
  /* The channel name is safe to show; it lets a notification say which trip to open. */
  const [chan, setChan] = useState('')
  useEffect(() => { let on = true; setChan(''); if (key && !badKey) void channelName(key).then(c => { if (on) { setChan(c); if (tripEntry(key)?.chan !== c) setTrips(upsertTrip(key, { chan: c, lastOpened: tripEntry(key)?.lastOpened || Date.now() })) } }).catch(() => {}); return () => { on = false } }, [key, badKey])

  const state: CloudState = !key ? 'nokey' : badKey || status === 'denied' ? 'denied' : hasData ? 'ready' : status === 'offline' ? 'unreachable' : 'loading'
  return { db: backend?.db || null, backend, key: badKey ? null : key, uid, state, offline: status === 'offline', chooseMe, leave, home, openTrip, forget, trips, patchTrip, chan }
}

type ColOpts = { onErr: (path: string, e: any) => void; onMeta?: (fromCache: boolean) => void }

/* One live subscription per collection. Rows are null until the first snapshot. */
export function useCol<T>(db: any, path: string, opts: ColOpts) {
  const [rows, setRows] = useState<T[] | null>(null)
  useEffect(() => {
    if (!db) { setRows(null); return }
    const un = db.collection(path).onSnapshot(
      (s: any) => {
        setRows(s.docs.map((d: any) => ({ ...(d.data() || {}), id: d.id })))
        if (s.metadata && typeof s.metadata.fromCache === 'boolean') opts.onMeta?.(s.metadata.fromCache)
      },
      (e: any) => { setRows(r => r || []); opts.onErr(path, e) })
    return () => { try { un && un() } catch { /* already closed */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, path])
  return rows
}

export function useDocData<T>(db: any, path: string, opts: ColOpts) {
  const [v, setV] = useState<{ data: T; exists: boolean } | null>(null)
  useEffect(() => {
    if (!db) { setV(null); return }
    const un = db.doc(path).onSnapshot(
      (s: any) => setV({ data: ((s.exists ? s.data() : {}) || {}) as T, exists: !!s.exists }),
      (e: any) => { setV(x => x || { data: {} as T, exists: false }); opts.onErr(path, e) })
    return () => { try { un && un() } catch { /* already closed */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, path])
  return v
}

/* set() replaces a document, so nulls (our "cleared" marker for update) are dropped first. */
export function stripNulls(o: any): any {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return o
  const out: any = {}
  for (const k of Object.keys(o)) {
    if (o[k] === null || o[k] === undefined) continue
    out[k] = stripNulls(o[k])
  }
  return out
}
