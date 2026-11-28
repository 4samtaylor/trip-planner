/* The proposal card. One component for every big call: who suggested it, what it says, who is in,
   and three buttons: I'm in, Change it, and the thread. There is no "no" button. */
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, ChevronDown, Lock as LockIcon, MessageCircle, Pencil, Sparkles } from 'lucide-react'
import { useStore } from '../store'
import { Tapbacks, Thread } from './Social'
import { PLANNER, answerOf, canCall, inCount, inOf, isIn, kindOf, legsOf, routeRemoves } from '../lib/decide'
import type { Prop } from '../lib/decide'

export function Face({ id, dashed, size }: { id?: string | null; dashed?: boolean; size?: 'sm' }) {
  const s = useStore()
  const c = s.colorOf(id)
  const n = id === PLANNER ? '★' : s.nameOf(id).slice(0, 1).toUpperCase() || '?'
  return <span className={'face' + (dashed ? ' wait' : '') + (size ? ' ' + size : '')} style={{ ['--pc' as any]: c }} title={id === PLANNER ? 'Our pick' : s.who(id)} aria-hidden>{n}</span>
}

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + 'm' : m < 60 * 24 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd' }
const dayText = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export default function ProposalCard({ p, title, children, meta, onChange, locked, solo, className, focus }: {
  p: Prop; title?: ReactNode; children: ReactNode; meta?: ReactNode; onChange?: () => void; locked?: boolean; solo?: boolean; className?: string; focus?: boolean
}) {
  const s = useStore()
  const [talk, setTalk] = useState(false)
  const [taps, setTaps] = useState(false)
  const press = useRef<any>(null)
  const me = s.uid
  const planner = p.by === PLANNER
  const people = s.pids
  const ins = inOf(p).filter(x => people.includes(x)).sort((a, b) => (a === me ? -1 : b === me ? 1 : 0))
  const mine = isIn(p, me)
  const waiting = people.filter(x => !isIn(p, x))
  const comments = s.commentsOf('prop:' + p.id).length
  const lock = locked ? s.decisions.find(d => d.id === p.dec)?.lock : null
  const migrated = lock?.method === 'migrated'
  const parent = p.parent ? s.props.find(x => x.id === p.parent) : null
  const callable = !locked && mine && canCall(p, people, Date.now())
  const tap = () => s.imIn(p)
  const who = (ids: string[]) => ids.map(x => (x === me ? 'you' : s.nameOf(x))).join(' and ')
  const status = locked
    ? (migrated ? (title === 'Carried over from your plan' ? 'The plan so far' : 'Carried over from your plan') : 'Locked in ' + dayText(lock?.at || p.at) + (ins.length ? ' · ' + who(ins) : ''))
    : solo ? (planner ? 'Tap I’m in to make it the plan' : 'Your plan')
    : !ins.length ? 'Nobody in yet' : inCount(p, people) + ' of ' + people.length + ' in · waiting on ' + who(waiting)
  const longPress = { onPointerDown: () => { clearTimeout(press.current); press.current = setTimeout(() => setTaps(true), 520) }, onPointerUp: () => clearTimeout(press.current), onPointerLeave: () => clearTimeout(press.current), onPointerCancel: () => clearTimeout(press.current) }
  return <article className={'pcard' + (planner ? ' planner' : '') + (locked ? ' locked' : '') + (mine ? ' in' : '') + (s.justLocked === p.id ? ' flip' : '') + (focus ? ' focus' : '') + (className ? ' ' + className : '')} data-prop={p.id} data-dec={p.dec} style={{ ['--pc' as any]: s.colorOf(p.by) }} aria-label={(planner ? 'Our pick' : s.who(p.by) + ' suggests') + (locked ? ', locked in' : '')}>
    <header className="pc-h">
      {locked ? <span className="pc-lock"><LockIcon size={13} aria-hidden />Locked in</span> : planner ? <span className="pc-pick"><Sparkles size={13} aria-hidden />Our pick</span> : <span className="pc-by"><Face id={p.by} size="sm" /><b>{p.by === me ? 'You suggest' : s.nameOf(p.by) + ' suggests'}</b></span>}
      {!locked && !planner && <span className="pc-age">{ago(p.at)}</span>}
      {parent && !locked && <span className="pc-vs">vs {parent.by === PLANNER ? 'our pick' : parent.by === me ? 'yours' : s.nameOf(parent.by) + '’s'}</span>}
    </header>
    {title && <h4 className="pc-t">{title}</h4>}
    <div className="pc-body" onDoubleClick={() => { if (!locked && !mine && s.canEdit) tap() }} {...longPress}>{children}</div>
    {meta && <div className="pc-meta">{meta}</div>}
    {p.note && <p className={'pc-note' + (planner ? ' why' : '')}>{planner ? p.note : '“' + p.note + '”'}</p>}
    {taps && <div className="pc-taps"><Tapbacks target={'prop:' + p.id} open label="this card" /><button type="button" className="link" onClick={() => setTaps(false)}>Done</button></div>}
    {!taps && s.reactions['prop:' + p.id] && <Tapbacks target={'prop:' + p.id} label="this card" />}
    <div className="pc-who">
      <span className="pc-faces">{people.map(x => <Face key={x} id={x} dashed={!isIn(p, x)} />)}</span>
      <span className="pc-st" data-status>{status}</span>
      {!locked && !solo && ins.length > 0 && waiting.length > 0 && !waiting.includes(me || '') && <button type="button" className="link pc-nudge" disabled={!s.canEdit} onClick={() => s.nudge(p.dec, waiting)}>Nudge</button>}
    </div>
    <div className="pc-acts">
      {!locked && (mine
        ? <span className="pc-yours" data-in><span className="pc-chip"><Check size={16} strokeWidth={3} aria-hidden />You’re in</span><button type="button" className="link pc-back" disabled={!s.canEdit} onClick={tap}>Take back</button></span>
        : <button type="button" className="btn pc-in pri" disabled={!s.canEdit} onClick={tap}>{solo && !planner ? 'Make it the plan' : 'I’m in'}</button>)}
      {callable && <button type="button" className="btn pri" onClick={() => void s.lockProp(p, 'called')}>Call it</button>}
      {onChange && <button type="button" className="btn pc-change" disabled={!s.canEdit} onClick={onChange}><Pencil size={15} aria-hidden />Change it</button>}
      <button type="button" className={'btn pc-talk' + (talk ? ' on' : '')} aria-expanded={talk} aria-label={comments ? comments + (comments === 1 ? ' comment' : ' comments') : 'Comment'} onClick={() => setTalk(!talk)}><MessageCircle size={16} aria-hidden />{comments > 0 && <b>{comments}</b>}</button>
    </div>
    {locked && !migrated && <p className="pc-reopen"><button type="button" className="link" disabled={!s.canEdit} onClick={() => s.reopen(p.dec)}>Reopen</button><span>The plan stays as it is until something new is locked in.</span></p>}
    {locked && migrated && <p className="pc-reopen"><button type="button" className="link" disabled={!s.canEdit} onClick={() => s.reopen(p.dec)}>Reopen</button></p>}
    {talk && <Thread target={'prop:' + p.id} startOpen />}
  </article>
}

