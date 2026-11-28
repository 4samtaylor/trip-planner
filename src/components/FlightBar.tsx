/* The airport field (a full-screen search on a phone, a list under the field on a desktop) and the range calendar.
   v6 cut the flight bar itself: airports are a proposal on the Flights panel, dates on the When panel. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { SearchSheet, isPhone } from './SearchSheet'
import { ChevronLeft, ChevronRight, Plane, PlaneLanding, PlaneTakeoff } from 'lucide-react'
import { useStore } from '../store'
import { searchAirports } from '../lib/airports'
import type { Airport } from '../lib/airports'
import { addDays, fmtDate, parseYmd, today, ymd } from '../lib/dates'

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
export function Calendar({ a, b, single, onChange, onClose, onNone, scroll, at }: { a: string; b: string; single?: boolean; onChange: (a: string, b: string) => void; onClose: () => void; onNone?: () => void; scroll?: boolean; at?: string }) {
  const base = parseYmd(a) || parseYmd(at) || addDays(today(), 30)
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
