/* The social layer: tapbacks and short replies on anything one of you suggested, and polls for open questions. */
import { useState } from 'react'
import { Check, Lock, MessageCircle, Plus, SmilePlus, X } from 'lucide-react'
import { useStore } from '../store'
import { safeKey } from '../lib/activity'
import type { Q } from '../lib/types'
import { Sheet } from './Sheets'

export const EMOJI = ['👍', '❤️', '🤔', '👎']
const EMOJI_WORD: Record<string, string> = { '👍': 'Thumbs up', '❤️': 'Love', '🤔': 'Not sure', '👎': 'Thumbs down' }

/* Tapbacks. `open` shows all four at once (catch-up cards); otherwise a small button unfolds them. */
export function Tapbacks({ target, open, label }: { target: string; open?: boolean; label?: string }) {
  const s = useStore()
  const [pick, setPick] = useState(false)
  const key = safeKey(target)
  const all = s.reactions[key] || {}
  const mine = s.uid ? all[s.uid] : undefined
  const others = Object.entries(all).filter(([id]) => id !== s.uid)
  const show = open || pick
  return <span className={'taps' + (open ? ' open' : '')} data-target={key}>
    {!open && others.map(([id, e]) => <span key={id} className="tap-chip" title={s.nameOf(id) + ': ' + (EMOJI_WORD[e] || e)}><span aria-hidden>{e}</span><small>{s.nameOf(id)}</small></span>)}
    {!open && mine && !pick && <button type="button" className="tap-chip mine" onClick={() => setPick(true)} aria-label={'Your reaction: ' + (EMOJI_WORD[mine] || mine) + '. Change it'}><span aria-hidden>{mine}</span></button>}
    {show ? <span className="tap-row" role="group" aria-label={'React' + (label ? ' to ' + label : '')}>
      {EMOJI.map(e => { const who = others.filter(([, x]) => x === e).map(([id]) => s.nameOf(id)); return <button key={e} type="button" className={'tap' + (mine === e ? ' on' : '')} aria-pressed={mine === e} aria-label={EMOJI_WORD[e] + (who.length ? ', also from ' + who.join(' and ') : '')} disabled={!s.canEdit}
        onClick={() => { s.react(target, e); setPick(false) }}><span aria-hidden>{e}</span>{open && who.length > 0 && <i>{who[0].slice(0, 1)}</i>}</button> })}
    </span>
      : !mine && <button type="button" className="tap-add" onClick={() => setPick(true)} aria-label={'React' + (label ? ' to ' + label : '')} disabled={!s.canEdit}><SmilePlus size={15} aria-hidden /></button>}
  </span>
}

const QUICK = ['Love this', 'Not sure', 'Let’s talk']
/* A short thread under one thing. Type @ and a name to send them a notification. */
export function Thread({ target, quick, startOpen }: { target: string; quick?: boolean; startOpen?: boolean }) {
  const s = useStore()
  const list = s.commentsOf(safeKey(target))
  const [open, setOpen] = useState(!!startOpen || list.length > 0)
  const [text, setText] = useState('')
  const send = (t: string) => { if (s.addComment(target, t)) setText('') }
  const others = s.persons.filter(p => p.id !== s.uid)
  if (!open) return <button type="button" className="link thread-open" onClick={() => setOpen(true)}><MessageCircle size={14} aria-hidden />Reply</button>
  return <div className="thread">
    {list.length > 0 && <ul>{list.map(c => <li key={c.id} className={c.by === s.uid ? 'me' : ''}><b>{s.who(c.by)}</b><span>{c.text}</span><small>{s.ago(c.at || 0)}</small></li>)}</ul>}
    {quick && !list.some(c => c.by === s.uid) && <div className="thread-quick">{QUICK.map(q => <button key={q} type="button" className="chip" disabled={!s.canEdit} onClick={() => send(q)}>{q}</button>)}</div>}
    <form onSubmit={e => { e.preventDefault(); send(text) }}>
      <input value={text} onChange={e => setText(e.target.value)} placeholder={others.length ? 'Reply, or @' + s.nameOf(others[0].id) + ' to ping them' : 'Add a note'} aria-label="Write a reply" maxLength={280} disabled={!s.canEdit} />
      <button className="btn sm pri" disabled={!text.trim() || !s.canEdit}>Send</button>
    </form>
  </div>
}

