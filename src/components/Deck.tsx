/* Voting as a deck of cards. Swipe right for yes, up for maybe, left for pass, or use the buttons. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, Heart, Landmark, Martini, Minus, ShoppingBag, Sparkles, Star, TrainFront, Trees, Utensils, Waves, X } from 'lucide-react'
import { useStore } from '../store'
import { voteOf } from '../lib/logic'
import { reducedMotion } from '../lib/motion'
import { useFocusTrap } from '../lib/focus'
import { countText, priceText } from '../lib/gmaps'
import { PLACE_TIP } from '../lib/expert'
import { SpotPhoto } from './SpotBits'
import type { Place, Vote } from '../lib/types'

const WORD: Record<Vote, string> = { yes: 'Yes', maybe: 'Maybe', pass: 'Pass' }
const ART: Record<string, typeof Camera> = { Food: Utensils, Historic: Landmark, Sight: Camera, Nature: Trees, Onsen: Waves, Nightlife: Martini, Shopping: ShoppingBag, Experience: Sparkles, 'Day trip': TrainFront }
const HUE: Record<string, number> = { Food: 18, Historic: 262, Sight: 222, Nature: 150, Onsen: 196, Nightlife: 300, Shopping: 38, Experience: 340, 'Day trip': 170 }

export function DeckView({ list, onDone, embedded, extra, onFront, doneLabel }: { list: Place[]; onDone: () => void; embedded?: boolean; extra?: (p: Place) => string; onFront?: (p: Place | null) => void; doneLabel?: string }) {
  const s = useStore()
  /* The deck is fixed when it opens, so a card never jumps as votes land. */
  const [cards] = useState(() => list.slice(0, 40))
  const [i, setI] = useState(0)
  const [fly, setFly] = useState<Vote | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [mine, setMine] = useState<Record<string, Vote>>({})
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const cur = cards[i], next = cards[i + 1]
  useEffect(() => { onFront?.(cur || null) }, [cur?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const friendYes = (p: Place) => Object.entries(p.votes || {}).filter(([k, v]) => k !== s.uid && v === 'yes').map(([k]) => k)
  const both = useMemo(() => cards.filter(p => mine[p.id] === 'yes' && friendYes(p).length > 0).length, [mine, cards]) // eslint-disable-line react-hooks/exhaustive-deps
  const cast = (v: Vote) => {
    if (!cur || fly) return
    const p = s.placeMap[cur.id] || cur
    s.vote(p, v)
    setMine(m => ({ ...m, [cur.id]: v }))
    setFly(v); setDrag(null)
    setTimeout(() => { setFly(null); setI(n => n + 1) }, reducedMotion() ? 0 : 230)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') cast('yes'); else if (e.key === 'ArrowLeft') cast('pass'); else if (e.key === 'ArrowUp') cast('maybe') }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  const down = (e: React.PointerEvent) => { if (fly) return; start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* fine */ } }
  const move = (e: React.PointerEvent) => { const st = start.current; if (st && st.id === e.pointerId) setDrag({ x: e.clientX - st.x, y: e.clientY - st.y }) }
  const up = () => {
    const d = drag; start.current = null
    if (!d) return
    if (d.x > 90) cast('yes'); else if (d.x < -90) cast('pass'); else if (d.y < -90 && Math.abs(d.x) < 70) cast('maybe'); else setDrag(null)
  }
  const lean: Vote | null = drag ? (drag.x > 40 ? 'yes' : drag.x < -40 ? 'pass' : drag.y < -40 ? 'maybe' : null) : null
  const style = fly ? undefined : drag ? { transform: `translate(${drag.x}px,${Math.min(0, drag.y)}px) rotate(${drag.x / 18}deg)`, transition: 'none' } : undefined
  const names = s.persons.filter(p => p.id !== s.uid).map(p => s.nameOf(p.id))

  if (!cur) {
    const n = Object.keys(mine).length, yes = Object.values(mine).filter(v => v === 'yes').length
    return <div className="deck-done" data-deck="done">
      <span className="cel-check big" aria-hidden><Check size={30} strokeWidth={3.5} /></span>
      <h2>Done!</h2>
      <p>{n === 0 ? 'Nothing left to vote on.' : both > 0 ? 'You and ' + (names[0] || 'your friend') + ' both want ' + both + ' of these.' : 'You said yes to ' + yes + ' of ' + n + '.' + (names[0] ? ' ' + names[0] + ' will see your votes.' : '')}</p>
      <button type="button" className="btn pri big" onClick={onDone}>{doneLabel || (embedded ? 'Go to the trip' : 'Done')}</button>
    </div>
  }
  const card = (p: Place, top: boolean) => {
    const fy = friendYes(p)
    const by = p.by && p.by !== s.uid ? p.by : fy[0]
    const Art = ART[p.type] || Camera
    return <article key={p.id} className={'dcard' + (top ? ' front' : ' under') + (top && fly ? ' fly-' + fly : '') + (top && lean ? ' lean-' + lean : '')} style={top ? { ...style, ['--hue' as any]: HUE[p.type] ?? 222 } : { ['--hue' as any]: HUE[p.type] ?? 222 }}
      data-id={p.id} {...(top ? { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } : {})} aria-hidden={!top}>
      <div className="dcard-art"><Art className="dcard-ic" size={84} strokeWidth={1.4} aria-hidden /><span>{p.type}</span>{top && <SpotPhoto p={p} className="dk" />}{top && <><b className="stamp yes">Yes</b><b className="stamp pass">Pass</b><b className="stamp maybe">Maybe</b></>}</div>
      <div className="dcard-b">
        {by && <p className="dcard-by"><span className="avatar xs">{s.nameOf(by).slice(0, 1).toUpperCase()}</span>{s.nameOf(by)} {p.by === by ? 'suggested' : 'said yes'}</p>}
        <h3>{p.name}</h3>
        <p className="dcard-m">{p.city}{p.rating ? <> · <Star size={12} fill="currentColor" aria-hidden /> {p.rating.toFixed(1)}{p.ratings ? ' (' + countText(p.ratings) + ')' : ''}</> : null}{p.price != null ? ' · ' + priceText(p.price) : ''}</p>
        {extra && extra(p) && <p className="dcard-x">{extra(p)}</p>}
        {(p.note || PLACE_TIP[p.id]) && <p className="dcard-n">{p.note || PLACE_TIP[p.id]}</p>}
      </div>
    </article>
  }
  return <div className="deck" data-deck="open">
    <p className="deck-count" aria-live="polite">{i + 1} of {cards.length}</p>
    <div className="deck-stack">{next && card(next, false)}{card(cur, true)}</div>
    <div className="deck-btns" role="group" aria-label={'Your vote on ' + cur.name}>
      <button type="button" className="dbtn pass" onClick={() => cast('pass')} aria-label={'Pass on ' + cur.name}><X size={24} strokeWidth={2.8} /><span>Pass</span></button>
      <button type="button" className="dbtn maybe" onClick={() => cast('maybe')} aria-label={'Maybe for ' + cur.name}><Minus size={22} strokeWidth={2.8} /><span>Maybe</span></button>
      <button type="button" className="dbtn yes" onClick={() => cast('yes')} aria-label={'Yes to ' + cur.name}><Heart size={24} fill="currentColor" /><span>Yes</span></button>
    </div>
    <p className="deck-hint">Swipe right for yes, up for maybe, left for pass.</p>
    <span className="sr">{WORD.yes}</span>
  </div>
}

/* The deck as its own full screen, opened from Home or a stop's spots. */
export default function DeckSheet() {
  const s = useStore()
  const stop = s.deck?.stop ? s.stopMap[s.deck.stop] : undefined
  const box = useRef<HTMLDivElement>(null)
  useFocusTrap(box)
  const [list] = useState(() => (stop ? s.toVote.filter(p => s.stopOf(p)?.id === stop.id) : s.toVote).filter(p => !voteOf(p, s.uid)))
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') s.setDeck(null) }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="fullscr deck-full" ref={box} role="dialog" aria-modal="true" aria-label="Vote on spots">
    <header className="full-h"><div><p className="kicker">{stop ? 'Spots in ' + stop.city : 'Spots to vote on'}</p></div><button type="button" className="icon-btn" aria-label="Close voting" onClick={() => s.setDeck(null)}><X size={20} /></button></header>
    <DeckView list={list} onDone={() => s.setDeck(null)} />
  </div>
}
