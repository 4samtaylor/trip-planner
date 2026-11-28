/* Flight searches happen on the airline or a search site, in a new tab. We fill in what we know. */
import type { Flight, Leg } from './types'
import { fmtDate, parseYmd } from './dates'

export const okLeg = (l?: Partial<Leg> | null): l is Leg => !!l && !!l.from && !!l.to && !!parseYmd(l.date)
export const cleanLegs = (legs?: Leg[] | null) => (Array.isArray(legs) ? legs.filter(l => l && typeof l === 'object').map(l => ({ from: String(l.from || '').toUpperCase(), to: String(l.to || '').toUpperCase(), date: String(l.date || '') })) : [])

export type Shape = 'none' | 'oneway' | 'round' | 'openjaw' | 'multi'
/* Round trip: out and back between the same two airports. Open jaw: home from somewhere else. Anything more is multi-city. */
export function shapeOf(legs: Leg[]): Shape {
  if (!legs.length) return 'none'
  if (legs.length === 1) return 'oneway'
  if (legs.length === 2 && legs[0].from && legs[1].to === legs[0].from) return legs[1].from === legs[0].to ? 'round' : 'openjaw'
  return 'multi'
}
const adults = (n: number) => n + (n === 1 ? ' adult' : ' adults')

/* Google Flights reads a plain sentence. */
export function googleFlightsText(legs: Leg[], n: number): string {
  const ok = legs.filter(okLeg)
  if (!ok.length) return ''
  const shape = shapeOf(ok)
  if (shape === 'round') return `Flights from ${ok[0].from} to ${ok[0].to} on ${ok[0].date} returning on ${ok[1].date} for ${adults(n)}`
  if (shape === 'openjaw') return `Flights from ${ok[0].from} to ${ok[0].to} on ${ok[0].date} returning from ${ok[1].from} on ${ok[1].date} for ${adults(n)}`
  if (shape === 'oneway') return `Flights from ${ok[0].from} to ${ok[0].to} on ${ok[0].date} one way for ${adults(n)}`
  return 'Flights ' + ok.map(l => `from ${l.from} to ${l.to} on ${l.date}`).join(', then ') + ` for ${adults(n)}`
}
export const googleFlightsUrl = (legs: Leg[], n: number) => { const t = googleFlightsText(legs, n); return t ? 'https://www.google.com/travel/flights?q=' + encodeURIComponent(t) : '' }
export const googleLegUrl = (l: Leg, n: number) => googleFlightsUrl([l], n)

export function kayakUrl(legs: Leg[], n: number): string {
  const ok = legs.filter(okLeg)
  if (!ok.length) return ''
  return 'https://www.kayak.com/flights/' + ok.map(l => `${l.from}-${l.to}/${l.date}`).join('/') + '/' + n + 'adults'
}
/* Skyscanner's link only understands one way and round trip. */
export function skyscannerUrl(legs: Leg[], n: number): string {
  const ok = legs.filter(okLeg)
  const shape = shapeOf(ok)
  if (shape !== 'round' && shape !== 'oneway') return ''
  const d = (s: string) => s.slice(2).replace(/-/g, '')
  return `https://www.skyscanner.com/transport/flights/${ok[0].from.toLowerCase()}/${ok[0].to.toLowerCase()}/${d(ok[0].date)}/${shape === 'round' ? d(ok[1].date) + '/' : ''}?adults=${n}`
}

export const legKey = (l: Leg) => `${l.from}-${l.to}-${l.date}`
/* The saved flight for a planned leg, if someone has booked it. */
export const flightForLeg = (l: Leg, flights: Flight[]) => flights.find(f => f.from === l.from && f.to === l.to && f.date === l.date) || flights.find(f => f.from === l.from && f.to === l.to)
export function legLabel(l: { from: string; to: string; date?: string }): string {
  const d = parseYmd(l.date)
  return `${l.from} to ${l.to}` + (d ? ', ' + fmtDate(d) : '')
}
export const flightTotal = (f: Flight, travelers: number) => (f.price ? (f.priceIsTotal ? f.price : f.price * travelers) : 0)
export const flightId = () => 'f' + Date.now().toString(36) + Math.floor(Math.random() * 36).toString(36)
