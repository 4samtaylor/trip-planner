/* Google Maps and Places, kept inside the free monthly caps:
   - only the fields each view needs
   - everything fetched is remembered for the visit (and saved on the doc once you keep a place)
   - photos and opening hours only when you ask for one place
   Tests swap in window.__TP_FAKE_GOOGLE__; nothing else here knows the difference. */
import { importLibrary, setOptions } from '@googlemaps/js-api-loader'
import type { Spot } from './types'

export type G = typeof google
export type LL = { lat: number; lng: number }
declare global { interface Window { __TP_FAKE_GOOGLE__?: any; gm_authFailure?: () => void } }

let loading: Promise<G> | null = null
let loadedKey = ''
let authFailed: (() => void) | null = null
export const loadedMapsKey = () => loadedKey
export function onAuthFailure(fn: () => void) { authFailed = fn }

export function loadGoogle(apiKey: string): Promise<G> {
  if (loading && loadedKey === apiKey) return loading
  if (loading && loadedKey !== apiKey && !window.__TP_FAKE_GOOGLE__) return Promise.reject(new Error('reload'))
  loadedKey = apiKey
  loading = (async () => {
    if (window.__TP_FAKE_GOOGLE__) return window.__TP_FAKE_GOOGLE__ as G
    window.gm_authFailure = () => { authFailed?.() }
    setOptions({ key: apiKey, v: 'weekly' })
    await Promise.all([importLibrary('maps'), importLibrary('places'), importLibrary('marker'), importLibrary('geometry')])
    return window.google
  })()
  loading.catch(() => { loading = null; loadedKey = '' })
  return loading
}

/* A calm, desaturated look so the indigo route is the loudest thing on the map. Used when there is no Map ID. */
export const MAP_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ saturation: -55 }, { lightness: 8 }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5d6477' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }, { weight: 3 }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dfe6f3' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f7f5ef' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#e6e3dd' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#f0ece2' }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#c3cadb' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#eef0e6' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e1eddc' }] },
  { featureType: 'poi.business', elementType: 'labels.icon', stylers: [{ saturation: -80 }, { lightness: 20 }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#c3cadb' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#18203a' }] },
]
export const MAP_STYLE_DARK: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#1a2237' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#a3aac0' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0e1322' }, { weight: 3 }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1730' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#283150' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#1c2542' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1b2c33' }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#3a4568' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#3a4568' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#eef0f6' }] },
]

/* ---------- Places (New) ---------- */
/* Two field sets, because fields decide the price of a call.
   RATED is for lists where the rating is the point (hotels, the spot finder). PLAIN is for adding a city or a sight:
   no rating, count or price level, which keeps those calls in the cheaper tier. */
const RATED_FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'priceLevel', 'primaryType', 'googleMapsURI']
const PLAIN_FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'primaryType', 'googleMapsURI', 'types', 'addressComponents']
const MAX_RESULTS = 10
const PRICE: Record<string, number> = { FREE: 0, INEXPENSIVE: 1, MODERATE: 2, EXPENSIVE: 3, VERY_EXPENSIVE: 4 }
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : undefined)
const coord = (loc: any): LL | undefined => {
  if (!loc) return undefined
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat, lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng
  return typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : undefined
}
const round = (n: number) => Math.round(n * 1e5) / 1e5

