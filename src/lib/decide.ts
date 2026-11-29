/* v6: every big call is a proposal. People tap "I'm in"; when everyone is in on one card it locks and is written
   into the plan. Pure functions only (no React), so the rules and the migration can be unit tested on their own.
   Kept free of other app imports on purpose: the unit tests load this file directly. */

export type DecKind = 'when' | 'dates' | 'route' | 'airports' | 'area' | 'stay'
export const CORE = ['when', 'route'] as const
export type Leg6 = { cityKey: string; name: string; placeId?: string; lat?: number; lng?: number; nights: number; country?: string }
export type WhenPay = { month?: number | null; year?: number | null; nights: number; part?: 'early' | 'mid' | 'late' | null; season?: string | null; why?: string }
export type DatesPay = { start: string; end: string }
export type RoutePay = { legs: Leg6[] }
export type AirPay = { in: string; out: string }
export type AreaPay = { name: string; lat?: number; lng?: number; radius?: number; why?: string; est?: number }
export type StayPay = { placeId?: string; name: string; lat?: number; lng?: number; rating?: number; url?: string; price?: number | null }
export type Payload = WhenPay | DatesPay | RoutePay | AirPay | AreaPay | StayPay | Record<string, any>
export type Prop = {
  id: string; dec: string; by: string; at: number; parent?: string | null; payload: any; note?: string | null; label?: string | null
  in?: Record<string, number | null>; retired?: boolean | null; basis?: string | null; liked?: string[] | null
}
export type Lock = { prop: string; at: number; by: string; method: 'all' | 'solo' | 'called' | 'migrated'; completedBy?: string; snap?: any[] | null; prev?: { prop: string; at?: number | null; by?: string | null; method?: string | null } | null }
export type Decision = { id: string; q?: string; a?: string | null; order?: number; by?: string; at?: number; lock?: Lock | null }
export type Pick = { name: string; placeId?: string; lat?: number; lng?: number; nights: number; at?: number; vibe?: string; country?: string; mig?: number }
export type Picks = { id: string; cities?: Record<string, Pick | null> }

export const PLANNER = 'planner'
export const kindOf = (dec: string): DecKind => (dec.startsWith('area:') ? 'area' : dec.startsWith('stay:') ? 'stay' : dec as DecKind)
export const stopOfDec = (dec: string) => (dec.includes(':') ? dec.slice(dec.indexOf(':') + 1) : '')
export const isV6Decision = (d: { id: string; lock?: unknown }) => 'lock' in (d as object) || /^(when|dates|route|airports|area:.+|stay:.+)$/.test(d.id)

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = (m: number) => MON[(m - 1 + 120) % 12]
export const monthShort = (m: number) => monthName(m).slice(0, 3)
const PART: Record<string, string> = { early: 'Early', mid: 'Mid', late: 'Late' }
const SEASON_WORD: Record<string, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' }
export const nightsWord = (n: number) => n + (n === 1 ? ' night' : ' nights')
export const cityKeyOf = (name: string) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  || 'c' + [...name].reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261).toString(36)

/* ---------- who is in ---------- */
export const inOf = (p: Prop) => Object.entries(p.in || {}).filter(([, v]) => !!v).map(([k]) => k)
export const isIn = (p: Prop, id?: string | null) => !!id && !!p.in?.[id]
export const inCount = (p: Prop, people: string[]) => inOf(p).filter(x => people.includes(x)).length
/* The whole rulebook. Everyone in on one card locks it. Alone, suggesting is deciding. */
export const everyoneIn = (p: Prop, people: string[]) => people.length > 0 && people.every(id => isIn(p, id))
export const DAY_MS = 864e5
/* The lock record for a card everyone is in on. Built only from the card, so every client that sees it all-in writes
   exactly the same row: the time and the person of the last "I'm in". */
