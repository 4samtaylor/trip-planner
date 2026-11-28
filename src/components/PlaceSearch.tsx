/* "Add a place": the search box over the map, and the card for whatever you found or tapped. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, MapPin, Plus, Search, X } from 'lucide-react'
import { useStore } from '../store'
import { CANDS, candOf } from '../lib/expert'
import { mapsLink, newToken, placeBasics, suggest } from '../lib/gmaps'
import type { Suggestion } from '../lib/gmaps'
import { hasPt, km } from '../lib/geo'
import type { Spot } from '../lib/types'
import { Rating } from './ui'

const REGION = ['locality', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'colloquial_area', 'country', 'postal_town', 'sublocality', 'sublocality_level_1', 'island', 'archipelago', 'neighborhood', 'political']
export const isRegion = (s: { types?: string[]; type?: string }) => [...(s.types || []), s.type || ''].some(t => REGION.includes(t))
/* Our own kinds, guessed from Google's. */
export function kindOf(s: { type?: string; types?: string[] }): string {
  const t = [s.type || '', ...(s.types || [])].join(' ')
  if (/restaurant|cafe|bakery|food|coffee|meal/.test(t)) return 'Food'
  if (/bar|night_club|pub/.test(t)) return 'Nightlife'
  if (/museum|histor|temple|shrine|church|castle|monument|place_of_worship/.test(t)) return 'Historic'
  if (/park|natural|garden|beach|mountain|hiking/.test(t)) return 'Nature'
  if (/lodging|hotel/.test(t)) return 'Hotel'
  if (/store|shopping|market/.test(t)) return 'Shopping'
  if (/spa|onsen|hot_spring/.test(t)) return 'Onsen'
  if (/amusement|aquarium|zoo|theater|stadium/.test(t)) return 'Experience'
  return 'Sight'
}

export function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

export type Found = { spot: Spot; region: boolean }

