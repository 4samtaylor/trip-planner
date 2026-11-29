import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, CloudOff, Copy, Ellipsis, Eye, LoaderCircle, Star } from 'lucide-react'
import { useStore } from '../store'
import { isMust, voteOf } from '../lib/logic'
import type { Place, Vote } from '../lib/types'

const VOTE_WORD: Record<string, string> = { yes: 'Yes', maybe: 'Maybe', pass: 'Pass' }

/* Two dots: you, then your friend. Green yes, amber maybe, grey pass, hollow none. A ring means must-have. */
export function Dots({ p }: { p: Place }) {
  const { uid, people, who } = useStore()
  const ids = [uid || 'me', ...people.filter(x => x !== uid).slice(0, 2)]
  if (ids.length < 2) ids.push('')
  const label = ids.map(id => (id ? who(id) : 'Friend') + ': ' + (VOTE_WORD[voteOf(p, id) || ''] || 'no vote') + (isMust(p, id) ? ', must-have' : '')).join('. ')
  return <span className="dots" role="img" aria-label={label} title={label}>
    {ids.map((id, i) => <i key={id || i} className={'dot ' + (voteOf(p, id) || 'none') + (isMust(p, id) ? ' must' : '')} />)}
  </span>
}

export function VoteSeg({ p }: { p: Place }) {
  const { uid, vote, canEdit } = useStore()
  const mine = voteOf(p, uid)
  return <div className="seg" role="group" aria-label={'Your vote on ' + p.name}>
    {(['yes', 'maybe', 'pass'] as Vote[]).map(v =>
      <button key={v} type="button" className={v + (mine === v ? ' on' : '')} aria-pressed={mine === v} disabled={!canEdit} onClick={() => vote(p, v)}>{VOTE_WORD[v]}</button>)}
  </div>
}

export function StarBtn({ p }: { p: Place }) {
  const { uid, toggleMust, canEdit } = useStore()
  const on = isMust(p, uid)
  return <button type="button" className={'icon-btn star' + (on ? ' on' : '')} aria-pressed={on} disabled={!canEdit}
    aria-label={(on ? 'Remove must-have from ' : 'Make must-have: ') + p.name} title={on ? 'Your must-have' : 'Make this a must-have'} onClick={() => toggleMust(p)}>
    <Star size={18} fill={on ? 'currentColor' : 'none'} />
  </button>
}

export type MenuItem = { label: string; onPick: () => void; danger?: boolean }
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key) }
  }, [open])
  return <div className="menu" ref={ref}>
    <button ref={trigger} type="button" className="icon-btn" aria-expanded={open} aria-label={label} onClick={() => setOpen(o => !o)}><Ellipsis size={18} /></button>
    {open && <ul className="menu-pop">
      {items.map(it => <li key={it.label}><button type="button" className={it.danger ? 'danger' : ''} onClick={() => { setOpen(false); it.onPick() }}>{it.label}</button></li>)}
    </ul>}
  </div>
}

export function Chip({ on, onClick, children, count, label }: { on?: boolean; onClick: () => void; children: ReactNode; count?: number; label?: string }) {
  return <button type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={!!on} aria-label={label} onClick={onClick}>
    {children}{count != null && <span className="n">{count}</span>}
  </button>
}

export function Head({ title, sub, right, id }: { title: string; sub?: ReactNode; right?: ReactNode; id?: string }) {
  return <div className="head" id={id}>
    <div><h2>{title}</h2>{sub && <p className="sub">{sub}</p>}</div>
    {right && <div className="head-r">{right}</div>}
  </div>
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>
}

/* Big, tap-to-copy text for booking codes and hotel names. */
export function CopyText({ text, label, big }: { text: string; label?: string; big?: boolean }) {
  const { copy } = useStore()
  return <button type="button" className={'copy' + (big ? ' big' : '')} onClick={() => copy(text)} aria-label={'Copy ' + (label || text)}>
    <span>{text}</span><Copy size={big ? 16 : 14} aria-hidden />
  </button>
}

export function SyncBadge() {
  const { sync, wrote, retry, state, uid } = useStore()
  /* Nothing to say until something has been saved. Problems always show. */
  if ((sync === 'saved' && !wrote) || (sync === 'view' && (state !== 'ready' || !uid))) return null
  const map = {
    saved: [<Check size={14} key="i" />, 'Saved'], saving: [<LoaderCircle size={14} className="spin" key="i" />, 'Saving'],
    offline: [<CloudOff size={14} key="i" />, 'Offline'], view: [<Eye size={14} key="i" />, 'View only'],
  } as const
  const [icon, text] = map[sync]
  if (sync === 'offline') return <button type="button" className="sync offline" onClick={() => retry()} aria-label="Offline. Try again">{icon}{text}<u>Retry</u></button>
  return <span className={'sync ' + sync} role="status" aria-live="polite">{icon}{text}</span>
}

/* `quiet` leaves out the Undo toasts, for screens (the wizard) that already show what you just did. */
export function Toasts({ quiet }: { quiet?: boolean } = {}) {
  const st = useStore()
  const dismiss = st.dismiss
  const all = quiet ? st.toasts.filter(t => !t.undo) : st.toasts
  /* On a phone there is room for one. The newest shows; any still waiting take their turn after it. */
  const phone = (() => { try { return matchMedia('(max-width: 640px)').matches } catch { return false } })()
  /* Your own Undo is never buried by news from someone else. */
  const undo = all.filter(t => t.undo)
  const newest = all[all.length - 1]
  const toasts = phone ? (newest?.act && undo.length ? undo.slice(-1) : all.slice(-1)) : all
  return <div className="toasts" role="status" aria-live="polite">
    {toasts.map(t => <div className="toast" key={t.id}>
      <span>{t.msg}</span>
      {t.undo && <button type="button" onClick={() => { const u = t.undo!; dismiss(t.id); u() }}>Undo</button>}
      {t.act && <button type="button" onClick={() => { const r = t.act!.run; dismiss(t.id); r() }}>{t.act.label}</button>}
    </div>)}
  </div>
}

export function Avatar({ id }: { id?: string | null }) {
  const { who, uid } = useStore()
  const n = who(id)
  return <span className={'avatar' + (!id ? ' none' : id === uid ? ' me' : '')} aria-hidden>{id ? n.slice(0, 1).toUpperCase() : '?'}</span>
}

/* With no connection: what you see is the copy saved on this device, and when it was saved. */
export function OfflineLine() {
  const s = useStore()
  if (!s.offline) return null
  const m = s.savedAt ? Math.max(1, Math.round((Date.now() - s.savedAt) / 60000)) : 0
  const ago = !m ? '' : m < 60 ? m + ' min ago' : m < 48 * 60 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + ' days ago'
  return <p className="offline6" role="status" data-offline-line>Offline{ago ? ' · saved ' + ago : ''}. Codes and addresses still work; changes wait until you’re back.</p>
}
