import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, ExternalLink, Minus, Plus } from 'lucide-react'
import { useStore } from '../store'
import type { Store } from '../store'
import { CHAPTERS, buildSteps, chKey, nextStep } from '../lib/steps'
import type { Step } from '../lib/steps'
import { CANDS, LENGTHS, LENGTH_WHY, SEASONS, SEASON_NOTE, SEASON_WHY, areasFor, coreFor, nightsAdvice, seasonOfMonth } from '../lib/expert'
import { draftDays, nightsOf, stayName } from '../lib/plan'
import { fmtDay } from '../lib/dates'
import { isMust, voteOf } from '../lib/logic'
import { flightForLeg, googleFlightsUrl, legLabel, okLeg } from '../lib/flights'
import { Opt } from './ui'
import { checkPlan } from '../lib/checks'

const WHY: Partial<Record<Step['kind'], string>> = {
  dates: 'Dates decide everything else: how many nights you have, what’s open, and when tickets go on sale.',
  flights: 'Flying into one city and home from another usually costs about the same as a round trip, and you never double back.',
  places: 'Fewer bases, longer stays. Day trips give you the variety without packing a bag.',
  route: 'Start near where you land and finish near where you fly home. Every stop in between should be on the way.',
  nights: 'Count nights, not days. A place with one night gives you one evening and one morning.',
  stay: 'Where you sleep decides how your evenings feel. Pick the neighbourhood first, then any well-rated hotel in it.',
  days: 'Two sights a day, plus meals, is a full day. Leave the rest open.',
  book: 'A few tickets open on a set day and sell out within hours. Everything else can wait.',
}

export function useSteps(s: Store) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const steps = useMemo(() => buildSteps(s), [s.trip, s.stops, s.live, s.days, s.splits, s.later, s.bookRows, s.uid, s.avail, s.placed, s.nDays, s.datesSure, s.exactDates, s.flights, s.legs, s.bookings])
  const news = s.activity.filter(a => a.fresh)
  const live = s.activity.filter(a => a.live)
  const focused = s.focus ? steps.find(x => x.id === s.focus) || null : null
  const global = nextStep(steps)
  /* Zoomed into a stop, the guide talks about that stop: its stay on the stay page, its days on the days page. */
  const hereId = s.view.name === 'trip' ? undefined : s.view.id
  const want = s.view.name === 'days' ? 'days' : 'stay'
  const local = hereId ? steps.find(x => x.stopId === hereId && x.status === 'todo' && (x.kind === want || (want === 'days' && x.kind === 'talk'))) || null : null
  /* Once a question is on screen it stays until you answer or skip it. Someone else's edit never swaps it out from under you. */
  const stick = useRef<string | null>(null)
  const held = !hereId && stick.current ? steps.find(x => x.id === stick.current && x.status === 'todo') || null : null
  const cur = focused || local || held || global
  useEffect(() => { if (!hereId) stick.current = !focused && cur ? cur.id : stick.current }, [cur?.id, hereId, focused]) // eslint-disable-line react-hooks/exhaustive-deps
  const hereStop = hereId ? s.stopMap[hereId] : undefined
  return { steps, cur, news, live, focused: !!focused, global, isLocal: !focused && !!local, settled: !focused && !local && hereStop ? hereStop : null }
}

