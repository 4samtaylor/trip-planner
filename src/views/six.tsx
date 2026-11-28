/* Shared pieces for the v6 Trip tab: drawing a route on the map, the place search sheet, stop pills, the calendar sheet. */
import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { ArrowLeft, MapPin, Search } from 'lucide-react'
import { useStore } from '../store'
import type { Store } from '../store'
import type { Pin, Scene } from '../components/LiveMap'
import MiniRoute from '../components/MiniRoute'
import { SearchSheet, isPhone, useVisualHeight } from '../components/SearchSheet'
import { Calendar } from '../components/FlightBar'
import { useDebounced } from '../components/PlaceSearch'
import { newToken, placeBasics, suggest } from '../lib/gmaps'
import type { Suggestion } from '../lib/gmaps'
import { candOf } from '../lib/expert'
import type { Leg6 } from '../lib/decide'
import type { Spot } from '../lib/types'

export const NAVY = '#1d2b57'
const ptOfLeg = (s: Store, l: Leg6) => (typeof l.lat === 'number' && typeof l.lng === 'number' ? { lat: l.lat, lng: l.lng } : s.ptOf({ city: l.name }))

/* One route on the map: "Tokyo · 4" pins, a dashed line in its author's colour (solid navy once locked), and how long each leg takes. */
export function routeScene(s: Store, legs: Leg6[], o: { key: string; color: string; locked?: boolean; extra?: Pin[]; onPin?: (l: Leg6) => void }): Scene {
  const pts = legs.map(l => ({ l, p: ptOfLeg(s, l) }))
  const pins: Pin[] = []
  pts.forEach(({ l, p }) => { if (p) pins.push({ id: 'r:' + l.cityKey, kind: 'rstop', lat: p.lat, lng: p.lng, title: l.name + ', ' + l.nights + (l.nights === 1 ? ' night' : ' nights'), pill: l.name + ' · ' + l.nights, fill: o.locked ? NAVY : undefined, color: o.color, onClick: o.onPin ? () => o.onPin!(l) : undefined }) })
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    if (!a.p || !b.p) continue
    const info = s.legInfo({ id: a.l.cityKey, city: a.l.name, lat: a.p.lat, lng: a.p.lng, country: a.l.country } as any, { id: b.l.cityKey, city: b.l.name, lat: b.p.lat, lng: b.p.lng, country: b.l.country } as any)
    pins.push({ id: 'leg:' + i, kind: 'leg', lat: (a.p.lat + b.p.lat) / 2, lng: (a.p.lng + b.p.lng) / 2, title: a.l.name + ' to ' + b.l.name + ': ' + info.text, pill: info.guess ? info.short : info.short + ' 🚄' })
  }
  const path = pts.filter(x => x.p).map(x => x.p!)
  return {
    key: o.key, pins: [...pins, ...(o.extra || [])], lines: path.length > 1 ? [{ path, color: o.locked ? NAVY : o.color, dashed: !o.locked }] : [],
    center: s.japan ? { lat: 35.4, lng: 136.6 } : { lat: 25, lng: 10 }, zoom: s.japan ? 6 : 2,
    fallback: <MiniRoute className="t6-mini" stops={legs.map(l => ({ city: l.name, ...(ptOfLeg(s, l) || {}) }))} numbers={legs.length <= 7} />,
  }
}

