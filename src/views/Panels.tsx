/* When, Flights, Stays, Spots and Today: the other panels of the Trip tab. Same card, same "I'm in", everywhere. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ExternalLink, Minus, Plus, Search, Sparkles } from 'lucide-react'
import { useStore } from '../store'
import type { Store } from '../store'
import { useFocusPin, useScene } from '../components/LiveMap'
import type { Circle, Pin, Scene } from '../components/LiveMap'
import ProposalCard, { DriftLine, Face, Fold } from '../components/Proposal'
import MiniRoute from '../components/MiniRoute'
import { AirportField } from '../components/FlightBar'
import { Sheet } from '../components/Sheets'
import { DeckView } from '../components/Deck'
import { CopyText, OfflineLine } from '../components/bits'
import { CalSheet, FindSheet, NAVY, StopPills, routeScene, useFind } from './six'
import { AREAS, AREA_PTS, weighted } from '../lib/expert'
import { HUBS } from '../lib/airports'
import { ratesFor } from '../lib/estimate'
import { fmtDate, fmtDay, parseYmd, today, ymd } from '../lib/dates'
import { googleFlightsUrl } from '../lib/flights'
import { km, walkText, hasPt } from '../lib/geo'
import { nearby } from '../lib/gmaps'
import { consensus, money, voteOf } from '../lib/logic'
import { nightsOf, stayOf } from '../lib/plan'
import { dirUrl } from '../lib/rules'
import { PLANNER, airportNear, datesText, legsOf, monthName, monthShort, nightsBetween, plannerAirports, plannerAreas, plannerWhen, whenStart, whenTitle, yearFor } from '../lib/decide'
import type { Leg6, NewProp, Prop } from '../lib/decide'
import type { Place } from '../lib/types'
import { BookedStay, BookingSheet, StayChoice, handoffText, useReturnPrompt, useStayKind } from './Stays'
/* One "Our pick" per list: the first planner card says it, the others are just another idea. */
const another = (p: Prop, first?: string) => (p.by === PLANNER && p.id !== first ? 'Another idea' : undefined)

const enc = encodeURIComponent
export function priceLinks(name: string, city: string, a: string, b: string, n: number) {
  const dates = a && b ? `&checkin=${a}&checkout=${b}` : ''
  return {
    booking: `https://www.booking.com/searchresults.html?ss=${enc(name + ', ' + city)}${dates}&group_adults=${n}&no_rooms=1`,
    airbnb: `https://www.airbnb.com/s/${enc(name === city ? city : name + ', ' + city)}/homes?${a && b ? `checkin=${a}&checkout=${b}&` : ''}adults=${n}`,
  }
}
/* What the plan is right now: the locked route, or else the stops. */
export function planLegs(s: Store): Leg6[] {
  const r = s.decOf('route')
  if (r.locked) return legsOf(r.locked)
  return s.stops.map(st => { const p = s.ptOf(st); return { cityKey: st.id, name: st.city, nights: nightsOf(st), ...(p || {}), ...(st.country ? { country: st.country } : {}) } })
}
function useBaseScene(key: string): Scene {
  const s = useStore()
  const legs = planLegs(s)
  return useMemo(() => {
    if (legs.length) return routeScene(s, legs, { key, color: NAVY, locked: !!s.decOf('route').locked })
    const d = s.trip.dest
    const c = s.japan ? { lat: 36.2, lng: 138.2 } : d && typeof d.lat === 'number' ? { lat: d.lat, lng: d.lng! } : { lat: 25, lng: 10 }
    return { key, pins: [], center: c, zoom: s.japan || d ? 5 : 2, fallback: <MiniRoute className="t6-mini" stops={[]} label={d?.name || 'Your trip'} /> }
  }, [key, JSON.stringify(legs), s.japan, s.trip.dest?.name]) // eslint-disable-line react-hooks/exhaustive-deps
}
const solo = (s: Store) => s.pids.length === 1
function Later({ dec }: { dec: string }) {
  const s = useStore()
  if (s.decOf(dec).locked) return null
  return s.laterOf(dec) ? <p className="later6">Skipped for now. <button type="button" className="link" onClick={() => s.skipLater(dec, false)}>Decide now</button></p>
    : <p className="later6"><button type="button" className="link" disabled={!s.canEdit} onClick={() => s.skipLater(dec, true)}>Decide later</button></p>
}