export function lockFor(p: Prop, people: string[], method: Lock['method']): Lock {
  const marks = people.map(id => [id, Number(p.in?.[id]) || 0] as [string, number]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return { prop: p.id, at: marks[0]?.[1] || p.at || 0, by: marks[0]?.[0] || p.by, method }
}
/* Open cards everyone is in on: what every client should lock. Either the decision has no lock, or this is a change
   to a locked answer that everyone got in on after that lock was made (two taps at the same moment, where neither
   client saw the other's in time to lock it itself). The locked card itself, and cards whose marks are all older than
   the lock, are left alone. */
export function readyToLock(props: Prop[], decisions: Decision[], people: string[]): Prop[] {
  if (people.length < 2) return []
  const out: Prop[] = []
  for (const p of props) {
    if (!p || p.retired || !p.payload) continue
    if (!everyoneIn(p, people)) continue
    /* Marks a migration carried over from old votes (all stamped with the card's own time) are not taps. */
    if (p.id.startsWith('m-') && people.every(id => Number(p.in?.[id]) === Number(p.at))) continue
    const lk = decisions.find(x => x.id === p.dec)?.lock
    if (lk?.prop) {
      if (lk.prop === p.id) continue
      const last = Math.max(...people.map(id => Number(p.in?.[id]) || 0))
      if (!(last > (Number(lk.at) || 0))) continue
    }
    if (!out.some(o => o.dec === p.dec)) out.push(p)
  }
  return out
}
/* Stops a route card would take off the plan, said on the card before anyone taps. */
export function routeRemoves(legs: Leg6[], stops: { id: string; city: string }[]) {
  return stops.filter(st => !legs.some(l => l.cityKey === st.id || l.name.toLowerCase() === st.city.toLowerCase()))
}
export const canCall = (p: Prop, people: string[], now: number) => people.length >= 3 && inCount(p, people) * 2 > people.length && now - (p.at || 0) >= DAY_MS

/* The cards for one decision, best first: most people in, then newest. Retired cards drop out. */
export function openProps(props: Prop[], dec: string): Prop[] {
  return props.filter(p => p && p.dec === dec && !p.retired && p.payload).sort((a, b) => inOf(b).length - inOf(a).length || (b.at || 0) - (a.at || 0) || a.id.localeCompare(b.id))
}
export type DecState = { dec: string; locked: Prop | null; lock: Lock | null; open: Prop[]; changes: Prop[]; mine: Prop | null; waiting: boolean; dot: boolean; latestBy: string | null }
/* Where one decision stands for one person. `dot`: someone else put a card forward that you haven't answered. */
export function decState(dec: string, props: Prop[], decisions: Decision[], me: string | null): DecState {
  const d = decisions.find(x => x.id === dec)
  const lock = d?.lock && d.lock.prop ? d.lock : null
  const all = openProps(props, dec)
  const locked = lock ? props.find(p => p.id === lock.prop) || null : null
  const open = all.filter(p => p.id !== locked?.id)
  const changes = locked ? open.filter(p => (p.at || 0) > (lock!.at || 0) && p.by !== PLANNER) : []
  const mine = me ? all.find(p => p.by === me) || null : null
  /* Answered: you're in on it, it's yours, or you put a newer card of your own forward since. */
  const answered = (p: Prop) => isIn(p, me) || p.by === me || all.some(q => q.by === me && (q.at || 0) > (p.at || 0))
  const live = locked ? changes : open
  const dot = !!me && live.some(p => p.by !== PLANNER && p.by !== me && !answered(p))
  const latest = live.filter(p => p.by !== PLANNER).sort((a, b) => (b.at || 0) - (a.at || 0))[0]
  return { dec, locked, lock, open, changes, mine, waiting: !locked && open.length > 0, dot, latestBy: latest ? latest.by : null }
}

/* ---------- route helpers ---------- */
export const legsOf = (p?: Prop | null): Leg6[] => (Array.isArray(p?.payload?.legs) ? p!.payload.legs.filter((l: any) => l && typeof l.name === 'string') : [])
export const routeNights = (legs: Leg6[]) => legs.reduce((a, l) => a + (Number(l.nights) || 0), 0)
export const sameRoute = (a: Leg6[], b: Leg6[]) => a.length === b.length && a.every((l, i) => l.cityKey === b[i].cityKey && Number(l.nights) === Number(b[i].nights))
export const routeText = (legs: Leg6[]) => legs.map(l => l.name + ' ' + l.nights).join(' → ')
/* "+1 Kyoto, −1 Osaka": what one route changes compared with another. */
export function routeDiff(from: Leg6[], to: Leg6[]): string {
  const out: string[] = []
  const a = new Map(from.map(l => [l.cityKey, l])), b = new Map(to.map(l => [l.cityKey, l]))
  for (const l of to) {
    const o = a.get(l.cityKey)
    if (!o) out.push('+' + l.name + ' ' + l.nights)
    else if (Number(o.nights) !== Number(l.nights)) out.push((l.nights > o.nights ? '+' : '−') + Math.abs(l.nights - o.nights) + ' ' + l.name)
  }
  for (const l of from) if (!b.has(l.cityKey)) out.push('−' + l.name)
  if (!out.length && !sameRoute(from, to)) out.push('new order')
  return out.join(', ')
}

/* ---------- what an answer reads as ---------- */
const ymdParts = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null }
export function datesText(p: DatesPay): string {
  const a = ymdParts(p.start), b = ymdParts(p.end)
  if (!a) return ''
  if (!b) return monthShort(a.m) + ' ' + a.d
  return monthShort(a.m) + ' ' + a.d + '–' + (b.m === a.m ? '' : monthShort(b.m) + ' ') + b.d
}
export const nightsBetween = (p: DatesPay) => { const a = Date.parse(p.start + 'T12:00:00Z'), b = Date.parse(p.end + 'T12:00:00Z'); return a && b && b > a ? Math.round((b - a) / DAY_MS) : 0 }
export function whenTitle(p: WhenPay): string {
  if (p.month) return (p.part ? PART[p.part] + ' ' + monthName(p.month) : monthName(p.month)) + ' · ' + nightsWord(p.nights)
  return (SEASON_WORD[p.season || ''] || 'Some time') + ' · ' + nightsWord(p.nights)
}
export const whenShort = (p: WhenPay) => (p.month ? monthShort(p.month) : SEASON_WORD[p.season || ''] || 'Soon') + ' · ~' + p.nights + 'n'
/* The answer as people read it, for the rail and for decisions/{dec}.a. */
export function answerOf(dec: string, payload: any): string {
  if (!payload) return ''
  switch (kindOf(dec)) {
    case 'when': return payload.month ? whenTitle(payload) : (SEASON_WORD[payload.season] || 'Some time') + ' · ~' + payload.nights + ' nights'
    case 'dates': return datesText(payload)
    case 'route': return routeText(payload.legs || [])
    case 'airports': return payload.in + ' / ' + payload.out
    default: return String(payload.name || '')
  }
}
export const QUESTION: Record<DecKind, string> = { when: 'When are we going?', dates: 'Which dates exactly?', route: 'Which route?', airports: 'Which airports?', area: 'Where do we stay?', stay: 'Which place do we book?' }
export const ORDER: Record<DecKind, number> = { when: 1, dates: 2, route: 3, airports: 4, area: 5, stay: 6 }

