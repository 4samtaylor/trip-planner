/* Opens the shared plan: the trip key from the invite link, the Supabase client, and who you are on this device. */
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { createBackend } from './backend'
import type { Backend, Client, Status } from './backend'

/* Safe to ship: this key can only call the three trip functions, and those need the trip key. */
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

/* The invite link carries the key as ?t=. Keep it on this device and take it out of the address bar. */
function takeKey(): string | null {
  try {
    const u = new URL(location.href)
    const t = u.searchParams.get('t')
    if (t !== null) {
      u.searchParams.delete('t')
      history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
      const key = t.trim()
      if (key.length >= 20) { if (ls.get(K_KEY) !== key) ls.del(K_ME); ls.set(K_KEY, key); return key }
      /* Too short to be a key: treat it as a bad link rather than opening someone's older trip. */
      return key ? key : ls.get(K_KEY)
    }
  } catch { /* odd URL: fall back to what we have */ }
  return ls.get(K_KEY)
}
let firstKey: string | null | undefined

export function inviteLink(key: string): string {
  const here = typeof location !== 'undefined' && /^https?:/.test(location.origin) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname : SITE_URL
  return here + '?t=' + encodeURIComponent(key)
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

  const chooseMe = useCallback((id: string) => { ls.set(K_ME, id); setUid(id) }, [])
  const leave = useCallback(() => { backend?.forget(); ls.del(K_KEY); ls.del(K_ME); firstKey = null; setUid(null); setKey(null); try { history.replaceState(null, '', location.pathname) } catch { /* fine */ } }, [backend])

  const state: CloudState = !key ? 'nokey' : badKey || status === 'denied' ? 'denied' : hasData ? 'ready' : status === 'offline' ? 'unreachable' : 'loading'
  return { db: backend?.db || null, backend, key: badKey ? null : key, uid, state, offline: status === 'offline', chooseMe, leave }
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
