/* Home: the whole trip at a glance. What's new, how far along you are, what to do next, what it will cost,
   and the list of small things to sort before you go. Everything here is one tap from the place it lives. */
import { Bell, Check, ChevronRight, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { Store } from '../store'
import { useSteps } from '../components/Guide'
import { CHAPTERS } from '../lib/steps'
import type { Step } from '../lib/steps'
import { fmtDate } from '../lib/dates'
import { money } from '../lib/logic'
import { stayName } from '../lib/plan'
import MiniRoute from '../components/MiniRoute'
import { Poll } from '../components/Social'
import { PushCard } from '../components/Push'
import { useFlip } from '../lib/motion'
import type { RingId } from '../lib/estimate'

function BigRing({ value, label, text, onClick }: { value: number; label: string; text: string; onClick: () => void }) {
  const r = 19, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value))
  return <button type="button" className={'bring' + (v >= 1 ? ' full' : '')} onClick={onClick} aria-label={label + ': ' + text} title={text}>
    <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r={r} className="ring-bg" />
      <circle cx="24" cy="24" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - v)} transform="rotate(-90 24 24)" />
      {v >= 1 ? <path d="M16.500 24.500l5 5 10-10.500" className="ring-ok" /> : <text x="24" y="27.500" textAnchor="middle">{Math.round(v * 100)}%</text>}
    </svg>
    <span>{label}</span>
  </button>
}

type Next = { id: string; kicker: string; title: string; sub?: string; owner?: string; act: string; run: () => void; tone?: 'due' }
const STEP_TITLE = (st: Step, s: Store): string => {
  const city = st.stopId ? s.stopMap[st.stopId]?.city || '' : ''
  switch (st.kind) {
    case 'dates': return 'Pick your dates'
    case 'flights': return s.okLegs.length ? 'Find your flights' : 'Say where you’re flying from'
    case 'places': return 'Add your first stops'
    case 'route': return 'Check the order of the route'
    case 'nights': return s.avail != null ? 'Split your ' + s.avail + ' nights' : 'Set the nights for each stop'
    case 'stay': return (stayName(s.stopMap[st.stopId!]) ? 'Book your stay in ' : 'Pick a hotel in ') + city
    case 'days': return 'Shape your days in ' + city
    case 'talk': return 'Talk about ' + (s.placeMap[st.placeId!]?.name || 'a spot')
    case 'book': return 'See what to book, and when'
    default: return 'Pack and go'
  }
}
function useUpNext(): Next[] {
  const s = useStore()
  const { steps } = useSteps(s)
  const due = !s.datesSure ? undefined : s.bookRows.filter(r => !r.booked && r.days != null && (r.tone === 'late' || r.tone === 'open' || (r.tone === 'soon' && r.days <= 7)))[0]
  const stepCard = (st: Step): Next => {
    const run = () => {
      if (st.kind === 'stay' && st.stopId) s.go({ name: 'stop', id: st.stopId })
      else if ((st.kind === 'days' || st.kind === 'talk') && st.stopId) { s.go({ name: 'days', id: st.stopId }); if (st.kind === 'talk') s.setFocus(st.id) }
      else if (st.kind === 'book') s.go({ name: 'wallet' })
      else if (st.kind === 'pack') s.openSheet('pack')
      else { s.go({ name: 'trip' }); s.setFocus(st.id); s.setGuideOpen(true) }
    }
    return { id: st.id, kicker: CHAPTERS[st.ch - 1], title: STEP_TITLE(st, s), act: st.kind === 'stay' ? 'Find a stay' : st.kind === 'days' ? 'Open the days' : st.kind === 'book' ? 'Open Wallet' : st.kind === 'pack' ? 'Open the list' : 'Do it now', run }
  }
  const seen = new Set<number>()
  const todo = steps.filter(st => { if (st.status !== 'todo' || seen.has(st.ch) || (st.kind === 'book' && due)) return false; seen.add(st.ch); return true }).map(stepCard)
  const vote: Next | null = s.toVote.length ? { id: 'vote', kicker: 'Spots', title: 'Vote on ' + s.toVote.length + (s.toVote.length === 1 ? ' spot' : ' spots'), sub: 'Yes, maybe or pass. A minute, tops.', act: 'Start voting', run: () => s.setDeck({}) } : null
  /* Something to book soon is said plainly, with who has it. It never shouts, and it never goes first. */
  const soon: Next | null = due ? {
    id: 'due:' + due.key, kicker: 'To book', tone: 'due', title: 'Book soon: ' + due.item.charAt(0).toLowerCase() + due.item.slice(1),
    sub: due.tone === 'late' ? 'Best booked by now.' : due.tone === 'open' ? 'Open to book now.' : due.kind === 'opens' ? 'Opens ' + due.countdown + '.' : 'Due ' + due.countdown + '.',
    owner: due.owner ? s.who(due.owner) + (due.owner === s.uid ? ' have it' : ' has it') : 'Nobody has it yet',
    act: due.owner ? 'Open Wallet' : 'Assign me', run: () => { if (due.owner) s.go({ name: 'wallet' }); else if (s.guard() && s.uid) { void s.setBooking(due.key, { owner: s.uid }, 'owner'); s.celebrate('lock', 'It’s yours') } },
  } : null
  /* Lead with the step that moves the plan forward, then the quick win, then the reminder. */
  return [todo[0], vote, soon, todo[1], todo[2]].filter((x): x is Next => !!x).slice(0, 3)
}