/* Up to three cards open, the rest folded under "2 more". */
export function Fold({ n, label, children }: { n: number; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!n) return null
  return <div className="pfold">
    <button type="button" className="link pfold-b" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={15} aria-hidden style={{ transform: open ? 'rotate(180deg)' : undefined }} />{n} {label}</button>
    {open && <div className="pfold-in">{children}</div>}
  </div>
}

/* The plan older screens read has drifted from a lock (an old phone, a closed tab). Said calmly; nothing is changed until someone says so. */
export function DriftLine({ dec }: { dec: string }) {
  const s = useStore()
  if (!s.drift.includes(dec)) return null
  const d = s.decisions.find(x => x.id === dec)
  const p = d?.lock?.prop ? s.props.find(x => x.id === d.lock!.prop) : null
  if (!p) return null
  const k = kindOf(dec)
  const what = k === 'route' ? 'the locked route' : k === 'dates' ? 'the locked dates' : k === 'when' ? 'the locked plan' : k === 'airports' ? 'the locked airports' : 'the locked ' + (k === 'area' ? 'area' : 'stay')
  const gone = k === 'route' ? routeRemoves(legsOf(p), s.stops) : []
  return <div className="drift6" role="status" data-drift={dec}>
    <p>Your plan differs from {what}{k === 'route' ? ' (' + answerOf(dec, p.payload) + ')' : ''}.{gone.length ? ' Updating takes off ' + gone.map(x => x.city).join(' and ') + '; their spots stay saved.' : ''}</p>
    <div className="g-actions"><button type="button" className="btn sm pri" disabled={!s.canEdit} onClick={() => s.updatePlan(dec)}>Update plan</button><button type="button" className="btn sm" onClick={() => s.keepPlan(dec)}>Keep as is</button></div>
  </div>
}