export default function Guide() {
  const s = useStore()
  const { steps, cur: curAny, news, live, global, isLocal, settled } = useSteps(s)
  /* On a stop with nothing left to ask, say so instead of talking about somewhere else. */
  const cur = settled ? null : curAny
  const [why, setWhy] = useState(false)
  const [showSkipped, setShowSkipped] = useState(false)
  const [showLive, setShowLive] = useState(false)
  const showNews = news.length > 0 && !s.focus
  const chNow = showNews ? 0 : cur?.ch || 10
  const skippedCh = CHAPTERS.map((_, i) => i + 1).filter(c => s.trip.guide?.[chKey(c)] === 'skipped' && steps.some(x => x.ch === c && x.status === 'skipped'))
  const skippedSteps = steps.filter(x => x.status === 'skipped' && !skippedCh.includes(x.ch))
  const nSkipped = skippedCh.length + skippedSteps.length
  const part = s.view.name === 'days' ? 'days' : 'stay'
  const line = showNews ? 'Since you last looked' : cur ? 'Next: ' + cur.line : settled ? 'Nothing more to ask about ' + (part === 'days' ? 'your days in ' : 'the stay in ') + settled.city : 'Your plan is set'
  const jump = (c: number) => { const st = steps.find(x => x.ch === c && x.status === 'todo') || steps.find(x => x.ch === c); if (st) { s.setFocus(st.id); setWhy(false); s.setGuideOpen(true) } }
  const advance = () => { s.setFocus(null); setWhy(false) }
  const skip = () => { if (!cur) return; if (cur.kind === 'talk') s.setLater([...s.later, cur.placeId!]); else s.mark(cur.id, 'skipped'); advance() }
  const skipChapter = () => { if (!cur) return; s.mark(chKey(cur.ch), 'skipped'); advance(); if (s.view.name !== 'trip') s.go({ name: 'trip' }) }
  const resume = (id: string, ch?: number) => { s.mark(ch ? chKey(ch) : id, null); if (ch) jump(ch); else s.setFocus(id); setShowSkipped(false) }
  const chSteps = cur ? steps.filter(x => x.ch === cur.ch) : []
  const firstOfCh = !!cur && chSteps[0]?.id === cur.id
  const deep = !!cur && cur.ch === 5 && cur.status === 'todo'
  const canSkipCh = !!cur && cur.status === 'todo' && (cur.ch === 4 || cur.ch === 5 || cur.ch === 1) && chSteps.filter(x => x.status === 'todo').length > (cur.ch === 5 ? 0 : 1)
  const chWord = cur ? (cur.ch === 5 ? 'Skip to booking' : 'Skip ' + CHAPTERS[cur.ch - 1].toLowerCase()) : ''
  const due = !s.datesSure ? undefined : s.bookRows.filter(r => !r.booked && r.days != null && (r.tone === 'late' || r.tone === 'open' || (r.tone === 'soon' && r.days <= 7)))[0]
  const liveBy = [...new Set(live.map(a => a.by))]

  /* A new question starts at its top, takes focus if you were already in the guide, and is announced. */
  const body = useRef<HTMLDivElement>(null), aside = useRef<HTMLElement>(null), head = useRef<HTMLHeadingElement>(null)
  const stepKey = showNews ? 'news' : cur?.id || (settled ? 'ok:' + settled.id : 'end')
  const first = useRef(true), used = useRef(0)
  useEffect(() => {
    try { if (body.current) body.current.scrollTop = 0; if (aside.current) aside.current.scrollTop = 0 } catch { /* fine */ }
    if (first.current) { first.current = false; return }
    /* Only when the change came from something you just did inside the guide. Never on load, never from someone else's edit. */
    if (s.guideOpen && Date.now() - used.current < 1500) try { head.current?.focus({ preventScroll: true }) } catch { /* fine */ }
  }, [stepKey]) // eslint-disable-line react-hooks/exhaustive-deps
  /* Toasts sit just above the bottom sheet on phones, so they never cover its buttons. */
  useEffect(() => {
    const el = aside.current
    if (!el) return
    const set = () => { try { document.documentElement.style.setProperty('--guide-h', (matchMedia('(max-width: 899px)').matches ? Math.round(el.getBoundingClientRect().height) : 0) + 'px') } catch { /* fine */ } }
    set()
    let ro: ResizeObserver | null = null
    try { ro = new ResizeObserver(set); ro.observe(el) } catch { /* fine */ }
    addEventListener('resize', set)
    return () => { ro?.disconnect(); removeEventListener('resize', set) }
  }, [])
  const title = showNews ? 'Since you last looked' : cur ? cur.title : settled ? (part === 'days' ? 'Your days in ' + settled.city + ' are in good shape.' : 'The stay in ' + settled.city + ' is sorted.') : 'Your plan is set.'

  return <aside className={'guide' + (s.guideOpen ? ' open' : '')} aria-label="Your planning guide" ref={aside} onPointerDownCapture={() => { used.current = Date.now() }} onKeyDownCapture={() => { used.current = Date.now() }}>
    <button type="button" className="guide-bar" aria-expanded={s.guideOpen} onClick={() => s.setGuideOpen(!s.guideOpen)}>
      <span className="gb-dot" aria-hidden /><span className="gb-line">{line}</span>{s.guideOpen ? <ChevronDown size={18} aria-hidden /> : <ChevronUp size={18} aria-hidden />}
    </button>
    <p className="sr" aria-live="polite" role="status">{(showNews ? '' : cur ? CHAPTERS[cur.ch - 1] + '. ' : '') + title}</p>
    <div className="guide-body" ref={body}>
      <nav className="chapters" aria-label="Chapters">
        {CHAPTERS.map((name, i) => {
          const c = i + 1, mine = steps.filter(x => x.ch === c)
          const st = !mine.length ? 'none' : mine.every(x => x.status === 'done') ? 'done' : mine.every(x => x.status !== 'todo') ? 'skipped' : 'todo'
          return <button key={name} type="button" className={'chap ' + st + (chNow === c ? ' now' : '')} disabled={!mine.length} aria-current={chNow === c ? 'step' : undefined} aria-label={name + ': ' + (st === 'done' ? 'done' : st === 'skipped' ? 'skipped' : st === 'none' ? 'add places first' : 'to do')} title={name} onClick={() => jump(c)}>
            <i />{chNow === c && <span>{name}</span>}
          </button>
        })}
      </nav>

      {live.length > 0 && !showNews && <div className="live">
        <button type="button" className="live-chip" aria-expanded={showLive} onClick={() => setShowLive(!showLive)}><i aria-hidden />{live.length} new from {liveBy.map(id => s.nameOf(id)).join(' and ')}</button>
        {showLive && <div className="live-list">
          <ul className="news">{live.slice(0, 5).map(a => <li key={a.key}><b>{s.nameOf(a.by)}</b> {a.text} <span className="muted">· {s.ago(a.at)}</span></li>)}</ul>
          <button type="button" className="link" onClick={() => { s.seeLive(); setShowLive(false) }}>Got it</button>
        </div>}
      </div>}

      {due && !showNews && cur?.kind !== 'book' && <button type="button" className={'due ' + due.tone} onClick={() => s.openSheet('book')}>
        <b>{due.item}</b> {due.tone === 'late' ? 'is past its book-by date' : due.tone === 'open' ? 'is open to book now' : due.kind === 'opens' ? 'opens ' + due.countdown : 'is due ' + due.countdown}. {due.owner ? s.who(due.owner) + (due.owner === s.uid ? ' have it.' : ' has it.') : 'Nobody has it yet.'}
      </button>}

      {showNews ? <div className="g-step" key="news">
        <p className="g-kicker">Welcome back</p>
        <h2 tabIndex={-1} ref={head}>Since you last looked</h2>
        <ul className="news">{news.slice(0, 5).map(a => <li key={a.key}><b>{s.nameOf(a.by)}</b> {a.text} <span className="muted">· {s.ago(a.at)}</span></li>)}</ul>
        <div className="g-actions"><button type="button" className="btn pri" onClick={() => s.catchUp()}>Got it</button></div>
      </div>
      : cur ? <div className="g-step" key={cur.id} data-step={cur.id}>
        <p className="g-kicker">{CHAPTERS[cur.ch - 1]}{chSteps.length > 1 ? ' · ' + (chSteps.findIndex(x => x.id === cur.id) + 1) + ' of ' + chSteps.length : ''}{cur.status === 'done' ? ' · done' : cur.status === 'skipped' ? ' · skipped' : ''}</p>
        <h2 tabIndex={-1} ref={head}>{cur.title}</h2>
        {deep && cur.note && (firstOfCh || isLocal) && <p className="g-note"><span>{cur.note}</span></p>}
        <StepBody step={cur} advance={advance} />
        {why && WHY[cur.kind] && <p className="g-why" role="note">{WHY[cur.kind]}</p>}
        <div className="g-foot">
          {WHY[cur.kind] && <button type="button" className="link" aria-expanded={why} onClick={() => setWhy(!why)}>Why?</button>}
          {cur.status !== 'done' && <button type="button" className="link" onClick={skip}>{cur.kind === 'talk' ? 'Talk later' : 'Skip for now'}</button>}
          {canSkipCh && <button type="button" className="link strong" disabled={!s.canEdit} onClick={skipChapter}>{chWord}</button>}
          {s.focus && <button type="button" className="link" onClick={advance}>Back to next step</button>}
        </div>
        {isLocal && global && global.id !== cur.id && <button type="button" className="link trip-next" onClick={() => { s.setFocus(null); s.go({ name: 'trip' }) }}>Next for the trip: {global.line}</button>}
      </div>
      : settled ? <div className="g-step" key={'ok' + settled.id}>
        <p className="g-kicker">{settled.city}</p>
        <h2 tabIndex={-1} ref={head}>{title}</h2>
        <p className="g-sub">Nothing left to ask here. Change anything on this page whenever you like.</p>
        <div className="g-actions">{global
          ? <button type="button" className="btn pri" onClick={() => { s.setFocus(null); s.go({ name: 'trip' }) }}>Next for the trip: {global.line}</button>
          : <button type="button" className="btn pri" onClick={() => s.go({ name: 'trip' })}>Back to the trip</button>}</div>
      </div>
      : <div className="g-step" key="end">
        <p className="g-kicker">All set</p>
        <h2 tabIndex={-1} ref={head}>Your plan is set.</h2>
        <p className="g-note">{s.daysToGo != null && s.daysToGo > 0 ? s.daysToGo + ' days to go. ' : ''}Everything stays editable from the map. Run a check any time something changes.</p>
        <div className="g-actions"><button type="button" className="btn pri" onClick={() => s.openSheet('check')}>Check our plan</button></div>
      </div>}

      <div className="g-base">
        {nSkipped > 0 && <button type="button" className="link" aria-expanded={showSkipped} onClick={() => setShowSkipped(!showSkipped)}>{nSkipped} skipped · revisit</button>}
        {s.stops.length > 0 && (cur || settled) && <button type="button" className="link" onClick={() => s.openSheet('check')}>Check our plan{(() => { const n = checkPlan(s).filter(f => f.tone === 'warn').length; return n ? ' (' + n + ')' : '' })()}</button>}
      </div>
      {showSkipped && nSkipped > 0 && <ul className="skipped-list">
        {skippedCh.map(c => <li key={c}><span>{CHAPTERS[c - 1]}</span><button type="button" className="link" onClick={() => resume('', c)}>Pick up</button></li>)}
        {skippedSteps.map(x => <li key={x.id}><span>{x.line.charAt(0).toUpperCase() + x.line.slice(1)}</span><button type="button" className="link" onClick={() => resume(x.id)}>Pick up</button></li>)}
      </ul>}
    </div>
  </aside>
}

