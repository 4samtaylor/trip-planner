/* A new trip in two screens: where to, and who's coming. Everything else waits for the Trip tab.
   The trip name makes itself ("Japan 2027") and can be changed from My trips. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Copy, MapPin, Search, Share2 } from 'lucide-react'
import { useStore } from '../store'
import LiveMap, { useScene } from './LiveMap'
import type { Scene } from './LiveMap'
import { Toasts } from './bits'
import { useDebounced } from './PlaceSearch'
import { newToken, placeBasics, suggest } from '../lib/gmaps'
import type { Suggestion } from '../lib/gmaps'
import { addDays, today } from '../lib/dates'

/* Enough of the world to start with no map search: a name, its country code, and where to point the map. */
const COUNTRIES: [string, string, number, number][] = [['Japan', 'JP', 36.2, 138.2], ['Italy', 'IT', 42.8, 12.6], ['Portugal', 'PT', 39.6, -8], ['Mexico', 'MX', 23.6, -102.5], ['Iceland', 'IS', 64.9, -18.6], ['Spain', 'ES', 40.2, -3.6], ['France', 'FR', 46.6, 2.4], ['Greece', 'GR', 38.6, 23.2], ['Thailand', 'TH', 15.1, 101], ['South Korea', 'KR', 36.4, 127.9], ['Taiwan', 'TW', 23.7, 121], ['Vietnam', 'VN', 16, 107.8], ['United Kingdom', 'GB', 54, -2.5], ['New Zealand', 'NZ', -41.5, 172.8], ['Australia', 'AU', -25.3, 133.8], ['Peru', 'PE', -9.2, -75], ['Morocco', 'MA', 31.8, -7.1], ['Turkey', 'TR', 39, 35.2]]
const CHIPS = ['Japan', 'Italy', 'Portugal', 'Mexico', 'Iceland']
type Dest = { name: string; placeId?: string; lat?: number; lng?: number; country?: string }

