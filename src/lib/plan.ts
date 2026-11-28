/* The chain of beds: how stops, days and plans hang together. Pure functions, no React. */
import type { Day, Place, Slot, SlotPlan, Stay, Stop } from './types'
import { byConsensus, consensus, mustBy } from './logic'
import { BIG_TYPES, closedOn } from './rules'
import { ONLY_SLOT, PLACE_SLOT, SLOTS, candOf, normSlot, slotForType } from './expert'

const lc = (s?: string | null) => (s || '').trim().toLowerCase()
export const nightsOf = (s: Stop) => Math.max(0, Math.round(Number(s.nights) || 0))
export const totalNights = (stops: Stop[]) => stops.reduce((a, s) => a + nightsOf(s), 0)

/* Which stop a place belongs to: the city itself, or a base it is a side trip from. */
export function stopOfPlace(p: Place, stops: Stop[]): Stop | undefined {
  const c = lc(p.city)
  return stops.find(s => lc(s.city) === c) || stops.find(s => (s.sideTrips || []).some(t => lc(t) === c))
}

/* One entry per day. You belong to the stop you sleep at; the last day is the day you leave the last stop. */
export function chainDays(stops: Stop[]): { stopId: string; idx: number }[] {
  const out: { stopId: string; idx: number }[] = []
  stops.forEach((s, i) => {
    const n = nightsOf(s) + (i === stops.length - 1 ? 1 : 0)
    for (let k = 0; k < n; k++) out.push({ stopId: s.id, idx: k })
  })
  return out
}
export function stopDays(stops: Stop[], id: string): number[] {
  const out: number[] = []
  chainDays(stops).forEach((d, i) => { if (d.stopId === id) out.push(i + 1) })
  return out
}

export type PlaceMove = { id: string; name: string; from: { day: number | null; slot: Slot | null; slotOrder: number | null }; to: { day: number | null; slot: Slot | null; slotOrder: number | null } }
export type DayContent = { notes: string | null; forward: boolean | null; slotNotes: Record<string, string | null>; slots: Record<string, SlotPlan | null> }
export const dayContent = (d?: Day): DayContent => ({
  notes: d?.notes || null, forward: d?.forward || null,
  slotNotes: Object.fromEntries(SLOTS.map(s => [s.id, d?.slotNotes?.[s.id] || null])),
  slots: Object.fromEntries(SLOTS.map(s => [s.id, hasPlan(d?.slots?.[s.id]) ? d!.slots![s.id]! : null])),
})
const hasPlan = (p?: SlotPlan | null) => !!p && (!!p.chosen || Object.values(p.candidates || {}).some(Boolean))
const emptyDay = (c: DayContent) => !c.notes && !c.forward && !Object.values(c.slotNotes).some(Boolean) && !Object.values(c.slots).some(Boolean)

/* When the chain changes, plans follow their stop. Anything whose day no longer exists becomes unscheduled. */
export function remap(prev: Stop[], next: Stop[], places: Place[], days: Day[]) {
  const moves: PlaceMove[] = []
  const dayWrites: { n: number; from: DayContent; to: DayContent }[] = []
  if (!prev.length) return { moves, dayWrites, orphans: 0 }
  const a = chainDays(prev), b = chainDays(next)
  const map = new Map<number, number | null>()
  a.forEach((d, i) => { const j = b.findIndex(x => x.stopId === d.stopId && x.idx === d.idx); map.set(i + 1, j < 0 ? null : j + 1) })
  let orphans = 0
  for (const p of places) {
    if (!p.day || !map.has(p.day)) continue
    const nd = map.get(p.day)!
    if (nd === p.day) continue
    const from = { day: p.day, slot: p.slot ?? null, slotOrder: p.slotOrder ?? null }
    if (nd == null) { orphans++; moves.push({ id: p.id, name: p.name, from, to: { day: null, slot: null, slotOrder: null } }) }
    else moves.push({ id: p.id, name: p.name, from, to: { ...from, day: nd } })
  }
  const byN = new Map<number, Day>()
  days.forEach(d => { const n = Number(d.id.replace(/^d/, '')); if (n) byN.set(n, d) })
  const after = new Map<number, DayContent>()
  const touched = new Set<number>()
  map.forEach((nd, od) => {
    const c = dayContent(byN.get(od))
    if (nd === od || emptyDay(c)) return
    touched.add(od)
    if (!after.has(od)) after.set(od, dayContent())
    if (nd != null) { after.set(nd, c); touched.add(nd) }
  })
  touched.forEach(n => dayWrites.push({ n, from: dayContent(byN.get(n)), to: after.get(n) || dayContent() }))
  return { moves, dayWrites, orphans }
}