export function toSpot(p: any): Spot {
  const ll = coord(p.location)
  const price = typeof p.priceLevel === 'string' ? PRICE[p.priceLevel] : num(p.priceLevel)
  const s: Spot = { placeId: p.id, name: String(p.displayName?.text || p.displayName || '').slice(0, 120) }
  if (ll) { s.lat = round(ll.lat); s.lng = round(ll.lng) }
  if (p.formattedAddress) s.address = String(p.formattedAddress).slice(0, 200)
  if (num(p.rating) != null) s.rating = p.rating
  if (num(p.userRatingCount) != null) s.ratings = p.userRatingCount
  if (price != null) s.price = price
  if (p.googleMapsURI) s.mapsUrl = String(p.googleMapsURI)
  if (p.primaryType) s.type = String(p.primaryType)
  if (p.websiteURI) s.website = String(p.websiteURI)
  if (Array.isArray(p.types)) s.types = p.types
  const country = (p.addressComponents || []).find((c: any) => (c.types || []).includes('country'))
  if (country) s.country = String(country.shortText || country.short_name || '')
  const town = ['locality', 'postal_town', 'administrative_area_level_2', 'administrative_area_level_1'].map(t => (p.addressComponents || []).find((c: any) => (c.types || []).includes(t))).find(Boolean)
  if (town) s.locality = String(town.longText || town.long_name || town.shortText || '').slice(0, 60)
  const sum = p.editorialSummary
  if (sum) s.summary = String(typeof sum === 'string' ? sum : sum.text || '').slice(0, 300)
  const oh = p.regularOpeningHours
  if (oh) {
    if (Array.isArray(oh.weekdayDescriptions)) s.hours = oh.weekdayDescriptions.map((x: any) => String(x))
    if (Array.isArray(oh.periods)) {
      s.open = oh.periods.map((x: any): [number, number, number] => {
        const o = x.open || {}, c = x.close
        const a = (o.hour || 0) * 60 + (o.minute || 0)
        let b = c ? (c.hour || 0) * 60 + (c.minute || 0) : 24 * 60
        if (c && (c.day !== o.day || b <= a)) b += 24 * 60
        return [o.day || 0, a, b]
      })
    }
  }
  return s
}

const memo = new Map<string, Promise<any>>()
/* Remembered for the visit, and across reloads of this tab when `keepKey` is given (list searches). */
function once<T>(key: string, run: () => Promise<T>, keepTab = false): Promise<T> {
  if (!memo.has(key)) {
    let saved: T | undefined
    if (keepTab) try { const raw = sessionStorage.getItem('tp:g:' + key); if (raw) saved = JSON.parse(raw) } catch { /* no storage */ }
    const p = saved !== undefined ? Promise.resolve(saved) : run().then(v => { if (keepTab) try { sessionStorage.setItem('tp:g:' + key, JSON.stringify(v)) } catch { /* full */ } return v })
    memo.set(key, p); p.catch(() => memo.delete(key))
  }
  return memo.get(key) as Promise<T>
}
const k = (c?: LL) => (c ? c.lat.toFixed(3) + ',' + c.lng.toFixed(3) : '')
export let placesCalls = 0   // how many billable requests this visit made, for the curious and for tests

export function textSearch(g: G, o: { query: string; center?: LL; radius?: number; type?: string; max?: number }): Promise<Spot[]> {
  return once(`t|${o.query.toLowerCase()}|${k(o.center)}|${o.radius || ''}|${o.type || ''}`, async () => {
    placesCalls++
    const req: any = { textQuery: o.query, fields: RATED_FIELDS, maxResultCount: Math.min(o.max || MAX_RESULTS, MAX_RESULTS) }
    if (o.type) req.includedType = o.type
    if (o.center) req.locationBias = { center: o.center, radius: o.radius || 5000 }
    const { places } = await (g.maps.places.Place as any).searchByText(req)
    return (places || []).map(toSpot).filter((s: Spot) => s.name)
  }, true)
}
/* Types newer than the rest of the list. If Google refuses them, we ask again without. */
const NEWER_TYPES = ['buddhist_temple', 'shinto_shrine']
/* `anyType` matches a place by any of its types (a temple that is also a tourist attraction), not just its main one. */
export function nearby(g: G, o: { center: LL; radius: number; types: string[]; anyType?: boolean; max?: number; popular?: boolean }): Promise<Spot[]> {
  return once(`n|${k(o.center)}|${o.radius}|${o.types.join(',')}|${o.anyType ? 'a' : 'm'}|${o.popular === false ? 'd' : 'p'}`, async () => {
    const ask = async (types: string[]) => {
      placesCalls++
      const req: any = { fields: RATED_FIELDS, locationRestriction: { center: o.center, radius: o.radius }, [o.anyType ? 'includedTypes' : 'includedPrimaryTypes']: types, maxResultCount: Math.min(o.max || MAX_RESULTS, MAX_RESULTS), rankPreference: o.popular === false ? 'DISTANCE' : 'POPULARITY' }
      const { places } = await (g.maps.places.Place as any).searchNearby(req)
      return (places || []).map(toSpot).filter((s: Spot) => s.name)
    }
    try { return await ask(o.types) }
    catch (e) {
      const older = o.types.filter(t => !NEWER_TYPES.includes(t))
      if (older.length && older.length < o.types.length) return ask(older)
      throw e
    }
  }, true)
}

