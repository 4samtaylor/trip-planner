/* Chat: one group chat per trip. Messages, @mentions, tapbacks, and polls anyone can post (2 to 4 options, live
   results, lock the answer). A poll can point at one of the trip's decisions. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Plus, Send, X } from 'lucide-react'
import { useStore } from '../store'
import { Face } from '../components/Proposal'
import { Poll, Tapbacks } from '../components/Social'
import ProposalCard from '../components/Proposal'
import { propWords } from '../lib/activity'
import { STEP_LABEL } from '../lib/decide'
import type { StepId } from '../lib/decide'
import type { ChatMsg } from '../lib/types'

const ABOUT: StepId[] = ['when', 'route', 'flights', 'stays', 'spots']
const dayWord = (t: number) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) }
const timeWord = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

function Text({ text }: { text: string }) {
  const s = useStore()
  const names = s.persons.map(p => String(p.name).trim().split(' ')[0]).filter(Boolean)
  if (!names.length) return <>{text}</>
  const re = new RegExp('(@(?:' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + '))', 'giu')
  return <>{text.split(re).map((x, i) => (i % 2 ? <b key={i} className="mention">{x}</b> : x))}</>
}

function Msg({ m, first }: { m: ChatMsg; first: boolean }) {
  const s = useStore()
  const mine = m.by === s.uid
  const q = m.poll ? s.polls.find(x => x.id === m.poll) : null
  return <li className={'cmsg' + (mine ? ' me' : '') + (q ? ' haspoll' : '')} data-msg={m.id}>
    {!mine && first ? <Face id={m.by || ''} size="sm" /> : <i className="cmsg-sp" aria-hidden />}
    <div className="cmsg-b">
      {first && <p className="cmsg-h"><b>{mine ? 'You' : s.nameOf(m.by)}</b><small>{timeWord(m.at || 0)}</small></p>}
      {q ? <div className="cpoll">{q.dec && <button type="button" className="link cpoll-about" onClick={() => s.setStep(q.dec as StepId)}>About {STEP_LABEL[q.dec as StepId] || q.dec}</button>}<Poll q={q} /></div>
        : <p className="cmsg-t"><Text text={m.text || ''} /></p>}
      <Tapbacks target={'chat:' + m.id} label="this message" />
    </div>
  </li>
}

function PollForm({ onDone }: { onDone: () => void }) {
  const s = useStore()
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const [about, setAbout] = useState('')
  const filled = opts.filter(o => o.trim()).length
  const ok = q.trim().length > 2 && (filled === 0 || filled >= 2)
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ok) return
    const id = s.askPoll(q, opts, about || null)
    if (id && s.sendChat(q, { poll: id })) onDone()
  }
  return <form className="ask cpoll-f" onSubmit={save} data-poll-form>
    <label className="fl">Question<input value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. Ryokan or hotel in Hakone?" maxLength={140} autoFocus /></label>
    <div className="ask-opts">
      {opts.map((o, i) => <span key={i} className="ask-o"><input value={o} onChange={e => setOpts(opts.map((x, k) => (k === i ? e.target.value : x)))} placeholder={'Option ' + (i + 1)} aria-label={'Option ' + (i + 1)} maxLength={60} />
        {opts.length > 2 && <button type="button" className="icon-btn sm" aria-label={'Remove option ' + (i + 1)} onClick={() => setOpts(opts.filter((_, k) => k !== i))}><X size={14} /></button>}</span>)}
      {opts.length < 4 && <button type="button" className="link" onClick={() => setOpts([...opts, ''])}><Plus size={13} aria-hidden />Another option</button>}
    </div>
    <label className="fl">About (optional)<select value={about} onChange={e => setAbout(e.target.value)}><option value="">Nothing in particular</option>{ABOUT.map(a => <option key={a} value={a}>{STEP_LABEL[a]}</option>)}</select></label>
    <p className="muted small">Leave the options empty to just ask a question.</p>
    <div className="g-actions"><button className="btn pri" disabled={!ok || !s.canEdit}>Post</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
  </form>
}

export default function Chat() {
  const s = useStore()
  const [text, setText] = useState('')
  const [poll, setPoll] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const n = s.chat.length
  /* Opened from a card's comment button: scroll to that card, once. Otherwise keep to the newest. */
  useEffect(() => {
    if (s.chatAt) { const el = document.querySelector(`[data-chat-card="${CSS.escape(s.chatAt)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); const t = setTimeout(() => s.setChatAt(''), 2500); return () => clearTimeout(t) } }
    end.current?.scrollIntoView({ block: 'end' })
  }, [n, s.chatAt]) // eslint-disable-line react-hooks/exhaustive-deps
  /* Typing @ offers the people on the trip. */
  const at = /(^|\s)@([\p{L}\p{N}]*)$/u.exec(text)
  const offer = at ? s.persons.filter(p => p.id !== s.uid && String(p.name).toLowerCase().startsWith(at[2].toLowerCase())) : []
  const pickName = (name: string) => { setText(text.replace(/@([\p{L}\p{N}]*)$/u, '@' + name.trim().split(' ')[0] + ' ')); input.current?.focus() }
  const send = (e: React.FormEvent) => { e.preventDefault(); if (s.sendChat(text)) setText('') }
  const rows = useMemo(() => {
    let lastDay = '', lastBy = '', lastAt = 0
    return s.chat.map(x => {
      /* Questions from before chat existed carry no time (only an order), so they get no date line. */
      const day = x.at > 1e11 ? dayWord(x.at) : ''
      const by = x.kind === 'msg' ? x.m.by || '' : ''
      const first = x.kind === 'msg' && (by !== lastBy || day !== lastDay || (x.at - lastAt) > 10 * 60000)
      const head = day && day !== lastDay ? day : ''
      lastDay = day || lastDay; lastBy = x.kind === 'msg' ? by : ''; lastAt = x.at
      return { x, first, head }
    })
  }, [s.chat])
  return <section className="chat6" aria-label="Chat" data-chat>
    <div className="page-h"><h2>Chat</h2></div>
    {!rows.length && <p className="chat-empty">Say hi, or post a poll when you can’t decide something.</p>}
    <ul className="cmsgs">{rows.map(({ x, first, head }) => <li key={x.kind === 'msg' ? x.m.id : x.kind === 'poll' ? 'q:' + x.q.id : x.kind === 'prop' ? 'p:' + x.p.id : 'l:' + x.dec + x.at} className="cwrap">
      {head && <p className="cday">{head}</p>}
      {x.kind === 'msg' ? <ul><Msg m={x.m} first={first} /></ul>
        : x.kind === 'poll' ? <div className="cpast" data-past-poll={x.q.id}><p className="cmsg-h"><b>{x.q.by ? s.nameOf(x.q.by) : 'Question'}</b><small>{x.q.a ? 'Decided' : 'Asked'}</small></p><Poll q={x.q} /></div>
        : x.kind === 'prop' ? <div className={'ccard' + (s.chatAt === x.p.id ? ' hi' : '')} data-chat-card={x.p.id}><ProposalCard p={x.p} inChat solo={s.pids.length === 1} locked={s.decisions.find(d => d.id === x.p.dec)?.lock?.prop === x.p.id}><p className="wbody"><b>{propWords(x.p.dec, x.p.payload, x.p.dec.includes(':') ? s.stopMap[x.p.dec.split(':')[1]]?.city || '' : '')}</b></p></ProposalCard></div>
        : <p className="csys" data-sys>{s.nameOf(x.by)} {x.text}</p>}
    </li>)}</ul>
    <div ref={end} />
    {poll ? <PollForm onDone={() => setPoll(false)} /> : <form className="cin" onSubmit={send}>
      {offer.length > 0 && <div className="cat" role="listbox" aria-label="Mention someone">{offer.map(p => <button key={p.id} type="button" role="option" aria-selected={false} className="chip" onClick={() => pickName(String(p.name))}>@{String(p.name).split(' ')[0]}</button>)}</div>}
      <button type="button" className="icon-btn" aria-label="Post a poll" title="Post a poll" disabled={!s.canEdit} onClick={() => setPoll(true)} data-poll-open><BarChart3 size={20} /></button>
      <input ref={input} value={text} onChange={e => setText(e.target.value)} placeholder={s.persons.length > 1 ? 'Message, or @' + s.nameOf(s.persons.find(p => p.id !== s.uid)?.id) : 'Message'} aria-label="Message" maxLength={1000} disabled={!s.canEdit} data-chat-input />
      <button className="btn pri sm" aria-label="Send" disabled={!text.trim() || !s.canEdit}><Send size={16} aria-hidden /></button>
    </form>}
  </section>
}