/* ---------------------------------------------------------------- When */
export function WhenPanel() {
  const s = useStore()
  const w = s.decOf('when'), d = s.decOf('dates')
  const country = s.japan ? 'JP' : s.trip.dest?.country || null
  const planned = useMemo(() => plannerWhen(country, today()), [country])
  useEffect(() => { if (!w.locked && !d.locked) s.ensurePlanner('when', planned) }, [planned, w.locked, d.locked]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(useBaseScene('when'))
  const [more, setMore] = useState<{ parent?: string } | null>(null)
  const t0 = today()
  const months = Array.from({ length: 12 }, (_, i) => ((t0.getUTCMonth() + 2 + i) % 12) + 1)
  const [m, setM] = useState(months[3])
  /* Start from the nights the plan already has (a carried-over trip knows them), else ten. */
  const [n, setN] = useState(() => { const k = Number(s.trip.nights); return k >= 2 && k <= 30 ? k : 10 })
  const [cal, setCal] = useState<{ at?: string } | null>(null)
  const [sugg, setSugg] = useState(false)
  const open = (from?: Prop) => { if (from) { setM(from.payload.month || months[3]); setN(from.payload.nights || 10) } setMore({ parent: from?.id }) }
  const suggest = async () => { await s.propose('when', { month: m, year: yearFor(m, t0), nights: n }, more?.parent ? { parent: more.parent } : {}); setMore(null) }
  const datesProp = (a: string, b: string) => { void s.propose('dates', { start: a, end: b }, d.locked ? { parent: d.locked.id } : {}) }
  const body = (p: Prop) => p.dec === 'dates'
    ? <p className="wbody"><b>{datesText(p.payload)}</b><span>{nightsBetween(p.payload)} nights</span></p>
    : <p className="wbody"><b>{whenTitle(p.payload)}</b>{p.payload.year ? <span>{p.payload.year}</span> : null}</p>
  const fp = w.open.find(x => x.by === PLANNER)?.id
  const card = (p: Prop, locked = false) => <ProposalCard key={p.id} p={p} locked={locked} solo={solo(s)} pickWord={another(p, fp)} onChange={p.dec === 'dates' ? () => setCal({ at: p.payload.start }) : () => open(p)}>{body(p)}</ProposalCard>
  const wl = w.locked
  const people = w.open.filter(p => p.by !== PLANNER)
  const ideas = w.open.filter(p => p.by === PLANNER)
  return <div className="p6 when" data-panel="when">
    <DriftLine dec="dates" /><DriftLine dec="when" />
    <h3 className="p6-h">{d.locked ? 'Your dates' : wl ? 'Roughly when, sorted' : 'When are you going?'}</h3>
    {d.locked ? <>{card(d.locked, true)}{d.changes.map(p => card(p))}</>
      : <>
        {wl ? card(wl, true) : <>
          {/* Your own pick comes first: a month and a length, or exact dates. Our season ideas only if you ask. */}
          <div className="more6 pick6" data-more data-when-pick>
            <p className="t6-k">Pick a month</p>
            <div className="mchips" role="group" aria-label="Month">{months.map(x => <button key={x} type="button" className={'cchip' + (x === m ? ' on' : '')} aria-pressed={x === m} onClick={() => setM(x)}>{monthShort(x)}</button>)}</div>
            <div className="more6-n"><span className="step48">
              <button type="button" aria-label="One night fewer" disabled={n <= 2} onClick={() => setN(n - 1)}><Minus size={20} /></button><b>{n} nights</b>
              <button type="button" aria-label="One more night" disabled={n >= 30} onClick={() => setN(n + 1)}><Plus size={20} /></button></span></div>
            <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => void suggest()} data-when-go>{solo(s) ? 'Go with' : 'Suggest'} {monthName(m)} · {n} nights</button><button type="button" className="btn" disabled={!s.canEdit} onClick={() => setCal({})} data-when-dates>Pick exact dates</button></div>
          </div>
          {people.map(p => card(p))}
          {!sugg ? <div className="row6"><button type="button" className="link strong" onClick={() => setSugg(true)} data-suggestions><Sparkles size={14} aria-hidden />Suggestions</button></div>
            : <>{ideas.slice(0, 3).map(p => card(p))}<Fold n={Math.max(0, ideas.length - 3)} label="more">{ideas.slice(3).map(p => card(p))}</Fold></>}
        </>}
        {wl && w.changes.map(p => card(p))}
        {wl && <div className="follow" data-follow="dates"><CalendarDays size={20} aria-hidden /><div><b>Pick exact dates</b><span>Two taps on a calendar. Later is fine too.</span></div><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => setCal({ at: whenStart(wl.payload) })}>Pick dates</button></div>}
        {d.open.length > 0 && <><p className="t6-k">Exact dates</p>{d.open.map(p => card(p))}</>}
        {wl && more && <div className="more6" data-more>
          <p className="t6-k">Your suggestion</p>
          <div className="mchips" role="group" aria-label="Month">{months.map(x => <button key={x} type="button" className={'cchip' + (x === m ? ' on' : '')} aria-pressed={x === m} onClick={() => setM(x)}>{monthShort(x)}</button>)}</div>
          <div className="more6-n"><span className="step48">
            <button type="button" aria-label="One night fewer" disabled={n <= 2} onClick={() => setN(n - 1)}><Minus size={20} /></button><b>{n} nights</b>
            <button type="button" aria-label="One more night" disabled={n >= 30} onClick={() => setN(n + 1)}><Plus size={20} /></button></span></div>
          <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => void suggest()}>Suggest {monthName(m)} · {n} nights</button><button type="button" className="btn" onClick={() => setMore(null)}>Cancel</button></div>
        </div>}
        <Later dec="when" />
      </>}
    {cal && <CalSheet title="Your dates" at={cal.at} onClose={() => setCal(null)} onDone={datesProp} />}
  </div>
}

