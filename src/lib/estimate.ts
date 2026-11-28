/* The budget snapshot: what is booked, what you have priced yourselves, and an honest guess for the rest.
   Guesses use plain defaults per kind of cost and per city, and every one can be changed. No imports, so it runs in the unit tests. */

export const JPY_PER_USD = 150
export type Rates = { hotel: number; food: number; fun: number; local: number }   // USD: per room per night, then per person per day
export type EstInput = {
  japan: boolean
  travelers: number
  nights: number | null                       // trip nights, when known
  stops: { id: string; city: string; nights: number; hasCost: boolean; lat?: number; lng?: number }[]
  legs: { km: number | null; booked: boolean; hasCost: boolean }[]   // flights
  byCat: Record<string, { plan: number; booked: number }>            // money already written on bookings and spots
  extras: Record<string, number>                                      // "Extra" amounts typed in per category
  target: number
  rates?: Partial<Record<keyof Rates, number | null>> | null                                       // the couple's own numbers, when they've set them
}
export type EstLine = { cat: string; booked: number; planned: number; estimated: number; note: string }
export type Estimate = { booked: number; planned: number; estimated: number; total: number; perPerson: number; target: number; left: number | null; lines: EstLine[]; rates: Rates; rooms: number; days: number }

/* Mid-range Japan: a ¥18,000 room, ¥6,000 of food a day each. Elsewhere, round numbers in dollars. */
export const JP_RATES: Rates = { hotel: Math.round(18000 / JPY_PER_USD), food: Math.round(6000 / JPY_PER_USD), fun: Math.round(2500 / JPY_PER_USD), local: Math.round(1000 / JPY_PER_USD) }
export const WORLD_RATES: Rates = { hotel: 140, food: 50, fun: 20, local: 10 }
/* Some cities simply cost more to sleep in. Hakone is a ryokan night with dinner. */
const CITY_HOTEL: Record<string, number> = { tokyo: 1.2, kyoto: 1.15, osaka: 1, hakone: 1.9, kinosaki: 1.7, hiroshima: 0.9, kanazawa: 0.95, nara: 0.9, kobe: 1, miyajima: 1.5, kawaguchiko: 1.3 }
/* One-way reserved-seat fares between the usual stops, in yen. From the same table the route times come from. */
const JP_FARES: [string, string, number][] = [
  ['Tokyo', 'Hakone', 2470], ['Tokyo', 'Kyoto', 14170], ['Tokyo', 'Osaka', 14720], ['Tokyo', 'Hiroshima', 19760], ['Tokyo', 'Kanazawa', 14380], ['Tokyo', 'Kawaguchiko', 2200],
  ['Hakone', 'Kyoto', 12500], ['Hakone', 'Osaka', 13100], ['Kyoto', 'Nara', 720], ['Kyoto', 'Osaka', 580], ['Kyoto', 'Hiroshima', 11940], ['Kyoto', 'Kanazawa', 7500],
  ['Hiroshima', 'Osaka', 10960], ['Hiroshima', 'Himeji', 8240], ['Himeji', 'Osaka', 3740], ['Osaka', 'Kobe', 420], ['Osaka', 'Kanazawa', 8000], ['Kyoto', 'Kinosaki', 4900], ['Osaka', 'Kinosaki', 5700],
]
const norm = (s: string) => s.trim().toLowerCase()
export function jpFare(a: string, b: string): number | null {
  const x = norm(a), y = norm(b)
  const f = JP_FARES.find(([p, q]) => (norm(p) === x && norm(q) === y) || (norm(p) === y && norm(q) === x))
  return f ? f[2] : null
}
export function kmBetween(a: { lat?: number; lng?: number }, b: { lat?: number; lng?: number }): number | null {
  if (typeof a.lat !== 'number' || typeof a.lng !== 'number' || typeof b.lat !== 'number' || typeof b.lng !== 'number') return null
  const R = 6371, r = Math.PI / 180
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
/* A ticket between two stops, per person, in dollars. */
export function railGuess(a: EstInput['stops'][number], b: EstInput['stops'][number], japan: boolean): number {
  const known = japan ? jpFare(a.city, b.city) : null
  if (known != null) return Math.round(known / JPY_PER_USD)
  const km = kmBetween(a, b)
  if (km == null) return japan ? 50 : 40
  return Math.round(japan ? Math.max(4, (km * 24) / JPY_PER_USD) : Math.max(8, km * 0.13))
}
/* A one-way flight per person, from distance alone. Long hauls are cheaper per kilometre. */
export const flightGuess = (km: number | null) => (km == null ? 450 : Math.round((60 + km * (km > 4000 ? 0.065 : 0.11)) / 10) * 10)
export const ratesFor = (japan: boolean, own?: Partial<Record<keyof Rates, number | null>> | null): Rates => {
  const base = japan ? JP_RATES : WORLD_RATES
  const pick = (k: keyof Rates) => (own && Number(own[k]) > 0 ? Number(own[k]) : base[k])
  return { hotel: pick('hotel'), food: pick('food'), fun: pick('fun'), local: pick('local') }
}

export function estimate(i: EstInput): Estimate {
  const t = Math.max(1, i.travelers)
  const rooms = Math.ceil(t / 2)
  const rates = ratesFor(i.japan, i.rates)
  const placed = i.stops.reduce((a, s) => a + s.nights, 0)
  const nights = i.nights ?? placed
  const days = nights > 0 ? nights + 1 : 0
  const cat = (c: string) => i.byCat[c] || { plan: 0, booked: 0 }
  const extra = (c: string) => Number(i.extras[c]) || 0
  /* A category you've put your own number on is yours: we stop guessing for it. */
  const mine = (c: string) => extra(c) > 0
  const own = (c: string) => !!i.rates && Number((i.rates as any)[c]) > 0

  const hotelEst = mine('Lodging') ? 0 : i.stops.filter(s => !s.hasCost).reduce((a, s) => a + s.nights * rooms * rates.hotel * (own('hotel') || !i.japan ? 1 : CITY_HOTEL[norm(s.city)] ?? 0.95), 0)
    + (i.stops.length ? 0 : nights * rooms * rates.hotel)
  const railEst = mine('Trains & transit') || cat('Trains & transit').plan > 0 ? 0 : (i.stops.slice(1).reduce((a, s, k) => a + railGuess(i.stops[k], s, i.japan), 0) + days * rates.local) * t
  const foodEst = mine('Food & drink') ? 0 : Math.max(0, days * rates.food * t - cat('Food & drink').plan)
  const funEst = mine('Activities & tickets') ? 0 : Math.max(0, days * rates.fun * t - cat('Activities & tickets').plan)
  const flightEst = mine('Flights') ? 0 : i.legs.filter(l => !l.booked && !l.hasCost).reduce((a, l) => a + flightGuess(l.km) * t, 0)

  const est: Record<string, [number, string]> = {
    Flights: [flightEst, flightEst ? 'By distance, until you save a price' : ''],
    Lodging: [hotelEst, hotelEst ? '$' + Math.round(rates.hotel) + ' a room a night' + (i.japan && !own('hotel') ? ', more in Tokyo, Kyoto and Hakone' : '') : ''],
    'Trains & transit': [railEst, railEst ? (i.japan ? 'Train fares between your stops, plus local rides' : 'Between your stops, plus local rides') : ''],
    'Food & drink': [foodEst, foodEst ? '$' + Math.round(rates.food) + ' a day each' : ''],
    'Activities & tickets': [funEst, funEst ? '$' + Math.round(rates.fun) + ' a day each' : ''],
  }
  const cats = [...new Set([...Object.keys(est), ...Object.keys(i.byCat), ...Object.keys(i.extras)])]
  const lines: EstLine[] = cats.map(c => {
    const b = cat(c).booked, p = Math.max(0, cat(c).plan - b) + extra(c)
    const e = Math.round(est[c]?.[0] || 0)
    return { cat: c, booked: b, planned: p, estimated: e, note: est[c]?.[1] || '' }
  }).filter(l => l.booked || l.planned || l.estimated)
  const booked = lines.reduce((a, l) => a + l.booked, 0), planned = lines.reduce((a, l) => a + l.planned, 0), estimated = lines.reduce((a, l) => a + l.estimated, 0)
  const total = booked + planned + estimated
  return { booked, planned, estimated, total, perPerson: total / t, target: i.target, left: i.target > 0 ? i.target - total : null, lines, rates, rooms, days }
}

/* ----- planning progress: five rings ----- */
export type RingId = 'dates' | 'stops' | 'stays' | 'days' | 'booked'
export type RingIn = {
  datesSet: boolean; legs: number; legsBooked: number
  stops: number; nightsPlaced: number; nightsAvail: number | null
  stays: { picked: boolean; booked: boolean }[]
  days: number; daysShaped: number
  toBook: number; booked: number
}
export type Ring = { id: RingId; label: string; value: number; text: string }
const clamp = (n: number) => Math.max(0, Math.min(1, n))
export function progress(i: RingIn): Ring[] {
  const dates = (i.datesSet ? 0.5 : 0) + (i.legs ? 0.5 * (i.legsBooked / i.legs) : 0)
  const stops = !i.stops ? 0 : 0.5 + 0.5 * (i.nightsAvail ? clamp(1 - Math.abs(i.nightsAvail - i.nightsPlaced) / i.nightsAvail) : 1)
  const stays = !i.stays.length ? 0 : i.stays.reduce((a, s) => a + (s.booked ? 1 : s.picked ? 0.5 : 0), 0) / i.stays.length
  const days = !i.days ? 0 : i.daysShaped / i.days
  const all = i.toBook + i.booked
  const booked = !all ? 0 : i.booked / all
  const st = i.stays.filter(s => s.booked).length
  return [
    { id: 'dates', label: 'Dates & flights', value: clamp(dates), text: !i.datesSet ? 'No dates yet' : !i.legs ? 'Dates set' : i.legsBooked + ' of ' + i.legs + ' flights booked' },
    { id: 'stops', label: 'Stops & nights', value: clamp(stops), text: !i.stops ? 'No stops yet' : i.stops + (i.stops === 1 ? ' stop' : ' stops') + ', ' + i.nightsPlaced + (i.nightsAvail != null ? ' of ' + i.nightsAvail : '') + ' nights' },
    { id: 'stays', label: 'Stays', value: clamp(stays), text: !i.stays.length ? 'Add stops first' : st + ' of ' + i.stays.length + ' booked' },
    { id: 'days', label: 'Days', value: clamp(days), text: !i.days ? 'Add stops first' : i.daysShaped + ' of ' + i.days + ' planned' },
    { id: 'booked', label: 'Booked', value: clamp(booked), text: !all ? 'Nothing to book yet' : i.booked + ' of ' + all + ' booked' },
  ]
}
export const overall = (rings: Ring[]) => (rings.length ? rings.reduce((a, r) => a + r.value, 0) / rings.length : 0)