/* ---------- a sensible first draft of the days, by rule ---------- */
export type DraftItem = { key: string; placeId?: string; newIdea?: { name: string; type: string; note: string }; name: string; day: number; slot: Slot; why?: string }
const wants = (p: Place) => p.status !== 'Skip' && (['both', 'one'].includes(consensus(p)) || mustBy(p).length > 0 || p.status === 'Must-do' || p.status === 'Booked')

/* `perDay` is the pace: how many things a day at most (relaxed 1, balanced 2, packed 3). Fewer rather than more. */
export function draftDays(stop: Stop, dayNs: number[], places: Place[], weekdayOf: (n: number) => number | null, isLastStop: boolean, perDay = 99): DraftItem[] {
  if (!dayNs.length) return []
  const mine = places.filter(p => p.status !== 'Skip' && (lc(p.city) === lc(stop.city) || (stop.sideTrips || []).some(t => lc(t) === lc(p.city))))
  const used = new Map<string, number>() // "day:slot" -> count
  const sights = new Map<number, number>(), big = new Map<number, number>()
  const key = (d: number, s: Slot) => d + ':' + s
  const take = (d: number, s: Slot, p: Place) => {
    used.set(key(d, s), (used.get(key(d, s)) || 0) + 1)
    if (s === 'am' || s === 'pm') sights.set(d, (sights.get(d) || 0) + 1)
    if (BIG_TYPES.includes(p.type)) big.set(d, (big.get(d) || 0) + 1)
  }
  mine.filter(p => p.day && dayNs.includes(p.day)).forEach(p => take(p.day!, normSlot(p.slot), p))
  const todo = mine.filter(p => !(p.day && dayNs.includes(p.day)) && wants(p)).sort(byConsensus)
  const out: DraftItem[] = []
  /* The first day is arrival (afternoon onwards), the last day of the trip is departure (morning only). */
  const usable = (d: number, s: Slot) => {
    const first = d === dayNs[0], last = isLastStop && d === dayNs[dayNs.length - 1]
    if (first && dayNs.length > 1 && (s === 'bfast' || s === 'am')) return false
    if (last && dayNs.length > 1 && !(s === 'bfast' || s === 'am')) return false
    return true
  }
  const alts: Record<Slot, Slot[]> = { bfast: ['bfast', 'lunch'], am: ['am', 'pm'], lunch: ['lunch', 'dinner'], pm: ['pm', 'am'], dinner: ['dinner', 'lunch'], eve: ['eve'] }
  const load = (d: number) => SLOTS.reduce((n, x) => n + (used.get(key(d, x.id)) || 0), 0)
  const place = (p: Place, onlyDay?: number): number | null => {
    const want = PLACE_SLOT[p.id] || slotForType(p.type)
    const only = ONLY_SLOT[p.id]?.slots
    const slots = alts[want].filter(s => !only || only.includes(s))
    for (const s of slots) {
      const cands = (onlyDay ? [onlyDay] : dayNs).filter(d => usable(d, s) && !used.get(key(d, s)) && !closedOn(p.id, weekdayOf(d))?.sure
        && !((s === 'am' || s === 'pm') && (sights.get(d) || 0) >= 2) && !(BIG_TYPES.includes(p.type) && (big.get(d) || 0) >= 1) && load(d) < perDay)
      if (!cands.length) continue
      const d = cands.sort((x, y) => load(x) - load(y) || x - y)[0]
      take(d, s, p)
      out.push({ key: p.id, placeId: p.id, name: p.name, day: d, slot: s, why: closedOn(p.id, weekdayOf(d)) ? 'Check opening days' : undefined })
      return d
    }
    return null
  }
  /* Side trips first: everything in Nara goes on the same day. Pick a full middle day. */
  for (const t of stop.sideTrips || []) {
    const group = todo.filter(p => lc(p.city) === lc(t))
    if (!group.length) continue
    const mids = dayNs.filter(d => usable(d, 'am') && usable(d, 'pm'))
    const free = (mids.length ? mids : dayNs).slice().sort((x, y) => (sights.get(x) || 0) - (sights.get(y) || 0) || y - x)[0]
    group.forEach(p => place(p, free))
  }
  todo.filter(p => lc(p.city) === lc(stop.city)).forEach(p => place(p))
  return out.sort((a, b) => a.day - b.day || SLOTS.findIndex(s => s.id === a.slot) - SLOTS.findIndex(s => s.id === b.slot))
}

