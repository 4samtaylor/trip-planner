/* My trips: the list this device keeps of the trips it has opened. No accounts, so this is the only "account". */
export type MiniStop = { city: string; lat?: number; lng?: number }
export type TripEntry = {
  key: string; name: string; lastOpened: number; role: 'owner' | 'guest'
  me?: string | null                 // who you are on that trip
  chan?: string                      // the trip's public channel name, safe to show in a URL
  welcome?: 'pending' | 'done'       // the first-open walkthrough for an invited friend
  start?: string | null; end?: string | null; stops?: MiniStop[]
  lastChange?: string | null         // from trip_info, to show "updated 2h ago"
  push?: boolean                     // notifications are on for this trip on this device
}
const K_TRIPS = 'tp:trips'
const ls = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* private mode */ } },
}
export const KEY_OK = /^[A-Za-z0-9_-]{20,128}$/

export function loadTrips(): TripEntry[] {
  try {
    const raw = JSON.parse(ls.get(K_TRIPS) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter(t => t && typeof t.key === 'string' && t.key.length >= 20).map(t => ({ ...t, name: typeof t.name === 'string' ? t.name : '', lastOpened: Number(t.lastOpened) || 0, role: t.role === 'owner' ? 'owner' : 'guest' }))
      .sort((a, b) => b.lastOpened - a.lastOpened)
  } catch { return [] }
}
export function saveTrips(list: TripEntry[]) { ls.set(K_TRIPS, JSON.stringify(list.slice(0, 40))) }
export function upsertTrip(key: string, patch: Partial<TripEntry>): TripEntry[] {
  const list = loadTrips()
  const cur = list.find(t => t.key === key)
  const next: TripEntry = { key, name: '', lastOpened: Date.now(), role: 'guest', ...(cur || {}), ...patch }
  const out = [next, ...list.filter(t => t.key !== key)].sort((a, b) => b.lastOpened - a.lastOpened)
  saveTrips(out)
  return out
}
export function forgetTrip(key: string): TripEntry[] { const out = loadTrips().filter(t => t.key !== key); saveTrips(out); return out }
export const tripEntry = (key: string | null) => (key ? loadTrips().find(t => t.key === key) || null : null)

/* 32 URL-safe characters, about 190 bits. Whoever holds it can open the trip, so it has to be unguessable. */
export function newKey(): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  let s = ''
  for (const x of b) s += abc[x & 63]
  return s
}
/* Accepts a whole invite link or a bare key. */
export function keyFromInvite(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  let key = t
  try { const u = new URL(t); key = u.searchParams.get('t') || '' } catch { const m = t.match(/[?&]t=([^&#\s]+)/); if (m) key = decodeURIComponent(m[1]) }
  return key.length >= 20 ? key : null
}

/* Duplicate a trip. By default the copy is a clean template: the route, stays you were looking at, spots and day
   plans come along; votes, bookings, money and conversation stay behind. */
export function copyDocs(docs: Record<string, any>, o: { keep: boolean; me: string; name: string }): Record<string, any> {
  const out: Record<string, any> = {}
  const clone = (v: any) => JSON.parse(JSON.stringify(v))
  for (const [path, raw] of Object.entries(docs)) {
    if (!raw || typeof raw !== 'object') continue
    const [col, id] = path.split('/')
    const d = clone(raw)
    delete d.updatedBy; delete d.updatedAt; delete d.updatedKind
    if (col === 'seen' || col === 'reactions' && !o.keep) continue
    if (col === 'people') { if (id === o.me) out[path] = { ...d, onboarded: true }; else if (o.keep) out[path] = d; continue }
    if (col === 'trip') { out[path] = { ...d, name: o.name, nameAuto: null, createdBy: o.me, wizard: { step: 8, done: true }, ...(o.keep ? {} : { guide: {} }) }; if (!o.keep) delete out[path].guide; continue }
    if (o.keep) { out[path] = d; continue }
    if (['bookings', 'flights', 'expenses', 'comments', 'decisions'].includes(col)) continue
    if (col === 'places') { delete d.votes; delete d.must; delete d.booking; delete d.bookedBy; delete d.cost; if (d.status === 'Booked' || d.status === 'Done' || d.status === 'Must-do') d.status = 'Idea' }
    if (col === 'stops') {
      if (d.stay && typeof d.stay === 'object') { delete d.stay.confirmation; delete d.stay.bookedBy; delete d.stay.price; delete d.stay.checkin; delete d.stay.checkout }
      for (const k of Object.keys(d.shortlist || {})) if (d.shortlist[k]) delete d.shortlist[k].votes
    }
    if (col === 'days') for (const sl of Object.values<any>(d.slots || {})) for (const c of Object.values<any>(sl?.candidates || {})) if (c) delete c.votes
    if (col === 'checklist') d.done = false
    out[path] = d
  }
  return out
}
