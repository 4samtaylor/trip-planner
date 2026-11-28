/* First open for an invited friend: one page. Who invited you, a map of the trip, your name, I'm in.
   Then one card with where things stand and what needs you, and a button that takes you there. */
import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { useStore } from '../store'
import MiniRoute from './MiniRoute'
import { Toasts } from './bits'
import { STEP_LABEL, legsOf } from '../lib/decide'

export default function Welcome() {
  const s = useStore()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [mine, setMine] = useState(false)
  const tripName = s.trip.name || 'a trip'
  const host = s.inviter ? String(s.inviter.name).split(' ')[0] : ''
  const route = s.decOf('route').locked
  const mini = route ? legsOf(route).map(l => ({ city: l.name, ...(typeof l.lat === 'number' ? { lat: l.lat, lng: l.lng } : s.ptOf({ city: l.name }) || {}) })) : s.stops.map(st => ({ city: st.city, ...(s.ptOf(st) || {}) }))
  const join = async (e: React.FormEvent) => { e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); await s.joinNew(name); setBusy(false) }

  if (s.needWho) return <div className="gate welcome w6" data-welcome="invite"><div className="gate-card">
    <p className="gate-brand">Trip planner</p>
    <MiniRoute className="w-map" stops={mini} draw numbers label={mini.length ? 'The route so far: ' + mini.map(m => m.city).join(', ') : 'No route yet'} />
    <h1>{host ? host + ' invited you to plan ' + tripName : 'You’re invited to plan ' + tripName}</h1>
    <p className="gate-p">{mini.length ? mini.map(m => m.city).join(', ') : 'Nothing is set yet, so you get a say in all of it.'}</p>
    {!mine ? <form className="gate-f" onSubmit={join}>
      <label className="fl">Your first name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Alex" maxLength={40} aria-label="Your first name" autoComplete="given-name" /></label>
      <button className="btn pri big lockbtn" disabled={!name.trim() || busy}>{busy ? 'Joining…' : 'I’m in'}</button>
    </form> : <div className="who-list">{s.persons.map(p => <button key={p.id} type="button" className="who" onClick={() => s.joinAs(p.id)}><span className="avatar big" aria-hidden>{String(p.name).slice(0, 1).toUpperCase()}</span><b>{p.name}</b><small>That’s me</small></button>)}</div>}
    {s.persons.length > 0 && <button type="button" className="link who-new" onClick={() => setMine(!mine)}>{mine ? 'I’m someone new' : 'Already on this trip?'}</button>}
  </div><Toasts /></div>

  /* ---- where things stand ---- */
  const locked = s.rail.filter(r => r.state === 'locked' && r.id !== 'today' && r.id !== 'days' && r.id !== 'book')
  const needs = s.rail.filter(r => r.dot || r.needs)
  const go = () => { s.finishWelcome(); s.setStep(s.yourTurn || 'when') }
  return <div className="gate welcome w6" data-welcome="stand"><div className="gate-card">
    <p className="gate-k">{tripName}</p>
    <h1>Where things stand</h1>
    {locked.length ? <ul className="stand6">{locked.map(r => <li key={r.id}><Check size={16} strokeWidth={3} aria-hidden /><span>{STEP_LABEL[r.id]}</span><b>{r.answer}</b></li>)}</ul>
      : <p className="gate-p">Nothing is decided yet. You get a say in all of it.</p>}
    <p className="stand6-n" data-needs>{needs.length ? needs.length + (needs.length === 1 ? ' thing needs you' : ' things need you') + ': ' + needs.map(r => STEP_LABEL[r.id].toLowerCase()).join(', ') + '.' : 'Nothing is waiting on you right now.'}</p>
    <div className="gate-f"><button type="button" className="btn pri big" onClick={go}>Show me<ArrowRight size={18} aria-hidden /></button></div>
  </div><Toasts /></div>
}
