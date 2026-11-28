import type { Booking, Day, Flight, Leg, Place } from './types'
import { addDays, daysBetween, fmtDate, jstInstant, jstLabel, localOf, parseYmd, today } from './dates'

export const STATUSES = ['Idea', 'Must-do', 'Booked', 'Done', 'Skip']
export const TYPES = ['Historic', 'Sight', 'Food', 'Onsen', 'Nature', 'Nightlife', 'Shopping', 'Experience', 'Day trip', 'Hotel', 'Flight', 'Transit', 'Insurance', 'Phone / eSIM']
export const LINE = ['Tokyo', 'Kawaguchiko', 'Hakone', 'Kyoto', 'Nara', 'Osaka', 'Kobe', 'Kinosaki', 'Himeji', 'Hiroshima', 'Miyajima']
export const CATS = ['Flights', 'Lodging', 'Trains & transit', 'Food & drink', 'Activities & tickets', 'Shopping', 'Travel insurance', 'Phone / eSIM', 'Spending money']
export const CAT_OF: Record<string, string> = { Flight: 'Flights', Hotel: 'Lodging', Transit: 'Trains & transit', Food: 'Food & drink', Nightlife: 'Food & drink', Shopping: 'Shopping', Insurance: 'Travel insurance', 'Phone / eSIM': 'Phone / eSIM', Historic: 'Activities & tickets', Sight: 'Activities & tickets', Experience: 'Activities & tickets', Onsen: 'Activities & tickets', Nature: 'Activities & tickets', 'Day trip': 'Activities & tickets' }
/* Types that usually need a reservation, so their booking fields always show. */
export const BOOKABLE_TYPES = ['Hotel', 'Flight', 'Transit', 'Experience', 'Insurance', 'Phone / eSIM']
/* Stops that eat most of a day. Two of these in one day is a lot. */
export const BIG_TYPES = ['Experience', 'Day trip']

/* Day trips you can reach from a base, so their ideas show up under that base. */
export const NEARBY: Record<string, string[]> = {
  Tokyo: ['Kawaguchiko', 'Hakone'], Kyoto: ['Nara'], Osaka: ['Nara', 'Kobe', 'Himeji'], Hiroshima: ['Miyajima'], Kobe: ['Himeji'],
}

/* ---------- routes ---------- */
export type Route = { name: string; len: string; route: string; skips: string; fill: [string, number][] }
export const ROUTES: Route[] = [
  { name: 'Short: Tokyo + Kyoto', len: '5 to 6 days, 2 bases', route: 'Tokyo (3), Kyoto (2 to 3). Fly into Tokyo, home from Osaka.', skips: 'Hiroshima, Miyajima, okonomiyaki, Himeji, onsen', fill: [['Tokyo', 3], ['Kyoto', 3]] },
  { name: 'Short: Kyoto + Hiroshima', len: '5 to 6 days, 2 bases', route: 'Kyoto (3), Hiroshima (2 to 3). Round trip from Osaka.', skips: 'Tokyo, Akihabara and Cafe Mai:lish, Hakone', fill: [['Kyoto', 3], ['Hiroshima', 3]] },
  { name: 'Long: Tokyo, Kyoto, Hiroshima', len: '8 to 10 days, 3 bases', route: 'Tokyo (3 to 4), Kyoto (3), Hiroshima (2). Fly into Tokyo, home from Osaka.', skips: 'Kinosaki, and Hakone unless you trade a Tokyo night', fill: [['Tokyo', 4], ['Kyoto', 3], ['Hiroshima', 2], ['Osaka', 1]] },
  { name: 'Long+: add an onsen night', len: '10 days, 4 bases', route: 'Tokyo (3), Hakone (1), Kyoto (3), Hiroshima (2). Fly into Tokyo, home from Osaka.', skips: 'Kinosaki. More moving, a new hotel every 2 to 3 nights.', fill: [['Tokyo', 3], ['Hakone', 1], ['Kyoto', 3], ['Hiroshima', 2], ['Osaka', 1]] },
]
export function routeCities(name: string | undefined, n: number): string[] {
  const r = ROUTES.find(x => x.name === name)
  if (!r) return []
  const out: string[] = []
  r.fill.forEach(([c, k]) => { for (let i = 0; i < k; i++) out.push(c) })
  return out.slice(0, n)
}