/* ---------- seasons, for the When cards ---------- */
type SeasonCard = { month: number; part: 'early' | 'mid' | 'late'; nights: number; why: string }
export const SEASON_CARDS: Record<string, SeasonCard[]> = {
  JP: [
    { month: 4, part: 'early', nights: 10, why: 'Cherry blossom. Beautiful, and the busiest weeks.' },
    { month: 10, part: 'mid', nights: 12, why: 'Clear, cool days. Leaves turn up north.' },
    { month: 12, part: 'late', nights: 10, why: 'Quiet and cheaper. Snow at the onsen.' },
  ],
  IT: [{ month: 5, part: 'mid', nights: 10, why: 'Warm, green, and before the summer crowds.' }, { month: 9, part: 'mid', nights: 10, why: 'The sea is still warm and prices drop.' }, { month: 10, part: 'late', nights: 7, why: 'Harvest season. Cool and quiet.' }],
  PT: [{ month: 5, part: 'early', nights: 7, why: 'Long sunny days, before the beaches fill.' }, { month: 9, part: 'mid', nights: 10, why: 'Warm sea, softer prices.' }, { month: 3, part: 'late', nights: 7, why: 'Almond blossom and empty streets.' }],
  ES: [{ month: 5, part: 'mid', nights: 10, why: 'Warm, not yet scorching.' }, { month: 10, part: 'early', nights: 10, why: 'Still beach weather in the south.' }, { month: 4, part: 'mid', nights: 7, why: 'Spring fairs and mild days.' }],
  GR: [{ month: 6, part: 'early', nights: 10, why: 'Ferries are running, the islands are calm.' }, { month: 9, part: 'mid', nights: 10, why: 'Warmest sea of the year.' }, { month: 5, part: 'mid', nights: 7, why: 'Wildflowers and quiet ruins.' }],
  MX: [{ month: 11, part: 'mid', nights: 10, why: 'Dry season starts. Green after the rains.' }, { month: 2, part: 'mid', nights: 10, why: 'Dry, warm and sunny.' }, { month: 3, part: 'late', nights: 7, why: 'Warm days before the heat.' }],
  IS: [{ month: 6, part: 'late', nights: 10, why: 'Midnight sun. Every road is open.' }, { month: 9, part: 'mid', nights: 7, why: 'Northern lights return, fewer people.' }, { month: 2, part: 'mid', nights: 7, why: 'Ice caves and the best aurora odds.' }],
}
export const GENERIC_SEASONS: SeasonCard[] = [
  { month: 5, part: 'mid', nights: 7, why: 'Spring. Mild days before the summer crowds.' },
  { month: 9, part: 'mid', nights: 10, why: 'Early autumn. Warm, and quieter.' },
  { month: 1, part: 'mid', nights: 14, why: 'Winter. The cheapest weeks of the year.' },
]
/* The next time this month comes round that is at least two months away. */
export function yearFor(month: number, today: Date): number {
  const y = today.getUTCFullYear()
  const at = Date.UTC(y, month - 1, 1)
  return at - today.getTime() >= 60 * DAY_MS ? y : y + 1
}
export const seasonOf = (m: number) => (m >= 3 && m <= 4 ? 'spring' : m >= 5 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter')
export const lengthOf = (n: number) => (n <= 6 ? 'short' : n <= 11 ? 'long' : '2w')
export const BUCKET: Record<string, number> = { short: 5, long: 9, '2w': 13 }
/* The day a "when" card would start, for opening the calendar at the right place. */
export const whenStart = (p: WhenPay) => (p.month && p.year ? p.year + '-' + String(p.month).padStart(2, '0') + '-' + (p.part === 'late' ? '20' : p.part === 'mid' ? '10' : '01') : '')

/* ---------- planner cards ---------- */
export type NewProp = Omit<Prop, 'at'> & { at?: number }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return (h >>> 0).toString(36) }
export function plannerWhen(country: string | null, today: Date): NewProp[] {
  const cards = (country && SEASON_CARDS[country]) || GENERIC_SEASONS
  const basis = 'when:' + (country && SEASON_CARDS[country] ? country : 'any')
  return cards.map((c, i) => ({ id: 'pl-when-' + (i + 1), dec: 'when', by: PLANNER, basis, note: c.why, payload: { month: c.month, year: yearFor(c.month, today), nights: c.nights, part: c.part } }))
}
/* "Just what you both picked" and "Everything you both picked", for two or more people. Skipped when a person's card already says it. */
export function plannerRoutes(picks: Picks[], people: string[], order: (legs: Leg6[]) => Leg6[], fit: (legs: Leg6[]) => number[], personal: Leg6[][]): NewProp[] {
  if (people.length < 2) return []
  const by = new Map<string, Map<string, Pick>>()
  for (const pid of people) {
    const doc = picks.find(p => p.id === pid)
    const m = new Map<string, Pick>()
    for (const [k, v] of Object.entries(doc?.cities || {})) if (v && typeof v.name === 'string') m.set(k, v)
    by.set(pid, m)
  }
  const keys = [...new Set([...by.values()].flatMap(m => [...m.keys()]))]
  const avgNights = (k: string) => { const ns = [...by.values()].map(m => m.get(k)?.nights).filter((n): n is number => typeof n === 'number' && n > 0); return ns.length ? Math.max(1, Math.round(ns.reduce((a, b) => a + b, 0) / ns.length)) : 2 }
  const legOf = (k: string): Leg6 => { const p = [...by.values()].map(m => m.get(k)).find(Boolean)!; return { cityKey: k, name: p.name, ...(p.placeId ? { placeId: p.placeId } : {}), ...(typeof p.lat === 'number' ? { lat: p.lat, lng: p.lng } : {}), ...(p.country ? { country: p.country } : {}), nights: avgNights(k) } }
  const everyone = keys.filter(k => people.every(pid => by.get(pid)!.has(k)))
  const out: NewProp[] = []
  const add = (id: string, label: string, note: string, ks: string[], fitted: boolean) => {
    if (!ks.length) return
    let legs = order(ks.map(legOf))
    if (fitted) { const n = fit(legs); legs = legs.map((l, i) => ({ ...l, nights: n[i] ?? l.nights })) }
    if (personal.some(p => sameRoute(p, legs)) || out.some(o => sameRoute(o.payload.legs, legs))) return
    out.push({ id, dec: 'route', by: PLANNER, label, note, basis: hash(JSON.stringify(legs)), payload: { legs } })
  }
  add('pl-route-overlap', people.length === 2 ? 'Just what you both picked' : 'Just what you all picked', 'Only the places on every list.', everyone, false)
  add('pl-route-union', people.length === 2 ? 'Everything you both picked' : 'Everything you all picked', 'Every place anyone picked, nights fitted to the trip.', keys, true)
  return out
}
export type Port = { code: string; city: string; lat: number; lng: number; large?: boolean }
/* The airport to use for a city: a big hub within easy reach, else the nearest large airport. */
export function airportNear(pt: { lat: number; lng: number }, ports: Port[], hubs: string[], km: (a: any, b: any) => number): Port | null {
  if (!ports.length) return null
  const near = ports.map(a => ({ a, d: km(pt, a) }))
  const hub = near.filter(x => x.d < 150 && hubs.includes(x.a.code)).sort((x, y) => hubs.indexOf(x.a.code) - hubs.indexOf(y.a.code))[0]
  if (hub) return hub.a
  const big = near.filter(x => x.a.large && x.d < 300).sort((x, y) => x.d - y.d)[0]
  return (big || near.sort((x, y) => x.d - y.d)[0])?.a || null
}
export function plannerAirports(first: Port | null, last: Port | null, back: string, routeKey: string): NewProp[] {
  if (!first) return []
  const out: NewProp[] = []
  const basis = 'air:' + routeKey + ':' + first.code + ':' + (last?.code || '')
  if (last && last.code !== first.code) out.push({ id: 'pl-air-jaw', dec: 'airports', by: PLANNER, basis, label: 'Into ' + first.city + ', home from ' + last.city, note: 'Into ' + first.city + ' (' + first.code + '), home from ' + last.city + ' (' + last.code + '). Matches your route.', payload: { in: first.code, out: last.code } })
  out.push({ id: 'pl-air-rt', dec: 'airports', by: PLANNER, basis, label: 'Round trip ' + first.city + ' (' + first.code + ')', note: last && last.code !== first.code ? 'Often cheaper. Adds ' + (back || 'a ride') + ' back from ' + last.city + '.' : 'In and out of the same airport.', payload: { in: first.code, out: first.code } })
  return out
}
export function plannerAreas(stopId: string, city: string, areas: { name: string; why: string; lat?: number; lng?: number }[], est: number): NewProp[] {
  return areas.slice(0, 3).map((a, i) => ({ id: 'pl-area-' + stopId + '-' + (i + 1), dec: 'area:' + stopId, by: PLANNER, basis: 'area:' + city + ':' + a.name, label: a.name, note: a.why,
    payload: { name: a.name, ...(typeof a.lat === 'number' ? { lat: a.lat, lng: a.lng, radius: 1200 } : {}), why: a.why, est } }))
}
/* Should this planner card be (re)written? Only when it is missing, or its inputs changed and nobody is in on it. */
export function plannerNeedsWrite(cur: Prop | undefined, next: NewProp): boolean {
  if (!cur) return true
  if (cur.basis === next.basis) return false
  return inOf(cur).length === 0 && !cur.retired
}