/* The place search, opened from a tap. The sheet and its field are in the page in the same tick, so a phone keyboard comes up. */
export function useFind() {
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const show = () => { flushSync(() => setOpen(true)); input.current?.focus() }
  return { open, show, close: () => setOpen(false), input }
}
export function FindSheet({ label, hint, types, center, input, onClose, onPick, extra }: {
  label: string; hint: string; types?: string[]; center?: { lat: number; lng: number }; input: React.RefObject<HTMLInputElement | null>; onClose: () => void; onPick: (sp: Spot) => void; extra?: (q: string) => React.ReactNode
}) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 250)
  const [list, setList] = useState<Suggestion[]>([])
  const token = useRef<any>(null)
  useEffect(() => {
    if (!g || dq.length < 2) { setList([]); return }
    let on = true
    if (!token.current) token.current = newToken(g)
    suggest(g, dq, { token: token.current, types, center }).then(r => { if (on) setList(r.slice(0, 8)) }).catch(() => { if (on) setList([]) })
    return () => { on = false }
  }, [g, dq]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (x: Suggestion) => {
    if (!g) return
    try { const sp = await placeBasics(g, x.placeId, x.raw); token.current = null; onPick({ ...sp, name: sp.name || x.main }); onClose() } catch { s.notify('Couldn’t look that place up. Try again in a moment.') }
  }
  const typed = q.trim()
  const rows = <>
    {list.map(x => <button key={x.placeId} type="button" role="option" aria-selected={false} className="af-row" onClick={() => void pick(x)}><MapPin size={15} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span></button>)}
    {!g && typed.length >= 2 && <button type="button" className="af-row" onClick={() => { onPick({ name: typed.replace(/\b\w/g, m => m.toUpperCase()).slice(0, 60), ...(candOf(typed) ? { lat: candOf(typed)!.lat, lng: candOf(typed)!.lon } : {}) }); onClose() }}><Search size={15} aria-hidden /><span><b>Add “{typed}”</b><small>No map search here, so it goes in by name</small></span></button>}
    {extra?.(typed)}
  </>
  if (isPhone()) return <SearchSheet label={label} hint={hint} value={q} onChange={setQ} onClose={onClose} inputRef={input} placeholder={label} listId="find-list">{rows}</SearchSheet>
  /* Desktop: the same list, in flow under the field. */
  return <div className="find-inline" role="dialog" aria-label={label}>
    <div className="find-top"><button type="button" className="icon-btn" aria-label="Back" onClick={onClose}><ArrowLeft size={20} /></button>
      <input ref={input} className="ssheet-in" value={q} onChange={e => setQ(e.target.value)} placeholder={label} aria-label={label} inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false} onKeyDown={e => { if (e.key === 'Escape') onClose() }} /></div>
    <p className="ssheet-hint">{hint}</p>
    <div className="find-list" role="listbox" onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }}>{rows}</div>
  </div>
}

export function StopPills({ value, onPick, mark }: { value: string; onPick: (id: string) => void; mark?: (id: string) => 'ok' | 'dot' | '' }) {
  const s = useStore()
  return <nav className="spills" aria-label="Stops">{s.stops.map(st => { const m = mark?.(st.id) || ''; return <button key={st.id} type="button" className={'spill' + (st.id === value ? ' on' : '') + (m ? ' ' + m : '')} aria-pressed={st.id === value} onClick={() => onPick(st.id)}>{st.city}{m === 'ok' && <i className="spill-ok" aria-label="locked" />}{m === 'dot' && <i className="spill-dot" aria-label="waiting on you" />}</button> })}</nav>
}

/* The calendar, full screen on a phone: one line that says what to do, months that scroll, Done under the thumb. */
export function CalSheet({ title, at, a, b, onDone, onClose }: { title: string; at?: string; a?: string; b?: string; onDone: (a: string, b: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState<[string, string]>([a || '', b || ''])
  useVisualHeight(box)
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev } }, [])
  const done = () => { if (range[0] && range[1]) onDone(range[0], range[1]); onClose() }
  return createPortal(<div className="csheet c6" ref={box} role="dialog" aria-modal="true" aria-label={title} data-cal-sheet>
    <div className="ssheet-top"><button type="button" className="icon-btn" aria-label="Back" onClick={onClose}><ArrowLeft size={22} /></button><b className="csheet-t">{title}</b></div>
    <p className="ssheet-hint">Tap the day you leave, then the day you’re back.</p>
    <Calendar scroll a={a || ''} b={b || ''} at={at} onChange={(x, y) => setRange([x, y])} onClose={done} />
  </div>, document.body)
}