/* ---------- transit ---------- */
const LEGS: [string, string, string][] = [
  ['Tokyo', 'Hakone', 'Romancecar 75 to 90 min'],
  ['Tokyo', 'Kyoto', 'Nozomi ~2h15'],
  ['Hakone', 'Kyoto', 'via Odawara ~2h30'],
  ['Kyoto', 'Nara', 'train ~45 min'],
  ['Kyoto', 'Osaka', 'train ~30 min'],
  ['Kyoto', 'Hiroshima', 'Nozomi ~1h40'],
  ['Hiroshima', 'Miyajima', 'train + ferry ~30 min'],
  ['Hiroshima', 'Himeji', 'Shinkansen ~1h'],
  ['Himeji', 'Osaka', 'Shinkansen ~30 min'],
  ['Hiroshima', 'Osaka', 'Nozomi ~1h25'],
  ['Tokyo', 'Kawaguchiko', 'bus ~2h'],
  ['Osaka', 'Kobe', 'train ~25 min'],
  ['Kobe', 'Arima', 'train ~30 min'],
  ['Kyoto', 'Kinosaki', 'limited express ~2h30'],
  ['Tokyo', 'Osaka', 'Nozomi ~2h30'],
  ['Hakone', 'Osaka', 'via Odawara ~2h45'],
  ['Osaka', 'Nara', 'train ~40 min'],
  ['Kyoto', 'Himeji', 'Shinkansen ~45 min'],
  ['Kyoto', 'Kobe', 'Shinkansen ~30 min'],
  ['Osaka', 'Kinosaki', 'limited express ~2h45'],
  ['Tokyo', 'Hiroshima', 'Nozomi ~4h'],
  ['Kawaguchiko', 'Kyoto', 'bus + Shinkansen ~3h30'],
  ['Kawaguchiko', 'Hakone', 'bus ~2h'],
  ['Hiroshima', 'Kobe', 'Nozomi ~1h10'],
  ['Himeji', 'Kobe', 'Shinkansen ~20 min'],
  ['Kinosaki', 'Hiroshima', 'train ~4h30'],
  ['Kinosaki', 'Himeji', 'limited express ~1h45'],
  ['Hakone', 'Hiroshima', 'via Odawara ~4h15'],
  ['Hakone', 'Kawaguchiko', 'bus ~2h'],
  ['Miyajima', 'Osaka', 'ferry + Nozomi ~2h15'],
  ['Miyajima', 'Kyoto', 'ferry + Nozomi ~2h30'],
]
const norm = (s: string) => s.trim().toLowerCase()
export function leg(a: string, b: string): string | null {
  const x = norm(a), y = norm(b)
  const l = LEGS.find(([p, q]) => (norm(p) === x && norm(q) === y) || (norm(p) === y && norm(q) === x))
  return l ? l[2] : null
}
export const transitUrl = (a: string, b: string) =>
  'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(a.trim() + ' Station').replace(/%20/g, '+') +
  '&destination=' + encodeURIComponent(b.trim() + ' Station').replace(/%20/g, '+') + '&travelmode=transit'
/* Directions between two places, by name or by coordinates. */
export const dirUrl = (a: string, b: string, mode: 'transit' | 'walking' | 'driving' = 'transit') =>
  'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(a) + '&destination=' + encodeURIComponent(b) + '&travelmode=' + mode
export const mapUrl = (name: string, city?: string) =>
  'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(name + (city ? ' ' + city : ''))
