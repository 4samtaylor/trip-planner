import { Backpack, Plus, Settings, Ticket } from 'lucide-react'
import { StoreProvider, useTripStore } from './store'
import { fmtDate } from './lib/dates'
import { SyncBadge, Toasts } from './components/bits'
import Guide from './components/Guide'
import LiveMap, { SceneProvider } from './components/LiveMap'
import FlightBar from './components/FlightBar'
import { BookSheet, Capture, CheckSheet, FlightSheet, IdeasSheet, PackSheet, SettingsSheet } from './components/Sheets'
import { Denied, Landing, Unreachable, WhoAreYou } from './components/Gate'
import TripView from './views/TripView'
import StopView from './views/StopView'
import DaysView from './views/DaysView'
import { SEASONS } from './lib/expert'

export default function App() {
  const s = useTripStore()
  const v = s.view
  const others = s.peers.filter(p => !p.you)
  const season = SEASONS.find(x => x.id === s.trip.season)
  const where = (stop: string) => (stop && stop !== 'trip' ? s.stopMap[stop]?.city || '' : '')
  const todo = !s.datesSure ? 0 : s.bookRows.filter(r => !r.booked && (r.tone === 'late' || r.tone === 'open' || r.tone === 'soon')).length
  const name = s.trip.name || 'Our trip'
  if (typeof document !== 'undefined' && s.state === 'ready') document.title = name

  if (s.state === 'nokey') return <StoreProvider value={s}><Landing /></StoreProvider>
  if (s.state === 'denied') return <StoreProvider value={s}><Denied /></StoreProvider>
  if (s.state === 'unreachable') return <StoreProvider value={s}><Unreachable /></StoreProvider>
  if (s.state === 'loading' || s.loading) return <div className="gate"><p className="gate-wait" role="status">Opening your trip…</p></div>
  if (s.needWho) return <StoreProvider value={s}><WhoAreYou /><Toasts /></StoreProvider>

  return <StoreProvider value={s}><SceneProvider>
    <header className="top">
      <div className="wrap top-in">
        <a className="brand" href="#trip" onClick={e => { e.preventDefault(); s.setFocus(null); s.go({ name: 'trip' }) }}>
          <h1>{name}</h1>
          <p className="meta">
            {s.start && s.datesSure ? <b>{fmtDate(s.start)}{s.end && s.nights ? ' to ' + fmtDate(s.end) : ''}</b> : season ? <b>{season.title}</b> : 'Dates open'}
            {s.stops.length > 0 ? <span className={'meta-n' + (s.avail != null && s.placed !== s.avail ? ' off' : '')}> · {s.placed}{s.avail != null ? ' of ' + s.avail : ''} nights placed</span> : s.avail != null ? <span> · {s.avail} nights</span> : null}
          </p>
        </a>
        <div className="top-r">
          {others.length > 0 && <span className="here" aria-label={others.map(p => p.name + ' is here' + (where(p.stop) ? ', looking at ' + where(p.stop) : '')).join('. ')}>
            {others.slice(0, 3).map(p => <span key={p.id} className="avatar" title={p.name + (where(p.stop) ? ' · ' + where(p.stop) : '')}>{p.name.slice(0, 1).toUpperCase()}</span>)}
            <span className="here-t">{others[0].name}{others.length > 1 ? ' +' + (others.length - 1) : ''} {others.length > 1 ? 'are' : 'is'} here{others.length === 1 && where(others[0].stop) ? ' · ' + where(others[0].stop) : ''}</span>
          </span>}
          <SyncBadge />
        </div>
        <nav className="top-acts" aria-label="Trip tools">
          <button type="button" className="tbtn pri" onClick={() => s.setCapture({})} disabled={!s.canEdit}><Plus size={16} aria-hidden />Idea</button>
          <a className={'tbtn' + (s.sheet === 'book' ? ' on' : '')} href="#book" onClick={e => { e.preventDefault(); s.openSheet('book') }}><Ticket size={16} aria-hidden />Book{todo > 0 && <span className="badge">{todo}</span>}</a>
          <a className={'tbtn' + (s.sheet === 'pack' ? ' on' : '')} href="#pack" onClick={e => { e.preventDefault(); s.openSheet('pack') }}><Backpack size={16} aria-hidden />Pack</a>
          {s.todayN && <a className="tbtn today" href="#today" onClick={e => { e.preventDefault(); const st = s.dayStop(s.todayN!); if (st) s.go({ name: 'days', id: st.id, day: s.todayN! }) }}>Today</a>}
          <a className={'tbtn icon' + (s.sheet === 'settings' ? ' on' : '')} href="#settings" aria-label="Settings" title="Settings" onClick={e => { e.preventDefault(); s.openSheet('settings') }}><Settings size={17} aria-hidden /></a>
        </nav>
      </div>
    </header>

    <div className={'wrap shell view-' + v.name}>
      <main className="canvas" id="main">
        {s.offline && <div className="banner">You’re offline. This is the last copy saved on this device, and changes won’t save until you’re back. <button type="button" className="link" onClick={() => s.retry()}>Try again</button></div>}
        {v.name === 'trip' && <FlightBar />}
        <LiveMap />
        {v.name === 'trip' && <TripView />}
        {v.name === 'stop' && <StopView id={v.id} />}
        {v.name === 'days' && <DaysView id={v.id} day={v.day} />}
        <p className="foot">Everything here is shared and saves as you go.</p>
      </main>
      <Guide />
    </div>

    {s.sheet === 'book' && <BookSheet />}
    {s.sheet === 'pack' && <PackSheet />}
    {s.sheet === 'check' && <CheckSheet />}
    {s.sheet === 'settings' && <SettingsSheet />}
    {s.ideasFor && <IdeasSheet />}
    {s.capture && <Capture />}
    {s.flightForm && <FlightSheet />}
    <Toasts />
  </SceneProvider></StoreProvider>
}
