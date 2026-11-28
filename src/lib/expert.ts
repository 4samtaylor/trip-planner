/* What a friend who has planned many Japan trips knows. All static, so the guide works with no AI at all. */
import type { Length, Season, Slot } from './types'
import { LINE, leg } from './rules'

export type Cand = {
  city: string; lon: number; lat: number
  vibe: string; best: string
  nights: number            // what we'd suggest
  nightsText: string
  kind: 'base' | 'side'     // side: usually a day trip or a stop on the train
  hosts?: string[]          // bases it is an easy day trip from, best first
  sideText?: string
  onWay?: boolean           // a stop on the train, not a day of its own
}
export const CANDS: Cand[] = [
  { city: 'Tokyo', lon: 139.76, lat: 35.68, vibe: 'Neon, food, anime, temples', best: 'First timers, night owls, eaters', nights: 3, nightsText: '3 to 4 nights', kind: 'base' },
  { city: 'Kawaguchiko', lon: 138.76, lat: 35.5, vibe: 'Fuji up close', best: 'Clear mornings, lake views', nights: 1, nightsText: '1 night or a day trip', kind: 'side', hosts: ['Tokyo'], sideText: 'Day trip from Tokyo, about 2h each way' },
  { city: 'Hakone', lon: 139.03, lat: 35.23, vibe: 'Onsen night, Fuji views', best: 'A ryokan stay with dinner', nights: 1, nightsText: '1 night', kind: 'base' },
  { city: 'Kyoto', lon: 135.76, lat: 35.01, vibe: 'Temples, gardens, old streets', best: 'Early walks, tea, quiet evenings', nights: 3, nightsText: '3 nights', kind: 'base' },
  { city: 'Nara', lon: 135.83, lat: 34.68, vibe: 'Deer and the giant Buddha', best: 'An easy half day', nights: 0, nightsText: 'Day trip', kind: 'side', hosts: ['Kyoto', 'Osaka'], sideText: 'Day trip, 45 min from Kyoto or Osaka' },
  { city: 'Osaka', lon: 135.5, lat: 34.7, vibe: 'Street food and nightlife', best: 'A loud, happy last night', nights: 1, nightsText: '1 to 2 nights', kind: 'base' },
  { city: 'Kobe', lon: 135.19, lat: 34.69, vibe: 'Arima onsen town, Kobe beef', best: 'A soak and a steak', nights: 0, nightsText: 'Day trip', kind: 'side', hosts: ['Osaka', 'Kyoto'], sideText: 'Day trip, 25 min from Osaka' },
  { city: 'Kinosaki', lon: 134.81, lat: 35.62, vibe: 'Seven bathhouses in yukata', best: 'Onsen lovers with a spare night', nights: 1, nightsText: '1 night', kind: 'base' },
  { city: 'Himeji', lon: 134.69, lat: 34.82, vibe: 'Japan’s best castle', best: 'A 2 to 3 hour stop on the train', nights: 0, nightsText: 'Stop on the way', kind: 'side', hosts: ['Hiroshima', 'Osaka', 'Kyoto'], sideText: 'Hop off the Shinkansen for 3 hours', onWay: true },
  { city: 'Hiroshima', lon: 132.46, lat: 34.39, vibe: 'Peace Park and okonomiyaki', best: 'History, and a slower pace', nights: 2, nightsText: '2 nights', kind: 'base' },
  { city: 'Miyajima', lon: 132.32, lat: 34.3, vibe: 'The floating torii', best: 'Sunset after the crowds leave', nights: 0, nightsText: 'Day trip or 1 night', kind: 'side', hosts: ['Hiroshima'], sideText: 'Day trip, 30 min from Hiroshima' },
]
export const candOf = (city: string) => CANDS.find(c => c.city.toLowerCase() === city.trim().toLowerCase())
/* Small names that belong to a bigger candidate, for filing ideas. */
export const ALIASES: Record<string, string> = { arima: 'Kobe', fuji: 'Kawaguchiko', 'mt. fuji': 'Kawaguchiko', odawara: 'Hakone', arashiyama: 'Kyoto', gion: 'Kyoto', fushimi: 'Kyoto', shinjuku: 'Tokyo', shibuya: 'Tokyo', asakusa: 'Tokyo', akihabara: 'Tokyo', ueno: 'Tokyo', harajuku: 'Tokyo', ginza: 'Tokyo', dotonbori: 'Osaka', namba: 'Osaka', umeda: 'Osaka', itsukushima: 'Miyajima' }