export function FoundCard({ found, onClose }: { found: Found; onClose: () => void }) {
  const s = useStore()
  const sp = found.spot
  const on = s.stops.find(x => x.city.toLowerCase() === sp.name.toLowerCase() || (!!sp.placeId && x.placeId === sp.placeId))
  /* An attraction files under the closest stop. Over 150 km from everything, it waits for a place of its own. */
  const near = useMemo(() => {
    if (!hasPt(sp)) return null
    const best = s.stops.map(st => ({ st, p: s.ptOf(st) })).filter(x => x.p).map(x => ({ st: x.st, d: km(x.p!, sp) })).sort((a, b) => a.d - b.d)[0]
    return best && best.d <= 150 ? best : null
  }, [sp, s.stops, s.ptOf]) // eslint-disable-line react-hooks/exhaustive-deps
  const addStop = () => { s.addStop(sp.name, { spot: sp }); onClose() }
  const saveIdea = async () => {
    const city = found.region ? sp.name : near?.st.city || 'Somewhere'
    const id = await s.addPlace({ name: sp.name, city, type: found.region ? 'Day trip' : kindOf(sp), spot: sp })
    if (id) s.notify(near && !found.region ? 'Saved as an idea in ' + near.st.city + ', with your yes.' : 'Saved as an idea, with your yes.', () => { void s.erase('places/' + id) })
    onClose()
  }
  return <div className="found" role="region" aria-label={sp.name}>
    <button type="button" className="icon-btn sm found-x" aria-label="Close" onClick={onClose}><X size={16} /></button>
    <p className="found-k">{found.region ? 'Place' : kindOf(sp)}{near && !on ? ' · ' + (near.d < 1 ? 'in ' : Math.round(near.d) + ' km from ') + near.st.city : ''}</p>
    <h3>{sp.name}</h3>
    {sp.address && <p className="found-a">{sp.address}</p>}
    <p className="found-m"><Rating s={sp} /><a href={mapsLink(sp)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Open in Google Maps</a></p>
    {on ? <div className="found-b"><button type="button" className="btn pri" onClick={() => { s.go({ name: 'stop', id: on.id }); onClose() }}>{on.city} is Place {s.stops.indexOf(on) + 1}. Open it</button></div>
      : found.region ? <div className="found-b">
        <button type="button" className="btn pri" disabled={!s.canEdit} onClick={addStop}><Plus size={15} aria-hidden />Add {sp.name} to the trip</button>
        <button type="button" className="btn" disabled={!s.canEdit} onClick={saveIdea}>Save as an idea</button>
      </div> : <div className="found-b">
        <button type="button" className="btn pri" disabled={!s.canEdit} onClick={saveIdea}>Save as an idea{near ? ' in ' + near.st.city : ''}</button>
        <button type="button" className="btn" disabled={!s.canEdit} onClick={addStop}>Make it a stop</button>
      </div>}
  </div>
}

export default function PlaceSearch({ onFound }: { onFound: (f: Found | null) => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Suggestion[]>([])
  const [busy, setBusy] = useState(false)
  const [hi, setHi] = useState(0)
  const dq = useDebounced(q.trim(), 300)
  const token = useRef<any>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!g || dq.length < 2) { setList([]); return }
    let on = true
    if (!token.current) token.current = newToken(g)
    setBusy(true)
    suggest(g, dq, { token: token.current, center: s.startPt || undefined }).then(r => {
      if (!on) return
      /* Cities and regions first. A mountain or a museum is welcome too, a little further down. */
      setList(r.slice().sort((a, b) => Number(isRegion(b)) - Number(isRegion(a))).slice(0, 6)); setHi(0)
    }).catch(() => { if (on) setList([]) }).finally(() => { if (on) setBusy(false) })
    return () => { on = false }
  }, [g, dq]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', out)
    return () => document.removeEventListener('pointerdown', out)
  }, [open])
  /* With no map search, the names we know still work, and anything typed can be added as it is. */
  const local = useMemo(() => (!g && dq.length >= 2 && s.japan ? CANDS.filter(c => c.city.toLowerCase().startsWith(dq.toLowerCase())).slice(0, 4) : []), [g, dq, s.japan])
  const typed = !g && dq.length >= 2 && !local.some(c => c.city.toLowerCase() === dq.toLowerCase())
  const rows = (g ? list.length : local.length + (typed ? 1 : 0))
  const pick = async (x: Suggestion) => {
    if (!g) return
    setOpen(false); setQ('')
    try { const spot = await placeBasics(g, x.placeId, x.raw); token.current = null; onFound({ spot: { ...spot, name: spot.name || x.main }, region: isRegion(spot) || isRegion(x) }) }
    catch { s.notify('Couldn’t look that place up. Try again in a moment.') }
  }
  const addTyped = (name: string) => { const c = candOf(name); s.addStop(c?.city || name.replace(/\b\w/g, m => m.toUpperCase())); setQ(''); setOpen(false) }
  const enter = () => { if (g) { if (list[hi]) void pick(list[hi]) } else if (local[hi]) addTyped(local[hi].city); else if (typed) addTyped(dq) }
  return <div className={'psearch' + (open && dq.length >= 2 ? ' open' : '')} ref={box}>
    <label className="psearch-in">
      <Search size={18} aria-hidden />
      <input value={q} onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} placeholder="Add a place: city, town or region" aria-label="Add a place: city, town or region" disabled={!s.canEdit}
        role="combobox" aria-expanded={open && rows > 0} aria-controls="psearch-list" autoComplete="off" spellCheck={false}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); enter() } else if (e.key === 'Escape') { setOpen(false) } else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(rows - 1, h + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)) } }} />
      {q && <button type="button" className="icon-btn sm" aria-label="Clear" onClick={() => { setQ(''); setList([]) }}><X size={15} /></button>}
    </label>
    {open && dq.length >= 2 && <div className="psearch-pop" id="psearch-list" role="listbox">
      {g ? (list.length ? list.map((x, i) => <button key={x.placeId} type="button" role="option" aria-selected={i === hi} className={'ps-row' + (i === hi ? ' hi' : '')} onMouseEnter={() => setHi(i)} onClick={() => pick(x)}>
        <MapPin size={16} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span>{!isRegion(x) && <em>Idea</em>}
      </button>) : <p className="af-hint">{busy ? 'Searching…' : 'Nothing found for that. Try a city or a region.'}</p>)
        : <>
          {local.map((c, i) => <button key={c.city} type="button" role="option" aria-selected={i === hi} className={'ps-row' + (i === hi ? ' hi' : '')} onMouseEnter={() => setHi(i)} onClick={() => addTyped(c.city)}>
            <MapPin size={16} aria-hidden /><span><b>{c.city}</b><small>{c.vibe}</small></span><em>{c.nightsText}</em></button>)}
          {typed && <button type="button" role="option" aria-selected={hi === local.length} className={'ps-row' + (hi === local.length ? ' hi' : '')} onMouseEnter={() => setHi(local.length)} onClick={() => addTyped(dq)}>
            <Plus size={16} aria-hidden /><span><b>Add “{dq}” to the trip</b><small>By name. Add a Maps key in Settings to search the map.</small></span></button>}
        </>}
    </div>}
  </div>
}