function StepBody({ step, advance }: { step: Step; advance: () => void }) {
  switch (step.kind) {
    case 'dates': return <DatesStep advance={advance} />
    case 'flights': return <FlightsStep advance={advance} />
    case 'places': return <PlacesStep advance={advance} />
    case 'route': return <RouteStep advance={advance} />
    case 'nights': return <NightsStep advance={advance} />
    case 'stay': return <StayStep step={step} advance={advance} />
    case 'talk': return <TalkStep step={step} advance={advance} />
    case 'days': return <DaysStep step={step} advance={advance} />
    case 'book': return <BookStep advance={advance} />
    case 'pack': return <PackStep advance={advance} />
    default: return null
  }
}
type P = { advance: () => void }
/* Bring the flight bar into view and open one of its fields. */
function askBar(s: Store, what: 'dates' | 'from') {
  if (s.view.name !== 'trip') s.go({ name: 'trip' })
  try { if (matchMedia('(max-width: 899px)').matches) s.setGuideOpen(false) } catch { /* fine */ }
  setTimeout(() => { try { document.getElementById('flightbar')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) } catch { /* fine */ } s.setBarAsk(what) }, 60)
}

function DatesStep({ advance }: P) {
  const s = useStore()
  const [rough, setRough] = useState(!s.exactDates && (!!s.trip.length || !!s.trip.season))
  if (s.exactDates && s.start && s.end) {
    const season = SEASONS.find(x => x.id === seasonOfMonth(s.start!.getUTCMonth() + 1))!
    return <>
      <p className="g-sub">You leave {fmtDay(s.start)}, {s.start.getUTCFullYear()} and fly home {fmtDay(s.end)}. That’s {s.avail} {s.avail === 1 ? 'night' : 'nights'}.{s.japan ? ' ' + season.title + ' in Japan: ' + season.sub.charAt(0).toLowerCase() + season.sub.slice(1) : ''}</p>
      {s.japan && <p className="tip">{SEASON_NOTE[season.id]}</p>}
      <div className="g-actions"><button type="button" className="btn pri" onClick={advance}>Looks right</button><button type="button" className="btn" disabled={!s.canEdit} onClick={() => askBar(s, 'dates')}>Change dates</button></div>
    </>
  }
  return <>
    <p className="g-sub">Pick the day you leave and the day you fly home. Everything else is counted from those.</p>
    <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => askBar(s, 'dates')}>Choose dates</button>
      {!rough && <button type="button" className="btn" onClick={() => setRough(true)}>No dates yet</button>}</div>
    {rough && <>
      <p className="g-label">Roughly how long?</p>
      <div className="opts">
        {LENGTHS.map(l => <Opt key={l.id} title={l.title} sub={s.japan ? l.sub : undefined} meta={l.nights + ' nights'} pick={l.pick} on={s.trip.length === l.id} disabled={!s.canEdit}
          onClick={() => { if (s.guard()) void s.setTrip({ length: l.id, ...(s.trip.end ? { end: null } : {}) }) }} />)}
      </div>
      <p className="g-label">And when?</p>
      <div className="opts two">
        {SEASONS.map(x => <Opt key={x.id} title={x.title} meta={s.japan ? x.when : undefined} sub={s.japan ? x.sub : undefined} pick={s.japan && x.pick} on={s.trip.season === x.id} disabled={!s.canEdit}
          onClick={() => { if (s.guard()) void s.setTrip({ season: x.id }) }} />)}
      </div>
      {s.japan && s.trip.season && <p className="tip">{SEASON_NOTE[s.trip.season]}</p>}
      {s.japan && <p className="g-sub small">{LENGTH_WHY} {SEASON_WHY}</p>}
      <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit || !s.trip.length} onClick={() => { s.mark('dates', 'done'); advance() }}>That’ll do for now</button></div>
    </>}
  </>
}