export const LENGTHS: { id: Length; title: string; sub: string; nights: number | null; pick?: boolean }[] = [
  { id: 'short', title: '5 to 6 days', sub: 'Two bases. Tokyo and Kyoto, done well.', nights: 5 },
  { id: 'long', title: '8 to 10 days', sub: 'Room for Hiroshima and an onsen night.', nights: 9, pick: true },
  { id: '2w', title: 'Two weeks', sub: 'Slow down. Add Kinosaki or a second onsen.', nights: 13 },
]
export const LENGTH_WHY = 'Under a week, every hotel change eats a big share of the trip. At 8 to 10 days you can go west of Kyoto without rushing.'

export const SEASONS: { id: Season; title: string; when: string; sub: string; pick?: boolean }[] = [
  { id: 'spring', title: 'Spring', when: 'Late Mar to mid Apr', sub: 'Sakura. Beautiful, busy and pricey.' },
  { id: 'summer', title: 'Early summer', when: 'May to June', sub: 'Green and calm. June is rainy.' },
  { id: 'autumn', title: 'Autumn', when: 'Late Oct to Nov', sub: 'Red leaves, clear cool days.', pick: true },
  { id: 'winter', title: 'Winter', when: 'Dec to Feb', sub: 'Quiet and cheap. Snow at the onsen.' },
]
export const SEASON_WHY = 'Autumn has the steadiest weather and thinner crowds than sakura season. Kyoto peaks in the second half of November.'
export const SEASON_NOTE: Record<Season, string> = {
  spring: 'Book Kyoto 4 months out. Sakura week sells out first.',
  summer: 'Pack a small umbrella. Hydrangeas are at their best.',
  autumn: 'Kyoto fills up in late November. Book it first.',
  winter: 'Short days. Plan outdoor sights before 4pm.',
}

/* Suggested cores, in travel order. [city, nights]. Side trips ride along with their base. */
export const CORES: Record<'short' | 'long' | '2w', { stops: [string, number][]; sides: string[] }> = {
  short: { stops: [['Tokyo', 3], ['Kyoto', 2]], sides: ['Nara'] },
  long: { stops: [['Tokyo', 3], ['Hakone', 1], ['Kyoto', 3], ['Hiroshima', 2], ['Osaka', 1]], sides: ['Nara', 'Himeji', 'Miyajima'] },
  '2w': { stops: [['Tokyo', 4], ['Hakone', 1], ['Kyoto', 4], ['Kinosaki', 1], ['Hiroshima', 2], ['Osaka', 2]], sides: ['Nara', 'Himeji', 'Miyajima', 'Kawaguchiko'] },
}
export const coreFor = (len?: Length | null, nights?: number | null) => {
  if (len === 'short' || len === 'long' || len === '2w') return CORES[len]
  if (nights != null) return nights <= 6 ? CORES.short : nights <= 11 ? CORES.long : CORES['2w']
  return CORES.long
}