export default function Home() {
  const s = useStore()
  const next = useUpNext()
  const [pushGone, setPushGone] = useState(() => { try { return localStorage.getItem('tp:pushlater') === '1' } catch { return false } })
  const e = s.est
  const t = s.travelers
  const scale = Math.max(e.total, e.target, 1)
  const pct = (n: number) => (n / scale) * 100 + '%'
  const items = s.items
  const done = items.filter(i => i.done).length
  const todo = items.filter(i => !i.done).slice(0, 3)
  const flip = useFlip<HTMLUListElement>(todo.map(i => i.id).join(','))
  const mini = s.stops.map(st => { const p = s.ptOf(st); return { city: st.city, ...(p || {}) } })
  const online = new Set(s.peers.map(p => p.id))
  const ring = (id: RingId) => {
    if (id === 'dates') { s.go({ name: 'trip' }); s.setFocus(s.datesSure ? 'flights' : 'dates'); s.setGuideOpen(true) }
    else if (id === 'stops') s.go({ name: 'trip' })
    else if (id === 'stays') { const st = s.stops.find(x => !s.lodgingBooked(x)) || s.stops[0]; s.go(st ? { name: 'stop', id: st.id } : { name: 'trip' }) }
    else if (id === 'days') s.go({ name: 'days', id: '' })
    else s.go({ name: 'wallet' })
  }
  /* Offer notifications on a later visit than the one where the first change arrived, so it never lands on top of the news itself. */
  const [hadChange] = useState(() => { try { return localStorage.getItem('tp:gotchange') === '1' } catch { return false } })
  useEffect(() => { if (s.gotChange) try { localStorage.setItem('tp:gotchange', '1') } catch { /* fine */ } }, [s.gotChange])
  const showPush = s.pushConfigured && !pushGone && hadChange && (s.push === 'ask' || s.push === 'needs-install')
  const withNews = s.stories.filter(x => x.count > 0)
  const poll = s.openPolls[0]

  return <section className="home" aria-label="Home">
    <div className="hcard hero-card">
      <div className="hero-t">
        <p className="kicker">{s.inTrip ? 'You’re on the trip' : s.daysToGo != null && s.daysToGo > 0 ? <><b className="cd" data-countdown>{s.daysToGo}</b> {s.daysToGo === 1 ? 'day' : 'days'} to go</> : s.daysToGo != null && s.daysToGo < 0 ? 'Welcome home' : 'Dates open'}</p>
        <h2>{s.trip.name || 'Our trip'}</h2>
        <p className="hero-d">{s.start && s.datesSure ? fmtDate(s.start) + (s.end ? ' to ' + fmtDate(s.end) : '') : 'No dates yet'}{s.stops.length > 0 ? ' · ' + s.stops.length + (s.stops.length === 1 ? ' stop' : ' stops') + ', ' + s.placed + (s.avail != null ? ' of ' + s.avail : '') + ' nights' : ''}</p>
        <p className="hero-p">{s.persons.map(p => <span key={p.id} className={'avatar' + (p.id === s.uid ? ' me' : '') + (online.has(p.id) && p.id !== s.uid ? ' herenow' : '')} title={String(p.name) + (online.has(p.id) && p.id !== s.uid ? ' is here now' : '')}>{String(p.name).slice(0, 1).toUpperCase()}</span>)}
          {s.inTrip && s.todayN && <a className="btn sm today-btn" href="#today" onClick={ev => { ev.preventDefault(); const st = s.dayStop(s.todayN!); if (st) s.go({ name: 'days', id: st.id, day: s.todayN! }) }}>Today</a>}</p>
      </div>
      <button type="button" className="hero-map" onClick={() => s.go({ name: 'trip' })} aria-label="Open the map"><MiniRoute stops={mini} numbers={mini.length <= 7} /></button>
    </div>

    {s.wizardPending && <button type="button" className="hcard setup" onClick={() => s.setWizardOpen(true)} data-setup>
      <Sparkles size={20} aria-hidden /><span><b>Finish setting up</b><small>{Math.min(8, s.wizStep + 1)} of 8</small></span><ChevronRight size={18} aria-hidden />
    </button>}

    {s.stories.length > 0 && withNews.length === 0 && <p className="uptodate" data-uptodate>You’re up to date.</p>}
    {withNews.length > 0 && <div className="stories" aria-label="What’s new">
      {withNews.map(p => <button key={p.id} type="button" className={'bubble new' + (online.has(p.id) ? ' herenow' : '')} onClick={() => s.setViewer({ by: p.id })} aria-label={p.name + ', ' + p.count + ' new'} data-story-by={p.name}>
        <span className="bubble-a"><span>{p.name.slice(0, 1).toUpperCase()}</span></span>
        <span className="bubble-n">{p.name}{p.count > 0 && <b> · {p.count}</b>}</span>
      </button>)}
      <p className="stories-say">Tap to see what changed.</p>
    </div>}

    <div className="hcard rings" aria-label="Planning progress">
      {s.rings.map(r => <BigRing key={r.id} value={r.value} label={r.label} text={r.text} onClick={() => ring(r.id)} />)}
    </div>

    {next.length > 0 && <div className="hsec">
      <h3>Up next</h3>
      <ol className="upnext">{next.map(n => <li key={n.id} className={'ncard' + (n.tone ? ' soon' : '')} data-next={n.id}>
        <p className="kicker">{n.kicker}</p>
        <b>{n.title}</b>
        {n.sub && <small>{n.sub}</small>}
        {n.owner && <span className="owner-chip">{n.owner}</span>}
        <button type="button" className="btn pri sm" onClick={n.run}>{n.act}</button>
      </li>)}</ol>
    </div>}

    {showPush && <PushCard onLater={() => { setPushGone(true); try { localStorage.setItem('tp:pushlater', '1') } catch { /* fine */ } }} />}

    {poll ? <div className="hsec">
      <h3>Decide together<button type="button" className="link" onClick={() => s.openSheet('polls')}>{s.openPolls.length > 1 ? 'All ' + s.openPolls.length : 'Ask another'}</button></h3>
      <div className="hcard"><Poll q={poll} /></div>
    </div> : null}

    <div className="hsec">
      <h3>Budget<button type="button" className="link" onClick={() => s.go({ name: 'wallet' })}>Open Wallet</button></h3>
      <div className="hcard budget-snap" data-budget>
        <p className="bs-top"><b data-total>{money(e.total) === '–' ? '$0' : money(e.total)}</b><span>estimated total{t > 1 ? ' · ' + (money(e.perPerson) === '–' ? '$0' : money(e.perPerson)) + ' each' : ''}</span></p>
        <div className="bs-bar" role="img" aria-label={money(e.booked) + ' booked, ' + money(e.planned) + ' planned, ' + money(e.estimated) + ' estimated' + (e.target ? ', target ' + money(e.target) : '')}>
          <i className="bk" style={{ width: pct(e.booked) }} /><i className="pl" style={{ width: pct(e.planned) }} /><i className="es" style={{ width: pct(e.estimated) }} />
          {e.target > 0 && <u style={{ left: pct(e.target) }} title={'Target ' + money(e.target)} />}
        </div>
        <ul className="bs-key">
          <li className="bk"><i />Booked<b>{money(e.booked)}</b></li>
          <li className="pl"><i />Planned<b>{money(e.planned)}</b></li>
          <li className="es"><i />Estimate<b>{money(e.estimated)}</b></li>
        </ul>
        <p className="bs-say">{e.target > 0 ? (e.left! >= 0 ? <><b>{money(e.left!) === '–' ? '$0' : money(e.left!)}</b> under your {money(e.target)} target.</> : <><b className="bad">{money(-e.left!)}</b> over your {money(e.target)} target.</>) : 'No target yet. Set one in Wallet.'} {e.estimated > 0 && <span className="muted">Estimates are our guess for what isn’t priced yet.</span>}</p>
      </div>
    </div>

    <div className="hsec">
      <h3>Before you go<button type="button" className="link" onClick={() => s.openSheet('pack')}>See all</button></h3>
      <div className="hcard byg" data-byg>
        <div className="byg-top"><span className="meter" role="img" aria-label={done + ' of ' + items.length + ' done'}><i style={{ width: (items.length ? (done / items.length) * 100 : 0) + '%' }} /></span><b>{done} of {items.length}</b></div>
        {todo.length ? <ul className="checks" ref={flip}>{todo.map(i => <li key={i.id} data-flip={i.id}>
          <label><input type="checkbox" checked={false} disabled={!s.canEdit} onChange={() => { if (s.guard()) { void s.write('checklist/' + i.id, { done: true }, { kind: 'check' }); s.celebrate('lock') } }} /><span>{i.text}</span></label>
          <small>{(i.group || 'To do') === 'Pack' ? 'Pack' : 'To do'}</small>
        </li>)}</ul> : <p className="byg-done"><Check size={16} aria-hidden />{items.length ? 'All done. Nice.' : 'Nothing on the list yet.'}</p>}
      </div>
    </div>

    <p className="home-foot">
      <button type="button" className="link" onClick={() => s.openSheet('settings')}>Trip settings</button>
      <button type="button" className="link" onClick={() => s.copy(s.invite, 'Invite link copied')}>Invite</button>
      <button type="button" className="link" onClick={() => s.openSheet('trips')}>My trips</button>
      {s.pushConfigured && (s.push === 'on' || pushGone) && s.push !== 'unsupported' && <button type="button" className="link" onClick={() => s.openSheet('settings')}><Bell size={13} aria-hidden />Notifications</button>}
    </p>
  </section>
}

