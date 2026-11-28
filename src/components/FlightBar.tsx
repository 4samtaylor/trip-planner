/* Dates and flights, first thing on the trip. Reads like a flight search: from, to, dates, travelers.
   The search itself opens on Google Flights in a new tab with everything filled in. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createPortal } from 'react-dom'
import { SearchSheet, isPhone, useVisualHeight } from './SearchSheet'
import { ArrowLeft, CalendarDays, Check, ChevronLeft, ChevronRight, ExternalLink, Minus, Plane, PlaneLanding, PlaneTakeoff, Plus, Users, X } from 'lucide-react'
import { useStore } from '../store'
import { searchAirports } from '../lib/airports'
import type { Airport } from '../lib/airports'
import { addDays, fmtDate, parseYmd, today, ymd } from '../lib/dates'
import { flightForLeg, googleFlightsUrl, googleLegUrl, kayakUrl, okLeg, shapeOf, skyscannerUrl } from '../lib/flights'
import type { Leg } from '../lib/types'

/* ---------- airport type-ahead ---------- */
/* A desktop popover opens under its own field. If that would land on top of another field (the row below, say),
   it moves further down until it covers none of them. */
function useClearOfFields(pop: React.RefObject<HTMLElement | null>, open: boolean, own: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = pop.current
    if (!open || !el) return
    el.style.marginTop = ''
    for (let i = 0; i < 4; i++) {
      const r = el.getBoundingClientRect()
      const hit = [...document.querySelectorAll<HTMLElement>('.fcell')].filter(c => !own.current?.contains(c)).map(c => c.getBoundingClientRect())
        .filter(c => c.width > 0 && c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top)
      if (!hit.length) break
      el.style.marginTop = (parseFloat(el.style.marginTop || '0') + Math.max(...hit.map(c => c.bottom)) - r.top + 8) + 'px'
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
}

export function AirportField({ label, value, onPick, icon, placeholder, autoOpen }: { label: string; value: string; onPick: (code: string) => void; icon?: 'from' | 'to'; placeholder?: string; autoOpen?: boolean }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), pop = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const cur = s.airport(value)
  const results = useMemo(() => searchAirports(s.airports, q, phone ? 12 : 8), [s.airports, q, phone])
  const country = results.length > 1 && results.every(a => a.country === results[0].country) && q.trim().length >= 4 && results[0].countryName.toLowerCase().startsWith(q.trim().toLowerCase()) ? results[0].countryName : ''
  useEffect(() => { setHi(0) }, [q])
  /* Opened from a tap: the field is put in the page and focused in the same tick, so a phone raises its keyboard.
     A timeout or an effect here would give iOS a caret and no keyboard. */
  const openNow = () => {
    flushSync(() => { setPhone(isPhone()); setOpen(true) })
    input.current?.focus()
  }
  /* Opened by the guide rather than by a tap on this field: the guide's own tap has already put focus in a
     stand-in field (see askBar), and focus moves from there to here, which keeps the keyboard up. */
  useEffect(() => { if (autoOpen && !open) { setPhone(isPhone()); setOpen(true) } }, [autoOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && autoOpen && document.activeElement !== input.current) input.current?.focus() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const close = (refocus = true) => { setOpen(false); setQ(''); if (refocus) setTimeout(() => { try { trigger.current?.focus({ preventScroll: true }) } catch { /* gone */ } }, 0) }
  useEffect(() => {
    if (!open || phone) return
    const out = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) close(false) }
    document.addEventListener('pointerdown', out)
    return () => document.removeEventListener('pointerdown', out)
  }, [open, phone]) // eslint-disable-line react-hooks/exhaustive-deps
  useClearOfFields(pop, open && !phone, box)
  const pick = (a: Airport) => { onPick(a.code); close() }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(results.length - 1, h + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)) }
    else if (e.key === 'Enter' && results[hi]) { e.preventDefault(); pick(results[hi]) }
  }
  const Icon = icon === 'to' ? PlaneLanding : PlaneTakeoff
  const listId = 'af-' + label.replace(/\W/g, '')
  const HINT = 'City, airport code or country'
  const rows = q.trim().length < 2 ? (phone ? null : <p className="af-hint">Type a city, an airport code, or a country like “Japan”.</p>)
    : !results.length ? <p className="af-hint">{s.airports.length ? 'No airports match that.' : 'Loading airports…'}</p>
    : <>
      {country && <p className="af-head">Airports in {country}</p>}
      {results.map((a, i) => <button key={a.code} type="button" role="option" aria-selected={i === hi} className={'af-row' + (i === hi ? ' hi' : '')} onMouseEnter={() => setHi(i)} onPointerDown={e => e.preventDefault()} onClick={() => pick(a)}>
        <Plane size={15} aria-hidden />
        <span><b>{a.city}</b><small>{a.name}{country ? '' : ' · ' + a.countryName}</small></span>
        <em>{a.code}</em>
      </button>)}
    </>
  const cell = <button ref={trigger} type="button" className="fcell" disabled={!s.canEdit} onClick={openNow} aria-label={label + (cur ? ': ' + cur.city + ', ' + cur.code : value ? ': ' + value : ', not set')}>
    <Icon size={18} aria-hidden />
    <span className="fcell-t"><small>{label}</small>{cur ? <b className="ap"><span>{cur.city}</span><em>{cur.code}</em></b> : value ? <b>{value}</b> : <span className="ph">{placeholder || 'City or airport'}</span>}</span>
  </button>
  /* Phone: the cell stays where it is and a full-screen sheet does the searching. */
  if (phone && open) return <div className="af" ref={box}>
    {cell}
    <SearchSheet label={label} hint={HINT} value={q} onChange={setQ} onClose={() => close()} onKeyDown={keys} inputRef={input} placeholder={label} listId={listId}>{rows}</SearchSheet>
  </div>
  return <div className={'af' + (open ? ' open' : '')} ref={box}>
    {!open ? cell
      : <div className="fcell editing">
        <Icon size={18} aria-hidden />
        <span className="fcell-t"><small>{label}</small>
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="City, airport or country" aria-label={label} role="combobox" aria-expanded={results.length > 0} aria-controls={listId}
            inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false} onKeyDown={keys} />
        </span>
      </div>}
    {open && <div className="af-pop" id={listId} role="listbox" ref={pop}>{rows}</div>}
  </div>
}