export type Area = { name: string; why: string; pick?: boolean }
export const AREAS: Record<string, Area[]> = {
  Tokyo: [
    { name: 'Shinjuku', why: 'Best trains, and the bars are downstairs.', pick: true },
    { name: 'Asakusa or Ueno', why: 'Calmer and cheaper, near the temples.' },
    { name: 'Shibuya or Harajuku', why: 'Shopping and energy on your doorstep.' },
  ],
  Kyoto: [
    { name: 'Gion or Kawaramachi', why: 'Walk to dinner and the old streets at night.', pick: true },
    { name: 'Kyoto Station', why: 'Easiest for Nara, Fushimi Inari and your train out.' },
  ],
  Osaka: [
    { name: 'Namba', why: 'Dotonbori is a 5 minute walk.', pick: true },
    { name: 'Umeda', why: 'Next to the trains. Quieter at night.' },
  ],
  Hiroshima: [
    { name: 'Hondori or Peace Park', why: 'Walk to the park and to okonomiyaki.', pick: true },
    { name: 'Hiroshima Station', why: 'Quickest for Miyajima and the Shinkansen.' },
  ],
  Hakone: [
    { name: 'Gora ryokan', why: 'Up in the hills, on the loop. The classic night.', pick: true },
    { name: 'Hakone-Yumoto', why: 'First stop from Tokyo. Easiest with bags.' },
  ],
  Kinosaki: [{ name: 'On the willow canal', why: 'Every bathhouse is a short walk in your yukata.', pick: true }],
  Kawaguchiko: [{ name: 'North shore of the lake', why: 'Fuji out of your window at sunrise.', pick: true }],
  Miyajima: [{ name: 'Near the ferry pier', why: 'See the torii lit up after the last day boat.', pick: true }],
}
/* Roughly where each neighbourhood is, so the map can draw it. */
export const AREA_PTS: Record<string, [number, number]> = {
  'Shinjuku': [35.6909, 139.7003], 'Asakusa or Ueno': [35.7121, 139.7867], 'Shibuya or Harajuku': [35.6640, 139.7020],
  'Gion or Kawaramachi': [35.0042, 135.7726], 'Kyoto Station': [34.9858, 135.7588],
  'Namba': [34.6659, 135.5013], 'Umeda': [34.7055, 135.4983],
  'Hondori or Peace Park': [34.3930, 132.4570], 'Hiroshima Station': [34.3976, 132.4753],
  'Gora ryokan': [35.2497, 139.0477], 'Hakone-Yumoto': [35.2326, 139.1050],
  'On the willow canal': [35.6258, 134.8114], 'North shore of the lake': [35.5176, 138.7519], 'Near the ferry pier': [34.2996, 132.3218],
}
export const STAY_TIP: Record<string, string> = {
  Hakone: 'Pick a ryokan with dinner and breakfast included. Book 3 months out.',
  Kyoto: 'Kyoto fills first. Book as soon as your dates are set.',
  Tokyo: 'Stay within a 5 minute walk of a JR Yamanote station.',
  Kinosaki: 'A ryokan stay includes a pass to all seven baths.',
}

/* A verdict on the number of nights in a place. tone: ok, warn. */
export function nightsAdvice(city: string, n: number): { text: string; tone: 'ok' | 'warn' } {
  const c = city.toLowerCase()
  const ok = (text: string) => ({ text, tone: 'ok' as const }), warn = (text: string) => ({ text, tone: 'warn' as const })
  if (c === 'tokyo') return n < 3 ? warn('Tokyo deserves 3. Day one is mostly jet lag.') : n <= 4 ? ok('Right for a first visit.') : ok('Plenty. Room for a Kamakura or Nikko day.')
  if (c === 'hakone') return n === 1 ? ok('1 night is perfect. Arrive by 3pm for the bath.') : warn('Lovely and slow, but it costs a Kyoto day.')
  if (c === 'kyoto') return n < 3 ? warn('Kyoto deserves 3, more so with a Nara day.') : n <= 4 ? ok('Right. One day east, one west, one for Nara.') : ok('Generous. You can take it slowly.')
  if (c === 'osaka') return n === 1 ? ok('1 night is enough for Dotonbori.') : n === 2 ? ok('2 nights fits USJ or a Nara day.') : warn('A lot for Osaka. Kyoto is 30 min away.')
  if (c === 'hiroshima') return n < 2 ? warn('Tight. Peace Park and Miyajima want a day each.') : n === 2 ? ok('Right. One day for the city, one for Miyajima.') : ok('Relaxed. Consider a night on Miyajima.')
  if (c === 'kinosaki') return n === 1 ? ok('1 night. The baths are the point.') : warn('2 nights is a lot of bathing.')
  if (c === 'miyajima') return n === 1 ? ok('Magic once the day trippers leave.') : warn('1 night is plenty on the island.')
  if (c === 'kawaguchiko') return n === 1 ? ok('1 night gives you a sunrise shot at Fuji.') : warn('1 night is usually enough.')
  return n <= 2 ? ok('A short stop.') : ok('A long stay.')
}

