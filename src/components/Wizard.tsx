/* Get started: eight short questions for a brand new trip. One per screen, every answer saved the moment you give it,
   so a friend who joins halfway sees what you've done. Leave any time; Home offers to pick it back up. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Copy, ExternalLink, MapPin, Search, Share2, X } from 'lucide-react'
import { useStore } from '../store'
import LiveMap, { useScene } from './LiveMap'
import type { Pin, Scene } from './LiveMap'
import MiniRoute from './MiniRoute'
import { Calendar, AirportField } from './FlightBar'
import { NightsBar, Stepper } from './Guide'
import { Opt } from './ui'
import { Confetti, LockBtn } from './Celebrate'
import { Toasts } from './bits'
import { useDebounced } from './PlaceSearch'
import { CANDS, LENGTHS, SEASONS, areasFor, candOf } from '../lib/expert'
import { newToken, placeBasics, suggest } from '../lib/gmaps'
import type { Suggestion } from '../lib/gmaps'
import { googleFlightsUrl, okLeg } from '../lib/flights'
import { searchAirports } from '../lib/airports'
import { fmtDate, parseYmd } from '../lib/dates'
import { nightsOf } from '../lib/plan'
import { haptic, reducedMotion } from '../lib/motion'
import type { Spot } from '../lib/types'

const STEPS = ['Where to?', 'Who’s coming?', 'When?', 'Flying from?', 'Where do you want to go?', 'How many nights each?', 'Where will you stay?', 'All set']
/* Enough of the world to work with no map search: a name, its country code, and where to point the map. */
const COUNTRIES: [string, string, number, number][] = [['Japan', 'JP', 36.2, 138.2], ['Portugal', 'PT', 39.6, -8], ['Italy', 'IT', 42.8, 12.6], ['Spain', 'ES', 40.2, -3.6], ['France', 'FR', 46.6, 2.4], ['Greece', 'GR', 38.6, 23.2], ['Thailand', 'TH', 15.1, 101], ['Mexico', 'MX', 23.6, -102.5], ['South Korea', 'KR', 36.4, 127.9], ['Taiwan', 'TW', 23.7, 121], ['Vietnam', 'VN', 16, 107.8], ['United Kingdom', 'GB', 54, -2.5], ['Iceland', 'IS', 64.9, -18.6], ['New Zealand', 'NZ', -41.5, 172.8], ['Australia', 'AU', -25.3, 133.8], ['Peru', 'PE', -9.2, -75], ['Morocco', 'MA', 31.8, -7.1], ['Turkey', 'TR', 39, 35.2]]

function useSearch(types?: string[]) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [q, setQ] = useState('')
  const [list, setList] = useState<Suggestion[]>([])
  const dq = useDebounced(q.trim(), 250)
  const token = useRef<any>(null)
  useEffect(() => {
    if (!g || dq.length < 2) { setList([]); return }
    let on = true
    if (!token.current) token.current = newToken(g)
    suggest(g, dq, { token: token.current, types }).then(r => { if (on) setList(r.slice(0, 5)) }).catch(() => { if (on) setList([]) })
    return () => { on = false }
  }, [g, dq]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (x: Suggestion): Promise<Spot | null> => {
    if (!g) return null
    try { const sp = await placeBasics(g, x.placeId, x.raw); token.current = null; setQ(''); setList([]); return { ...sp, name: sp.name || x.main } } catch { s.notify('Couldn’t look that place up. Try again in a moment.'); return null }
  }
  return { g, q, setQ, dq, list, pick }
}

