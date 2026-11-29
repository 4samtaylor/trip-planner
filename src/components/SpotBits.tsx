/* Smart "Save a spot" (search, preview, the nearest stop) and spot photos (a thumbnail, and a detail sheet).
   Photos are fetched when shown and never stored: Google's photo URLs expire, so a spot keeps only its placeId. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Globe, MapPin } from 'lucide-react'
import { useStore } from '../store'
import { mapsLink, newToken, textSearch, placeDetails, placePhotos, placePreview, placeThumb, priceText, resolvePlaceId, suggest } from '../lib/gmaps'
import type { Photo, Preview, Suggestion } from '../lib/gmaps'
import { hasPt, km } from '../lib/geo'
import { cityKeyOf, legsOf } from '../lib/decide'
import type { Leg6 } from '../lib/decide'
import type { Place, Spot, Stop } from '../lib/types'
import { kindOf, useDebounced } from './PlaceSearch'
import { Rating } from './ui'
import { Sheet } from './Sheets'

/* Big cities are dense: 25 km out of Tokyo is another place. Elsewhere 60 km is still a day out from a stop. */
const DENSE = ['tokyo', 'osaka', 'kyoto', 'yokohama', 'nagoya', 'kobe', 'fukuoka', 'sapporo', 'seoul', 'paris', 'london', 'new york', 'rome', 'barcelona', 'madrid', 'lisbon', 'bangkok', 'singapore', 'hong kong', 'taipei']
export const nearLimit = (city: string) => (DENSE.includes(city.toLowerCase()) ? 25 : 60)
/* "hike Mount Fuji" searches for "Mount Fuji". */
export const searchText = (t: string) => t.trim().replace(/^(?:go\s+|to\s+)?(?:hike|hiking|climb|visit|see|eat at|eat|drink at|try|walk|walk up|go to|check out|do)\s+(?:the\s+|up\s+)?/i, '').trim()

export type Nearest = { st: Stop; d: number; near: boolean } | null
export function useNearest(sp: { lat?: number; lng?: number } | null): Nearest {
  const s = useStore()
  return useMemo(() => {
    if (!sp || !hasPt(sp)) return null
    const best = s.stops.map(st => ({ st, p: s.ptOf(st) })).filter(x => x.p).map(x => ({ st: x.st, d: km(x.p!, sp as any) })).sort((a, b) => a.d - b.d)[0]
    return best ? { ...best, near: best.d <= nearLimit(best.st.city) } : null
  }, [sp, s.stops, s.ptOf]) // eslint-disable-line react-hooks/exhaustive-deps
}
const kmText = (d: number) => (d < 1 ? 'in town' : Math.round(d) + ' km')