/* ---------------------------------------------------------------- Flights */
function AirSheet({ init, parent, onClose }: { init?: { in: string; out: string }; parent?: string; onClose: () => void }) {
  const s = useStore()
  const [a, setA] = useState(init?.in || ''), [b, setB] = useState(init?.out || init?.in || '')
  return <Sheet title="Your airports" sub="Where you land, and where you fly home from." onClose={onClose} narrow>
    <div className="air6">
      <div className="air6-f"><span className="fl-t">Land at</span><AirportField label="Land at" icon="to" value={a} onPick={setA} /></div>
      <div className="air6-f"><span className="fl-t">Fly home from</span><AirportField label="Fly home from" icon="from" value={b} onPick={setB} /></div>
      <div className="g-actions"><button type="button" className="btn pri" disabled={!a || !b || !s.canEdit} onClick={() => { void s.propose('airports', { in: a, out: b }, parent ? { parent } : {}); onClose() }}>Suggest this</button></div>
    </div>
  </Sheet>
}
export function FlightsPanel() {
  const s = useStore()
  const a = s.decOf('airports')
  const legs = planLegs(s)
  const ports = useMemo(() => s.airports.filter(x => x.large || HUBS.includes(x.code)), [s.airports])
  const first = legs[0], last = legs[legs.length - 1]
  const pt = (l?: Leg6) => (!l ? null : typeof l.lat === 'number' ? { lat: l.lat, lng: l.lng! } : s.ptOf({ city: l.name }))
  const fa = pt(first) ? airportNear(pt(first)!, ports, HUBS, km) : null, la = pt(last) ? airportNear(pt(last)!, ports, HUBS, km) : null
  const back = first && last && first !== last && pt(first) && pt(last) ? s.legInfo({ id: last.cityKey, city: last.name, ...pt(last) } as any, { id: first.cityKey, city: first.name, ...pt(first) } as any).short : ''
  const planned = useMemo(() => plannerAirports(fa, la, back ? back + (/\d/.test(back) ? ' by train' : '') : '', legs.map(l => l.cityKey).join('-')), [fa?.code, la?.code, back, legs.map(l => l.cityKey).join('-')]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!a.locked && ports.length) s.ensurePlanner('airports', planned) }, [planned, a.locked, ports.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const base = useBaseScene('flights')
  const lockedPay = a.locked?.payload
  const scene = useMemo(() => {
    const pins = [...base.pins], air: { lat: number; lng: number }[][] = []
    const pay = lockedPay || a.open[0]?.payload
    const ain = pay ? s.airport(pay.in) : null, aout = pay ? s.airport(pay.out) : null
    if (ain) pins.push({ id: 'air:in', kind: 'airport', lat: ain.lat, lng: ain.lng, label: '✈', title: 'Land at ' + ain.code })
    if (aout && aout.code !== ain?.code) pins.push({ id: 'air:out', kind: 'airport', lat: aout.lat, lng: aout.lng, label: '✈', title: 'Fly home from ' + aout.code })
    s.persons.forEach(p => { const h = s.airport(p.homeAirport); if (h && ain) air.push([{ lat: h.lat, lng: h.lng }, { lat: ain.lat, lng: ain.lng }]); if (h && aout && aout.code !== ain?.code) air.push([{ lat: aout.lat, lng: aout.lng }, { lat: h.lat, lng: h.lng }]) })
    return { ...base, pins, air, key: base.key + ':' + (pay ? pay.in + pay.out : '') }
  }, [base, lockedPay, a.open, s.persons, s.airports]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  const [sheet, setSheet] = useState<{ init?: { in: string; out: string }; parent?: string } | null>(null)
  /* Back from the booking site: ask once. */
  const left = useRef<null | { from: string; to: string; date: string }>(null)
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && left.current) { const leg = left.current; left.current = null; s.notify('Did you book it?', undefined, { label: 'Yes, add it', run: () => s.setFlightForm({ leg }) }, 9000) } }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [s])
  const name = (code: string) => { const x = s.airport(code); return x ? x.city + ' (' + code + ')' : code }
  const body = (p: Prop) => <p className="abody"><span><small>Land</small><b>{name(p.payload.in)}</b></span><i aria-hidden>·</i><span><small>Home from</small><b>{name(p.payload.out)}</b></span></p>
  const fp = a.open.slice(0, 3).find(x => x.by === PLANNER)?.id
  const card = (p: Prop, locked = false) => <ProposalCard key={p.id} p={p} locked={locked} solo={solo(s)} pickWord={another(p, fp)} title={p.by === PLANNER ? p.label : null} onChange={() => setSheet({ init: p.payload, parent: p.id })}>{body(p)}</ProposalCard>
  const homes = new Map<string, string[]>()
  s.persons.forEach(p => { const h = (p.homeAirport || '').toUpperCase(); if (h) homes.set(h, [...(homes.get(h) || []), p.id]) })
  return <div className="p6 flights" data-panel="flights">
    <DriftLine dec="airports" />
    <div className="from6"><span className="t6-k">Flying from</span>
      {s.persons.map(p => p.id === s.uid
        ? <span key={p.id} className="from6-me"><Face id={p.id} size="sm" /><AirportField label="Your home airport" value={p.homeAirport || ''} placeholder="Set yours" onPick={c => { if (s.uid) void s.setPerson(s.uid, { homeAirport: c }) }} /></span>
        : <span key={p.id} className="from6-o"><Face id={p.id} size="sm" />{p.homeAirport || <em className="muted">not set yet</em>}</span>)}
    </div>
    {a.locked ? <>
      {card(a.locked, true)}
      {a.changes.map(p => card(p))}
      <ul className="legs6" aria-label="Each person’s flights">{[...homes.entries()].map(([h, who]) => {
        const go = { from: h, to: lockedPay.in, date: s.trip.start || '' }, back2 = { from: lockedPay.out, to: h, date: s.trip.end || '' }
        const url = go.date && back2.date ? googleFlightsUrl([go, back2], who.length) : 'https://www.google.com/travel/flights?q=' + enc('Flights from ' + h + ' to ' + lockedPay.in)
        const booked = s.flights.filter(f => (f.from === h && f.to === lockedPay.in) || (f.from === lockedPay.out && f.to === h))
        return <li key={h} data-home={h}>
          <span className="legs6-w">{who.map(id => <Face key={id} id={id} size="sm" />)}</span>
          <span className="legs6-t"><b>{h} → {lockedPay.in}</b><small>{go.date ? 'Out ' + fmtDate(parseYmd(go.date)!).replace(/^\w+, /, '') : 'Dates not set'}{' · back from ' + lockedPay.out + (back2.date ? ' ' + fmtDate(parseYmd(back2.date)!).replace(/^\w+, /, '') : '')}</small>
            {booked.map(f => <small key={f.id} className="ok">{s.nameOf(f.bookedBy)} booked {[f.airline, f.number].filter(Boolean).join(' ') || f.from + ' to ' + f.to}{f.arriveTime ? ' · lands ' + f.arriveTime : ''}</small>)}</span>
          <span className="legs6-b"><a className="btn sm" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { left.current = go }}>Google Flights<ExternalLink size={13} aria-hidden /></a>
            <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.setFlightForm({ leg: go })}>I booked</button></span>
        </li> })}
        {!homes.size && <li className="muted">Set a home airport above and your flights show here.</li>}
      </ul>
    </> : !legs.length ? <div className="empty6"><p>Pick a route first, and we’ll suggest the airports that fit it.</p><button type="button" className="btn" onClick={() => s.setStep('route')}>Go to Route</button></div>
      : <>{a.open.slice(0, 3).map(p => card(p))}<Fold n={Math.max(0, a.open.length - 3)} label="more">{a.open.slice(3).map(p => card(p))}</Fold>
        <div className="row6"><button type="button" className="link strong" disabled={!s.canEdit} onClick={() => setSheet({})}><Plus size={15} aria-hidden />Suggest other airports</button></div>
        <Later dec="airports" /></>}
    {sheet && <AirSheet init={sheet.init} parent={sheet.parent} onClose={() => setSheet(null)} />}
  </div>
}