/* One question, answered the way Instagram polls are: tap an option, see where you both stand. */
export function Poll({ q }: { q: Q }) {
  const s = useStore()
  const [free, setFree] = useState('')
  const opts = q.options || []
  const votes = Object.entries(q.votes || {}).filter(([, v]) => typeof v === 'number') as [string, number][]
  const mine = s.uid ? q.votes?.[s.uid] : undefined
  const total = votes.length
  const voted = mine != null
  const top = opts.map((_, i) => votes.filter(([, v]) => v === i).length)
  const lead = top.indexOf(Math.max(...top, 0))
  const agreed = total >= 2 && top[lead] === total
  if (q.a) return <div className="poll locked" data-poll={q.id}>
    <p className="poll-q">{q.q}</p>
    <p className="poll-a"><span className="poll-ok" aria-hidden><Check size={14} strokeWidth={3} /></span><b>{q.a}</b></p>
    <div className="poll-f"><Tapbacks target={'poll:' + q.id} label={q.q} /><button type="button" className="link" disabled={!s.canEdit} onClick={() => s.lockPoll(q.id, null)}>Reopen</button></div>
  </div>
  return <div className={'poll' + (voted ? ' voted' : '')} data-poll={q.id}>
    <p className="poll-q">{q.q}<small>{q.by ? s.who(q.by) + ' asked' : ''}</small></p>
    {opts.length > 0 && <div className="poll-opts">{opts.map((o, i) => {
      const n = top[i], pct = total ? Math.round((n / total) * 100) : 0
      return <button key={i} type="button" className={'poll-o' + (mine === i ? ' on' : '')} aria-pressed={mine === i} disabled={!s.canEdit} onClick={() => s.votePoll(q.id, i)}>
        <i className="poll-fill" style={{ width: (voted ? pct : 0) + '%' }} aria-hidden />
        <span className="poll-t">{o}</span>
        <span className="poll-n">{votes.filter(([, v]) => v === i).map(([id]) => <span key={id} className={'avatar xs' + (id === s.uid ? ' me' : '')} title={s.who(id)}>{s.nameOf(id).slice(0, 1).toUpperCase()}</span>)}{voted && <b>{pct}%</b>}</span>
      </button>
    })}</div>}
    <div className="poll-f">
      {opts.length > 0 && voted && top[lead] > 0 && <button type="button" className={'btn sm' + (agreed ? ' pri' : '')} disabled={!s.canEdit} onClick={() => s.lockPoll(q.id, opts[lead])}><Lock size={13} aria-hidden />Lock in {opts[lead]}</button>}
      {opts.length > 0 && !voted && <span className="muted small">Tap one. {total ? total + (total === 1 ? ' answer' : ' answers') + ' so far.' : ''}</span>}
      <form className="poll-free" onSubmit={e => { e.preventDefault(); s.lockPoll(q.id, free); setFree('') }}>
        <input value={free} onChange={e => setFree(e.target.value)} placeholder={opts.length ? 'Or write the answer' : 'Write the answer'} aria-label={'Answer: ' + q.q} maxLength={120} disabled={!s.canEdit} />
        {free.trim() && <button className="btn sm">Lock it in</button>}
      </form>
    </div>
  </div>
}

export function AskPoll({ onDone }: { onDone?: () => void }) {
  const s = useStore()
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const ok = q.trim().length > 2
  const save = (e: React.FormEvent) => { e.preventDefault(); if (ok && s.askPoll(q, opts)) { setQ(''); setOpts(['', '']); onDone?.() } }
  return <form className="ask" onSubmit={save}>
    <label className="fl">Your question<input value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. Ryokan or hotel in Hakone?" maxLength={140} /></label>
    <div className="ask-opts">
      {opts.map((o, i) => <span key={i} className="ask-o"><input value={o} onChange={e => setOpts(opts.map((x, k) => (k === i ? e.target.value : x)))} placeholder={'Option ' + (i + 1)} aria-label={'Option ' + (i + 1)} maxLength={60} />
        {opts.length > 2 && <button type="button" className="icon-btn sm" aria-label={'Remove option ' + (i + 1)} onClick={() => setOpts(opts.filter((_, k) => k !== i))}><X size={14} /></button>}</span>)}
      {opts.length < 4 && <button type="button" className="link" onClick={() => setOpts([...opts, ''])}><Plus size={13} aria-hidden />Another option</button>}
    </div>
    <p className="muted small">Leave the options empty for an open question.</p>
    <div className="g-actions"><button className="btn pri" disabled={!ok || !s.canEdit}>Ask</button></div>
  </form>
}

export function PollsSheet() {
  const s = useStore()
  const done = s.polls.filter(q => q.a)
  return <Sheet title="Decide together" sub="Ask a question, tap an answer, lock it in." onClose={s.closeSheet} narrow>
    {s.openPolls.length > 0 && <section className="panel polls">{s.openPolls.map(q => <Poll key={q.id} q={q} />)}</section>}
    <section className="panel"><h3 className="panel-t">Ask something</h3><AskPoll /></section>
    {done.length > 0 && <section className="panel polls"><h3 className="panel-t">Decided</h3>{done.map(q => <Poll key={q.id} q={q} />)}</section>}
  </Sheet>
}