/* ---------- is the plan what the lock says? ---------- */
export type Canon = {
  stops: { id: string; city: string; order?: number; nights?: number; area?: string | null; stayName?: string }[]
  trip: Record<string, any>
}
/* For each locked decision, does the plan the older screens read still match it? Returns the ones that drifted. */
export function drifted(decisions: Decision[], props: Prop[], c: Canon): string[] {
  const out: string[] = []
  const byId = new Map(props.map(p => [p.id, p]))
  const datesLocked = decisions.some(d => d.id === 'dates' && d.lock?.prop)
  for (const d of decisions) {
    const p = d.lock?.prop ? byId.get(d.lock.prop) : undefined
    if (!p || !p.payload) continue
    const k = kindOf(d.id), pay = p.payload
    const migrated = d.lock?.method === 'migrated'
    if (k === 'route') {
      const legs = legsOf(p)
      const stops = c.stops.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      /* Extra stops someone added on an old screen are left alone; the ones the lock names must be there, in order, with its nights. */
      const named = stops.filter(s => legs.some(l => l.cityKey === s.id || l.name.toLowerCase() === s.city.toLowerCase()))
      const ok = named.length === legs.length && legs.every((l, i) => (named[i].id === l.cityKey || named[i].city.toLowerCase() === l.name.toLowerCase()) && (Number(named[i].nights) || 0) === (Number(l.nights) || 0))
      if (!ok) out.push(d.id)
    } else if (k === 'when') {
      /* A carried-over "when" was read off the plan's own length; it says nothing new to check. */
      if (datesLocked || migrated) continue
      if (Number(c.trip.nights) !== Number(pay.nights) || (pay.month && Number(c.trip.month) !== Number(pay.month))) out.push(d.id)
    } else if (k === 'dates') {
      if (c.trip.start !== pay.start || c.trip.end !== pay.end) out.push(d.id)
    } else if (k === 'airports') {
      if (migrated) continue
      const fp = Array.isArray(c.trip.flightPlan) ? c.trip.flightPlan : []
      if (!fp.length || String(fp[0]?.to || '').toUpperCase() !== pay.in || String(fp[fp.length - 1]?.from || '').toUpperCase() !== pay.out) out.push(d.id)
    } else if (k === 'area') {
      const st = c.stops.find(s => s.id === stopOfDec(d.id))
      if (st && st.area !== pay.name) out.push(d.id)
    } else if (k === 'stay') {
      const st = c.stops.find(s => s.id === stopOfDec(d.id))
      if (st && (st.stayName || '') !== pay.name) out.push(d.id)
    }
  }
  return out
}