export default function Start() {
  const s = useStore()
  const [stage, setStage] = useState<'where' | 'who'>(s.trip.dest ? 'who' : 'where')
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const field = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 220)
  const [list, setList] = useState<Suggestion[]>([])
  const token = useRef<any>(null)
  /* The tap that opened this screen focused a stand-in field; focus moves here, and a phone keeps its keyboard up. */
  useLayoutEffect(() => { if (stage === 'where') try { field.current?.focus({ preventScroll: true }) } catch { /* fine */ } }, [stage])
  useEffect(() => {
    if (!g || dq.length < 2) { setList([]); return }
    let on = true
    if (!token.current) token.current = newToken(g)
    suggest(g, dq, { token: token.current, types: ['country', 'administrative_area_level_1'] }).then(r => { if (on) setList(r.slice(0, 5)) }).catch(() => { if (on) setList([]) })
    return () => { on = false }
  }, [g, dq])
  const local = dq.length >= 2 ? COUNTRIES.filter(c => c[0].toLowerCase().startsWith(dq.toLowerCase())).slice(0, 4) : []
  const year = addDays(today(), 120).getUTCFullYear()
  const choose = (d: Dest | null) => {
    if (!s.guard()) return
    void s.setTrip({ dest: d, ...(s.trip.nameAuto || !s.trip.name || s.trip.name === 'New trip' ? { name: d ? (d.name + ' ' + year).slice(0, 60) : 'Our trip', nameAuto: true } : {}) })
    setStage('who')
  }
  const pickSugg = async (x: Suggestion) => {
    if (!g) return
    try { const sp = await placeBasics(g, x.placeId, x.raw); token.current = null; choose({ name: sp.name || x.main, placeId: sp.placeId, lat: sp.lat, lng: sp.lng, country: sp.country }) } catch { s.notify('Couldn’t look that place up. Try again in a moment.') }
  }
  const byName = (n: string) => { const c = COUNTRIES.find(x => x[0] === n)!; choose({ name: c[0], country: c[1], lat: c[2], lng: c[3] }) }

  /* ---- who ---- */
  const [name, setName] = useState(() => (s.me?.name && s.me.name !== 'Me' ? String(s.me.name) : ''))
  const [sent, setSent] = useState(false)
  const saveName = () => { const n = name.trim().slice(0, 40); if (n && s.uid && n !== s.me?.name) void s.setPerson(s.uid, { name: n }) }
  const canShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function'
  const invite = async () => {
    saveName()
    if (canShare) { try { await (navigator as any).share({ title: s.trip.name || 'Our trip', text: 'Plan ' + (s.trip.name || 'our trip') + ' with me', url: s.invite }); setSent(true) } catch { /* closed the share sheet */ } return }
    if (await s.copy(s.invite, 'Invite link copied. Send it to your friend.')) setSent(true)
  }
  const finish = () => { saveName(); void s.setTrip({ wizard: { step: 8, done: true }, v6: 1 }); s.setWizardOpen(false); s.setStep('when') }
  const d = s.trip.dest
  const scene: Scene | null = useMemo(() => (stage === 'who' && d && typeof d.lat === 'number' ? { key: 'start:' + d.name, pins: [{ id: 'dest', kind: 'found', lat: d.lat, lng: d.lng!, title: d.name }], center: { lat: d.lat, lng: d.lng! }, zoom: 4 } : null), [stage, d?.name, d?.lat]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)

  if (stage === 'where') return <div className="start6" data-start="where">
    <h1>Where to?</h1>
    <p className="start6-p">A country is plenty. You’ll pick the places together on the map.</p>
    <div className="start6-f"><Search size={20} aria-hidden /><input ref={field} value={q} onChange={e => setQ(e.target.value)} placeholder="A country or a region" aria-label="Where to?" inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (list[0]) void pickSugg(list[0]); else if (local[0]) byName(local[0][0]); else if (q.trim()) choose({ name: q.trim().replace(/\b\w/g, m => m.toUpperCase()).slice(0, 50) }) } }} /></div>
    {(list.length > 0 || local.length > 0) && <div className="start6-list" role="listbox" onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) e.preventDefault() }}>
      {list.map(x => <button key={x.placeId} type="button" role="option" aria-selected={false} className="af-row" onClick={() => void pickSugg(x)}><MapPin size={15} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span></button>)}
      {!list.length && local.map(c => <button key={c[1]} type="button" role="option" aria-selected={false} className="af-row" onClick={() => byName(c[0])}><MapPin size={15} aria-hidden /><span><b>{c[0]}</b></span></button>)}
    </div>}
    <div className="start6-chips">{CHIPS.map(c => <button key={c} type="button" className="cchip big" onClick={() => byName(c)}>{c}</button>)}<button type="button" className="cchip big quiet" onClick={() => choose(null)}>Not sure yet</button></div>
    <Toasts quiet />
  </div>

  return <div className="start6" data-start="who">
    {d && typeof d.lat === 'number' && <div className="start6-map"><LiveMap className="t6-hero" nudge={false} /></div>}
    <p className="t6-k">{s.trip.name || 'Your trip'}</p>
    <h1>Who’s coming?</h1>
    <label className="fl">Your first name<input value={name} onChange={e => setName(e.target.value)} onBlur={saveName} placeholder="e.g. Sam" maxLength={40} autoComplete="given-name" /></label>
    <button type="button" className="btn pri big" disabled={!s.invite} onClick={() => void invite()}>{canShare ? <Share2 size={18} aria-hidden /> : <Copy size={18} aria-hidden />}{sent ? 'Invite again' : 'Invite with a link'}</button>
    {sent ? <button type="button" className="btn big" onClick={finish}>Go to the trip<ArrowRight size={18} aria-hidden /></button>
      : <button type="button" className="link start6-solo" onClick={finish}>Just me for now</button>}
    <Toasts quiet />
  </div>
}
