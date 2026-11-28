/* What is in each part of a day: the spot you chose, and the ones you're still weighing. Pure functions. */
import type { Cand, Day, Place, Slot, Spot, Vote } from './types'
import { SLOTS, normSlot } from './expert'

export type NodeSpot = Spot & { key: string; idea?: Place; cand?: Cand; votes: Record<string, Vote | null>; by?: string }
export type DayNode = { slot: Slot; label: string; meal: boolean; chosen: NodeSpot[]; also: NodeSpot[] }

const fromIdea = (p: Place): NodeSpot => ({ key: 'idea:' + p.id, idea: p, name: p.name, placeId: p.placeId, lat: p.lat, lng: p.lng, address: p.address, rating: p.rating, ratings: p.ratings, price: p.price, mapsUrl: p.mapsUrl, type: p.type, votes: p.votes || {} })
const fromCand = (key: string, c: Cand, places: Record<string, Place>): NodeSpot => {
  const p = c.ideaId ? places[c.ideaId] : undefined
  return { ...c, name: p?.name || c.name, lat: c.lat ?? p?.lat, lng: c.lng ?? p?.lng, key, cand: c, idea: p, votes: c.votes || {}, by: c.by }
}

export function dayNodes(scheduled: Place[], day: Day | undefined, places: Record<string, Place>): DayNode[] {
  return SLOTS.map(sl => {
    const plan = day?.slots?.[sl.id] || null
    const cands = Object.entries(plan?.candidates || {}).filter((e): e is [string, Cand] => !!e[1] && typeof e[1] === 'object' && typeof e[1].name === 'string')
      .filter(([, c]) => !(c.ideaId && places[c.ideaId]?.status === 'Skip'))
      .sort((a, b) => (a[1].at || 0) - (b[1].at || 0))
    const ideas = scheduled.filter(p => normSlot(p.slot) === sl.id)
    const chosenKey = plan?.chosen && cands.some(([k]) => k === plan.chosen) ? plan.chosen : null
    const chosen: NodeSpot[] = [...ideas.map(fromIdea), ...cands.filter(([k]) => k === chosenKey).map(([k, c]) => fromCand(k, c, places))]
    /* An idea that is both scheduled here and listed as a candidate shows once, as chosen. */
    const also = cands.filter(([k, c]) => k !== chosenKey && !(c.ideaId && ideas.some(p => p.id === c.ideaId))).map(([k, c]) => fromCand(k, c, places))
    return { slot: sl.id, label: sl.label, meal: !!sl.meal, chosen, also }
  })
}
/* A stable key for a candidate, so the same place added twice lands on the same entry. */
export const candKey = (s: { placeId?: string; ideaId?: string; name: string }) =>
  (s.ideaId ? 'i_' + s.ideaId : s.placeId ? 'g_' + s.placeId : 'n_' + s.name.toLowerCase()).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 80)

/* A day's spots in order, for a directions link. */
export function dayPath(nodes: DayNode[]): NodeSpot[] { return nodes.flatMap(n => n.chosen) }
export function dayMapsUrl(nodes: DayNode[], hotel: { name: string; lat?: number; lng?: number; placeId?: string } | null, city: string): string {
  const pts = dayPath(nodes)
  if (!pts.length) return ''
  const q = (s: { name: string; lat?: number; lng?: number }) => (typeof s.lat === 'number' && typeof s.lng === 'number' ? s.lat + ',' + s.lng : s.name + ', ' + city)
  const origin = hotel ? q(hotel) : q(pts[0])
  const rest = hotel ? pts : pts.slice(1)
  if (!rest.length) return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q(pts[0]))
  const dest = rest[rest.length - 1], way = rest.slice(0, -1).slice(0, 8)
  return 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(origin) + '&destination=' + encodeURIComponent(q(dest))
    + (way.length ? '&waypoints=' + encodeURIComponent(way.map(q).join('|')) : '') + '&travelmode=walking'
}