export const safeUrl = (u?: string) => (u && /^https:\/\//.test(u.trim()) ? u.trim() : '')

/* ---------- closures (weekday 0 = Sunday) ---------- */
const CLOSURES: Record<string, { sure: number[]; maybe: number[]; text: string }> = {
  p02: { sure: [1], maybe: [], text: 'Closed Mondays' },
  p06: { sure: [2], maybe: [], text: 'Closed Tuesdays' },
  p40: { sure: [2], maybe: [3], text: 'Closed Tuesdays and some Wednesdays' },
  p41: { sure: [1], maybe: [2], text: 'Closed Mondays and some Tuesdays' },
  p05: { sure: [], maybe: [4], text: 'Closed some Thursdays' },
}
export const closureNote = (id: string) => (CLOSURES[id] ? CLOSURES[id].text + '. Check before going.' : '')
export function closedOn(id: string, wd: number | null): { text: string; sure: boolean } | null {
  const c = CLOSURES[id]
  if (!c || wd == null) return null
  if (c.sure.includes(wd)) return { text: c.text + '. Check before going.', sure: true }
  if (c.maybe.includes(wd)) return { text: c.text + '. Check before going.', sure: false }
  return null
}

/* ---------- booking rules ---------- */
export type Rule = {
  key: string; item: string; placeId?: string; cat?: string
  kind: 'by' | 'opens'; offset?: number; jst?: [number, number]; special?: 'ghibli'
  when: 'always' | 'notSkipped' | 'picked' | 'hakone'; note?: string
  jp?: boolean   // only makes sense for a trip to Japan
}
export const RULES: Rule[] = [
  { key: 'flights', item: 'Flights', kind: 'by', offset: -120, when: 'always', cat: 'Flights', note: 'Prices climb inside four months' },
  { key: 'lodging', item: 'Lodging for each base', kind: 'by', offset: -120, when: 'always', cat: 'Lodging', note: 'Popular places fill first' },
  { key: 'ryokan', item: 'Hakone ryokan night', placeId: 'p16', kind: 'by', offset: -90, when: 'notSkipped' },
  { key: 'rail', item: 'Shinkansen and rail tickets', kind: 'opens', offset: -30, when: 'always', cat: 'Trains & transit', note: 'Single tickets beat the 7-day JR Pass for most routes', jp: true },
  { key: 'romancecar', item: 'Romancecar to Hakone', kind: 'opens', offset: -30, jst: [10, 0], when: 'hakone', cat: 'Trains & transit', jp: true },
  { key: 'ghibli', item: 'Ghibli Museum tickets', placeId: 'p06', kind: 'opens', special: 'ghibli', jst: [10, 0], when: 'notSkipped', note: 'Lawson Ticket only. Closed Tuesdays.' },
  { key: 'shibuya', item: 'Shibuya Sky tickets', placeId: 'p04', kind: 'opens', offset: -28, jst: [0, 0], when: 'notSkipped', note: 'Sunset slots sell out' },
  { key: 'teamlab', item: 'teamLab Planets tickets', placeId: 'p05', kind: 'by', offset: -30, when: 'picked', note: 'Date changes allowed, no refunds' },
  { key: 'usj', item: 'Universal Studios Japan', placeId: 'p34', kind: 'opens', offset: -60, when: 'picked', note: 'Check usj.co.jp for the exact date. Express Pass sells out.' },
  { key: 'peace', item: 'Peace Memorial Museum', placeId: 'p38', kind: 'opens', offset: -90, when: 'picked', note: '30-minute entry slots' },
  { key: 'insurance', item: 'Travel insurance', kind: 'by', offset: -30, when: 'always', cat: 'Travel insurance' },
  { key: 'vjw', item: 'Visit Japan Web', kind: 'by', offset: -7, when: 'always', note: 'From Nov 2026 tax-free refunds are claimed after purchase', jp: true },
  { key: 'esim', item: 'eSIM + Suica', kind: 'by', offset: -7, when: 'always', cat: 'Phone / eSIM' },
]
export const ruleForPlace = (id: string) => RULES.find(r => r.placeId === id)
export const bookingKey = (p: Place) => ruleForPlace(p.id)?.key || p.id
export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export type Tone = 'done' | 'late' | 'soon' | 'open' | 'later' | 'none'
export type BookRow = {
  key: string; item: string; note?: string; hint?: string; cat?: string; place?: Place; rule?: Rule
  flight?: Flight; leg?: Leg; stop?: string
  kind: 'by' | 'opens' | 'none'
  date: Date | null; inst: Date | null
  dateLabel: string; timeLabel: string; countdown: string; tone: Tone; days: number | null
  booked: boolean; owner: string; code: string; cost: number | null
}

/* Booked if the booking says so; otherwise fall back to the place's old status. */
export function isBooked(b: Booking | undefined, p?: Place): boolean {
  if (b?.status === 'booked') return true
  if (b?.status === 'todo') return false
  return !!p && (p.status === 'Booked' || p.status === 'Done')
}

function ruleDate(r: Rule, base: Date | null): { date: Date | null; inst: Date | null } {
  if (!base) return { date: null, inst: null }
  let date: Date
  if (r.special === 'ghibli') date = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - 1, 10, 12))
  else date = addDays(base, r.offset || 0)
  return { date, inst: r.jst ? jstInstant(date, r.jst[0], r.jst[1]) : null }
}

