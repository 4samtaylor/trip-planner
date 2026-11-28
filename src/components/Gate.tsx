/* The screens before the plan: no invite link yet, a link that doesn't work, no signal, and "who are you?". */
import { useState } from 'react'
import { CloudOff, KeyRound, Link2 } from 'lucide-react'
import { useStore } from '../store'

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="gate"><div className="gate-card">
    <p className="gate-brand">Trip planner</p>
    {children}
  </div></div>
}

export function Landing() {
  const [v, setV] = useState('')
  const open = (e: React.FormEvent) => {
    e.preventDefault()
    const t = v.trim()
    let key = t
    try { const u = new URL(t); key = u.searchParams.get('t') || '' } catch { /* not a URL: treat it as the key */ }
    if (key.length >= 20) location.href = location.pathname + '?t=' + encodeURIComponent(key)
  }
  const m = v.trim().match(/[?&]t=([^&#]+)/)
  const ok = (m ? decodeURIComponent(m[1]) : v.trim()).length >= 20
  return <Shell>
    <h1>Open your invite link</h1>
    <p className="gate-p">This planner is shared between two people. Open the link you were sent and the trip appears here.</p>
    <form className="gate-f" onSubmit={open}>
      <label className="fl">Or paste the link here
        <input value={v} onChange={e => setV(e.target.value)} placeholder="https://…/trip-planner/?t=…" aria-label="Invite link" autoComplete="off" spellCheck={false} />
      </label>
      <button className="btn pri" disabled={!ok}><Link2 size={16} aria-hidden />Open the trip</button>
    </form>
    <div className="gate-note"><b>Start a new trip</b><p>New trips are set up by the owner for now. Ask them for a link.</p></div>
  </Shell>
}

export function Denied() {
  const s = useStore()
  return <Shell>
    <span className="gate-ic warn"><KeyRound size={22} aria-hidden /></span>
    <h1>This link doesn’t open a trip</h1>
    <p className="gate-p">The link may be cut short or out of date. Ask for a fresh invite link and open it again.</p>
    <div className="gate-f"><button type="button" className="btn" onClick={() => s.leave()}>Try another link</button></div>
  </Shell>
}

export function Unreachable() {
  const s = useStore()
  return <Shell>
    <span className="gate-ic"><CloudOff size={22} aria-hidden /></span>
    <h1>Can’t reach the plan</h1>
    <p className="gate-p">You look offline, or the service is having a moment. Your plan is safe.</p>
    <div className="gate-f"><button type="button" className="btn pri" onClick={() => s.retry()}>Try again</button></div>
  </Shell>
}

export function WhoAreYou() {
  const s = useStore()
  const [fresh, setFresh] = useState(s.persons.length === 0)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const join = async (e: React.FormEvent) => { e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); await s.joinNew(name); setBusy(false) }
  return <Shell>
    <p className="gate-k">{s.trip.name || 'Your trip'}</p>
    <h1>Who are you?</h1>
    <p className="gate-p">So votes and bookings carry the right name. We’ll remember on this device.</p>
    {s.persons.length > 0 && <div className="who-list">
      {s.persons.map(p => <button key={p.id} type="button" className="who" onClick={() => s.joinAs(p.id)}>
        <span className="avatar big" aria-hidden>{String(p.name).slice(0, 1).toUpperCase()}</span><b>{p.name}</b>
      </button>)}
    </div>}
    {!fresh ? <button type="button" className="btn who-new" onClick={() => setFresh(true)}>I’m someone new</button>
      : <form className="gate-f" onSubmit={join}>
        <label className="fl">Your first name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Alex" maxLength={40} autoFocus aria-label="Your first name" /></label>
        <button className="btn pri" disabled={!name.trim() || busy}>{busy ? 'Joining…' : 'Join the trip'}</button>
      </form>}
  </Shell>
}
