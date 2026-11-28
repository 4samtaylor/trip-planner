import type { ReactNode } from 'react'
import { Check, ExternalLink, MapPin, Star } from 'lucide-react'
import { useStore } from '../store'
import { safeUrl } from '../lib/rules'
import { countText, mapsLink, priceText } from '../lib/gmaps'
import type { Photo } from '../lib/gmaps'
import { isMust, voteOf } from '../lib/logic'
import type { Place, Vote } from '../lib/types'

/* One visual option. The recommended one carries "Our pick". */
export function Opt({ title, sub, meta, pick, on, onClick, disabled, children }: { title: string; sub?: string; meta?: string; pick?: boolean; on?: boolean; onClick: () => void; disabled?: boolean; children?: ReactNode }) {
  return <button type="button" className={'opt' + (on ? ' on' : '') + (pick ? ' pick' : '')} aria-pressed={!!on} disabled={disabled} onClick={onClick}>
    <span className="opt-main">
      <span className="opt-t">{title}{meta && <span className="opt-m">{meta}</span>}</span>
      {sub && <span className="opt-s">{sub}</span>}
      {children}
    </span>
    {pick && !on && <span className="tag-pick">Our pick</span>}
    {on && <span className="opt-on" aria-hidden><Check size={14} strokeWidth={3} /></span>}
  </button>
}

export function Ring({ value, label }: { value: number; label: string }) {
  const r = 9, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value))
  return <svg className={'pring' + (v >= 1 ? ' full' : '')} width="26" height="26" viewBox="0 0 26 26" role="img" aria-label={label}>
    <circle cx="13" cy="13" r={r} className="ring-bg" />
    <circle cx="13" cy="13" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - v)} transform="rotate(-90 13 13)" />
    {v >= 1 && <path d="M8.5 13.2l3 3 6-6.4" className="ring-ok" />}
  </svg>
}

const WORD: Record<string, string> = { yes: 'Yes', maybe: 'Maybe', pass: 'Pass' }
/* Big, friendly vote buttons for the guide card. */
export function VoteBig({ p, onVoted }: { p: Place; onVoted?: () => void }) {
  const { uid, vote, canEdit } = useStore()
  const mine = voteOf(p, uid)
  return <div className="vote-big" role="group" aria-label={'Your vote on ' + p.name}>
    {(['yes', 'maybe', 'pass'] as Vote[]).map(v =>
      <button key={v} type="button" className={v + (mine === v ? ' on' : '')} aria-pressed={mine === v} disabled={!canEdit} onClick={() => { vote(p, v, false); onVoted?.() }}>{WORD[v]}</button>)}
  </div>
}

/* What the other person thinks, in words. */
export function FriendLine({ p }: { p: Place }) {
  const { uid, people, nameOf } = useStore()
  const bits = people.filter(id => id !== uid).map(id => {
    const v = voteOf(p, id), m = isMust(p, id)
    return m ? nameOf(id) + '’s must-have' : v === 'yes' ? nameOf(id) + ' said yes' : v === 'maybe' ? nameOf(id) + ' said maybe' : v === 'pass' ? nameOf(id) + ' passed' : ''
  }).filter(Boolean)
  return bits.length ? <span className="friend-line">{bits.join(' · ')}</span> : null
}

export function PlaceLinks({ p }: { p: Place }) {
  const u = safeUrl(p.url)
  return <span className="plinks">
    <a href={mapsLink(p, p.city)} target="_blank" rel="noopener noreferrer"><MapPin size={13} aria-hidden />Open in Google Maps</a>
    {u && <a href={u} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Link</a>}
  </span>
}

/* ★ 4.6 (2.3k) · $$ : what Google says about a place, shown here so nobody has to leave to find out. */
export function Rating({ s, extra }: { s: { rating?: number | null; ratings?: number | null; price?: number | null }; extra?: ReactNode }) {
  if (!s.rating && s.price == null && !extra) return null
  return <span className="rating">
    {s.rating ? <span className="rating-s" aria-label={s.rating.toFixed(1) + ' stars' + (s.ratings ? ' from ' + s.ratings + ' reviews' : '')}><Star size={12} fill="currentColor" aria-hidden /><b>{s.rating.toFixed(1)}</b>{s.ratings ? <small>({countText(s.ratings)})</small> : null}</span> : null}
    {s.price != null && <span className="rating-p">{priceText(s.price)}</span>}
    {extra}
  </span>
}

const VW: Record<string, string> = { yes: 'Yes', maybe: 'Maybe', pass: 'Pass' }
/* Two dots for any pair of votes: you, then your friend. */
export function VoteDots({ votes }: { votes?: Record<string, Vote | null> }) {
  const { uid, people, who } = useStore()
  const ids = [uid || 'me', ...people.filter(x => x !== uid).slice(0, 1)]
  if (ids.length < 2) ids.push('')
  const label = ids.map(id => (id ? who(id) : 'Friend') + ': ' + (VW[votes?.[id] || ''] || 'no vote')).join('. ')
  return <span className="dots" role="img" aria-label={label} title={label}>{ids.map((id, i) => <i key={id || i} className={'dot ' + (votes?.[id] || 'none')} />)}</span>
}
/* Yes / Maybe / Pass for something that isn't a saved idea: a hotel on the shortlist, a candidate for lunch. */
export function MiniVote({ votes, onVote, label }: { votes?: Record<string, Vote | null>; onVote: (v: Vote) => void; label: string }) {
  const { uid, canEdit } = useStore()
  const mine = uid ? votes?.[uid] : undefined
  return <div className="seg" role="group" aria-label={'Your vote on ' + label}>
    {(['yes', 'maybe', 'pass'] as Vote[]).map(v => <button key={v} type="button" className={v + (mine === v ? ' on' : '')} aria-pressed={mine === v} disabled={!canEdit} onClick={() => onVote(v)}>{VW[v]}</button>)}
  </div>
}

/* Photos of one place, each with the credit Google asks for. */
export function Photos({ list, name }: { list: Photo[]; name: string }) {
  if (!list.length) return <p className="muted small">No photos for this one.</p>
  return <div className="hd-photos">{list.map((ph, i) => <figure key={i}>
    <img src={ph.url} alt={'Photo ' + (i + 1) + ' of ' + name} loading="lazy" />
    {ph.by.length > 0 && <figcaption>Photo: {ph.by.map((a, k) => <span key={k}>{k > 0 ? ', ' : ''}{a.uri ? <a href={a.uri} target="_blank" rel="noopener noreferrer">{a.name}</a> : a.name}</span>)}</figcaption>}
  </figure>)}</div>
}