function FlightsStep({ advance }: P) {
  const s = useStore()
  const legs = s.okLegs
  const url = legs.length && legs.length === s.legs.length ? googleFlightsUrl(legs, s.travelers) : ''
  if (!s.legs.some(l => l.from && l.to)) return <>
    <p className="g-sub">Set your home airport and where you land in the bar at the top. Type a city, a code, or a country like “Japan”.</p>
    <div className="g-actions"><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => askBar(s, 'from')}>Set airports</button></div>
  </>
  return <>
    <ul className="d-list">
      {s.legs.filter(l => l.from && l.to).map((l, i) => { const f = okLeg(l) ? flightForLeg(l, s.flights) : undefined; return <li key={i}>
        <b>{legLabel(l)}</b>
        <span className={f ? '' : 'muted'}>{f ? 'Booked' + ([f.airline, f.number].filter(Boolean).length ? ' · ' + [f.airline, f.number].filter(Boolean).join(' ') : '') : okLeg(l) ? 'Not booked yet' : 'Needs a date'}</span>
      </li> })}
    </ul>
    <div className="g-actions">
      {url ? <a className="btn pri" href={url} target="_blank" rel="noopener noreferrer">Find flights<ExternalLink size={14} aria-hidden /></a> : <button type="button" className="btn pri" onClick={() => askBar(s, 'dates')}>Choose dates</button>}
      {legs.length > 0 && <button type="button" className="btn" disabled={!s.canEdit} onClick={() => s.setFlightForm({ leg: legs.find(l => !flightForLeg(l, s.flights)) || legs[0] })}>We booked a flight</button>}
    </div>
    <p className="g-sub small">The search opens on Google Flights in a new tab with your airports, dates and {s.travelers} {s.travelers === 1 ? 'traveler' : 'travelers'} filled in. Book there, then bring the details back here.</p>
    <div className="g-actions"><button type="button" className="btn quiet" disabled={!s.canEdit} onClick={() => { s.mark('flights', 'done'); advance() }}>Flights are sorted</button></div>
  </>
}