/* ---------- route order ---------- */
export type Fly = { id: string; flyIn: string; flyOut: string; title: string; sub: string; pick?: boolean }
export const FLIGHTS: Fly[] = [
  { id: 'open', flyIn: 'Tokyo', flyOut: 'Osaka', title: 'Into Tokyo, home from Osaka', sub: 'No backtracking. Saves half a day and about ¥14,000.', pick: true },
  { id: 'round', flyIn: 'Tokyo', flyOut: 'Tokyo', title: 'Round trip to Tokyo', sub: 'Often the cheapest fare. Adds a 2h30 ride back.' },
  { id: 'reverse', flyIn: 'Osaka', flyOut: 'Tokyo', title: 'Into Osaka, home from Tokyo', sub: 'Same route backwards. End with the big city.' },
]
export const ROUTE_WHY = 'An open-jaw ticket usually costs about the same as a round trip, and you never ride the same track twice.'
const lineIdx = (c: string) => { const i = LINE.findIndex(x => x.toLowerCase() === c.toLowerCase()); return i < 0 ? 99 : i }
/* East to west along the line. If you fly home from Osaka, Osaka goes last, after anything further west. */
export function bestOrder(cities: string[], flyIn = 'Tokyo', flyOut = 'Osaka'): string[] {
  const out = cities.slice().sort((a, b) => lineIdx(a) - lineIdx(b) || a.localeCompare(b))
  const lc = (s: string) => s.toLowerCase()
  if (lc(flyIn) === 'osaka') {
    /* Land in Osaka, go west first, then come back east and finish in Tokyo. */
    const o = lineIdx('Osaka')
    const west = out.filter(c => lineIdx(c) > o), east = out.filter(c => lineIdx(c) < o).reverse()
    return [...out.filter(c => lc(c) === 'osaka'), ...west, ...east]
  }
  if (lc(flyOut) === 'osaka') {
    const i = out.findIndex(c => lc(c) === 'osaka')
    if (i >= 0 && i < out.length - 1) { out.splice(i, 1); out.push('Osaka') }
  }
  return out
}
/* The base a side trip should hang off, given the stops on the route. */
export function hostFor(city: string, stopCities: string[]): string | null {
  const c = candOf(city)
  const has = (x: string) => stopCities.some(s => s.toLowerCase() === x.toLowerCase())
  for (const h of c?.hosts || []) if (has(h)) return h
  return null
}

/* "2h15" or "45m": the short form for the map. */
export function legShort(a: string, b: string): string | null {
  const l = leg(a, b)
  if (!l) return null
  const h = l.match(/~?(\d+h\d*)/)
  if (h) return h[1]
  const r = l.match(/(\d+) to (\d+) min/)
  if (r) return r[1] + ' to ' + r[2] + 'm'
  const m = l.match(/~?(\d+) ?min/)
  return m ? m[1] + 'm' : null
}

/* ---------- slots ---------- */
export const SLOTS: { id: Slot; label: string; meal?: boolean }[] = [
  { id: 'bfast', label: 'Breakfast', meal: true }, { id: 'am', label: 'Morning' }, { id: 'lunch', label: 'Lunch', meal: true },
  { id: 'pm', label: 'Afternoon' }, { id: 'dinner', label: 'Dinner', meal: true }, { id: 'eve', label: 'Night' },
]
export const slotLabel = (s?: string | null) => SLOTS.find(x => x.id === s)?.label || 'Morning'
/* Things we know about specific places: the best slot, and hard limits. */
export const PLACE_SLOT: Record<string, Slot> = {
  p07: 'bfast', p24: 'lunch', p32: 'lunch', p30: 'dinner', p31: 'dinner', p40: 'lunch', p41: 'dinner', p42: 'dinner', p44: 'lunch', p08: 'pm',
  p10: 'dinner', p11: 'eve', p25: 'dinner', p33: 'eve', p23: 'eve', p17: 'am', p21: 'am', p04: 'pm', p01: 'am', p38: 'am', p43: 'pm', p16: 'dinner',
}
export const ONLY_SLOT: Record<string, { slots: Slot[]; text: string }> = {
  p41: { slots: ['dinner', 'eve'], text: 'Hassho is dinner only' },
  p07: { slots: ['bfast', 'am', 'lunch'], text: 'Tsukiji stalls close by early afternoon' },
  p11: { slots: ['dinner', 'eve'], text: 'Golden Gai opens after dark' },
  p10: { slots: ['dinner', 'eve'], text: 'Omoide Yokocho comes alive at night' },
}
export const PLACE_TIP: Record<string, string> = {
  p17: 'Go at sunrise. By 9am the gates are packed.',
  p21: 'Be there before 8am.',
  p04: 'Book the sunset slot the day tickets open.',
  p06: 'Tickets sell out in minutes on the 10th.',
  p43: 'Check the tide times. High tide is the floating view.',
  p38: 'Give it a quiet half day. Plan something gentle after.',
}
export function slotForType(type: string): Slot {
  if (type === 'Food') return 'lunch'
  if (type === 'Nightlife') return 'eve'
  if (type === 'Onsen') return 'pm'
  if (type === 'Hotel') return 'dinner'
  return 'am'
}
/* Old plans used am, pm and eve only. They still read fine. */
export const normSlot = (s?: string | null): Slot => (SLOTS.some(x => x.id === s) ? (s as Slot) : 'am')

