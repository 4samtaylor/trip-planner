/* What changed while you were away, as a short run of story cards. Full screen on a phone, a centred card on a desktop. */
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useStore } from '../store'
import { capCards } from '../lib/activity'
import type { Card } from '../lib/activity'
import { useFocusTrap } from '../lib/focus'
import { Tapbacks, Thread } from './Social'
import { Confetti } from './Celebrate'

export default function CatchUp() {
  const s = useStore()
  /* The cards are fixed when the viewer opens, so nothing shifts under your thumb if more changes arrive. */
  const [raw] = useState<Card[]>(() => (s.viewer?.by ? s.cards.filter(c => c.by === s.viewer!.by) : s.cards))
  const [cards] = useState<Card[]>(() => capCards(raw, 12, s.actMore && !s.viewer?.by))
  const [i, setI] = useState(0)
  /* How far you got. Closing early marks only these as seen. */
  const far = useRef(0)
  far.current = Math.max(far.current, Math.min(i, cards.length - 1))
  const box = useRef<HTMLDivElement>(null)
  useFocusTrap(box)
  const n = cards.length
  const end = i >= n
  const c = cards[i]
  /* The summary card stands for every card that didn't fit, so reaching it counts as seeing them all. */
  const seenSoFar = () => (cards[far.current]?.kind === 'older' ? raw : raw.slice(0, Math.min(far.current, 11) + 1))
  const close = () => s.closeViewer(seenSoFar())
  const next = () => setI(x => Math.min(n, x + 1)), prev = () => setI(x => Math.max(0, x - 1))
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }) 
  const who = [...new Set(cards.map(x => x.by))].map(id => s.nameOf(id))
  const total = cards.reduce((a, x) => a + x.count, 0)
  const see = (card: Card) => { close(); s.follow(card.see) }
  return <div className="fullscr story" role="dialog" aria-modal="true" aria-label="What’s new" data-story={end ? 'end' : i}>
    <div className="story-dim" onClick={close} aria-hidden />
    <div className="story-card" ref={box}>
      <div className="story-bars" aria-hidden>{[...cards, null].map((_, k) => <i key={k} className={k < i ? 'done' : k === i ? 'now' : ''} />)}</div>
      <header className="story-h">
        {!end && c ? <p className="story-who"><span className="avatar">{s.nameOf(c.by).slice(0, 1).toUpperCase()}</span><b>{s.nameOf(c.by)}</b><span>{s.ago(c.at)}</span></p> : <p className="story-who"><b>What’s new</b></p>}
        <button type="button" className="icon-btn" aria-label="Close what’s new" onClick={close}><X size={20} /></button>
      </header>
      {!end && c ? <div className="story-b" key={c.id}>
        <h2><span className="sr">{s.nameOf(c.by)} </span>{c.title.charAt(0).toUpperCase() + c.title.slice(1)}</h2>
        {c.lines.length > 0 && <ul className="story-lines">{c.lines.slice(0, 6).map((l, k) => <li key={k}>
          <span className="sl-t"><b>{l.text}</b>{l.sub && <small>{l.sub}</small>}
            {l.before && l.after && <span className="ba"><s>{l.before}</s><ArrowRight size={14} aria-hidden /><em>{l.after}</em></span>}</span>
          {l.target && c.lines.length > 1 && <Tapbacks target={l.target} label={l.text} />}
        </li>)}{c.lines.length > 6 && <li className="muted">and {c.lines.length - 6} more</li>}</ul>}
        {c.kind !== 'older' ? <div className="story-react">
          <Tapbacks target={c.target} open label={c.title} />
          <Thread target={c.target} quick startOpen />
        </div> : <p className="muted small">Everything is already in the plan. These are just the ones that didn’t fit here.</p>}
      </div>
        : <div className="story-b story-end" data-caught-up>
          <span className="cel-check big" aria-hidden><Check size={30} strokeWidth={3.5} /><Confetti /></span>
          <h2>You’re caught up</h2>
          <p>{n ? total + (total === 1 ? ' change' : ' changes') + ' from ' + who.join(' and ') + '. Nothing else is new.' : 'Nothing new since you last looked.'}</p>
        </div>}
      <footer className="story-f">
        {!end && c ? <>
          <button type="button" className="icon-btn" aria-label="Previous" disabled={i === 0} onClick={prev}><ChevronLeft size={20} /></button>
          {c.kind !== 'older' && c.see && <button type="button" className="btn" onClick={() => see(c)}>{c.seeLabel || 'See it'}</button>}
          <button type="button" className="btn pri" onClick={next}>{i === n - 1 ? 'Finish' : 'Next'}<ChevronRight size={16} aria-hidden /></button>
        </> : <button type="button" className="btn pri big" onClick={() => s.closeViewer(raw)}>Done</button>}
      </footer>
    </div>
  </div>
}
