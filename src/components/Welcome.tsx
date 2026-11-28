/* First open for an invited friend: who invited you, the trip so far in three cards, how to get around, and a first thing to do.
   Shown once per person per trip. Every step can be skipped. */
import { useEffect, useState } from 'react'
import { BedDouble, CalendarRange, ChevronLeft, ChevronRight, Home, Map as MapIcon, Plane, Plus, Star, Vote, Wallet } from 'lucide-react'
import { useStore } from '../store'
import { fmtDate } from '../lib/dates'
import { isMust, isPicked } from '../lib/logic'
import { nightsOf, stayName } from '../lib/plan'
import { flightForLeg } from '../lib/flights'
import MiniRoute from './MiniRoute'
import { DeckView } from './Deck'
import { LockBtn } from './Celebrate'
import { haptic, reducedMotion } from '../lib/motion'
import { Toasts } from './bits'

type Stage = 'invite' | 'who' | 'story' | 'tabs' | 'first' | 'deck'

export default function Welcome() {
  const s = useStore()
  const [stage, setStage] = useState<Stage>(s.needWho ? 'invite' : 'story')
  const [card, setCard] = useState(0)
  const [fresh, setFresh] = useState(s.persons.length === 0)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [locked, setLocked] = useState(false)
  /* Once you've said who you are, the story begins. */
  useEffect(() => { if (!s.needWho && (stage === 'invite' || stage === 'who')) setStage('story') }, [s.needWho, stage])
  const tripName = s.trip.name || 'a trip'
  const host = s.inviter ? String(s.inviter.name).split(' ')[0] : ''
  const mini = s.stops.map(st => { const p = s.ptOf(st); return { city: st.city, ...(p || {}) } })
  const others = s.persons.filter(p => p.id !== s.uid)
  const skip = () => s.finishWelcome()
  const join = async (e: React.FormEvent) => { e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); await s.joinNew(name); setBusy(false) }
  const imIn = () => { setLocked(true); haptic(10); setTimeout(() => setStage('who'), reducedMotion() ? 0 : 380) }

  if (stage === 'invite' || stage === 'who') return <div className="gate welcome" data-welcome={stage}><div className="gate-card">
    <p className="gate-brand">Trip planner</p>
    {stage === 'invite' ? <div className="w-step" key="invite">
      <MiniRoute className="w-map" stops={mini} draw numbers />
      <h1>{host ? host + ' invited you to plan ' + tripName : 'You’re invited to plan ' + tripName}</h1>
      <p className="gate-p">{[s.start && s.datesSure ? fmtDate(s.start) + (s.end ? ' to ' + fmtDate(s.end) : '') : '', s.stops.length ? s.stops.map(x => x.city).join(', ') : ''].filter(Boolean).join(' · ') || 'Nothing is set yet, so you get a say in all of it.'}</p>
      {s.persons.length > 0 && <p className="w-people">{s.persons.slice(0, 5).map(p => <span key={p.id} className="avatar big" title={String(p.name)}>{String(p.name).slice(0, 1).toUpperCase()}</span>)}<span>{s.persons.map(p => String(p.name).split(' ')[0]).join(' and ')} {s.persons.length === 1 ? 'is' : 'are'} planning</span></p>}
      <div className="gate-f"><LockBtn onLock={imIn} done={locked}>I’m in</LockBtn></div>
    </div>
      : <div className="w-step" key="who">
        <p className="gate-k">{tripName}</p>
        <h1>What should we call you?</h1>
        <p className="gate-p">So votes and bookings carry the right name. We’ll remember on this device.</p>
        {s.persons.length > 0 && <div className="who-list">
          {s.persons.map(p => <button key={p.id} type="button" className="who" onClick={() => s.joinAs(p.id)}>
            <span className="avatar big" aria-hidden>{String(p.name).slice(0, 1).toUpperCase()}</span><b>{p.name}</b><small>That’s me</small>
          </button>)}
        </div>}
        {!fresh ? <button type="button" className="btn who-new" onClick={() => setFresh(true)}>I’m someone new</button>
          : <form className="gate-f" onSubmit={join}>
            <label className="fl">Your first name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Alex" maxLength={40} autoFocus aria-label="Your first name" /></label>
            <button className="btn pri" disabled={!name.trim() || busy}>{busy ? 'Joining…' : 'Join the trip'}</button>
          </form>}
      </div>}
  </div><Toasts /></div>

  /* ---- the trip so far ---- */
  const legs = s.okLegs
  const flown = legs.filter(l => flightForLeg(l, s.flights)).length
  const stays = s.stops.filter(st => stayName(st))
  const staysBooked = s.stops.filter(st => s.lodgingBooked(st)).length
  const musts = s.live.filter(p => s.persons.some(x => isMust(p, x.id)) || p.status === 'Must-do')
  const wanted = s.live.filter(isPicked)
  let shaped = 0
  for (let n = 1; n <= s.nDays; n++) if (s.stops.length && s.nodesOf(n).some(x => x.chosen.length)) shaped++
  const noStay = s.stops.find(st => !stayName(st))
  const needs = [
    s.toVote.length ? { icon: <Vote size={18} aria-hidden />, text: s.toVote.length + (s.toVote.length === 1 ? ' spot is' : ' spots are') + ' waiting for your vote' } : null,
    s.openPolls.length ? { icon: <Star size={18} aria-hidden />, text: s.openPolls.length + (s.openPolls.length === 1 ? ' question' : ' questions') + ' to answer' } : null,
    noStay ? { icon: <BedDouble size={18} aria-hidden />, text: 'A place to stay in ' + noStay.city + ' to pick' } : null,
    !s.datesSure ? { icon: <CalendarRange size={18} aria-hidden />, text: 'Dates to agree on' } : null,
  ].filter(Boolean) as { icon: React.ReactNode; text: string }[]
  const STORY = 3
  const fwd = () => { if (card < STORY - 1) setCard(card + 1); else setStage('tabs') }
  const back = () => { if (stage === 'tabs') { setStage('story'); setCard(STORY - 1) } else if (stage === 'first') setStage('tabs'); else if (card > 0) setCard(card - 1) }
  const bars = stage === 'story' ? card : stage === 'tabs' ? 3 : 4

  if (stage === 'deck') return <div className="fullscr welcome-full" data-welcome="deck">
    <header className="full-h"><p className="kicker">Spots to vote on</p><button type="button" className="link" onClick={skip}>Skip intro</button></header>
    <DeckView list={s.toVote} embedded onDone={() => { s.finishWelcome(); s.go({ name: 'home' }) }} />
    <Toasts />
  </div>

  return <div className="fullscr welcome-full" data-welcome={stage === 'story' ? 'story-' + card : stage}>
    <div className="story-bars" aria-hidden>{[0, 1, 2, 3, 4].map(k => <i key={k} className={k < bars ? 'done' : k === bars ? 'now' : ''} />)}</div>
    <header className="full-h">
      <p className="kicker">{stage === 'story' ? 'The trip so far' : stage === 'tabs' ? 'Getting around' : 'Your turn'}</p>
      <button type="button" className="link" onClick={skip}>Skip intro</button>
    </header>
    <div className="w-body" key={stage + card}>
      {stage === 'story' && card === 0 && <>
        <h1>Where and when</h1>
        <MiniRoute className="w-map" stops={mini} draw numbers />
        {s.stops.length > 0 ? <ol className="w-stops">{s.stops.map((st, i) => <li key={st.id}><i>{i + 1}</i><b>{st.city}</b><span>{nightsOf(st)} {nightsOf(st) === 1 ? 'night' : 'nights'}</span></li>)}</ol>
          : <p className="w-p">No stops yet. You can add the first one together.</p>}
        <p className="w-fact"><CalendarRange size={18} aria-hidden />{s.start && s.datesSure ? fmtDate(s.start) + (s.end ? ' to ' + fmtDate(s.end) : '') + (s.avail != null ? ' · ' + s.avail + ' nights' : s.nights ? ' · ' + s.nights + ' nights' : '') : 'Dates are still open'}</p>
        {s.stops.length > 0 && s.avail != null && s.placed !== s.avail && <p className="w-fact soft" data-nights-gap><MapIcon size={18} aria-hidden />{s.placed} of {s.avail} nights placed so far</p>}
        <p className="w-fact"><Plane size={18} aria-hidden />{!legs.length ? 'No flights picked yet' : flown === legs.length ? 'Flights are booked' : flown + ' of ' + legs.length + ' flights booked'}</p>
      </>}
      {stage === 'story' && card === 1 && <>
        <h1>What’s decided</h1>
        <ul className="w-facts">
          <li><BedDouble size={20} aria-hidden /><div><b>{!s.stops.length ? 'No stays yet' : staysBooked ? staysBooked + ' of ' + s.stops.length + ' stays booked' : stays.length ? stays.length + ' of ' + s.stops.length + ' stays picked' : 'No stays picked yet'}</b>{stays.length > 0 && <span>{stays.slice(0, 3).map(st => stayName(st)).join(', ')}</span>}</div></li>
          <li><Star size={20} aria-hidden /><div><b>{musts.length ? musts.length + ' must-do ' + (musts.length === 1 ? 'spot' : 'spots') : wanted.length ? wanted.length + ' spots on the list' : s.live.length + ' spots saved so far'}</b>{(musts.length ? musts : wanted).length > 0 && <span>{(musts.length ? musts : wanted).slice(0, 4).map(p => p.name).join(', ')}</span>}</div></li>
          <li><CalendarRange size={20} aria-hidden /><div><b>{shaped ? shaped + ' of ' + s.nDays + ' days planned' : 'Days are wide open'}</b><span>{shaped ? 'The rest is yours to shape.' : 'Nothing is locked in.'}</span></div></li>
        </ul>
      </>}
      {stage === 'story' && card === 2 && <>
        <h1>What needs you</h1>
        {needs.length ? <ul className="w-facts">{needs.map((n, i) => <li key={i}>{n.icon}<div><b>{n.text}</b></div></li>)}</ul>
          : <p className="w-p">Nothing is waiting on you right now. Have a look around{others.length ? ' and add what you’d love to do' : ''}.</p>}
        <p className="w-p muted">Anything you add shows up for {others.length ? String(others[0].name).split(' ')[0] : 'the others'} as a suggestion. Nobody’s plan gets overwritten.</p>
      </>}
      {stage === 'tabs' && <>
        <h1>Four places and a plus</h1>
        <ul className="w-tabs">
          <li><span><Home size={20} aria-hidden /></span><div><b>Home</b><small>What’s new, what’s next, and the budget.</small></div></li>
          <li><span><MapIcon size={20} aria-hidden /></span><div><b>Map</b><small>The route, nights, flights and where you stay.</small></div></li>
          <li><span><CalendarRange size={20} aria-hidden /></span><div><b>Days</b><small>Each day, meal by meal, with the spots you saved.</small></div></li>
          <li><span><Wallet size={20} aria-hidden /></span><div><b>Wallet</b><small>What to book, booking codes and shared costs.</small></div></li>
          <li className="plus"><span><Plus size={20} aria-hidden /></span><div><b>Save a spot</b><small>Found a café or a view? Tap plus and it’s filed in the right city.</small></div></li>
        </ul>
      </>}
      {stage === 'first' && <>
        <h1>{s.toVote.length ? 'Start by voting on ' + s.toVote.length + (s.toVote.length === 1 ? ' spot' : ' spots') : 'You’re all set'}</h1>
        <p className="w-p">{s.toVote.length ? 'Yes, maybe or pass. It takes a minute, and ' + (host || 'your friend') + ' sees where you agree.' : 'Jump in and add the first thing you’d love to do.'}</p>
      </>}
    </div>
    <footer className="w-foot">
      <button type="button" className="icon-btn" aria-label="Back" disabled={stage === 'story' && card === 0} onClick={back}><ChevronLeft size={20} /></button>
      {stage === 'first'
        ? (s.toVote.length ? <button type="button" className="btn pri big" onClick={() => setStage('deck')}>Start voting</button> : <button type="button" className="btn pri big" onClick={() => { s.finishWelcome(); s.go({ name: 'home' }) }}>Go to the trip</button>)
        : <button type="button" className="btn pri big" onClick={() => (stage === 'tabs' ? setStage('first') : fwd())}>Next<ChevronRight size={18} aria-hidden /></button>}
    </footer>
    <Toasts />
  </div>
}