/* ---------- two-month range calendar ---------- */
const MONTH = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
function monthCells(y: number, m: number): (string | null)[] {
  const first = new Date(Date.UTC(y, m, 1, 12)), n = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate()
  const out: (string | null)[] = Array(first.getUTCDay()).fill(null)
  for (let d = 1; d <= n; d++) out.push(ymd(new Date(Date.UTC(y, m, d, 12))))
  return out
}
export function Calendar({ a, b, single, onChange, onClose, onNone, scroll }: { a: string; b: string; single?: boolean; onChange: (a: string, b: string) => void; onClose: () => void; onNone?: () => void; scroll?: boolean }) {
  const base = parseYmd(a) || addDays(today(), 30)
  const [ym, setYm] = useState(() => [base.getUTCFullYear(), base.getUTCMonth()] as [number, number])
  const [from, setFrom] = useState(a), [to, setTo] = useState(b), [hover, setHover] = useState('')
  const min = ymd(today())
  const two = (() => { try { return matchMedia('(min-width: 700px)').matches } catch { return true } })()
  /* On a phone the months simply scroll: this one and the next seventeen. No arrows to find. */
  const t0 = today()
  const months: [number, number][] = scroll ? Array.from({ length: 18 }, (_, i) => { const x = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + i, 1)); return [x.getUTCFullYear(), x.getUTCMonth()] as [number, number] })
    : [ym, ...(two ? [[ym[1] === 11 ? ym[0] + 1 : ym[0], (ym[1] + 1) % 12] as [number, number]] : [])]
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (scroll) try { grid.current?.querySelector('[data-ym="' + ym[0] + '-' + ym[1] + '"]')?.scrollIntoView({ block: 'start' }) } catch { /* fine */ } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shift = (d: number) => setYm(([y, m]) => { const x = new Date(Date.UTC(y, m + d, 1)); return [x.getUTCFullYear(), x.getUTCMonth()] })
  const tap = (d: string) => {
    if (single) { setFrom(d); onChange(d, ''); onClose(); return }
    if (!from || (from && to) || d <= from) { setFrom(d); setTo(''); return }
    setTo(d); onChange(from, d)
  }
  const end = to || (from && hover > from ? hover : '')
  const nights = from && to ? Math.round((+parseYmd(to)! - +parseYmd(from)!) / 864e5) : 0
  return <div className={'cal' + (scroll ? ' scroll' : '')} role={scroll ? undefined : 'dialog'} aria-label={single ? 'Choose a date' : 'Choose your dates'}>
    {!scroll && <div className="cal-nav">
      <button type="button" className="icon-btn" aria-label="Earlier months" onClick={() => shift(-1)}><ChevronLeft size={18} /></button>
      <button type="button" className="icon-btn" aria-label="Later months" onClick={() => shift(1)}><ChevronRight size={18} /></button>
    </div>}
    <div className="cal-months" ref={grid}>
      {months.map(([y, m]) => <div className="cal-m" key={y + '-' + m} data-ym={y + '-' + m}>
        <p className="cal-t">{MONTH(new Date(Date.UTC(y, m, 1, 12)))}</p>
        <div className="cal-g" role="grid">
          {DOW.map((d, i) => <span key={i} className="cal-dow" aria-hidden>{d}</span>)}
          {monthCells(y, m).map((d, i) => d === null ? <span key={'e' + i} /> : <button key={d} type="button" data-d={d} disabled={d < min}
            className={'cal-d' + (d === from ? ' a' : '') + (d === to ? ' b' : '') + (from && end && d > from && d < end ? ' in' : '') + (d === min ? ' today' : '') + (from && end && (d === from || d === end) ? ' edge' : '')}
            aria-label={fmtDate(parseYmd(d)!) + (d === from ? ', start' : d === to ? ', end' : '')} aria-pressed={d === from || d === to}
            onMouseEnter={() => setHover(d)} onClick={() => tap(d)}>{Number(d.slice(8))}</button>)}
        </div>
      </div>)}
    </div>
    <div className="cal-f">
      <span className="cal-say">{single ? (from ? fmtDate(parseYmd(from)!) : 'Pick the day you fly') : from && to ? fmtDate(parseYmd(from)!) + ' to ' + fmtDate(parseYmd(to)!) + ' · ' + nights + (nights === 1 ? ' night' : ' nights') : from ? 'Now pick the day you fly home' : 'Pick the day you leave'}</span>
      {onNone && <button type="button" className="btn quiet" onClick={() => { onNone(); onClose() }}>No dates yet</button>}
      <button type="button" className="btn pri" onClick={onClose}>Done</button>
    </div>
  </div>
}
function DateCell({ a, b, single, label, onChange, onNone, ask }: { a: string; b: string; single?: boolean; label: string; onChange: (a: string, b: string) => void; onNone?: () => void; ask?: boolean }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState(false)
  const box = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const show = (on: boolean) => { setPhone(isPhone()); setOpen(on); if (!on) setTimeout(() => { try { trigger.current?.focus({ preventScroll: true }) } catch { /* gone */ } }, 0) }
  useEffect(() => { if (ask) { setPhone(isPhone()); setOpen(true) } }, [ask])
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { const t = e.target as Node; if (box.current && !box.current.contains(t) && !sheet.current?.contains(t)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') show(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useClearOfFields(pop, open && !phone, box)
  useVisualHeight(sheet)
  useEffect(() => { if (!(open && phone)) return; const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev } }, [open, phone])
  const da = parseYmd(a), db = parseYmd(b)
  return <div className={'dc' + (open ? ' open' : '')} ref={box}>
    <button ref={trigger} type="button" className="fcell" disabled={!s.canEdit} aria-expanded={open} aria-label={label + ': ' + (da ? fmtDate(da) + (db ? ' to ' + fmtDate(db) : '') : 'not set')} onClick={() => show(!open)}>
      <CalendarDays size={18} aria-hidden />
      <span className="fcell-t"><small>{label}</small>{da ? <b>{fmtDate(da)}{!single && <> <i aria-hidden>–</i> {db ? fmtDate(db) : <span className="ph">Return</span>}</>}</b> : <span className="ph">{single ? 'Date' : 'Depart – Return'}</span>}</span>
    </button>
    {open && !phone && <div className="cal-pop" ref={pop}><Calendar a={a} b={b} single={single} onChange={onChange} onClose={() => show(false)} onNone={onNone} /></div>}
    {/* Phone: the whole screen, a line that says what to do, months that scroll, and Done under the thumb. No keyboard involved. */}
    {open && phone && createPortal(<div className="csheet" ref={sheet} role="dialog" aria-modal="true" aria-label={single ? 'Choose a date' : 'Choose your dates'} data-cal-sheet>
      <div className="ssheet-top"><button type="button" className="icon-btn" aria-label="Back" onClick={() => show(false)}><ArrowLeft size={22} /></button><b className="csheet-t">{label}</b></div>
      <p className="ssheet-hint">{single ? 'Tap the day you fly.' : 'Tap the day you leave, then the day you’re back.'}</p>
      <Calendar scroll a={a} b={b} single={single} onChange={onChange} onClose={() => show(false)} onNone={onNone} />
    </div>, document.body)}
  </div>
}

/* ---------- the bar ---------- */
export default function FlightBar() {
  const s = useStore()
  const legs = s.legs
  const shape = shapeOf(legs)
  const [multi, setMulti] = useState(shape === 'multi')
  const [jaw, setJaw] = useState(shape === 'openjaw')
  useEffect(() => { if (shape === 'multi') setMulti(true); if (shape === 'openjaw') setJaw(true) }, [shape])
  const n = s.travelers
  const home = legs[0]?.from || s.me?.homeAirport || ''
  const dest = legs[0]?.to || ''
  const back = legs[1]?.from || ''
  const d1 = legs[0]?.date || (s.exactDates ? s.trip.start || '' : ''), d2 = legs[1]?.date || (s.exactDates ? s.trip.end || '' : '')
  const simple = (o: Partial<{ home: string; dest: string; back: string; d1: string; d2: string }>) => {
    const v = { home, dest, back: jaw ? back : '', d1, d2, ...o }
    const out: Leg[] = [{ from: v.home, to: v.dest, date: v.d1 }, { from: v.back || v.dest, to: v.home, date: v.d2 }]
    s.setFlightPlan(out)
  }
  const setLeg = (i: number, d: Partial<Leg>) => s.setFlightPlan(legs.map((l, k) => (k === i ? { ...l, ...d } : l)))
  const noDates = () => { if (!s.guard()) return; void s.setTrip({ start: null, end: null, flightPlan: legs.map(l => ({ ...l, date: '' })), ...(s.trip.length === 'dates' ? { length: null } : {}), guide: { when: null } }, 'flights'); s.setFocus('dates'); s.setGuideOpen(true) }
  const ready = legs.filter(okLeg)
  const all = legs.length > 0 && ready.length === legs.length
  const gUrl = all ? googleFlightsUrl(ready, n) : ''
  const kUrl = all ? kayakUrl(ready, n) : '', skyUrl = all ? skyscannerUrl(ready, n) : ''
  const booked = s.flights
  const nextLeg = ready.find(l => !flightForLeg(l, booked)) || ready[0]
  const ask = s.barAsk
  useEffect(() => { if (ask) { const t = setTimeout(() => s.setBarAsk(''), 400); return () => clearTimeout(t) } }, [ask]) // eslint-disable-line react-hooks/exhaustive-deps
  /* On a phone, a finished search folds to one line so the map comes first. */
  const [folded, setFolded] = useState(() => { try { return matchMedia('(max-width: 760px)').matches && legs.length > 0 && legs.every(okLeg) } catch { return false } })
  useEffect(() => { if (ask) setFolded(false) }, [ask])
  const missing = !home ? 'Choose where you fly from' : !dest ? 'Choose where you fly to' : !d1 || !d2 ? 'Choose your dates' : ''

  if (folded && gUrl) {
    const a = parseYmd(ready[0].date)!, b = parseYmd(ready[ready.length - 1].date)!
    return <section className="fbar-wrap folded" aria-label="Dates and flights" id="flightbar">
      <div className="fsum">
        <button type="button" className="fsum-t" aria-expanded={false} onClick={() => setFolded(false)} aria-label="Change flights and dates">
          <Plane size={17} aria-hidden />
          <span><b>{ready.length > 2 ? ready[0].from + ' and ' + (ready.length - 1) + ' more flights' : ready[0].from + ' to ' + ready[0].to + (ready[1] && ready[1].from !== ready[0].to ? ', home from ' + ready[1].from : '')}</b>
            <small>{fmtDate(a)}{ready.length > 1 ? ' to ' + fmtDate(b) : ''} · {n} {n === 1 ? 'traveler' : 'travelers'}{booked.length ? ' · ' + booked.length + ' booked' : ''}</small></span>
        </button>
        <a className="btn pri find" href={gUrl} target="_blank" rel="noopener noreferrer">Flights<ExternalLink size={14} aria-hidden /></a>
      </div>
    </section>
  }
  return <section className={'fbar-wrap' + (multi ? ' multi' : '')} aria-label="Dates and flights" id="flightbar">
    {!multi ? <div className="fbar">
      <AirportField label="From" icon="from" value={home} placeholder="Home airport" autoOpen={ask === 'from'} onPick={c => { simple({ home: c }); if (s.uid && s.me?.homeAirport !== c) void s.setPerson(s.uid, { homeAirport: c }) }} />
      <AirportField label="To" icon="to" value={dest} placeholder="Where to?" onPick={c => simple({ dest: c })} />
      <DateCell label="Dates" a={d1} b={d2} ask={ask === 'dates'} onChange={(a, b) => simple({ d1: a, d2: b })} onNone={noDates} />
      <div className="fcell trav" role="group" aria-label={'Travelers: ' + n}>
        <Users size={18} aria-hidden />
        <span className="fcell-t"><small>Travelers</small><b>{n}</b></span>
        <span className="trav-b">
          <button type="button" disabled={!s.canEdit || n <= 1} aria-label="One traveler fewer" onClick={() => { if (s.guard()) void s.setTrip({ travelers: n - 1 }) }}><Minus size={14} /></button>
          <button type="button" disabled={!s.canEdit || n >= 8} aria-label="One more traveler" onClick={() => { if (s.guard()) void s.setTrip({ travelers: n + 1 }) }}><Plus size={14} /></button>
        </span>
      </div>
    </div>
      : <div className="fmulti">
        <ol className="flegs">
          {legs.map((l, i) => <li key={i} data-leg={i}>
            <span className="fleg-n">Flight {i + 1}</span>
            <AirportField label="From" icon="from" value={l.from} onPick={c => setLeg(i, { from: c })} />
            <AirportField label="To" icon="to" value={l.to} onPick={c => setLeg(i, { to: c })} />
            <DateCell label="Date" single a={l.date} b="" onChange={a => setLeg(i, { date: a })} />
            <button type="button" className="icon-btn" disabled={!s.canEdit || legs.length <= 1} aria-label={'Remove flight ' + (i + 1)} onClick={() => s.setFlightPlan(legs.filter((_l, k) => k !== i))}><X size={16} /></button>
          </li>)}
        </ol>
        <div className="fmulti-f">
          <button type="button" className="btn sm" disabled={!s.canEdit || legs.length >= 6} onClick={() => { const last = legs[legs.length - 1]; s.setFlightPlan([...legs, { from: last?.to || '', to: '', date: '' }]) }}><Plus size={14} aria-hidden />Add a flight</button>
          <span className="fmulti-t"><Users size={15} aria-hidden />{n} {n === 1 ? 'traveler' : 'travelers'}
            <button type="button" className="icon-btn sm" disabled={!s.canEdit || n <= 1} aria-label="One traveler fewer" onClick={() => { if (s.guard()) void s.setTrip({ travelers: n - 1 }) }}><Minus size={14} /></button>
            <button type="button" className="icon-btn sm" disabled={!s.canEdit || n >= 8} aria-label="One more traveler" onClick={() => { if (s.guard()) void s.setTrip({ travelers: n + 1 }) }}><Plus size={14} /></button>
          </span>
          {gUrl ? <a className="btn pri find" href={gUrl} target="_blank" rel="noopener noreferrer">Find all flights<ExternalLink size={14} aria-hidden /></a> : <button type="button" className="btn pri find" disabled>Find all flights</button>}
        </div>
      </div>}

    {!multi && jaw && <div className="fbar-jaw">
      <AirportField label="Fly home from" icon="from" value={back && back !== dest ? back : ''} placeholder="A different airport" onPick={c => simple({ back: c })} />
      <p>Land in one city, fly home from another. No backtracking.</p>
    </div>}

    <div className="fbar-x">
      {!multi && <label className="ftog"><input type="checkbox" checked={jaw} disabled={!s.canEdit} onChange={e => { setJaw(e.target.checked); if (!e.target.checked && back && back !== dest) simple({ back: '' }) }} /><span>Fly home from a different airport</span></label>}
      {!multi ? <button type="button" className="link" disabled={!s.canEdit} onClick={() => { setMulti(true); if (legs.length < 2) s.setFlightPlan([{ from: home, to: dest, date: d1 }, { from: dest, to: home, date: d2 }]) }}><Plus size={14} aria-hidden />Add a flight</button>
        : shape !== 'multi' && <button type="button" className="link" onClick={() => setMulti(false)}>Back to a simple round trip</button>}
      <span className="fbar-sp" />
      {nextLeg && <button type="button" className="link" disabled={!s.canEdit} onClick={() => s.setFlightForm({ leg: nextLeg })}><Check size={14} aria-hidden />We booked a flight</button>}
      {!multi && (gUrl ? <a className="btn pri find" href={gUrl} target="_blank" rel="noopener noreferrer">Find flights<ExternalLink size={14} aria-hidden /></a>
        : <button type="button" className="btn pri find" disabled title={missing}>Find flights</button>)}
    </div>
    {gUrl && <div className="fbar-alt">
      <span className="muted">Also on</span>
      {multi && ready.map((l, i) => <a key={i} href={googleLegUrl(l, n)} target="_blank" rel="noopener noreferrer">Flight {i + 1}: {l.from} to {l.to} on Google Flights</a>)}
      {kUrl && <a href={kUrl} target="_blank" rel="noopener noreferrer">Kayak</a>}
      {skyUrl && <a href={skyUrl} target="_blank" rel="noopener noreferrer">Skyscanner</a>}
    </div>}
    {booked.length > 0 && <ul className="fbooked" aria-label="Booked flights">
      {booked.map(f => { const d = parseYmd(f.date); return <li key={f.id}>
        <button type="button" onClick={() => s.setFlightForm({ flight: f })} aria-label={'Edit flight ' + f.from + ' to ' + f.to}>
          <Check size={14} aria-hidden /><b>{f.from} to {f.to}</b>
          <span>{[[f.airline, f.number].filter(Boolean).join(' '), d ? fmtDate(d) : '', f.departTime || ''].filter(Boolean).join(' · ')}</span>
          {f.code && <em>{f.code}</em>}
        </button>
      </li> })}
    </ul>}
  </section>
}