export const LUGGAGE_TIP = 'Send your big bags ahead from the hotel front desk (about ¥2,500 a bag, arrives next day). Travel with a day pack.'

/* The season a month falls in, using the same four cards. */
export function seasonOfMonth(m: number): Season {
  return m >= 3 && m <= 4 ? 'spring' : m >= 5 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'
}

/* ---------- v4: beyond Japan ---------- */
/* Neighbourhood advice when we know nothing about the city. */
export const GENERIC_AREAS: Area[] = [
  { name: 'City centre', why: 'Walk to most things. Easiest for a short stay.', pick: true },
  { name: 'Near the station', why: 'Simple arrivals and day trips. Often better value.' },
]
export const areasFor = (city: string): Area[] => AREAS[city] || GENERIC_AREAS

/* What to look for in each part of the day. Types are Google place types; chips run a text search. */
export type FindChip = { label: string; types?: string[]; text?: string }
export type SlotFind = { types: string[]; anyType?: boolean; ideaTypes: string[]; minute: number; noun: string; chips: FindChip[] }
/* Sights are matched on any of a place's types, so a shrine filed under "place of worship" still shows up. All are Places (New) Table A types. */
const SIGHT_TYPES = ['tourist_attraction', 'museum', 'park', 'historical_landmark', 'buddhist_temple', 'shinto_shrine', 'hindu_temple', 'church', 'art_gallery', 'garden']
const JP_FOOD: FindChip[] = [{ label: 'Ramen', types: ['ramen_restaurant'] }, { label: 'Sushi', types: ['sushi_restaurant'] }, { label: 'Izakaya', text: 'izakaya' }, { label: 'Yakitori', text: 'yakitori' }, { label: 'Tempura', text: 'tempura' }]
const ANY_FOOD: FindChip[] = [{ label: 'Local food', text: 'local food restaurant' }, { label: 'Seafood', types: ['seafood_restaurant'] }, { label: 'Italian', types: ['italian_restaurant'] }, { label: 'Vegetarian', types: ['vegetarian_restaurant'] }]
const SIGHTS = ['Historic', 'Sight', 'Nature', 'Experience', 'Onsen', 'Shopping', 'Day trip']
export function slotFind(slot: Slot, japan: boolean): SlotFind {
  const sights: FindChip[] = [{ label: japan ? 'Temples and shrines' : 'Landmarks', text: japan ? 'temples and shrines' : 'landmarks' }, { label: 'Museums', types: ['museum'] }, { label: 'Parks and gardens', types: ['park'] }, { label: 'Shopping', text: 'shopping street' }]
  switch (slot) {
    case 'bfast': return { types: ['cafe', 'bakery', 'breakfast_restaurant', 'coffee_shop'], ideaTypes: ['Food'], minute: 8 * 60 + 30, noun: 'breakfast spots', chips: [{ label: 'Coffee', types: ['coffee_shop'] }, { label: 'Bakery', types: ['bakery'] }, { label: 'Full breakfast', types: ['breakfast_restaurant'] }] }
    case 'lunch': return { types: ['restaurant'], ideaTypes: ['Food'], minute: 12 * 60 + 30, noun: 'lunch spots', chips: japan ? JP_FOOD : ANY_FOOD }
    case 'dinner': return { types: ['restaurant'], ideaTypes: ['Food', 'Nightlife'], minute: 19 * 60, noun: 'dinner spots', chips: japan ? JP_FOOD : ANY_FOOD }
    case 'eve': return { types: ['bar', 'night_club'], ideaTypes: ['Nightlife'], minute: 21 * 60 + 30, noun: 'places for the night', chips: [{ label: 'Cocktails', text: 'cocktail bar' }, { label: japan ? 'Sake and whisky' : 'Wine bars', text: japan ? 'sake bar' : 'wine bar' }, { label: 'Live music', text: 'live music' }] }
    case 'pm': return { types: SIGHT_TYPES, anyType: true, ideaTypes: SIGHTS, minute: 15 * 60, noun: 'things to see', chips: sights }
    default: return { types: SIGHT_TYPES, anyType: true, ideaTypes: SIGHTS, minute: 10 * 60 + 30, noun: 'things to see', chips: sights }
  }
}
/* Rating that respects the crowd: 4.9 from 12 people sits below 4.6 from 3,000. */
export const weighted = (s: { rating?: number; ratings?: number }) => { const v = s.ratings || 0, r = s.rating || 0, m = 150, c = 4.0; return (v / (v + m)) * r + (m / (v + m)) * c }