function PlacesStep({ advance }: P) {
  const s = useStore()
  const [all, setAll] = useState(false)
  const core = coreFor(s.trip.length, s.avail)
  const coreCities = [...core.stops.map(([c]) => c), ...core.sides]
  const built = s.stops.length > 0
  const onRoute = (c: string) => s.stops.some(x => x.city === c)
  const sideOf = (c: string) => s.stops.find(x => (x.sideTrips || []).includes(c))
  const order = [...CANDS].sort((a, b) => (coreCities.includes(a.city) ? 0 : 1) - (coreCities.includes(b.city) ? 0 : 1))
  const shown = all ? order : order.slice(0, 5)
  const ideas = (c: string) => s.live.filter(p => p.city.toLowerCase() === c.toLowerCase()).length
  const toggle = (c: string) => { if (!s.guard()) return; if (onRoute(c) || sideOf(c)) s.removeCity(c); else s.addStop(c) }
  return <>
    <p className="g-sub">{s.maps.status === 'ready' ? 'Search the map for a city, town or region, or tap a place on it.' : 'Type a place in the search box over the map.'} Each one becomes Place 1, 2, 3 on your route.</p>
    {s.japan && <>
      <p className="g-label">Popular stops</p>
      <div className="opts">
        {shown.map(c => {
          const on = onRoute(c.city) || !!sideOf(c.city)
          const n = ideas(c.city)
          return <Opt key={c.city} title={c.city} meta={sideOf(c.city) ? 'Day trip from ' + sideOf(c.city)!.city : c.nightsText} sub={c.vibe + '. Best for: ' + c.best.charAt(0).toLowerCase() + c.best.slice(1) + '.'}
            pick={!built && coreCities.includes(c.city)} on={on} disabled={!s.canEdit} onClick={() => toggle(c.city)}>
            <span className="opt-x">{n > 0 && <span>{n} {n === 1 ? 'idea' : 'ideas'} on your list</span>}</span>
          </Opt>
        })}
      </div>
      {!all && <button type="button" className="link more" onClick={() => setAll(true)}>Show {order.length - 5} more places</button>}
    </>}
    <div className="g-actions stick">
      {!built && s.japan && <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => { s.buildRoute(coreCities); advance() }}>Start with our pick</button>}
      {built && <button type="button" className="btn pri" onClick={advance}>Done with places</button>}
    </div>
    {!built && s.japan && <p className="g-sub small">Our pick for {s.avail ? s.avail + ' nights' : 'a first trip'}: {core.stops.map(([c, n]) => c + ' ' + n).join(', ')}, with day trips to {core.sides.join(', ')}.</p>}
  </>
}