/* ---------------------------------------------------------------- Stays */
function AddStay({ stopId, city, near, airbnb, onClose }: { stopId: string; city: string; near?: { lat: number; lng: number }; airbnb?: boolean; onClose: () => void }) {
  const s = useStore()
  const [url, setUrl] = useState(''), [name, setName] = useState(''), [price, setPrice] = useState('')
  const [spot, setSpot] = useState<{ placeId?: string; lat?: number; lng?: number; rating?: number } | null>(null)
  const find = useFind()
  const badUrl = !!url.trim() && !/^https:\/\//.test(url.trim())
  const fromUrl = (u: string) => { try { const x = new URL(u); const m = /\/hotel\/[a-z]{2}\/([^./]+)/.exec(x.pathname) || /\/rooms\/(\d+)/.exec(x.pathname); return m ? (m[1].match(/^\d+$/) ? 'Airbnb ' + m[1] : m[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())) : '' } catch { return '' } }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = name.trim() || fromUrl(url.trim())
    if (!n || badUrl) return
    await s.propose('stay:' + stopId, { name: n.slice(0, 120), ...(url.trim() ? { url: url.trim() } : {}), ...(spot || {}), ...(price ? { price: Number(price) } : {}) })
    onClose()
  }
  return <Sheet title={airbnb ? 'Add an Airbnb you found' : 'Add one you found'} sub={'A place to stay in ' + city} onClose={onClose} narrow>
    <form className="capture" onSubmit={save}>
      <label className="fl">{airbnb ? 'Paste the Airbnb link' : 'Paste a Booking or Airbnb link'}<input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" inputMode="url" autoComplete="off" /></label>
      {badUrl && <p className="tip warn">Links need to start with https://</p>}
      <p className="or6">or</p>
      <button type="button" className="find-b" onClick={find.show}><Search size={16} aria-hidden />{spot ? name : 'Search the hotel by name'}</button>
      <label className="fl">Name<input value={name} onChange={e => setName(e.target.value)} placeholder={fromUrl(url) || 'e.g. Hotel Kanra'} maxLength={120} /></label>
      <label className="fl">Price a night (USD)<input value={price} onChange={e => setPrice(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="160" /></label>
      <div className="g-actions"><button className="btn pri" disabled={(!name.trim() && !fromUrl(url)) || badUrl || !s.canEdit}>Suggest it</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
    {find.open && <FindSheet label="Find a hotel" hint={'A hotel, ryokan or apartment in ' + city} types={['lodging']} center={near} input={find.input} onClose={find.close} onPick={sp => { setName(sp.name); setSpot({ placeId: sp.placeId, lat: sp.lat, lng: sp.lng, rating: sp.rating }) }} />}
  </Sheet>
}
export function StaysPanel() {
  const s = useStore()
  const first = s.stops.find(st => !s.decOf('stay:' + st.id).locked) || s.stops[0]
  const [sid, setSid] = useState(() => (s.focusStop && s.stopMap[s.focusStop] ? s.focusStop : first?.id || ''))
  useEffect(() => { if (s.focusStop && s.stopMap[s.focusStop]) setSid(s.focusStop) }, [s.focusStop]) // eslint-disable-line react-hooks/exhaustive-deps
  const st = s.stopMap[sid] || first
  const id = st?.id || ''
  const area = s.decOf('area:' + id), stay = s.decOf('stay:' + id)
  const curated = st ? (AREAS[st.city] || []).map(x => ({ ...x, ...(AREA_PTS[x.name] ? { lat: AREA_PTS[x.name][0], lng: AREA_PTS[x.name][1] } : {}) })) : []
  const est = Math.round(ratesFor(s.japan, s.trip.est).hotel / 5) * 5
  const planned = useMemo(() => (st ? plannerAreas(st.id, st.city, curated, est) : []), [st?.id, st?.city, est]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st && !area.locked && planned.length) s.ensurePlanner('area:' + st.id, planned) }, [planned, area.locked, st?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [skip, setSkip] = useState<string[]>([])
  const [add, setAdd] = useState(false)
  const [busy, setBusy] = useState(false)
  const [booking, setBooking] = useState(false)
  const [code, setCode] = useState(''), [cost, setCost] = useState('')
  const [paste, setPaste] = useState(false)
  const [hi, setHi] = useState('')
  const focusPin = useFocusPin()
  const back = useReturnPrompt((s.tripKey || '') + '.' + (st?.id || ''))
  const [kind, setKind] = useStayKind(s.tripKey || '', id, (s.bookings[st ? s.lodgingKey(st) : '']?.kind) || undefined)
  const center = st ? s.ptOf(st) : null
  const areaCards = area.locked ? [area.locked] : area.open
  const stayCards = stay.locked ? [stay.locked, ...stay.changes] : stay.open
  const placeRung = !!area.locked || skip.includes(id) || !curated.length
  const scene: Scene = useMemo(() => {
    const pins: Pin[] = [], circles: Circle[] = []
    if (!placeRung) areaCards.forEach(p => { if (typeof p.payload.lat === 'number') circles.push({ center: { lat: p.payload.lat, lng: p.payload.lng }, radius: p.payload.radius || 1200, color: p.id === area.locked?.id ? NAVY : s.colorOf(p.by), strong: p.id === area.locked?.id || areaCards[0]?.id === p.id }) })
    else {
      const ap = area.locked ? (typeof area.locked.payload.lat === 'number' ? { lat: area.locked.payload.lat, lng: area.locked.payload.lng } : AREA_PTS[area.locked.payload.name] ? { lat: AREA_PTS[area.locked.payload.name][0], lng: AREA_PTS[area.locked.payload.name][1] } : null) : null
      /* After the area is locked, no grey disc over the map: the stay pins carry it. */
      if (ap && !stayCards.some(p => typeof p.payload.lat === 'number')) pins.push({ id: 'area', kind: 'stop', lat: ap.lat, lng: ap.lng, title: area.locked!.payload.name })
      /* Pins and cards move together: each pin carries the stay total (or its number), a tap outlines its card. */
      const nn = st ? nightsOf(st) : 1
      stayCards.forEach((p, i) => { if (typeof p.payload.lat === 'number') pins.push({ id: 'stay:' + p.id, kind: p.id === stay.locked?.id ? 'hotel' : 'result', lat: p.payload.lat, lng: p.payload.lng, label: p.id === stay.locked?.id ? undefined : p.payload.price ? money(p.payload.price * nn) : String(i + 1), title: p.payload.name + (p.payload.price ? ', ' + money(p.payload.price * nn) + ' for ' + nn + (nn === 1 ? ' night' : ' nights') : ''), active: hi ? hi === p.id : i === 0, onClick: () => { setHi(p.id); document.querySelector(`[data-panel="stays"] [data-prop="${p.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }) })
    }
    if (!pins.length && !circles.length && center) pins.push({ id: 'c', kind: 'stop', lat: center.lat, lng: center.lng, title: st?.city || '' })
    return { key: 'stays:' + id + ':' + (placeRung ? 'place' : 'area') + ':' + stayCards.length + areaCards.length, pins, circles, center: center || undefined, zoom: 13, fallback: <MiniRoute className="t6-mini" stops={s.stops.map(x => ({ city: x.city, ...(s.ptOf(x) || {}) }))} /> }
  }, [id, placeRung, areaCards, stayCards, area.locked, stay.locked, center?.lat, s.colorOf, hi]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  if (!st) return <div className="p6 stays" data-panel="stays"><div className="empty6"><p>Stays come after the route. Lock one in first.</p><button type="button" className="btn" onClick={() => s.setStep('route')}>Go to Route</button></div></div>
  const dates = s.stopDates(st.id)
  const n = nightsOf(st)
  const links = priceLinks(area.locked?.payload.name || st.city, st.city, dates ? ymd(dates.from) : '', dates ? ymd(dates.to) : '', s.travelers)
  const show3 = async () => {
    const g = s.maps.status === 'ready' ? s.maps.g : null
    const c = area.locked && typeof area.locked.payload.lat === 'number' ? { lat: area.locked.payload.lat, lng: area.locked.payload.lng } : center
    if (!g || !c) { s.notify('Hotel search needs the map. Add a hotel you found instead.'); return }
    setBusy(true)
    try {
      const list = (await nearby(g, { center: c, radius: 1500, types: ['lodging'], max: 10 })).filter(h => (h.rating || 0) >= 4.3).sort((x, y) => weighted(y) - weighted(x)).slice(0, 3)
      if (!list.length) { s.notify('No well-rated places right there. Add one you found.'); return }
      const nps: NewProp[] = list.map((h, i) => ({ id: 'pl-stay-' + st.id + '-' + (i + 1), dec: 'stay:' + st.id, by: PLANNER, basis: 'stay:' + (h.placeId || h.name), label: h.name, note: (h.rating ? h.rating.toFixed(1) + '★' : '') + (c ? ' · ' + walkText(c, h) + ' from the middle of ' + (area.locked?.payload.name || st.city) : ''), payload: { name: h.name, placeId: h.placeId, lat: h.lat, lng: h.lng, rating: h.rating } }))
      s.ensurePlanner('stay:' + st.id, nps)
    } catch { s.notify('The hotel search didn’t answer. Try again in a moment.') } finally { setBusy(false) }
  }
  const bk = s.bookings[s.lodgingKey(st)]
  const stayBody = (p: Prop) => { const pay = p.payload; return <div className="sbody" onClick={() => { if (typeof pay.lat === 'number') { setHi(p.id); focusPin('stay:' + p.id) } }}>
    <p><b>{pay.name}</b>{pay.rating ? <span> · {Number(pay.rating).toFixed(1)}★</span> : null}</p>
    {pay.price ? <p className="sb-m">{money(pay.price)} × {n} {n === 1 ? 'night' : 'nights'} = <b>{money(pay.price * n)}</b></p> : null}
    {hasPt(pay) && center ? <p className="sb-m">{walkText(center, pay).replace(' away', '') + ' from the middle of ' + st.city}</p> : null}
    {pay.url && /^https:\/\//.test(pay.url) ? <a className="sb-l" href={pay.url} target="_blank" rel="noopener noreferrer">Open the listing<ExternalLink size={12} aria-hidden /></a> : null}
  </div> }
  const areaBody = (p: Prop) => <div className="sbody"><p><b>{p.payload.name}</b></p>{p.by === PLANNER && p.payload.est ? <p className="sb-m">About {money(p.payload.est)} a night.</p> : null}</div>
  return <div className="p6 stays" data-panel="stays">
    <StopPills value={st.id} onPick={x => { setSid(x); s.setFocusStop(x) }} mark={x => (s.decOf('stay:' + x).locked ? 'ok' : s.decOf('stay:' + x).dot || s.decOf('area:' + x).dot ? 'dot' : '')} />
    <DriftLine dec={'area:' + st.id} /><DriftLine dec={'stay:' + st.id} />
    <h3 className="p6-h">{placeRung ? 'Where in ' + st.city + '?' : 'Which part of ' + st.city + '?'}<small>{n} {n === 1 ? 'night' : 'nights'}{dates ? ' · ' + fmtDay(dates.from).replace(/^\w+, /, '') + ' to ' + fmtDay(dates.to).replace(/^\w+, /, '') : ''}</small></h3>
    {!placeRung ? <>
      {areaCards.slice(0, 3).map(p => <ProposalCard key={p.id} p={p} solo={solo(s)} pickWord={another(p, areaCards.find(x => x.by === PLANNER)?.id)} onChange={() => setSkip([...skip, id])}>{areaBody(p)}</ProposalCard>)}
      <Fold n={Math.max(0, areaCards.length - 3)} label="more">{areaCards.slice(3).map(p => <ProposalCard key={p.id} p={p} solo={solo(s)} pickWord={another(p, '')}>{areaBody(p)}</ProposalCard>)}</Fold>
      <div className="row6"><button type="button" className="link" onClick={() => setSkip([...skip, id])}>Skip to places</button></div>
    </> : <>
      {area.locked && <p className="area-l"><Check size={15} aria-hidden />Staying in <b>{area.locked.payload.name}</b></p>}
      {bk?.status === 'booked' && bk.name ? <BookedStay b={bk} city={st.city} /> : <>
      <StayChoice value={kind} onPick={setKind} />
      <div className="row6 links6">{kind === 'hotel'
        ? <a className="btn sm" href={links.booking} target="_blank" rel="noopener noreferrer" onClick={back.out}>Browse hotels on Booking<ExternalLink size={13} aria-hidden /></a>
        : <a className="btn sm" href={links.airbnb} target="_blank" rel="noopener noreferrer" data-airbnb onClick={back.out}>Find a place on Airbnb<ExternalLink size={13} aria-hidden /></a>}
        <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => setPaste(true)} data-add-booking>Add your booking</button></div>
      <p className="handoff" data-handoff>{handoffText(area.locked?.payload.name ? area.locked.payload.name + ', ' + st.city : st.city, dates ? dates.from : null, dates ? dates.to : null, s.travelers)}</p>
      {back.ask && <div className="follow" data-return><div><b>Booked it?</b><span>Paste your confirmation and we’ll fill in the rest.</span></div><button type="button" className="btn pri sm" onClick={() => { back.clear(); setPaste(true) }}>Paste it</button><button type="button" className="link" onClick={back.dismiss}>Not yet</button></div>}
      </>}
      {stayCards.slice(0, 3).map(p => <ProposalCard key={p.id} className={hi === p.id ? 'hi' : ''} p={p} locked={p.id === stay.locked?.id} solo={solo(s)} pickWord={another(p, stayCards.find(x => x.by === PLANNER)?.id)} onChange={p.id === stay.locked?.id ? () => setAdd(true) : undefined}>{stayBody(p)}</ProposalCard>)}
      <Fold n={Math.max(0, stayCards.length - 3)} label="more">{stayCards.slice(3).map(p => <ProposalCard key={p.id} p={p} solo={solo(s)} pickWord={another(p, '')}>{stayBody(p)}</ProposalCard>)}</Fold>
      {stay.locked && <div className="book6" data-book6>
        {bk?.status === 'booked' && bk.name ? null : bk?.status === 'booked' ? <p className="ok"><Check size={15} aria-hidden />Booked{bk.owner ? ' by ' + s.who(bk.owner) : ''}{bk.code ? <> · <CopyText text={bk.code} label="confirmation code" /></> : null}</p>
          : booking ? <form className="book6-f" onSubmit={e => { e.preventDefault(); if (!s.guard()) return; void s.setBooking(s.lodgingKey(st), { status: 'booked', owner: bk?.owner || s.uid, code: code.trim(), cost: cost ? Number(cost) : bk?.cost ?? null }, 'booked'); if (code.trim()) void s.setStop(st.id, { stay: { confirmation: code.trim() } }, 'stay'); setBooking(false); s.celebrate('lock', 'Booked') }}>
            <label className="fl">Confirmation code<input value={code} onChange={e => setCode(e.target.value)} maxLength={60} /></label>
            <label className="fl">Total price (USD)<input value={cost} onChange={e => setCost(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="0" /></label>
            <div className="g-actions"><button className="btn pri">Save</button><button type="button" className="btn" onClick={() => setBooking(false)}>Cancel</button></div>
          </form>
          : <div className="g-actions">{bk?.owner ? <span className="muted">{s.who(bk.owner)} {bk.owner === s.uid ? 'have' : 'has'} it</span> : <button type="button" className="btn" disabled={!s.canEdit} onClick={() => { if (s.guard() && s.uid) void s.setBooking(s.lodgingKey(st), { owner: s.uid }, 'owner') }}>I’ll book it</button>}<button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => setBooking(true)}>I booked it</button></div>}
      </div>}
      {!stay.locked && <div className="row6"><button type="button" className="link strong" disabled={!s.canEdit} onClick={() => setAdd(true)}><Plus size={15} aria-hidden />Add one you found</button>{kind === 'hotel' && <button type="button" className="link" disabled={!s.canEdit || busy} onClick={() => void show3()}><Sparkles size={14} aria-hidden />{busy ? 'Looking…' : 'Show 3 well-rated places'}</button>}</div>}
    </>}
    {add && <AddStay stopId={st.id} city={st.city} near={center || undefined} airbnb={kind === 'airbnb'} onClose={() => setAdd(false)} />}
    {paste && <BookingSheet st={st} kind={kind} onClose={() => setPaste(false)} />}
  </div>
}

/* ---------------------------------------------------------------- Spots */
export function SpotsPanel() {
  const s = useStore()
  const [sid, setSid] = useState(() => (s.focusStop && s.stopMap[s.focusStop] ? s.focusStop : s.stops[0]?.id || ''))
  const st = s.stopMap[sid] || s.stops[0]
  const [round, setRound] = useState(0)
  const [front, setFront] = useState<Place | null>(null)
  const all = st ? s.placesOfStop(st.id) : []
  const left = all.filter(p => !voteOf(p, s.uid) && p.status !== 'Booked' && p.status !== 'Done')
  const both = all.filter(p => consensus(p) === 'both')
  const stay = stayOf(st)
  const [deal] = useState(() => new Map<number, Place[]>())
  if (!deal.has(round)) deal.set(round, left.slice(0, 12))
  const list = deal.get(round)!
  const scene: Scene = useMemo(() => {
    const pins: Pin[] = []
    all.forEach(p => { if (hasPt(p)) pins.push({ id: 'p:' + p.id, kind: consensus(p) === 'both' ? 'spot' : 'idea', lat: p.lat, lng: p.lng, title: p.name, active: front?.id === p.id }) })
    if (stay && hasPt(stay)) pins.push({ id: 'hotel', kind: 'hotel', lat: stay.lat, lng: stay.lng, title: 'Sleeping at ' + stay.name })
    const c = st ? s.ptOf(st) : null
    if (!pins.length && c) pins.push({ id: 'c', kind: 'stop', lat: c.lat, lng: c.lng, title: st?.city || '' })
    return { key: 'spots:' + (st?.id || ''), pins, center: c || undefined, zoom: 12, fallback: <MiniRoute className="t6-mini" stops={s.stops.map(x => ({ city: x.city, ...(s.ptOf(x) || {}) }))} /> }
  }, [st?.id, all.length, front?.id, stay?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  if (!st) return <div className="p6 spots" data-panel="spots"><div className="empty6"><p>Spots are filed by stop. Lock a route first, then vote on what to do in each place.</p><button type="button" className="btn pri" onClick={() => s.setCapture({})}>Save a spot</button></div></div>
  const fromHotel = (p: Place) => (stay && hasPt(stay) && hasPt(p) ? walkText(stay, p).replace(' walk', '').replace('min', 'min') + ' from your hotel' : '')
  return <div className="p6 spots" data-panel="spots">
    <StopPills value={st.id} onPick={x => { setSid(x); s.setFocusStop(x); setRound(0); deal.clear() }} />
    <p className="spots-sum" data-spots-sum>{left.length ? <b>{left.length} left in {st.city}</b> : all.length ? <b>All voted in {st.city}</b> : <b>Nothing saved in {st.city} yet</b>}</p>
    {list.length > 0 ? <DeckView key={st.id + ':' + round} list={list} embedded onFront={setFront} extra={fromHotel} doneLabel={left.length ? 'Deal 12 more' : 'See the matches'} onDone={() => { deal.delete(round + 1); setRound(round + 1) }} />
      : <div className="empty6"><p>{all.length ? 'You’ve voted on everything in ' + st.city + '.' : 'Nothing saved in ' + st.city + ' yet.'}</p><button type="button" className="btn" onClick={() => s.setCapture({ city: st.city })}><Plus size={15} aria-hidden />Save a spot</button></div>}
    {both.length > 0 && <div className="match6"><p className="t6-k">{s.pids.length > 2 ? 'You all want' : 'You both want'} {both.length}</p><div className="byp-c">{both.map(p => <span key={p.id} className="cchip ro">{p.name}</span>)}</div></div>}
    {s.splits.filter(p => s.stopOf(p)?.id === st.id).slice(0, 3).map(p => <div key={p.id} className="talk6"><span>You two see <b>{p.name}</b> differently.</span>
      <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.setStatus(p, 'Must-do', p.name + ' stays on the plan')}>Keep</button><button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.setStatus(p, 'Skip')}>Drop</button></div>)}
  </div>
}

/* ---------------------------------------------------------------- Today */
export function TodayPanel() {
  const s = useStore()
  const n = s.todayN || 1
  const st = s.dayStop(n)
  const stay = stayOf(st)
  const bk = st ? s.bookings[s.lodgingKey(st)] : undefined
  const next = s.nodesOf(n).find(x => x.chosen.length)
  const c = st ? s.ptOf(st) : null
  useScene(useMemo(() => ({ key: 'today:' + n, pins: [...(stay && hasPt(stay) ? [{ id: 'hotel', kind: 'hotel' as const, lat: stay.lat, lng: stay.lng, title: stay.name }] : c ? [{ id: 'c', kind: 'stop' as const, lat: c.lat, lng: c.lng, title: st?.city || '' }] : [])], center: c || undefined, zoom: 13 }), [n, stay?.name, c?.lat])) // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return null
  /* Before the trip: how long to go and the flight out. On it: today's stop, the next flight, tonight's stay. */
  const before = !s.inTrip
  const tday = ymd(today())
  const nextFlight = s.flights.filter(f => f.date && f.date >= tday).sort((a, b) => (a.date + (a.departTime || '')).localeCompare(b.date + (b.departTime || '')))[0]
  const arrival = bk?.status === 'booked' && bk.name ? bk : null
  return <div className="p6 today" data-panel="today">
    <OfflineLine />
    <h3 className="p6-h">{before ? (s.daysToGo != null && s.daysToGo <= 1 ? 'Tomorrow: ' : 'In ' + (s.daysToGo ?? 2) + ' days: ') + st.city : 'Day ' + n + ' · ' + st.city}<small>{s.dateOf(n) ? fmtDay(s.dateOf(n)!) : ''}</small></h3>
    {nextFlight && <div className="today-c" data-next-flight><p className="t6-k">Next flight</p><b>{nextFlight.from} → {nextFlight.to}{nextFlight.departTime ? ' · ' + nextFlight.departTime : ''}</b><span className="muted">{fmtDay(parseYmd(nextFlight.date)!)}{nextFlight.airline ? ' · ' + [nextFlight.airline, nextFlight.number].filter(Boolean).join(' ') : ''}</span>{nextFlight.code && <CopyText text={nextFlight.code} label="flight confirmation code" big />}</div>}
    {arrival && <BookedStay b={arrival} city={st.city} />}
    {stay && !arrival && <div className="today-c"><p className="t6-k">Tonight</p><b>{stay.name}</b>{(stay.confirmation || bk?.code) && <CopyText text={stay.confirmation || bk?.code || ''} label="confirmation code" big />}</div>}
    {next && <div className="today-c"><p className="t6-k">Next</p><b>{next.label}: {next.chosen.map(x => x.name).join(', ')}</b></div>}
    <div className="g-actions">{stay && <a className="btn pri" href={dirUrl('', stay.lat ? stay.lat + ',' + stay.lng : stay.name + ', ' + st.city, 'transit')} target="_blank" rel="noopener noreferrer">Directions<ExternalLink size={14} aria-hidden /></a>}<button type="button" className="btn" onClick={() => s.go({ name: 'days', id: st.id, day: n })}>Open the day</button></div>
  </div>
}