export default function Wizard() {
  const s = useStore()
  const [step, setStep] = useState(() => Math.min(7, s.wizStep))
  const [dir, setDir] = useState<'fwd' | 'rev'>('fwd')
  const [locked, setLocked] = useState(false)
  const [rough, setRough] = useState(false)
  const [invited, setInvited] = useState(false)
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const dest = s.trip.dest || null
  const close = () => s.setWizardOpen(false)
  const goto = (n: number, d: 'fwd' | 'rev' = 'fwd') => { setDir(d); setLocked(false); setStep(n); if (n > s.wizStep) s.setWizard(n) }
  /* The lock-in: the button becomes a check for a beat, the dot fills, then the next question slides in. */
  const lock = (then?: () => void) => {
    if (locked) return
    then?.()
    setLocked(true); haptic(10)
    setTimeout(() => goto(step + 1), reducedMotion() ? 0 : 420)
  }
  const skip = () => goto(step + 1)
  const finish = () => { s.setWizard(8, true); close(); s.go({ name: 'home' }) }

  /* ---- what the map shows behind the questions ---- */
  const stopPts = s.stops.map(st => ({ st, p: s.ptOf(st) }))
  const showMap = !!g && (step === 0 || step === 4)
  const scene: Scene | null = useMemo(() => {
    if (!showMap) return null
    const pins: Pin[] = []
    stopPts.forEach(({ st, p }, i) => { if (p) pins.push({ id: 'stop:' + st.id, kind: 'stop', lat: p.lat, lng: p.lng, label: String(i + 1), title: 'Place ' + (i + 1) + ': ' + st.city }) })
    const c = dest && typeof dest.lat === 'number' && typeof dest.lng === 'number' ? { lat: dest.lat, lng: dest.lng } : undefined
    if (step === 0 && c) pins.push({ id: 'dest', kind: 'found', lat: c.lat, lng: c.lng!, title: dest!.name, focusZoom: 5 })
    return {
      key: 'wiz:' + step + ':' + (dest?.name || '') + ':' + s.stops.map(x => x.id).join(','), pins: step === 0 ? pins.filter(p => p.id === 'dest') : pins, line: step === 4 ? stopPts.filter(x => x.p).map(x => x.p!) : undefined,
      center: c || { lat: 25, lng: 10 }, zoom: c ? 5 : 2,
      onPoi: step === 4 ? async (placeId: string) => { if (!g) return; try { const sp = await placeBasics(g, placeId); addStop(sp.name, sp) } catch { s.notify('Couldn’t look that place up. Try again in a moment.') } } : undefined,
    }
  }, [showMap, step, dest?.name, dest?.lat, s.stops, g]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)

  /* ---- step 1: where ---- */
  const where = useSearch(['country', 'administrative_area_level_1'])
  const setDest = (d: { name: string; placeId?: string; lat?: number; lng?: number; country?: string }) => {
    const year = s.start ? ' ' + s.start.getUTCFullYear() : ''
    void s.setTrip({ dest: d, ...(s.trip.nameAuto || !s.trip.name ? { name: (d.name + year).slice(0, 60), nameAuto: true } : {}) })
  }
  const typedDest = () => {
    const t = where.q.trim()
    if (!t) return false
    const c = COUNTRIES.find(x => x[0].toLowerCase() === t.toLowerCase())
    setDest(c ? { name: c[0], country: c[1], lat: c[2], lng: c[3] } : { name: t.replace(/\b\w/g, m => m.toUpperCase()).slice(0, 50) })
    where.setQ('')
    return true
  }
  const localCountries = !g && where.dq.length >= 2 ? COUNTRIES.filter(c => c[0].toLowerCase().startsWith(where.dq.toLowerCase())).slice(0, 4) : []

  /* ---- step 2: who ---- */
  const [name, setName] = useState(() => (s.me?.name && s.me.name !== 'Me' ? String(s.me.name) : ''))
  const saveName = () => { const n = name.trim().slice(0, 40); if (n && s.uid && n !== s.me?.name) void s.setPerson(s.uid, { name: n }) }
  const canShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function'
  const share = async () => { try { await (navigator as any).share({ title: s.trip.name || 'Our trip', text: 'Plan ' + (s.trip.name || 'our trip') + ' with me', url: s.invite }); setInvited(true) } catch { /* closed the share sheet */ } }
  const copyInvite = async () => { if (await s.copy(s.invite, 'Invite link copied')) setInvited(true) }

  /* ---- step 3: when ---- */
  const setDates = (a: string, b: string) => {
    if (!a || !b) return
    const legs = s.legs.length ? s.legs.map((l, i) => ({ ...l, date: i === 0 ? a : i === s.legs.length - 1 ? b : l.date })) : null
    if (legs) s.setFlightPlan(legs, { start: a, end: b, length: 'dates' }); else void s.setTrip({ start: a, end: b, length: 'dates' })
    if (s.trip.nameAuto && dest) void s.setTrip({ name: (dest.name + ' ' + a.slice(0, 4)).slice(0, 60) })
  }

  /* ---- step 4: flights ---- */
  const home = s.legs[0]?.from || s.me?.homeAirport || ''
  const arr = s.legs[0]?.to || '', dep = s.legs.length > 1 ? s.legs[s.legs.length - 1].from : arr
  /* The same ranking the airport box uses: the big hubs of that country first. */
  const suggested = useMemo(() => {
    if (!dest?.country) return []
    const ranked = searchAirports(s.airports, dest.name, 8).filter(a => a.country === dest.country)
    return (ranked.length >= 2 ? ranked : s.airports.filter(a => a.country === dest.country && a.large)).slice(0, 5)
  }, [s.airports, dest?.country, dest?.name])
  const setFlights = (h: string, a: string, d: string) => {
    if (h && s.uid && h !== s.me?.homeAirport) void s.setPerson(s.uid, { homeAirport: h })
    s.setFlightPlan([{ from: h, to: a, date: s.trip.start || '' }, { from: d || a, to: h, date: s.trip.end || '' }])
  }
  const flightUrl = s.okLegs.length && s.okLegs.length === s.legs.length ? googleFlightsUrl(s.okLegs, s.travelers) : ''

  /* ---- step 5: stops ---- */
  const places = useSearch()
  const [pop, setPop] = useState<string | null>(null)
  const addStop = (city: string, spot?: Spot) => { s.addStop(city, spot ? { spot } : {}); setPop(city); haptic(8); setTimeout(() => setPop(null), 600) }
  const japan = dest?.country === 'JP' || (!dest && s.japan)
  const popular = japan ? CANDS.filter(c => c.kind === 'base' && !s.stops.some(x => x.city === c.city)) : []
  const typedStop = () => { const t = places.q.trim(); if (!t) return; const c = candOf(t); addStop(c?.city || t.replace(/\b\w/g, m => m.toUpperCase())); places.setQ('') }

  /* ---- step 6: nights ---- */
  const diff = s.avail != null ? s.avail - s.placed : 0
  const ourPick = () => { if (s.avail != null) s.fitAll(); else s.commitChain(s.stops.map(st => ({ ...st, nights: s.suggestNights(st.city) })), 'Nights set to our pick.', 'nights') }

  const spots = s.live.length
  const mini = s.stops.map(st => { const p = s.ptOf(st); return { city: st.city, ...(p || {}) } })
  const d1 = parseYmd(s.trip.start), d2 = parseYmd(s.trip.end)

  return <div className="fullscr wiz" role="dialog" aria-modal="true" aria-label="Get started" data-wiz={step}>
    <header className="wiz-h">
      <button type="button" className="icon-btn" aria-label="Back" disabled={step === 0} onClick={() => goto(step - 1, 'rev')}><ArrowLeft size={20} /></button>
      <ol className="wiz-dots" aria-label={'Step ' + (step + 1) + ' of 8'}>{STEPS.map((t, i) => <li key={t} className={i < step || (i === step && locked) ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined} />)}</ol>
      <button type="button" className="icon-btn" aria-label="Close and finish later" onClick={close}><X size={20} /></button>
    </header>
    <div className={'wiz-b ' + dir} key={step}>
      <h1>{step === 7 ? (s.trip.name || 'Your trip') : STEPS[step]}</h1>
      {showMap && <div className="wiz-map"><LiveMap /></div>}

      {step === 0 && <>
        <p className="wiz-p">A country or a region is plenty. You’ll pick the towns in a minute.</p>
        <div className="wiz-search">
          <label className="psearch-in"><Search size={18} aria-hidden /><input value={where.q} onChange={e => where.setQ(e.target.value)} placeholder="e.g. Japan" aria-label="Where to?" autoFocus autoComplete="off" spellCheck={false}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (where.list[0]) void where.pick(where.list[0]).then(sp => { if (sp) setDest({ name: sp.name, placeId: sp.placeId, lat: sp.lat, lng: sp.lng, country: sp.country }) }); else typedDest() } }} /></label>
          {(where.list.length > 0 || localCountries.length > 0) && <div className="wiz-sugg" role="listbox">
            {where.list.map(x => <button key={x.placeId} type="button" className="ps-row" role="option" aria-selected="false" onClick={() => { void where.pick(x).then(sp => { if (sp) setDest({ name: sp.name, placeId: sp.placeId, lat: sp.lat, lng: sp.lng, country: sp.country }) }) }}><MapPin size={16} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span></button>)}
            {localCountries.map(c => <button key={c[1]} type="button" className="ps-row" role="option" aria-selected="false" onClick={() => { setDest({ name: c[0], country: c[1], lat: c[2], lng: c[3] }); where.setQ('') }}><MapPin size={16} aria-hidden /><span><b>{c[0]}</b></span></button>)}
          </div>}
        </div>
        {dest && <p className="wiz-chosen" data-dest={dest.name}><MapPin size={18} aria-hidden /><b>{dest.name}</b></p>}
        <div className="wiz-acts">
          <LockBtn done={locked} disabled={!dest && !where.q.trim()} onLock={() => { if (dest || typedDest()) lock() }}>{dest ? 'Yes, ' + dest.name : 'Continue'}</LockBtn>
          <button type="button" className="link" onClick={skip}>Not sure yet</button>
        </div>
      </>}

      {step === 1 && <>
        <p className="wiz-p">Start with you.</p>
        <label className="fl big">Your first name<input value={name} onChange={e => setName(e.target.value)} onBlur={saveName} placeholder="e.g. Sam" maxLength={40} autoFocus aria-label="Your first name" /></label>
        <div className="wiz-invite">
          <p className="g-label">Invite your friend</p>
          <p className="wiz-p small">Anyone with the link can open and edit this trip, so send it only to the person you’re going with.</p>
          <div className="g-actions">
            <button type="button" className="btn" onClick={copyInvite}><Copy size={15} aria-hidden />Copy invite link</button>
            {canShare && <button type="button" className="btn" onClick={share}><Share2 size={15} aria-hidden />Share</button>}
          </div>
        </div>
        <div className="wiz-acts">
          <LockBtn done={locked} disabled={!name.trim()} onLock={() => lock(saveName)}>{invited ? 'Invite sent, next' : 'Next'}</LockBtn>
          <button type="button" className="link" onClick={() => { saveName(); skip() }}>Invite later</button>
        </div>
      </>}

      {step === 2 && <>
        {!rough ? <>
          <p className="wiz-p">{d1 && d2 ? fmtDate(d1) + ' to ' + fmtDate(d2) + '. Tap to change.' : 'Tap the day you leave, then the day you come home.'}</p>
          <div className="wiz-cal"><Calendar a={s.trip.start || ''} b={s.trip.end || ''} onChange={setDates} onClose={() => {}} /></div>
        </> : <>
          <p className="g-label">Roughly how long?</p>
          <div className="opts">{LENGTHS.map(l => <Opt key={l.id} title={l.title} meta={l.nights + ' nights'} on={s.trip.length === l.id} onClick={() => { void s.setTrip({ length: l.id, ...(s.trip.end ? { end: null } : {}) }) }} />)}</div>
          <p className="g-label">And when?</p>
          <div className="opts two">{SEASONS.map(x => <Opt key={x.id} title={x.title} meta={japan ? x.when : undefined} on={s.trip.season === x.id} onClick={() => { void s.setTrip({ season: x.id }) }} />)}</div>
        </>}
        <div className="wiz-acts">
          <LockBtn done={locked} disabled={rough ? !s.trip.length : !(d1 && d2)} onLock={() => lock(() => { if (rough) s.mark('dates', 'done') })}>{rough ? 'That’ll do for now' : d1 && d2 ? 'Lock in these dates' : 'Pick your dates'}</LockBtn>
          <button type="button" className="link" onClick={() => setRough(!rough)}>{rough ? 'I know my dates' : 'Not sure yet'}</button>
        </div>
      </>}

      {step === 3 && <>
        <p className="wiz-p">Your home airport, and where you’ll land.</p>
        <div className="wiz-air"><span className="fl-t">Flying from</span><AirportField label="Home airport" value={home} icon="from" placeholder="City or airport" onPick={c => setFlights(c, arr, dep)} /></div>
        {suggested.length > 0 && <>
          <p className="g-label">Land in {dest?.name}</p>
          <div className="chips" role="group" aria-label="Arrival airport">{suggested.map(a => <button key={a.code} type="button" className={'chip air' + (arr === a.code ? ' on' : '')} aria-pressed={arr === a.code} disabled={!home} onClick={() => setFlights(home, a.code, dep && dep !== arr ? dep : a.code)}><b>{a.code}</b>{a.city}</button>)}</div>
          {arr && <><p className="g-label">Fly home from</p>
            <div className="chips" role="group" aria-label="Departure airport">{suggested.map(a => <button key={a.code} type="button" className={'chip air' + (dep === a.code ? ' on' : '')} aria-pressed={dep === a.code} onClick={() => setFlights(home, arr, a.code)}><b>{a.code}</b>{a.city}</button>)}</div></>}
        </>}
        {!suggested.length && <div className="wiz-air"><span className="fl-t">Landing at</span><AirportField label="Arrival airport" value={arr} icon="to" placeholder="City or airport" onPick={c => setFlights(home, c, c)} /></div>}
        {flightUrl && <p className="wiz-links"><a className="btn" href={flightUrl} target="_blank" rel="noopener noreferrer">Find flights<ExternalLink size={14} aria-hidden /></a>
          <button type="button" className="link" onClick={() => s.setFlightForm({ leg: s.okLegs.find(okLeg) })}>Booked already?</button></p>}
        <div className="wiz-acts">
          <LockBtn done={locked} disabled={!home || !arr} onLock={() => lock()}>{home && arr ? home + ' to ' + arr + ', next' : 'Pick your airports'}</LockBtn>
          <button type="button" className="link" onClick={skip}>Skip for now</button>
        </div>
      </>}

      {step === 4 && <>
        <p className="wiz-p">{g ? 'Search, or tap a town on the map. Each one becomes a stop.' : 'Type a town or city. Each one becomes a stop.'}</p>
        <div className="wiz-search">
          <label className="psearch-in"><Search size={18} aria-hidden /><input value={places.q} onChange={e => places.setQ(e.target.value)} placeholder="Add a city or town" aria-label="Add a stop" autoComplete="off" spellCheck={false}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (places.list[0]) void places.pick(places.list[0]).then(sp => { if (sp) addStop(sp.name, sp) }); else if (!g) typedStop() } }} /></label>
          {places.list.length > 0 && <div className="wiz-sugg" role="listbox">{places.list.map(x => <button key={x.placeId} type="button" className="ps-row" role="option" aria-selected="false" onClick={() => { void places.pick(x).then(sp => { if (sp) addStop(sp.name, sp) }) }}><MapPin size={16} aria-hidden /><span><b>{x.main}</b><small>{x.secondary}</small></span></button>)}</div>}
        </div>
        {s.stops.length > 0 && <ol className="wiz-stops">{s.stops.map((st, i) => <li key={st.id} className={pop === st.city ? 'popin' : ''} data-stop={st.id}><i>{i + 1}</i><b>{st.city}</b><button type="button" className="icon-btn sm" aria-label={'Remove ' + st.city} onClick={() => s.removeCity(st.city)}><X size={14} /></button></li>)}</ol>}
        {popular.length > 0 && <><p className="g-label">Popular stops</p>
          <div className="chips">{popular.slice(0, 6).map(c => <button key={c.city} type="button" className="chip" onClick={() => addStop(c.city)}>{c.city}<small>{c.vibe.split(',')[0]}</small></button>)}</div></>}
        <div className="wiz-acts">
          <LockBtn done={locked} disabled={!s.stops.length} onLock={() => lock()}>{s.stops.length ? s.stops.length + (s.stops.length === 1 ? ' stop' : ' stops') + ', next' : 'Add a stop'}</LockBtn>
          <button type="button" className="link" onClick={skip}>Skip for now</button>
        </div>
      </>}

      {step === 5 && <>
        {s.stops.length > 0 ? <>
          <NightsBar />
          <p className={'n-say' + (diff ? ' off' : '')}>{s.avail == null ? s.placed + ' nights in all.' : diff === 0 ? 'All ' + s.avail + ' nights placed.' : diff > 0 ? diff + (diff === 1 ? ' night' : ' nights') + ' left to place.' : -diff + (diff === -1 ? ' night' : ' nights') + ' over.'}</p>
          <ul className="n-list">{s.stops.map(st => <li key={st.id}><span className="n-c"><b>{st.city}</b></span><Stepper id={st.id} /></li>)}</ul>
          <button type="button" className="btn" onClick={ourPick}>Our pick</button>
        </> : <p className="wiz-p">No stops yet, so nothing to split. You can do this later on the Map.</p>}
        <div className="wiz-acts">
          <LockBtn done={locked} onLock={() => lock(() => { if (s.stops.length && diff === 0) s.mark('nights', 'done') })}>{s.stops.length ? 'That works' : 'Next'}</LockBtn>
          {s.stops.length > 0 && <button type="button" className="link" onClick={skip}>Decide later</button>}
        </div>
      </>}

      {step === 6 && <>
        <p className="wiz-p">Pick a neighbourhood for now. Hotels come later.</p>
        <ul className="wiz-stays">{s.stops.map(st => <li key={st.id} data-stop={st.id}>
          <b>{st.city}<small>{nightsOf(st)} {nightsOf(st) === 1 ? 'night' : 'nights'}</small></b>
          <div className="chips">{areasFor(st.city).slice(0, 3).map(a => <button key={a.name} type="button" className={'chip' + (st.area === a.name ? ' on' : '')} aria-pressed={st.area === a.name} title={a.why} onClick={() => { void s.setStop(st.id, { area: st.area === a.name ? null : a.name }, 'stay') }}>{a.name}</button>)}
            <button type="button" className={'chip' + (!st.area ? ' on quiet' : ' quiet')} aria-pressed={!st.area} onClick={() => { if (st.area) void s.setStop(st.id, { area: null }, 'stay') }}>Later</button></div>
        </li>)}</ul>
        {!s.stops.length && <p className="wiz-p">Add stops first and their neighbourhoods show up here.</p>}
        <div className="wiz-acts"><LockBtn done={locked} onLock={() => lock()}>{s.stops.some(st => st.area) ? 'Lock these in' : 'Next'}</LockBtn></div>
      </>}

      {step === 7 && <div className="wiz-fin" data-finale>
        <Confetti />
        <div className="tripcard">
          <MiniRoute stops={mini} draw numbers />
          <p className="tripcard-d">{d1 && d2 ? fmtDate(d1) + ' to ' + fmtDate(d2) : 'Dates open'}{s.persons.length ? ' · ' + s.persons.map(p => String(p.name).split(' ')[0]).join(' and ') : ''}</p>
          <ul className="tripcard-s"><li><b>{s.stops.length}</b>{s.stops.length === 1 ? 'stop' : 'stops'}</li><li><b>{s.placed || s.avail || 0}</b>nights</li><li><b>{spots}</b>{spots === 1 ? 'spot' : 'spots'}</li></ul>
        </div>
        <p className="wiz-p">That’s the shape of it. Everything can still change.</p>
        <div className="wiz-acts">
          <button type="button" className="btn pri big" onClick={finish}>Go to my trip</button>
          <button type="button" className="btn big" onClick={canShare ? share : copyInvite}>{canShare ? <Share2 size={16} aria-hidden /> : <Copy size={16} aria-hidden />}Invite friend</button>
        </div>
      </div>}
    </div>
    <Toasts quiet />
  </div>
}
