/* Airports for the flight bar. About 3,200 with scheduled service, loaded once, searched in memory. */
import { useEffect, useState } from 'react'

export type Airport = { code: string; name: string; city: string; country: string; countryName: string; lat: number; lng: number; large: boolean }
type Raw = { countries: Record<string, string>; airports: [string, string, string, string, number, number, number][] }

/* Big hubs come first when you type a country or a city with several airports. */
export const HUBS = 'HND NRT KIX ITM NGO FUK CTS OKA ICN GMP PUS TPE HKG BKK DMK SIN KUL CGK DPS MNL SGN HAN PEK PKX PVG CAN DEL BOM DXB DOH IST LHR LGW CDG ORY AMS FRA MUC ZRH MAD BCN FCO MXP LIS DUB CPH ARN OSL HEL VIE ATH JFK EWR LGA BOS IAD DCA ATL MIA MCO ORD DFW IAH DEN PHX LAS LAX SFO SJC OAK SEA PDX SAN HNL YVR YYZ YUL MEX CUN GRU EZE SCL LIM BOG SYD MEL BNE AKL JNB CPT CAI'.split(' ')
const hubRank = (c: string) => { const i = HUBS.indexOf(c); return i < 0 ? 0 : 20 - Math.min(i, 150) / 10 }

let cache: Promise<Airport[]> | null = null
export function loadAirports(): Promise<Airport[]> {
  if (!cache) {
    cache = fetch(import.meta.env.BASE_URL + 'data/airports.json').then(r => { if (!r.ok) throw new Error('airports'); return r.json() as Promise<Raw> })
      .then(d => d.airports.map(a => ({ code: a[0], name: a[1], city: a[2], country: a[3], countryName: d.countries[a[3]] || a[3], lat: a[4], lng: a[5], large: !!a[6] })))
      .catch(() => { cache = null; return [] })
  }
  return cache
}
export function useAirports(): Airport[] {
  const [list, setList] = useState<Airport[]>([])
  useEffect(() => { let on = true; void loadAirports().then(l => { if (on) setList(l) }); return () => { on = false } }, [])
  return list
}
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/* Type a code, a city, an airport name or a country. A country lists its airports, big ones first. */
export function searchAirports(list: Airport[], query: string, limit = 8): Airport[] {
  const q = fold(query.trim())
  if (q.length < 2) return []
  const scored: [number, Airport][] = []
  for (const a of list) {
    const code = a.code.toLowerCase(), city = fold(a.city), name = fold(a.name), country = fold(a.countryName)
    let s = 0
    if (code === q) s = 100
    else if (city === q) s = 70
    else if (city.startsWith(q)) s = 60
    else if (q.length === 3 && code.startsWith(q)) s = 55
    else if (country === q || (q.length >= 4 && country.startsWith(q))) s = 40
    else if (city.split(/[\s-]/).some(w => w.startsWith(q))) s = 36
    else if (name.split(/[\s-]/).some(w => w.startsWith(q))) s = 30
    else if (q.length >= 4 && name.includes(q)) s = 22
    else if (q.length === 2 && code.startsWith(q)) s = 12
    if (!s) continue
    scored.push([s + (a.large ? 8 : 0) + hubRank(a.code), a])
  }
  return scored.sort((x, y) => y[0] - x[0] || x[1].city.localeCompare(y[1].city)).slice(0, limit).map(x => x[1])
}
export const airportOf = (list: Airport[], code?: string | null) => (code ? list.find(a => a.code === code.toUpperCase()) : undefined)
