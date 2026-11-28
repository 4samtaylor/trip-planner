import { useEffect, useState } from 'react'
import { CalendarRange, ChevronDown, Home as HomeIcon, Map as MapIcon, Plus, Settings, Wallet } from 'lucide-react'
import { StoreProvider, useTripStore } from './store'
import { fmtDate } from './lib/dates'
import { SyncBadge, Toasts } from './components/bits'
import Guide from './components/Guide'
import LiveMap, { SceneProvider } from './components/LiveMap'
import FlightBar from './components/FlightBar'
import { Capture, CheckSheet, FlightSheet, IdeasSheet, PackSheet, SettingsSheet } from './components/Sheets'
import { Denied, Unreachable } from './components/Gate'
import { Landing, TripsSheet } from './components/Trips'
import Welcome from './components/Welcome'
import Wizard from './components/Wizard'
import CatchUp from './components/CatchUp'
import DeckSheet from './components/Deck'
import Celebrate from './components/Celebrate'
import { PollsSheet } from './components/Social'
import TripView from './views/TripView'
import StopView from './views/StopView'
import DaysView from './views/DaysView'
import Home from './views/Home'
import Book from './views/Book'
import { SEASONS } from './lib/expert'
import { withTransition } from './lib/motion'
import type { TabId, View } from './lib/types'

function useNarrow() {
  const q = '(max-width: 899px)'
  const [n, setN] = useState(() => { try { return matchMedia(q).matches } catch { return false } })
  useEffect(() => { try { const m = matchMedia(q); const f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) } catch { return } }, [])
  return n
}
/* Shapes of the page while the plan loads, instead of a spinner. */
function Skeleton() {
  return <div className="skel-page" role="status" aria-label="Opening your trip">
    <div className="skel top" /><div className="wrap"><div className="skel hero" /><div className="skel row" /><div className="skel row short" /><div className="skel card" /></div>
    <p className="sr gate-wait">Opening your trip…</p>
  </div>
}
const TABS: { id: TabId; label: string; icon: typeof HomeIcon }[] = [
  { id: 'home', label: 'Home', icon: HomeIcon }, { id: 'map', label: 'Map', icon: MapIcon }, { id: 'days', label: 'Days', icon: CalendarRange }, { id: 'wallet', label: 'Wallet', icon: Wallet },
]

