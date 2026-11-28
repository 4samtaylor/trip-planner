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
import { money } from '../lib/logic'

function Rail() {
  const s = useStore()
  const box = useRef<HTMLDivElement>(null)
  /* Keep the open chip in view. */
  useEffect(() => { const el = box.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && box.current) { const b = box.current, l = el.offsetLeft - 12; if (l < b.scrollLeft || el.offsetLeft + el.offsetWidth > b.scrollLeft + b.clientWidth) try { b.scrollTo({ left: Math.max(0, l), behavior: 'auto' }) } catch { b.scrollLeft = l } } }, [s.step])
  return <nav className="rail" ref={box} aria-label="Decisions">
    {s.rail.map(r => {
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
  </nav>
}

/* Since you left: three lines at most, and one button that takes you to what needs you. */
function SinceStrip() {
  const s = useStore()
  const [gone, setGone] = useState(false)
  const cards = s.cards.slice(0, 3)
  if (gone || !cards.length) return null
  return <section className="since" aria-label="Since you left" data-since>
    <p className="since-h"><span className="t6-k">Since you left</span><button type="button" className="icon-btn sm" aria-label="Got it" onClick={() => { setGone(true); s.closeViewer(s.cards) }}><X size={15} /></button></p>
    <ul>{cards.map(c => <li key={c.id}><Face id={c.by} size="sm" /><span><b>{s.nameOf(c.by)}</b> {c.title}</span></li>)}</ul>
    <div className="since-f">
      {s.yourTurn && s.yourTurn !== s.step && <button type="button" className="btn pri sm" onClick={() => { s.setStep(s.yourTurn!); setGone(true) }}>Your turn<ChevronRight size={15} aria-hidden /></button>}
      <button type="button" className="link" onClick={() => s.setViewer({})}>See all{s.cards.length > 3 ? ' ' + s.cards.length : ''}</button>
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
  const tall = big ?? TALL.includes(step)
  const e = s.est
  const pack = s.items.length, packed = s.items.filter(i => i.done).length
  const open = s.openPolls.length
  return <section className={'trip6' + (tall ? ' tall' : ' short')} data-step={step} aria-label="Trip">
    <div className="t6-map">
      <LiveMap className="t6-hero" />
      <button type="button" className="t6-handle" aria-label={tall ? 'Smaller map' : 'Bigger map'} aria-expanded={tall} onClick={() => setBig(!tall)}><i aria-hidden /></button>
    </div>
    <div className="t6-side">
      <Rail />
      <SinceStrip />
      <div className="t6-panel" key={step}><Panel step={step} /></div>
      <footer className="t6-foot">
        <button type="button" className="link" onClick={() => s.go({ name: 'wallet' })} data-foot>Est. {money(e.total) === '–' ? '$0' : money(e.total)}{pack ? ' · Before you go ' + packed + '/' + pack : ''}</button>
        {open > 0 && <button type="button" className="link" onClick={() => s.openSheet('polls')}>{open} open {open === 1 ? 'question' : 'questions'}<ChevronRight size={13} aria-hidden /></button>}
      </footer>
    </div>
  </section>
}