/* ---------- moving a v5 trip over ----------
   Deterministic ids and payloads, so two clients doing it at once write the same docs. Nothing canonical changes
   except trip/main.nights (set from the old length bucket), wizard.done and the v6 flag, which goes last. */
export type Write = { path: string; mode: 'set' | 'merge'; data: Record<string, any> }
export type MigrateCtx = { suggestNights: (city: string) => number; pt: (city: string) => { lat: number; lng: number } | null; when?: number }
export function migratePlan(docs: Record<string, Record<string, any>>, ctx: MigrateCtx): Write[] {
  const trip = docs['trip/main'] || {}
  if (trip.v6) return []
  const out: Write[] = []
  /* Real times: when the thing being carried over was last changed, so a lock reads "locked Apr 2" and not 1970. */
  const stampOf = (d: any) => { const n = Number(d?.updatedAt) || Number(d?.at) || Number(d?.createdAt) || 0; return n > 1e11 ? n : 0 }
  const at = stampOf(trip) || ctx.when || Date.now()
  const atOf = (...ds: any[]) => Math.max(0, ...ds.map(stampOf)) || at
  const people = Object.keys(docs).filter(k => k.startsWith('people/') && typeof docs[k]?.name === 'string').map(k => k.slice(7)).sort()
  const owner = (typeof trip.createdBy === 'string' && trip.createdBy) || people[0] || PLANNER
  const stops = Object.entries(docs).filter(([k, v]) => k.startsWith('stops/') && v && typeof v.city === 'string' && v.city)
    .map(([k, v]) => ({ id: k.slice(6), ...v } as any)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
  const lock = (dec: string, prop: string, a: string, t = at) => out.push({ path: 'decisions/' + dec, mode: 'merge', data: { q: QUESTION[kindOf(dec)], a, order: 900 + ORDER[kindOf(dec)], by: owner, at: t, lock: { prop, at: t, by: owner, completedBy: owner, method: 'migrated' } } })
  const prop = (id: string, dec: string, payload: any, extra: Record<string, any> = {}, t = at) => out.push({ path: 'props/' + id, mode: 'set', data: { dec, by: owner, at: t, payload, in: {}, ...extra } })
  const answers: Record<string, string> = {}

  /* 1. City picks become one picks doc per person. */
  const cp = trip.cityPicks && typeof trip.cityPicks === 'object' ? trip.cityPicks : {}
  const per = new Map<string, Record<string, any>>()
  for (const [city, who] of Object.entries(cp as Record<string, Record<string, boolean | null>>)) {
    if (!who || typeof who !== 'object') continue
    const st = stops.find(s => s.city.toLowerCase() === city.toLowerCase())
    const pt = typeof st?.lat === 'number' ? { lat: st.lat, lng: st.lng } : ctx.pt(city)
    for (const [pid, on] of Object.entries(who)) {
      if (!on) continue
      if (!per.has(pid)) per.set(pid, {})
      per.get(pid)![cityKeyOf(city)] = { name: city, ...(st?.placeId ? { placeId: st.placeId } : {}), ...(pt ? { lat: pt.lat, lng: pt.lng } : {}), nights: Math.max(1, Number(st?.nights) || ctx.suggestNights(city)), at, mig: 1 }
    }
  }
  for (const [pid, cities] of per) out.push({ path: 'picks/' + pid, mode: 'merge', data: { cities } })

  /* 2. The route as it stands. */
  if (stops.length) {
    const legs: Leg6[] = stops.map(s => { const pt = typeof s.lat === 'number' ? { lat: s.lat, lng: s.lng } : ctx.pt(s.city); return { cityKey: s.id, name: s.city, ...(s.placeId ? { placeId: s.placeId } : {}), ...(pt ? { lat: pt.lat, lng: pt.lng } : {}), ...(s.country ? { country: s.country } : {}), nights: Number.isFinite(Number(s.nights)) ? Number(s.nights) : 0 } })
    const rt = atOf(...stops)
    prop('m-route', 'route', { legs }, { label: 'Carried over from your plan' }, rt)
    answers.route = routeText(legs)
    lock('route', 'm-route', answers.route, rt)
  }
  /* 3. Dates, or a rough when. */
  const start = typeof trip.start === 'string' ? trip.start : '', end = typeof trip.end === 'string' ? trip.end : ''
  if (ymdParts(start) && ymdParts(end) && end > start) {
    const dp = { start, end }
    prop('m-dates', 'dates', dp, { label: 'Carried over from your plan' })
    answers.dates = datesText(dp); lock('dates', 'm-dates', answers.dates)
    const s0 = ymdParts(start)!
    const wp = { month: s0.m, year: s0.y, nights: nightsBetween(dp), part: s0.d <= 10 ? 'early' : s0.d <= 20 ? 'mid' : 'late' }
    prop('m-when', 'when', wp, { label: 'Carried over from your plan' })
    answers.when = answerOf('when', wp); lock('when', 'm-when', answers.when)
  } else if (trip.length && BUCKET[trip.length] && trip.season) {
    const nights = Number(trip.nights) > 0 ? Number(trip.nights) : BUCKET[trip.length]
    const wp = { season: trip.season, nights, month: typeof trip.month === 'number' ? trip.month : null }
    prop('m-when', 'when', wp, { label: 'Carried over from your plan' })
    answers.when = answerOf('when', wp); lock('when', 'm-when', answers.when)
    if (trip.nights == null) out.push({ path: 'trip/main', mode: 'merge', data: { nights } })
  }
  /* 4. Airports, if the flight plan names them. */
  const fp = Array.isArray(trip.flightPlan) ? trip.flightPlan.filter((l: any) => l && l.to) : []
  if (fp.length && fp[0].to && (fp[fp.length - 1].from || fp[0].to)) {
    const ap = { in: String(fp[0].to).toUpperCase(), out: String(fp.length > 1 ? fp[fp.length - 1].from : fp[0].to).toUpperCase(), legs: JSON.parse(JSON.stringify(trip.flightPlan)) }
    prop('m-air', 'airports', ap, { label: 'Carried over from your plan' })
    answers.airports = answerOf('airports', ap); lock('airports', 'm-air', answers.airports)
  }
  /* 5. Per stop: the area, the stay, and the hotel shortlist as cards. */
  for (const s of stops) {
    const st = atOf(s)
    if (typeof s.area === 'string' && s.area) { prop('m-area-' + s.id, 'area:' + s.id, { name: s.area }, { label: 'Carried over from your plan' }, st); lock('area:' + s.id, 'm-area-' + s.id, s.area, st) }
    const stay = typeof s.stay === 'string' ? (s.stay.trim() ? { name: s.stay.trim(), ...(s.stayUrl ? { url: s.stayUrl } : {}) } : null) : s.stay && typeof s.stay.name === 'string' && s.stay.name ? s.stay : null
    if (stay) {
      const pay: Record<string, any> = { name: stay.name }
      for (const f of ['placeId', 'lat', 'lng', 'rating', 'url', 'price']) if (stay[f] != null && stay[f] !== '') pay[f] = stay[f]
      prop('m-stay-' + s.id, 'stay:' + s.id, pay, { label: 'Carried over from your plan' }, st); lock('stay:' + s.id, 'm-stay-' + s.id, stay.name, st)
    }
    for (const [key, it] of Object.entries((s.shortlist || {}) as Record<string, any>)) {
      if (!it || typeof it.name !== 'string') continue
      const pay: Record<string, any> = { name: it.name, ...(/^[A-Za-z0-9_-]+$/.test(key) ? { placeId: key } : {}) }
      for (const f of ['lat', 'lng', 'rating', 'url', 'price']) if (it[f] != null && it[f] !== '') pay[f] = it[f]
      /* Old yes votes are kept as likes, not as "I'm in": a shortlist two people liked is still an open card, and
         nothing locks or writes the stay until someone taps. */
      const liked = Object.entries(it.votes || {}).filter(([, v]) => v === 'yes').map(([pid]) => pid).sort()
      const id = ('m-stay-' + s.id + '-' + key).replace(/[^A-Za-z0-9_.:-]+/g, '-').slice(0, 100)
      out.push({ path: 'props/' + id, mode: 'set', data: { dec: 'stay:' + s.id, by: typeof it.by === 'string' ? it.by : owner, at: Number(it.at) > 1e11 ? Number(it.at) : st, payload: pay, in: {}, ...(liked.length ? { liked } : {}), label: 'From your shortlist' } })
    }
  }
  /* 6. The two seed questions get their answers from the locks, if nobody wrote one. */
  const q01 = docs['decisions/q01'], q02 = docs['decisions/q02']
  if (q01 && !q01.a && /when/i.test(String(q01.q || '')) && (answers.dates || answers.when)) out.push({ path: 'decisions/q01', mode: 'merge', data: { a: answers.dates || answers.when } })
  if (q02 && !q02.a && /route/i.test(String(q02.q || '')) && answers.route) out.push({ path: 'decisions/q02', mode: 'merge', data: { a: answers.route } })
  /* 7. The wizard is over for good, then the flag that says this trip is on v6. */
  out.push({ path: 'trip/main', mode: 'merge', data: { wizard: { done: true } } })
  out.push({ path: 'trip/main', mode: 'merge', data: { v6: 1 } })
  return out
}

/* ---------- the rail ---------- */
export type StepId = 'today' | 'when' | 'where' | 'route' | 'flights' | 'stays' | 'spots' | 'days' | 'book'
export const STEPS: StepId[] = ['when', 'where', 'route', 'flights', 'stays', 'spots', 'days', 'book']
export const STEP_LABEL: Record<StepId, string> = { today: 'Today', when: 'When', where: 'Where', route: 'Route', flights: 'Flights', stays: 'Stays', spots: 'Spots', days: 'Days', book: 'Book' }
export const TALL: StepId[] = ['where', 'route']
export const parseStepHash = (h: string): StepId | null => { const m = /^d\/([a-z]+)/.exec(h); return m && (STEPS as string[]).concat('today').includes(m[1]) ? m[1] as StepId : null }
