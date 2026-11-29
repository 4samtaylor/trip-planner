/* The Trip tab is Home: the live map, the rail of decisions, and one open decision under it.
   Nothing else navigates decisions. */
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { useStore } from '../store'
import LiveMap from '../components/LiveMap'
import { Face } from '../components/Proposal'
import { WherePanel, RoutePanel } from './Where'
import { FlightsPanel, SpotsPanel, StaysPanel, TodayPanel, WhenPanel } from './Panels'
import { STEP_LABEL, TALL } from '../lib/decide'
import type { StepId } from '../lib/decide'

function Rail() {
  const s = useStore()
  const box = useRef<HTMLDivElement>(null)
  /* Keep the open chip in view. */
  useEffect(() => { const el = box.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && box.current) { const b = box.current, l = el.offsetLeft - 12; if (l < b.scrollLeft || el.offsetLeft + el.offsetWidth > b.scrollLeft + b.clientWidth) try { b.scrollTo({ left: Math.max(0, l), behavior: 'auto' }) } catch { b.scrollLeft = l } } }, [s.step])
  /* On the trip itself the rail folds to Today and one Plan chip; planning is one tap away. */
  const [plan, setPlan] = useState(false)
  const folded = s.todayOn && !plan && s.step === 'today'
  const list = folded ? s.rail.filter(r => r.id === 'today') : s.rail
  return <nav className="rail" ref={box} aria-label="Decisions">
    {list.map(r => {
      const on = s.tab === 'home' && r.id === s.step
      const tabby = r.id === 'days' || r.id === 'book'
      return <button key={r.id} type="button" className={'chip6 ' + r.state + (on ? ' on' : '') + (tabby ? ' tab' : '')} style={{ ['--pc' as any]: r.color }} aria-current={on ? 'step' : undefined} data-step={r.id}
        aria-label={STEP_LABEL[r.id] + ': ' + r.answer + (r.state === 'locked' ? ', locked in' : '') + (r.dot ? ', waiting on you' : '') + (tabby ? '. Opens ' + (r.id === 'days' ? 'Days' : 'Wallet') : '')}
        onClick={() => s.setStep(r.id)}>
        <span className="c6-k">{STEP_LABEL[r.id]}{r.state === 'locked' && !tabby && <Check size={12} strokeWidth={3} aria-hidden />}{tabby && <ChevronRight size={12} aria-hidden />}</span>
        <span className="c6-a">{r.sub ? 'Locked · ' + r.sub : r.answer}</span>
        {r.dot && <i className="c6-dot" aria-hidden />}
      </button>
    })}
    {folded && <button type="button" className="chip6 open" data-step="plan" onClick={() => setPlan(true)} aria-label="Show the plan"><span className="c6-k">Plan<ChevronRight size={12} aria-hidden /></span><span className="c6-a">When, route, stays…</span></button>}
  </nav>
}

/* Since you left: three lines at most, and one button that takes you to what needs you. */
function SinceStrip() {
  const s = useStore()
  const [gone, setGone] = useState(false)
  /* Only on the panel you land on, and short: two lines on a phone. "See all" opens Chat. */
  const landed = useRef(s.step)
  const phone = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 699px)').matches
  const cards = s.cards.slice(0, phone ? 2 : 3)
  if (gone || !cards.length || s.step !== landed.current) return null
  return <section className="since" aria-label="Since you left" data-since>
    <p className="since-h"><span className="t6-k">Since you left</span><button type="button" className="icon-btn sm" aria-label="Got it" onClick={() => { setGone(true); s.closeViewer(s.cards) }}><X size={15} /></button></p>
    <ul>{cards.map(c => <li key={c.id}><Face id={c.by} size="sm" /><span><b>{s.nameOf(c.by)}</b> {c.title}</span></li>)}</ul>
    <div className="since-f">
      {s.yourTurn && s.yourTurn !== s.step && <button type="button" className="btn pri sm" onClick={() => { s.setStep(s.yourTurn!); setGone(true) }}>Your turn<ChevronRight size={15} aria-hidden /></button>}
      <button type="button" className="link" onClick={() => { s.closeViewer(s.cards); s.go({ name: 'chat' }) }} data-see-all>See all in Chat</button>
    </div>
  </section>
}

function Panel({ step }: { step: StepId }) {
  switch (step) {
    case 'today': return <TodayPanel />
    case 'where': return <WherePanel />
    case 'route': return <RoutePanel />
    case 'flights': return <FlightsPanel />
    case 'stays': return <StaysPanel />
    case 'spots': return <SpotsPanel />
    default: return <WhenPanel />
  }
}

export default function Trip() {
  const s = useStore()
  const step = s.step
  const [big, setBig] = useState<boolean | null>(null)
  useEffect(() => setBig(null), [step])
  /* A card waiting on you gets the first screen: the short map, and Since you left moves under it. */
  /* Where is picking on the map, not a card, so it keeps the tall map. */
  const waiting = step !== 'where' && (!!s.rail.find(r => r.id === step)?.dot || s.yourTurn === step)
  const tall = big ?? (TALL.includes(step) && !waiting)
  /* Phone toasts sit below the header and below the rail while the rail is on screen. */
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    const de = document.documentElement
    let raf = 0
    const place = () => {
      raf = 0
      if (!matchMedia('(max-width: 899px)').matches) { de.style.removeProperty('--toast-top'); return }
      const head = document.querySelector('.top6')?.getBoundingClientRect().bottom ?? 52
      const rail = root.current?.querySelector('.rail')?.getBoundingClientRect()
      const y = Math.max(8, head, rail && rail.bottom > head ? rail.bottom : 0)
      de.style.setProperty('--toast-top', Math.round(y + 6) + 'px')
    }
    const q = () => { if (!raf) raf = requestAnimationFrame(place) }
    place()
    const later = setTimeout(q, 400) // after the map has changed height
    addEventListener('scroll', q, { passive: true }); addEventListener('resize', q)
    return () => { clearTimeout(later); removeEventListener('scroll', q); removeEventListener('resize', q); if (raf) cancelAnimationFrame(raf); de.style.removeProperty('--toast-top') }
  }, [tall, waiting])
  return <section ref={root} className={'trip6' + (tall ? ' tall' : ' short') + (waiting && big == null ? ' wait' : '')} data-step={step} aria-label="Trip">
    <div className="t6-map">
      <LiveMap className="t6-hero" />
      <button type="button" className="t6-handle" aria-label={tall ? 'Smaller map' : 'Bigger map'} aria-expanded={tall} onClick={() => setBig(!tall)}><i aria-hidden /></button>
    </div>
    <div className="t6-side">
      <Rail />
      {!waiting && <SinceStrip />}
      <div className="t6-panel" key={step}><Panel step={step} /></div>
      {waiting && <SinceStrip />}
    </div>
  </section>
}