function RouteStep({ advance }: P) {
  const s = useStore()
  return <>
    {(s.arrive || s.depart) && <p className="g-sub">{s.arrive ? 'You land at ' + s.arrive.code + ' (' + s.arrive.city + ')' : ''}{s.arrive && s.depart ? ' and ' : ''}{s.depart ? (s.arrive ? 'fly' : 'You fly') + ' home from ' + s.depart.code + (s.depart.code !== s.arrive?.code ? ' (' + s.depart.city + ')' : '') : ''}.</p>}
    <ol className="chain">
      {s.stops.map((st, i) => { const next = s.stops[i + 1]; const l = next ? s.legInfo(st, next) : null; return <li key={st.id}>
        <span className="chain-n">{i + 1}</span>
        <span className="chain-c"><b>{st.city}</b>{(st.sideTrips || []).length > 0 && <small>day trips: {st.sideTrips!.join(', ')}</small>}</span>
        <span className="chain-b">
          <button type="button" className="icon-btn sm" disabled={!s.canEdit || i === 0} aria-label={'Move ' + st.city + ' earlier'} onClick={() => s.moveStop(st.id, -1)}><ArrowUp size={15} /></button>
          <button type="button" className="icon-btn sm" disabled={!s.canEdit || i === s.stops.length - 1} aria-label={'Move ' + st.city + ' later'} onClick={() => s.moveStop(st.id, 1)}><ArrowDown size={15} /></button>
        </span>
        {l && <span className="chain-leg">{l.text} · <a href={l.url} target="_blank" rel="noopener noreferrer">Directions</a></span>}
      </li> })}
    </ol>
    {!s.orderIsBest && <p className="tip">A different order would save travel{s.arrive ? ', starting near ' + s.arrive.city : ''}.</p>}
    <div className="g-actions">
      {!s.orderIsBest && <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => s.reorderBest()}>Use the best order</button>}
      <button type="button" className={'btn' + (s.orderIsBest ? ' pri' : '')} disabled={!s.canEdit} onClick={() => { s.mark('route', 'done'); advance() }}>{s.orderIsBest ? 'Looks right' : 'Keep our order'}</button>
    </div>
  </>
}

export function NightsBar() {
  const s = useStore()
  const total = Math.max(s.avail || 0, s.placed, 1)
  return <div className="nbar" role="img" aria-label={s.placed + (s.avail != null ? ' of ' + s.avail : '') + ' nights placed'}>
    {s.stops.map((st, i) => <i key={st.id} className={'seg' + (i % 2 ? ' alt' : '')} style={{ flexGrow: nightsOf(st) }}><span>{st.city.slice(0, 3)}</span></i>)}
    {s.avail != null && s.placed < s.avail && <i className="seg free" style={{ flexGrow: s.avail - s.placed }} />}
    {s.avail != null && s.placed > s.avail && <i className="over" style={{ width: ((s.placed - s.avail) / total) * 100 + '%' }} />}
  </div>
}
export function Stepper({ id, small }: { id: string; small?: boolean }) {
  const s = useStore()
  const st = s.stopMap[id]
  if (!st) return null
  const n = nightsOf(st)
  return <span className={'stepper' + (small ? ' small' : '')}>
    <button type="button" disabled={!s.canEdit || n <= 1} aria-label={'One night fewer in ' + st.city} onClick={e => { e.stopPropagation(); s.setNights(id, n - 1) }}><Minus size={14} /></button>
    <b aria-live="polite">{n}<small>{n === 1 ? ' night' : ' nights'}</small></b>
    <button type="button" disabled={!s.canEdit || n >= 14} aria-label={'One more night in ' + st.city} onClick={e => { e.stopPropagation(); s.setNights(id, n + 1) }}><Plus size={14} /></button>
  </span>
}