function describe(kind: BookRow['kind'], date: Date | null, inst: Date | null, booked: boolean, hasStart: boolean): Pick<BookRow, 'dateLabel' | 'timeLabel' | 'countdown' | 'tone' | 'days'> {
  if (!date) {
    return { dateLabel: kind === 'none' ? 'No deadline' : hasStart ? '' : 'Set your dates to see when to book', timeLabel: '', countdown: booked ? 'Booked' : '', tone: booked ? 'done' : 'none', days: null }
  }
  /* A release time is an instant. Count days to the viewer's own calendar date for it, and lead with their clock. */
  const loc = inst ? localOf(inst) : null
  const d = daysBetween(today(), loc ? loc.date : date)
  const isOpen = kind === 'opens' && (inst ? Date.now() >= +inst : d <= 0)
  const dayWord = loc && !booked && !isOpen && d === 0 ? 'today' : loc && !booked && !isOpen && d === 1 ? 'tomorrow' : fmtDate(loc ? loc.date : date)
  const dateLabel = (kind === 'opens' ? 'Opens ' : 'Book by ') + dayWord + (loc ? ', ' + loc.time + ' ' + loc.zone : '')
  const timeLabel = inst ? jstLabel(inst) : ''
  if (booked) return { dateLabel, timeLabel, countdown: 'Booked', tone: 'done', days: d }
  const inDays = d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days'
  if (kind === 'opens') {
    return { dateLabel, timeLabel, countdown: isOpen ? 'open now' : inDays, tone: isOpen ? 'open' : d <= 14 ? 'soon' : 'later', days: d }
  }
  if (d < 0) return { dateLabel, timeLabel, countdown: 'past', tone: 'late', days: d }
  return { dateLabel, timeLabel, countdown: inDays, tone: d <= 14 ? 'soon' : 'later', days: d }
}