export type Suggestion = { placeId: string; main: string; secondary: string; types: string[]; raw: any }
export const newToken = (g: G) => new g.maps.places.AutocompleteSessionToken()
/* Each billing session gets a number, so one session's answers are never replayed into another. */
const tokenIds = new WeakMap<object, number>()
let tokenN = 0
const tokenId = (t: any) => { if (!t || typeof t !== 'object') return 0; if (!tokenIds.has(t)) tokenIds.set(t, ++tokenN); return tokenIds.get(t)! }
export function suggest(g: G, input: string, o: { token?: any; center?: LL; types?: string[] } = {}): Promise<Suggestion[]> {
  return once(`a|${tokenId(o.token)}|${input.toLowerCase()}|${(o.types || []).join(',')}|${k(o.center)}`, async () => {
    placesCalls++
    const req: any = { input, sessionToken: o.token }
    if (o.types?.length) req.includedPrimaryTypes = o.types
    if (o.center) req.locationBias = { center: o.center, radius: 50000 }
    const { suggestions } = await (g.maps.places as any).AutocompleteSuggestion.fetchAutocompleteSuggestions(req)
    return (suggestions || []).map((s: any) => s.placePrediction).filter(Boolean).map((p: any) => ({
      placeId: p.placeId, main: String(p.mainText?.text || p.text?.text || ''), secondary: String(p.secondaryText?.text || ''), types: p.types || [], raw: p,
    }))
  })
}
/* One place, with what the "add a place" card needs: where it is and what kind of thing it is. No ratings here.
   `from` is the autocomplete pick, which closes its billing session. */