function NightsStep({ advance }: P) {
  const s = useStore()
  const diff = s.avail != null ? s.avail - s.placed : 0
  return <>
    <NightsBar />
    <p className={'n-say' + (diff ? ' off' : '')}>{s.avail == null ? s.placed + ' nights in all.' : diff === 0 ? 'All ' + s.avail + ' nights placed.' : diff > 0 ? diff + (diff === 1 ? ' night' : ' nights') + ' left to place.' : -diff + (diff === -1 ? ' night' : ' nights') + ' over. Trim somewhere, or make the trip longer.'}</p>
    <ul className="n-list">
      {s.stops.map(st => { const a = nightsAdvice(st.city, nightsOf(st)); return <li key={st.id}>
        <span className="n-c"><b>{st.city}</b><small className={a.tone}>{a.text}</small></span>
        <Stepper id={st.id} />
      </li> })}
    </ul>
    <div className="g-actions">
      {diff === 0
        ? <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => { s.mark('nights', 'done'); advance() }}>That works</button>
        : <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => s.fitAll()}>Fit them for us</button>}
      {diff !== 0 && <button type="button" className="btn" disabled={!s.canEdit} onClick={() => askBar(s, 'dates')}>Change dates</button>}
    </div>
  </>
}

function StayStep({ step, advance }: P & { step: Step }) {
  const s = useStore()
  const st = s.stopMap[step.stopId!]
  if (!st) return null
  const d = s.stopDates(st.id)
  const stay = stayName(st), booked = s.lodgingBooked(st)
  const short = Object.values(st.shortlist || {}).filter(Boolean).length
  const here = s.view.name === 'stop' && s.view.id === st.id
  const areas = areasFor(st.city)
  return <>
    <p className="g-sub">{nightsOf(st)} {nightsOf(st) === 1 ? 'night' : 'nights'}{d ? ', ' + fmtDay(d.from) + ' to ' + fmtDay(d.to) : ''}. {stay ? (booked ? stay + ' is booked.' : 'You’re looking at ' + stay + '.') : short ? short + ' on the shortlist so far.' : 'Pick a neighbourhood, then a hotel in it.'}</p>
    {!stay && !here && <div className="opts">
      {areas.map(a => <Opt key={a.name} title={a.name} sub={a.why} pick={a.pick} on={st.area === a.name} disabled={!s.canEdit}
        onClick={() => { if (s.guard()) void s.setStop(st.id, { area: st.area === a.name ? null : a.name }, 'stay') }} />)}
    </div>}
    {here && !stay && <p className="g-sub small">Search on the left, heart the ones you like, check prices on the booking sites, then tap “We booked this”.</p>}
    <div className="g-actions">
      {!here && <button type="button" className="btn pri" onClick={() => s.go({ name: 'stop', id: st.id })}>{stay ? 'Open ' + st.city : 'Find a hotel in ' + st.city}</button>}
      <button type="button" className={'btn' + (here ? ' pri' : '')} disabled={!s.canEdit} onClick={() => { s.mark(step.id, 'done'); advance(); if (here) s.go({ name: 'trip' }) }}>{stay ? 'Done' : st.area ? 'Good, hotel later' : 'Decide later'}</button>
    </div>
  </>
}

function TalkStep({ step, advance }: P & { step: Step }) {
  const s = useStore()
  const p = s.placeMap[step.placeId!]
  if (!p) return null
  const said = (v: string) => s.people.filter(id => voteOf(p, id) === v).map(id => (id === s.uid ? 'you' : s.nameOf(id)))
  const yes = said('yes'), pass = said('pass'), must = s.people.filter(id => isMust(p, id)).map(id => (id === s.uid ? 'your' : s.nameOf(id) + '’s'))
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  return <>
    <p className="g-sub">{pass.length ? cap(pass.join(' and ')) + ' passed' : ''}{pass.length && (yes.length || must.length) ? ', ' : ''}{yes.length ? yes.join(' and ') + ' said yes' : ''}{must.length ? (yes.length ? ', and ' : '') + 'it’s ' + must.join(' and ') + ' must-have' : ''}. Keep it?</p>
    {p.note && <p className="idea-n">{p.note}</p>}
    <div className="g-actions">
      <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => { s.setStatus(p, 'Must-do', p.name + ' stays on the plan'); advance() }}>Keep</button>
      <button type="button" className="btn" disabled={!s.canEdit} onClick={() => { s.setStatus(p, 'Skip'); advance() }}>Drop</button>
    </div>
  </>
}