/* The suggestions under the name box. Picking one gives a preview; nothing is saved until Save. */
export function SpotSuggest({ text, onPick }: { text: string; onPick: (p: Preview) => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const q = useDebounced(searchText(text), 300)
  const [list, setList] = useState<Suggestion[]>([])
  const token = useRef<any>(null)
  const [busy, setBusy] = useState('')
  useEffect(() => {
    if (!g || q.length < 3 || /^https:\/\//.test(q)) { setList([]); return }
    let on = true
    if (!token.current) token.current = newToken(g)
    suggest(g, q, { token: token.current, center: s.startPt || undefined }).then(r => { if (on) setList(r.slice(0, 4)) }).catch(() => { if (on) setList([]) })
    return () => { on = false }
  }, [g, q]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!g || !list.length) return null
  const pick = async (x: Suggestion) => {
    setBusy(x.placeId)
    try { const p = await placePreview(g, x.placeId, x.raw); token.current = null; onPick({ ...p, spot: { ...p.spot, name: p.spot.name || x.main } }) }
    catch { s.notify('Couldn’t look that up. Try again in a moment.') }
    finally { setBusy('') }
  }
  return <div className="sp-sug" role="listbox" aria-label="Places that match" data-sp-sug>
    {list.map(x => <button key={x.placeId} type="button" role="option" aria-selected={false} className="ps-row" disabled={!!busy} onClick={() => void pick(x)}>
      <MapPin size={16} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span>{busy === x.placeId && <em>…</em>}
    </button>)}
  </div>
}

export function PhotoCredit({ ph }: { ph: Photo }) {
  if (!ph.by.length) return null
  return <span className="ph-by">Photo: {ph.by.map((a, i) => <span key={i}>{i > 0 && ', '}{a.uri ? <a href={a.uri} target="_blank" rel="noopener noreferrer">{a.name}</a> : a.name}</span>)}</span>
}

/* The preview card, before anything is saved. */
export function SpotPreview({ pv, preset, onBack, onDone }: { pv: Preview; preset?: string; onBack: () => void; onDone: () => void }) {
  const s = useStore()
  const sp = pv.spot
  const nearest = useNearest(sp)
  const choices = [...new Set(s.stops.map(x => x.city))]
  const [city, setCity] = useState<string>(preset || (nearest?.near ? nearest.st.city : '') || '')
  const [busy, setBusy] = useState(false)
  const kind = kindOf(sp)
  const today = sp.hours?.[(new Date().getDay() + 6) % 7]
  const save = async (c: string, type = kind, say = '') => {
    if (busy) return
    setBusy(true)
    const id = await s.addPlace({ name: sp.name, city: c || 'Somewhere', type, spot: sp })
    setBusy(false)
    if (!id) return
    /* Saved to Kyoto · View in Days · Undo. You stay where you saved from. */
    const st = s.stops.find(x => x.city === c)
    s.notify(say || (c && c !== 'Somewhere' ? 'Saved to ' + c : 'Saved. It’ll wait until it has a stop.'), () => { void s.erase('places/' + id) }, st ? { label: 'View in Days', run: () => s.go({ name: 'days', id: st.id }) } : undefined, 6000)
    onDone()
  }
  /* A place of its own: suggest the route with it added where it adds the least travel. */
  const town = sp.locality && sp.locality.toLowerCase() !== (nearest?.st.city || '').toLowerCase() ? sp.locality : ''
  const addStop = async () => {
    if (!town || busy) return
    const locked = s.decOf('route').locked
    const base: Leg6[] = locked ? legsOf(locked) : s.stops.map(st => { const p = s.ptOf(st); return { cityKey: st.id, name: st.city, nights: Number(st.nights) || 1, ...(p ? { lat: p.lat, lng: p.lng } : {}) } })
    const leg: Leg6 = { cityKey: cityKeyOf(town), name: town, nights: 1, ...(hasPt(sp) ? { lat: sp.lat, lng: sp.lng } : {}) }
    const legs = insertLeast(base, leg)
    setBusy(true)
    const pid = await s.propose('route', { legs }, { parent: locked?.id || null, note: 'For ' + sp.name })
    const id = pid ? await s.addPlace({ name: sp.name, city: town, type: kind, spot: sp }) : null
    setBusy(false)
    if (!pid) return
    s.notify(s.pids.length > 1 ? 'Suggested ' + town + ' as a stop. ' + sp.name + ' is saved there.' : town + ' is on the route, with ' + sp.name + '.', id ? () => { void s.erase('places/' + id) } : undefined)
    onDone()
  }
  const where = s.trip.dest?.name || (s.japan ? 'Japan' : 'the trip')
  return <div className="spv" data-spot-preview>
    {pv.photo && <figure className="spv-ph"><img src={pv.photo.url} alt="" loading="lazy" draggable={false} /><figcaption><PhotoCredit ph={pv.photo} /></figcaption></figure>}
    <div className="spv-b">
      <p className="spv-k">{kind}{sp.price != null ? ' · ' + priceText(sp.price) : ''}</p>
      <h3>{sp.name}</h3>
      <Rating s={sp} />
      {sp.summary && <p className="spv-sum">{sp.summary}</p>}
      {sp.address && <p className="spv-a">{sp.address}</p>}
      {today && <p className="spv-h">Today: {today.replace(/^\w+:\s*/, '')}</p>}
      <p className="spv-l">
        {sp.website && /^https:\/\//.test(sp.website) && <a href={sp.website} target="_blank" rel="noopener noreferrer"><Globe size={13} aria-hidden />Website</a>}
        <a href={mapsLink(sp)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Google Maps</a>
      </p>
    </div>
    {nearest && nearest.near && <p className="spv-near" data-near>Near {nearest.st.city} · {kmText(nearest.d)}</p>}
    {nearest && !nearest.near && <div className="spv-far" data-far>
      <p>Not near any stop on your route. Closest: {nearest.st.city} ({Math.round(nearest.d)} km)</p>
      <div className="spv-opts">
        <button type="button" className="btn sm" disabled={busy || !s.canEdit} onClick={() => void save(nearest.st.city, 'Day trip', 'Saved as a day trip from ' + nearest.st.city + '.')}>Add as a day trip from {nearest.st.city}</button>
        {town && <button type="button" className="btn sm" disabled={busy || !s.canEdit} onClick={() => void addStop()}>Add {town} as a stop</button>}
        <button type="button" className="btn sm" disabled={busy || !s.canEdit} onClick={() => void save('Somewhere')}>Save to Somewhere in {where}</button>
      </div>
    </div>}
    {choices.length > 0 && <div className="cap-city">
      <span className="fl-t">Stop</span>
      <div className="chips">{choices.map(c => <button key={c} type="button" className={'chip' + (city === c ? ' on' : '')} aria-pressed={city === c} onClick={() => setCity(c)}>{c}</button>)}
        <button type="button" className={'chip' + (!city ? ' on' : '')} aria-pressed={!city} onClick={() => setCity('')}>Not sure yet</button></div>
    </div>}
    <div className="g-actions">
      <button type="button" className="btn pri" disabled={busy || !s.canEdit} onClick={() => void save(city)} data-save>Save{city ? ' to ' + city : ''}</button>
      <button type="button" className="btn" onClick={onBack}>Back</button>
    </div>
  </div>
}
function insertLeast(ls: Leg6[], l: Leg6): Leg6[] {
  const pt = (x: Leg6) => (typeof x.lat === 'number' && typeof x.lng === 'number' ? { lat: x.lat, lng: x.lng } : null)
  const p = pt(l)
  if (!p || ls.length < 2 || ls.some(x => !pt(x))) return [...ls, l]
  let at = ls.length, best = km(pt(ls[ls.length - 1])!, p)
  for (let j = 1; j < ls.length; j++) { const a = pt(ls[j - 1])!, c = pt(ls[j])!; const extra = km(a, p) + km(p, c) - km(a, c); if (extra < best) { best = extra; at = j } }
  return [...ls.slice(0, at), l, ...ls.slice(at)]
}

/* A spot's photo, loaded when it scrolls into view. A spot saved without a placeId gets one, once. */
export function SpotPhoto({ p, className = '', onOpen }: { p: Place; className?: string; onOpen?: () => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  const [ph, setPh] = useState<Photo | null>(null)
  const [pid, setPid] = useState<string | undefined>(p.placeId)
  const at = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => setPid(p.placeId), [p.placeId])
  useEffect(() => {
    const el = box.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  useEffect(() => {
    if (!g || !seen || p.noPlace) return
    let on = true
    if (pid) placeThumb(g, pid).then(x => { if (on) setPh(x) }).catch(() => { /* no photo */ })
    else {
      const st = s.stops.find(x => x.city === p.city)
      const c = st ? s.ptOf(st) : null
      resolvePlaceId(g, p.name, p.city, c || undefined).then(id => {
        if (!on) return
        if (!s.canEdit) { if (id) setPid(id); return }
        if (id) { setPid(id); void s.write('places/' + p.id, { placeId: id }, { kind: 'resolve', stamp: false }) }
        else void s.write('places/' + p.id, { noPlace: true }, { kind: 'resolve', stamp: false })
      }).catch(() => { /* try again next visit */ })
    }
    return () => { on = false }
  }, [g, seen, pid]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} className={'sphoto' + (ph ? ' on' : '') + (className ? ' ' + className : '')}>
    {/* A tap opens the details; a drag (the vote deck) does not. Images never start a native drag. */}
    {ph && <button type="button" className="sphoto-b" aria-label={'Photos and details: ' + p.name} onPointerDown={e => { at.current = { x: e.clientX, y: e.clientY } }}
      onClick={e => { const a = at.current; if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) > 8) return; e.stopPropagation(); onOpen ? onOpen() : s.setSpotSheet(p.id) }}><img src={ph.url} alt="" loading="lazy" draggable={false} /></button>}
    {ph && <PhotoCredit ph={ph} />}
  </div>
}

/* The detail sheet: more photos (on tap), what it is, website and Maps (reviews). */
export function SpotSheet() {
  const s = useStore()
  const p = s.places.find(x => x.id === s.spotSheet)
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [d, setD] = useState<Spot | null>(null)
  const [more, setMore] = useState<Photo[] | null>(null)
  useEffect(() => { if (g && p?.placeId) placeDetails(g, p.placeId).then(setD).catch(() => { /* fine */ }) }, [g, p?.placeId])
  if (!p) return null
  const sp = { ...p, ...(d || {}), name: p.name } as Spot & Place
  const mine = s.uid ? p.votes?.[s.uid] : null
  const yes = Object.entries(p.votes || {}).filter(([, v]) => v === 'yes').map(([id]) => id)
  return <Sheet title={p.name} onClose={() => s.setSpotSheet(null)} narrow>
    <div className="spsheet" data-spot-sheet>
      <SpotPhoto p={p} className="big" onOpen={() => { if (g && p.placeId && !more) placePhotos(g, p.placeId, 4).then(setMore).catch(() => setMore([])) }} />
      {!more && p.placeId && g && <button type="button" className="link" onClick={() => placePhotos(g, p.placeId!, 4).then(setMore).catch(() => setMore([]))} data-more-photos>More photos</button>}
      {more && <div className="sp-more">{more.slice(1).map((ph, i) => <figure key={i}><img src={ph.url} alt="" loading="lazy" /><figcaption><PhotoCredit ph={ph} /></figcaption></figure>)}</div>}
      <p className="spv-k">{p.type} · {p.city}</p>
      <Rating s={sp} />
      {(p.summary || d?.summary) && <p className="spv-sum">{p.summary || d?.summary}</p>}
      {sp.address && <p className="spv-a">{sp.address}</p>}
      {p.note && <p className="spv-sum">“{p.note}”</p>}
      <p className="spv-l">
        {sp.website && /^https:\/\//.test(sp.website) && <a href={sp.website} target="_blank" rel="noopener noreferrer"><Globe size={13} aria-hidden />Website</a>}
        <a href={mapsLink(sp, p.city)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Google Maps and reviews</a>
      </p>
      {/* One filled button, pinned above the tab bar. */}
      <div className="sbar" data-sbar>
        <span className="sbar-l"><b>{p.city}</b><small>{yes.length ? yes.map(id => (id === s.uid ? 'You' : s.nameOf(id))).join(' and ') + ' want to go' : 'Nobody has said yes yet'}</small></span>
        {mine === 'yes' ? <button type="button" className="btn" disabled={!s.canEdit} onClick={() => s.clearVote(p)} data-take-back>You’re in · Take back</button>
          : <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => s.vote(p, 'yes')}>I’m in</button>}
      </div>
    </div>
  </Sheet>
}

/* What a pasted link is. No third-party page is ever fetched: we read only the link itself. */
export type Pasted = { kind: 'maps'; query: string } | { kind: 'stay'; site: 'airbnb' | 'booking'; name: string; url: string } | null
export function readPaste(text: string): Pasted {
  const t = text.trim()
  if (!/^https:\/\/\S+$/.test(t)) return null
  let u: URL
  try { u = new URL(t) } catch { return null }
  const host = u.hostname.replace(/^www\./, '')
  if (/(^|\.)airbnb\./.test(host)) return { kind: 'stay', site: 'airbnb', name: /\/rooms\/(\d+)/.test(u.pathname) ? 'Airbnb ' + /\/rooms\/(\d+)/.exec(u.pathname)![1] : 'An Airbnb', url: t }
  if (/(^|\.)booking\.com$/.test(host)) { const m = /\/hotel\/[a-z]{2}\/([^./]+)/.exec(u.pathname); return { kind: 'stay', site: 'booking', name: m ? m[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'A hotel', url: t } }
  if (/(^|\.)google\.[a-z.]+$/.test(host) && u.pathname.startsWith('/maps') || /^maps\.google\./.test(host) || host === 'maps.app.goo.gl' || host === 'goo.gl') {
    const place = /\/maps\/place\/([^/@]+)/.exec(u.pathname)?.[1]
    const q = place ? decodeURIComponent(place.replace(/\+/g, ' ')) : u.searchParams.get('q') || u.searchParams.get('query') || ''
    return { kind: 'maps', query: q.trim() }
  }
  return null
}
/* A pasted Booking or Airbnb link: suggest it as the stay for a stop. */
export function PastedStay({ ps, preset, onDone }: { ps: { site: 'airbnb' | 'booking'; name: string; url: string }; preset?: string; onDone: () => void }) {
  const s = useStore()
  const open = s.stops.find(st => !s.decOf('stay:' + st.id).locked)
  const [sid, setSid] = useState(s.stops.find(x => x.city === preset)?.id || open?.id || s.stops[0]?.id || '')
  const [name, setName] = useState(ps.name)
  const st = s.stopMap[sid]
  if (!s.stops.length) return <p className="tip">Lock a route first, then this can be a stay on one of its stops.</p>
  const go = async () => {
    if (!st) return
    const id = await s.propose('stay:' + st.id, { name: name.trim() || ps.name, url: ps.url, kind: ps.site === 'airbnb' ? 'airbnb' : 'hotel' })
    if (id) { s.notify((s.pids.length > 1 ? 'Suggested as the stay in ' : 'The stay in ') + st.city, undefined, { label: 'View', run: () => s.setStep('stays', st.id) }, 6000); onDone() }
  }
  return <div className="spv" data-pasted-stay>
    <p className="spv-k">{ps.site === 'airbnb' ? 'Airbnb' : 'Booking.com'} link</p>
    <label className="fl">Name<input value={name} onChange={e => setName(e.target.value)} maxLength={120} /></label>
    <div className="cap-city"><span className="fl-t">A stay in</span><div className="chips">{s.stops.map(x => <button key={x.id} type="button" className={'chip' + (sid === x.id ? ' on' : '')} aria-pressed={sid === x.id} onClick={() => setSid(x.id)}>{x.city}</button>)}</div></div>
    <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit || !st} onClick={() => void go()}>Suggest as the stay{st ? ' in ' + st.city : ''}</button></div>
  </div>
}
/* A pasted Google Maps link: one Text Search, then the same preview as a typed name. */
export function useMapsPaste(query: string, onPick: (p: Preview) => void): 'idle' | 'busy' | 'none' {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [st, setSt] = useState<'idle' | 'busy' | 'none'>('idle')
  useEffect(() => {
    if (!g || !query) { setSt(query ? 'none' : 'idle'); return }
    let on = true
    setSt('busy')
    textSearch(g, { query, max: 1 }).then(async r => { if (!on) return; if (!r[0]?.placeId) { setSt('none'); return } const p = await placePreview(g, r[0].placeId); if (on) { setSt('idle'); onPick(p) } }).catch(() => { if (on) setSt('none') })
    return () => { on = false }
  }, [g, query]) // eslint-disable-line react-hooks/exhaustive-deps
  return st
}