export default function App() {
  const s = useTripStore()
  const narrow = useNarrow()
  const v = s.view
  const tab = s.tab
  const others = s.peers.filter(p => !p.you)
  const season = SEASONS.find(x => x.id === s.trip.season)
  const where = (stop: string) => (stop && stop !== 'trip' ? s.stopMap[stop]?.city || '' : '')
  const name = s.trip.name || 'Our trip'
  if (typeof document !== 'undefined') document.title = s.state === 'ready' ? name : 'Trip planner'

  /* Making or copying a trip: one calm screen until its first docs are in. Never the invite screen. */
  if (s.setup) return <div className="gate setup-screen" role="status" data-setup-screen={s.setup}><div className="setup-in"><span className="setup-spin" aria-hidden /><p>{s.setup === 'copy' ? 'Copying your trip…' : 'Starting your trip…'}</p></div></div>
  if (s.state === 'nokey') return <StoreProvider value={s}><Landing /></StoreProvider>
  if (s.state === 'denied') return <StoreProvider value={s}><Denied /></StoreProvider>
  if (s.state === 'unreachable') return <StoreProvider value={s}><Unreachable /></StoreProvider>
  if (s.state === 'loading' || s.loading) return <Skeleton />
  if (s.needWho || s.welcomeOn) return <StoreProvider value={s}><Welcome /><Celebrate /></StoreProvider>
  if (s.wizardOpen) return <StoreProvider value={s}><SceneProvider><Wizard />{s.flightForm && <FlightSheet />}<Celebrate /></SceneProvider></StoreProvider>

  const open = (t: TabId) => {
    const to: View = t === 'home' ? { name: 'home' } : t === 'wallet' ? { name: 'wallet' } : t === 'map' ? { name: 'trip' } : { name: 'days', id: v.name === 'stop' ? v.id : '' }
    if (t === tab && t !== 'map') { try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch { /* fine */ } return }
    withTransition(() => s.go(to))
  }
  /* The Days tab with no stop named opens where it makes sense: today's stop during the trip, otherwise the first. */
  const daysId = v.name === 'days' ? (v.id && s.stopMap[v.id] ? v.id : v.id || (s.todayN ? s.dayStop(s.todayN)?.id : '') || s.stops[0]?.id || '') : ''
  const idx = TABS.findIndex(t => t.id === tab)
  const badge = (t: TabId) => (t === 'home' ? (s.unseen > 0 ? <span className="badge" data-badge>{s.unseen > 9 ? '9+' : s.unseen}</span> : null) : s.tabDots[t] ? <i className="tabdot" data-dot aria-label="Something changed here" /> : null)

  return <StoreProvider value={s}><SceneProvider>
    <div className="app">
      <nav className="tabbar" aria-label="Main" style={{ ['--i' as any]: idx, ['--c' as any]: idx < 2 ? idx : idx + 1 }}>
        <span className="tab-ind" aria-hidden />
        {TABS.map((t, i) => <a key={t.id} href={'#' + t.id} className={'tab t' + i + (tab === t.id ? ' on' : '')} aria-current={tab === t.id ? 'page' : undefined} onClick={e => { e.preventDefault(); open(t.id) }}>
          <span className="tab-ic"><t.icon size={22} aria-hidden />{badge(t.id)}</span><span className="tab-l">{t.label}</span>
        </a>)}
        <button type="button" className="tab-plus" aria-label="Save a spot" title="Save a spot" disabled={!s.canEdit} onClick={() => s.setCapture(v.name === 'stop' || (v.name === 'days' && daysId) ? { city: s.stopMap[v.name === 'stop' ? v.id : daysId]?.city } : {})}><Plus size={26} aria-hidden /></button>
        <a className={'tab tab-set' + (s.sheet === 'settings' ? ' on' : '')} href="#settings" aria-label="Settings" title="Settings" onClick={e => { e.preventDefault(); s.openSheet('settings') }}><span className="tab-ic"><Settings size={20} aria-hidden /></span><span className="tab-l">Settings</span></a>
      </nav>

      <div className="app-main">
        <header className="top">
          <div className="wrap top-in">
            <button type="button" className="brand" aria-haspopup="dialog" aria-label={name + '. Switch trip'} onClick={() => s.openSheet('trips')}>
              <h1>{name}<ChevronDown size={18} aria-hidden /></h1>
              <p className="meta">
                {s.start && s.datesSure ? <b>{fmtDate(s.start)}{s.end && s.nights ? ' to ' + fmtDate(s.end) : ''}</b> : season ? <b>{season.title}</b> : 'Dates open'}
                {s.stops.length > 0 ? <span className={'meta-n' + (s.avail != null && s.placed !== s.avail ? ' off' : '')}> · {s.placed}{s.avail != null ? ' of ' + s.avail : ''} nights placed</span> : s.avail != null ? <span> · {s.avail} nights</span> : null}
              </p>
            </button>
            <div className="top-r">
              <span className="here" aria-label={others.length ? others.map(p => p.name + ' is here' + (where(p.stop) ? ', looking at ' + where(p.stop) : '')).join('. ') : 'Just you right now'}>
                {s.persons.slice(0, 4).map(p => { const on = s.peers.some(x => x.id === p.id); return <span key={p.id} className={'avatar' + (p.id === s.uid ? ' me' : '') + (on && p.id !== s.uid ? ' herenow' : '')} title={String(p.name) + (on && p.id !== s.uid ? ' is here' + (where(others.find(o => o.id === p.id)?.stop || '') ? ', looking at ' + where(others.find(o => o.id === p.id)?.stop || '') : '') : '')}>{String(p.name).slice(0, 1).toUpperCase()}</span> })}
                {others.length > 0 && <span className="here-t">{others[0].name}{others.length > 1 ? ' +' + (others.length - 1) : ''} {others.length > 1 ? 'are' : 'is'} here{others.length === 1 && where(others[0].stop) ? ' · ' + where(others[0].stop) : ''}</span>}
              </span>
              <SyncBadge />
            </div>
          </div>
        </header>

        <div className={'wrap shell view-' + v.name + ' tab-' + tab}>
          <main className="canvas" id="main" key={tab}>
            {s.offline && <div className="banner">You’re offline. This is the last copy saved on this device, and changes won’t save until you’re back. <button type="button" className="link" onClick={() => s.retry()}>Try again</button></div>}
            {tab === 'home' && <Home />}
            {tab === 'wallet' && <Book />}
            {tab === 'map' && <>
              {v.name === 'trip' && <FlightBar />}
              <LiveMap />
              {narrow && <Guide />}
              {v.name === 'trip' && <TripView />}
              {v.name === 'stop' && <StopView id={v.id} />}
            </>}
            {tab === 'days' && (s.stops.length ? <>
              <LiveMap />
              {narrow && <Guide />}
              <DaysView id={daysId} day={v.name === 'days' ? v.day : undefined} />
            </> : <div className="empty first days-empty"><p><b>No days to plan yet.</b> Add your first stop on the Map and its days show up here.</p><button type="button" className="btn pri" onClick={() => s.go({ name: 'trip' })}>Open the Map</button></div>)}
            <p className="foot">Everything here is shared and saves as you go.</p>
          </main>
          {!narrow && (tab === 'map' || (tab === 'days' && s.stops.length > 0)) && <Guide />}
        </div>
      </div>
    </div>

    {s.sheet === 'pack' && <PackSheet />}
    {s.sheet === 'check' && <CheckSheet />}
    {s.sheet === 'settings' && <SettingsSheet />}
    {s.sheet === 'trips' && <TripsSheet />}
    {s.sheet === 'polls' && <PollsSheet />}
    {s.ideasFor && <IdeasSheet />}
    {s.capture && <Capture />}
    {s.flightForm && <FlightSheet />}
    {s.deck && <DeckSheet />}
    {s.viewer && <CatchUp />}
    <Celebrate />
    <Toasts />
  </SceneProvider></StoreProvider>
}