function DaysStep({ step, advance }: P & { step: Step }) {
  const s = useStore()
  const st = s.stopMap[step.stopId!]
  if (!st) return null
  const ds = s.daysOfStop(st.id)
  const here = s.view.name === 'days' && s.view.id === st.id
  const mine = s.placesOfStop(st.id)
  const left = s.uid ? mine.filter(p => !voteOf(p, s.uid)).length : 0
  const canDraft = draftDays(st, ds, s.live, s.weekdayOf, st.id === s.stops[s.stops.length - 1]?.id).length > 0
  const run = () => {
    const items = draftDays(st, ds, s.live, s.weekdayOf, st.id === s.stops[s.stops.length - 1]?.id)
    if (!items.length) { s.notify('Nothing to place yet. Say yes to a few ideas first.'); return }
    s.setDraft({ stopId: st.id, items, by: 'rules' })
    s.go({ name: 'days', id: st.id })
  }
  return <>
    <ul className="d-list">
      {ds.map((n, i) => { const l = s.nodesOf(n).flatMap(x => x.chosen), d = s.dateOf(n); return <li key={n}>
        <a href={'#days/' + st.id + '/' + n} onClick={e => { e.preventDefault(); s.go({ name: 'days', id: st.id, day: n }) }}><b>Day {n}</b>{d ? ' · ' + fmtDay(d) : ''}</a>
        <span className={l.length ? '' : 'muted'}>{l.length ? l.slice(0, 2).map(p => p.name).join(', ') + (l.length > 2 ? ' +' + (l.length - 2) : '') : i === 0 && s.stops[0]?.id !== st.id ? 'Arrive, settle in' : 'Open'}</span>
      </li> })}
    </ul>
    <div className="g-actions">
      {!here && <button type="button" className="btn pri" onClick={() => s.go({ name: 'days', id: st.id })}>Open your days in {st.city}</button>}
      {left > 0 && <button type="button" className={'btn' + (here ? ' pri' : '')} onClick={() => s.setIdeasFor(st.id)}>Vote on {left} {left === 1 ? 'idea' : 'ideas'}</button>}
      {canDraft && <button type="button" className="btn" disabled={!s.canEdit} onClick={run}>Draft these days</button>}
      <button type="button" className="btn quiet" disabled={!s.canEdit} onClick={() => { s.mark(step.id, 'done'); advance(); if (here) s.go({ name: 'trip' }) }}>Done with {st.city}</button>
    </div>
    <p className="g-sub small">{here ? 'Tap Breakfast, Morning, Lunch or any part of a day to see what’s good near your hotel.' : 'Tap any part of a day to see what’s good nearby. The draft places what you said yes to; you approve it before anything is saved.'}</p>
  </>
}

function BookStep({ advance }: P) {
  const s = useStore()
  const todo = s.bookRows.filter(r => !r.booked)
  return <>
    <p className="g-sub">{!s.datesSure ? 'Set your dates to see when to book.' : todo.length ? todo.length + ' to book. The ones with a clock come first.' : 'Everything is booked.'}</p>
    <ul className="b-mini">
      {todo.slice(0, 4).map(r => <li key={r.key} className={r.tone}>
        <span><b>{r.item}</b><small>{!s.datesSure ? (r.note || '') : r.dateLabel || 'No deadline'}</small></span>
        <span className="b-who">{r.countdown && <em className={'count ' + r.tone}>{r.countdown}</em>}<small>{r.owner ? s.who(r.owner) : 'Nobody yet'}</small></span>
      </li>)}
    </ul>
    <div className="g-actions">
      <button type="button" className="btn pri" onClick={() => s.openSheet('book')}>Open bookings</button>
      {!s.datesSure && <button type="button" className="btn" onClick={() => askBar(s, 'dates')}>Choose dates</button>}
      <button type="button" className="btn" disabled={!s.canEdit} onClick={() => { s.mark('book', 'done'); advance() }}>We’re on it</button>
    </div>
  </>
}

function PackStep({ advance }: P) {
  const s = useStore()
  const pack = s.items.filter(i => i.group === 'Pack'), done = pack.filter(i => i.done).length
  return <>
    <p className="g-sub">{s.daysToGo != null && s.daysToGo > 0 ? s.daysToGo + ' days to go. ' : s.inTrip ? 'You’re there. ' : ''}{done} of {pack.length} packed. On the trip, this page opens on today: tonight’s bed, your codes, your flight.</p>
    <div className="g-actions">
      <button type="button" className="btn pri" onClick={() => s.openSheet('pack')}>Open the pack list</button>
      <button type="button" className="btn" disabled={!s.canEdit} onClick={() => { s.mark('pack', 'done'); advance() }}>All packed</button>
    </div>
  </>
}