export function placeBasics(g: G, placeId: string, from?: any): Promise<Spot> {
  return once('b|' + placeId, async () => {
    placesCalls++
    const p = from?.toPlace ? from.toPlace() : new (g.maps.places.Place as any)({ id: placeId })
    await p.fetchFields({ fields: PLAIN_FIELDS })
    return toSpot(p)
  })
}
/* The detail view: opening hours and website too. */
export function placeDetails(g: G, placeId: string): Promise<Spot> {
  return once('d|' + placeId, async () => {
    placesCalls++
    const p = new (g.maps.places.Place as any)({ id: placeId })
    await p.fetchFields({ fields: [...RATED_FIELDS, 'regularOpeningHours', 'websiteURI'] })
    return toSpot(p)
  })
}
/* Photos cost the most, so only on an explicit tap. Google asks that each photo's author is credited beside it. */
export type Photo = { url: string; by: { name: string; uri?: string }[] }
export function placePhotos(g: G, placeId: string, max = 4): Promise<Photo[]> {
  return once('p|' + placeId, async () => {
    placesCalls++
    const p = new (g.maps.places.Place as any)({ id: placeId })
    await p.fetchFields({ fields: ['photos'] })
    return (p.photos || []).slice(0, max).map((ph: any): Photo => ({
      url: ph.getURI({ maxWidth: 640, maxHeight: 480 }),
      by: (ph.authorAttributions || []).map((a: any) => ({ name: String(a.displayName || '').slice(0, 60), uri: /^https:\/\//.test(String(a.uri || '')) ? String(a.uri) : undefined })).filter((a: any) => a.name),
    })).filter((x: Photo) => x.url)
  })
}

/* The "Save a spot" preview: everything the card shows, in one call when you pick a suggestion (which also closes the
   autocomplete billing session). One photo, never stored: photo URLs expire, so only the placeId is kept. */
const PREVIEW_FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'priceLevel', 'primaryType', 'types', 'googleMapsURI', 'websiteURI', 'editorialSummary', 'regularOpeningHours', 'addressComponents', 'photos']
export type Preview = { spot: Spot; photo: Photo | null }
const photoOf = (ph: any, w = 600): Photo | null => {
  if (!ph?.getURI) return null
  const url = ph.getURI({ maxWidth: w })
  return url ? { url, by: (ph.authorAttributions || []).map((a: any) => ({ name: String(a.displayName || '').slice(0, 60), uri: /^https:\/\//.test(String(a.uri || '')) ? String(a.uri) : undefined })).filter((a: any) => a.name) } : null
}
export function placePreview(g: G, placeId: string, from?: any): Promise<Preview> {
  return once('v|' + placeId, async () => {
    placesCalls++
    const p = from?.toPlace ? from.toPlace() : new (g.maps.places.Place as any)({ id: placeId })
    await p.fetchFields({ fields: PREVIEW_FIELDS })
    return { spot: toSpot(p), photo: photoOf((p.photos || [])[0]) }
  })
}
/* One thumbnail for a saved spot. Cached for the tab, by placeId only. */
export function placeThumb(g: G, placeId: string): Promise<Photo | null> {
  return once('th|' + placeId, async () => {
    placesCalls++
    const p = new (g.maps.places.Place as any)({ id: placeId })
    await p.fetchFields({ fields: ['photos'] })
    return photoOf((p.photos || [])[0])
  })
}
/* A spot saved before we kept placeIds: find its id with the cheapest call there is (Text Search, IDs only). */
export function resolvePlaceId(g: G, name: string, city: string, center?: LL): Promise<string | null> {
  return once('id|' + name.toLowerCase() + '|' + city.toLowerCase(), async () => {
    placesCalls++
    const req: any = { textQuery: name + (city && city !== 'Somewhere' ? ' ' + city : ''), fields: ['id'], maxResultCount: 1 }
    if (center) req.locationBias = { center, radius: 20000 }
    const { places } = await (g.maps.places.Place as any).searchByText(req)
    return places?.[0]?.id ? String(places[0].id) : null
  }, true)
}

/* Is it open at this weekday and minute? null when we don't know. */
export function openAt(s: { open?: [number, number, number][] }, weekday: number | null, minute: number): boolean | null {
  if (!s.open || weekday == null) return null
  if (!s.open.length) return false
  return s.open.some(([d, a, b]) => (d === weekday && minute >= a && minute < b) || (d === (weekday + 6) % 7 && minute + 1440 >= a && minute + 1440 < b))
}
export const priceText = (p?: number) => (p == null ? '' : p === 0 ? 'Free' : '$'.repeat(Math.max(1, Math.min(4, p))))
export const ratingText = (s: { rating?: number; ratings?: number }) => (s.rating ? s.rating.toFixed(1) : '')
export const countText = (n?: number) => (n == null ? '' : n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n))
/* The fields worth keeping on a saved doc. */
export function keep(s: Spot): Partial<Spot> {
  const out: Record<string, any> = {}
  for (const f of ['placeId', 'lat', 'lng', 'address', 'rating', 'ratings', 'price', 'mapsUrl', 'type', 'website', 'summary'] as const) if (s[f] != null && s[f] !== '') out[f] = s[f]
  return out
}
export const mapsLink = (s: { mapsUrl?: string; name: string; placeId?: string; lat?: number; lng?: number }, city?: string) =>
  s.mapsUrl && /^https:\/\//.test(s.mapsUrl) ? s.mapsUrl
    : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.name + (city ? ' ' + city : '')) + (s.placeId ? '&query_place_id=' + encodeURIComponent(s.placeId) : '')