export function buildBookRows(args: {
  places: Place[]; days: Day[]; nDays: number; bookings: Record<string, Booking>; start: Date | null; end: Date | null
  picked: (p: Place) => boolean
  bases?: string[]; baseIds?: string[]; stays?: Record<string, string>; flights?: string
  japan?: boolean; travelers?: number
  legs?: Leg[]; booked?: Flight[]
}): BookRow[] {
  const { places, days, nDays, bookings, start, end, picked } = args
  const byId: Record<string, Place> = {}
  places.forEach(p => { byId[p.id] = p })
  const rows: BookRow[] = []
  const used = new Set<string>()
  const push = (key: string, item: string, kind: BookRow['kind'], dt: { date: Date | null; inst: Date | null }, extra: { note?: string; hint?: string; cat?: string; place?: Place; rule?: Rule; leg?: Leg; stop?: string }) => {
    const b = bookings[key], p = extra.place
    const booked = isBooked(b, p)
    used.add(key)
    rows.push({
      key, item, kind, ...extra, ...dt, ...describe(kind, dt.date, dt.inst, booked, !!start), booked,
      owner: b?.owner || p?.bookedBy || '', code: b?.code ?? p?.booking ?? '',
      cost: p ? (p.cost ?? null) : (b?.cost ?? null),
    })
  }
  const hakone = places.some(p => norm(p.city) === 'hakone' && p.status !== 'Skip' && picked(p))
  const bases: string[] = (args.bases || []).slice()
  for (let i = 1; !args.bases && i <= nDays; i++) {
    const c = (days.find(d => d.id === 'd' + i)?.city || '').trim()
    if (c && !bases.some(x => norm(x) === norm(c))) bases.push(c)
  }
  const japan = args.japan !== false
  const legs = (args.legs || []).filter(l => l && l.from && l.to)
  const flown = args.booked || []
  for (const r of RULES) {
    if (r.jp && !japan && !bookings[r.key]) continue
    const p = r.placeId ? byId[r.placeId] : undefined
    if (r.placeId && !p) continue
    if (r.when === 'notSkipped' && p!.status === 'Skip') continue
    if (r.when === 'picked' && !(picked(p!) || bookings[r.key])) continue
    if (r.when === 'hakone' && !hakone && !bookings[r.key]) continue
    /* Visit date first, then the day it's scheduled on, then the trip start. */
    const exact = p ? parseYmd(p.date) || (p.day && start && p.day <= nDays ? addDays(start, p.day - 1) : null) : null
    const base = exact || start
    const hint = r.special === 'ghibli' && !exact && start && end && start.getUTCMonth() !== end.getUTCMonth()
      ? 'Schedule Ghibli on a day to get the exact release date' : undefined
    if (r.key === 'lodging' && bases.length) {
      /* One row per base. The plain "lodging" row stays only if someone already filled it in. */
      if (bookings.lodging) push('lodging', r.item, 'by', ruleDate(r, base), { note: r.note, cat: r.cat, rule: r })
      bases.forEach((c, bi) => push('lodging-' + (args.bases && args.baseIds?.[bi] || slug(c) || 'stop' + bi), 'Lodging in ' + c, 'by', ruleDate(r, base), { note: args.stays?.[c] || (norm(c) === 'kyoto' || norm(c) === 'hakone' ? 'Fills up early' : undefined), cat: r.cat, rule: r, stop: args.baseIds?.[bi] || c }))
      continue
    }
    if (r.key === 'flights' && (legs.length || flown.length)) {
      /* Saved flights show as booked rows with their code and price. Legs still to book keep the deadline. */
      const used2 = new Set<string>()
      flown.forEach(f => {
        used2.add(f.id)
        const total = f.price ? (f.priceIsTotal ? f.price : f.price * (args.travelers || 2)) : null
        const d = parseYmd(f.date)
        rows.push({ key: 'flight-' + f.id, item: 'Flight ' + f.from + ' to ' + f.to + ([f.airline, f.number].filter(Boolean).length ? ' · ' + [f.airline, f.number].filter(Boolean).join(' ') : ''), kind: 'none', cat: 'Flights', rule: r, flight: f,
          note: [d ? fmtDate(d) : '', f.departTime ? 'leaves ' + f.departTime : '', f.arriveTime ? 'lands ' + f.arriveTime : ''].filter(Boolean).join(', ') || undefined,
          date: null, inst: null, dateLabel: d ? 'Flies ' + fmtDate(d) : '', timeLabel: '', countdown: 'Booked', tone: 'done', days: null, booked: true, owner: bookings['flight-' + f.id]?.owner || f.bookedBy || '', code: f.code || '', cost: total })
      })
      legs.filter(l => !flown.some(f => f.from === l.from && f.to === l.to)).forEach(l => {
        const d = parseYmd(l.date)
        push('leg-' + slug(l.from + '-' + l.to), 'Flight ' + l.from + ' to ' + l.to, 'by', ruleDate(r, base), { note: (d ? fmtDate(d) + '. ' : '') + (r.note || ''), cat: r.cat, rule: r, leg: l })
      })
      if (bookings.flights) push('flights', r.item, 'by', ruleDate(r, base), { note: r.note, cat: r.cat, rule: r })
      continue
    }
    const item = r.key === 'flights' && args.flights ? args.flights : r.key === 'esim' && !japan ? 'Phone data (eSIM or roaming)' : r.key === 'lodging' ? 'Somewhere to stay' : r.item
    push(r.key, item, r.kind, ruleDate(r, base), { note: r.note, hint, cat: r.cat, place: p, rule: r })
  }
  /* Places that need a booking but have no rule: booked ones, and picked hotels, flights and the like. */
  for (const p of places) {
    if (ruleForPlace(p.id) || p.status === 'Skip') continue
    const b = bookings[p.id]
    if (!(b || p.status === 'Booked' || p.booking || (picked(p) && ['Hotel', 'Flight', 'Transit', 'Insurance'].includes(p.type)))) continue
    push(p.id, p.name, 'none', { date: null, inst: null }, { place: p, cat: CAT_OF[p.type] })
  }
  const big = 8e15
  const at = (r: BookRow) => (r.inst ? +r.inst : r.date ? +r.date : big)
  return rows.sort((a, b) => (Number(a.booked) - Number(b.booked)) || (at(a) - at(b)))
}