/* Pace: more than 3 sights in a day, or two big ticket things, is a lot. */
export function paceOf(list: Place[]): { level: 'easy' | 'full' | 'packed'; text: string } {
  const sights = list.filter(p => ['am', 'pm'].includes(normSlot(p.slot))).length
  const bigs = list.filter(p => BIG_TYPES.includes(p.type)).length
  if (sights > 3 || bigs >= 2) return { level: 'packed', text: bigs >= 2 ? 'Two big things in one day. Move one if you can.' : 'A packed day. Leave half of it open if you can.' }
  if (sights === 3) return { level: 'full', text: 'A full day.' }
  return { level: 'easy', text: list.length ? 'An easy pace.' : '' }
}

/* Spread the nights you have across the stops, keeping each close to what we would suggest.
   A base needs a night for itself plus one for each real day trip hanging off it, so those are trimmed last. Says why when it had to cut. */
export function fitNights(stops: Stop[], avail: number, suggest: (city: string) => number): { nights: number[]; why: string } {
  const trips = (s: Stop) => (s.sideTrips || []).filter(t => !candOf(t)?.onWay).length
  const floor = stops.map(s => 1 + trips(s))
  const out = stops.map((s, i) => Math.max(1, suggest(s.city), floor[i]))
  let diff = avail - out.reduce((a, b) => a + b, 0)
  const cut: number[] = []
  const pri = ['kyoto', 'tokyo', 'osaka', 'hiroshima']
  let guard = 0
  while (diff !== 0 && guard++ < 60) {
    if (diff > 0) {
      const order = stops.map((_s, i) => i).sort((a, b) => (pri.indexOf(lc(stops[a].city)) + 9) % 9 - (pri.indexOf(lc(stops[b].city)) + 9) % 9)
      const i = order[(guard - 1) % Math.max(1, Math.min(order.length, 2))]
      out[i]++; diff--
    } else {
      /* Take from whoever has the most room above their floor: longest stay first, later stop on a tie. */
      const idx = stops.map((_s, i) => i)
      const roomy = idx.filter(i => out[i] > floor[i])
      const pool = roomy.length ? roomy : idx.filter(i => out[i] > 1)
      if (!pool.length) break
      const i = pool.sort((a, b) => (out[b] - floor[b]) - (out[a] - floor[a]) || out[b] - out[a] || b - a)[0]
      out[i]--; diff++
      if (!cut.includes(i)) cut.push(i)
    }
  }
  let why = ''
  if (cut.length) {
    const kept = stops.map((s, i) => ({ s, i })).filter(x => trips(x.s) > 0 && out[x.i] === floor[x.i] && !cut.includes(x.i))
    why = cut.map(i => stops[i].city + ' trimmed to ' + out[i] + (out[i] === 1 ? ' night' : ' nights')).join(', ') + ' to fit your ' + avail + '.'
      + (kept.length ? ' ' + kept.map(x => x.s.city + ' keeps ' + out[x.i] + ' for ' + (x.s.sideTrips || []).filter(t => !candOf(t)?.onWay).join(' and ')).join('. ') + '.' : '')
  }
  return { nights: out, why }
}

/* v3 kept the hotel as a plain name. v4 keeps what the map told us. Both read the same. */
export function stayOf(st?: Stop | null): Stay | null {
  if (!st || !st.stay) return null
  if (typeof st.stay === 'string') return st.stay.trim() ? { name: st.stay.trim(), url: st.stayUrl || undefined } : null
  return typeof st.stay.name === 'string' && st.stay.name ? st.stay : null
}
export const stayName = (st?: Stop | null) => stayOf(st)?.name || ''
