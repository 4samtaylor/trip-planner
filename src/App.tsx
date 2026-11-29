import { CalendarRange, ChevronDown, CloudOff, Copy, Map as MapIcon, MessageCircle, Plus, Settings, Share2, Wallet } from 'lucide-react'
import Chat from './views/Chat'
import { StoreProvider, useStore, useTripStore } from './store'
import { Toasts } from './components/bits'
import LiveMap, { SceneProvider } from './components/LiveMap'
import { SpotSheet } from './components/SpotBits'
import { Capture, CheckSheet, FlightSheet, IdeasSheet, PackSheet, SettingsSheet, Sheet } from './components/Sheets'
import { Denied, Unreachable } from './components/Gate'
import { Landing, TripsSheet } from './components/Trips'
import Welcome from './components/Welcome'
import Start from './components/Start'
import CatchUp from './components/CatchUp'
import DeckSheet from './components/Deck'
import Celebrate from './components/Celebrate'
import { PollsSheet } from './components/Social'
import { Face } from './components/Proposal'
import Trip from './views/Trip'
import DaysView from './views/DaysView'
import Book from './views/Book'
import { datesText } from './lib/decide'
import { ymd } from './lib/dates'
import { withTransition } from './lib/motion'
import type { TabId, View } from './lib/types'

/* Shapes of the page while the plan loads, instead of a spinner. */
function Skeleton() {
  return <div className="skel-page" role="status" aria-label="Opening your trip">
    <div className="skel top" /><div className="wrap"><div className="skel hero" /><div className="skel row" /><div className="skel row short" /><div className="skel card" /></div>
    <p className="sr gate-wait">Opening your trip…</p>
  </div>
}
/* Trip · Days · (+) · Wallet · Chat: two either side of the + (the + sits in the middle column, see v6.css). */
const TABS: { id: TabId; label: string; icon: typeof MapIcon }[] = [{ id: 'home', label: 'Trip', icon: MapIcon }, { id: 'days', label: 'Days', icon: CalendarRange }, { id: 'wallet', label: 'Wallet', icon: Wallet }, { id: 'chat', label: 'Chat', icon: MessageCircle }]

/* Who's on this trip, and the one way to bring someone in. */
function PeopleSheet() {
  const s = useStore()
  const canShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function'
  const share = async () => { if (canShare) { try { await (navigator as any).share({ title: s.trip.name || 'Our trip', text: 'Plan ' + (s.trip.name || 'our trip') + ' with me', url: s.invite }) } catch { /* closed */ } } else void s.copy(s.invite, 'Invite link copied') }
  const online = new Set(s.peers.map(p => p.id))
  return <Sheet title="Who’s coming" sub={s.persons.length === 1 ? 'Just you so far.' : s.persons.length + ' people on this trip.'} onClose={s.closeSheet} narrow>
    <ul className="people6">{s.persons.map(p => <li key={p.id}><Face id={p.id} /><b>{p.id === s.uid ? String(p.name) + ' (you)' : String(p.name)}</b><small>{online.has(p.id) && p.id !== s.uid ? 'Here now' : p.homeAirport ? 'Flies from ' + p.homeAirport : ''}</small></li>)}</ul>
    <div className="g-actions"><button type="button" className="btn pri" disabled={!s.invite} onClick={() => void share()}>{canShare ? <Share2 size={16} aria-hidden /> : <Copy size={16} aria-hidden />}Invite with a link</button><button type="button" className="btn" onClick={() => s.openSheet('settings')}><Settings size={16} aria-hidden />Settings</button></div>
    <p className="g-sub small">Anyone with the link can open and edit the trip. Send it only to the people you’re going with.</p>
  </Sheet>
}

export default function App() {
  const s = useTripStore()
  const v = s.view
  const tab = s.tab
  const name = s.trip.name || 'Our trip'
  if (typeof document !== 'undefined') document.title = s.state === 'ready' ? name : 'Trip planner'

  /* Making or copying a trip: one calm screen until its first docs are in. Never the invite screen. */
  if (s.setup) return <div className="gate setup-screen" role="status" data-setup-screen={s.setup}><div className="setup-in"><span className="setup-spin" aria-hidden /><p>{s.setup === 'copy' ? 'Copying your trip…' : 'Starting your trip…'}</p></div></div>
  if (s.state === 'nokey') return <StoreProvider value={s}><Landing /></StoreProvider>
  if (s.state === 'denied') return <StoreProvider value={s}><Denied /></StoreProvider>
  if (s.state === 'unreachable') return <StoreProvider value={s}><Unreachable /></StoreProvider>
  if (s.state === 'loading' || s.loading) return <Skeleton />
  if (s.needWho || s.welcomeOn) return <StoreProvider value={s}><SceneProvider><Welcome /><Celebrate /></SceneProvider></StoreProvider>
  if (s.wizardOpen) return <StoreProvider value={s}><SceneProvider><Start /><Celebrate /></SceneProvider></StoreProvider>

  const open = (t: TabId) => {
    const to: View = t === 'home' ? { name: 'home' } : t === 'wallet' ? { name: 'wallet' } : t === 'chat' ? { name: 'chat' } : { name: 'days', id: '' }
    if (t === tab) { try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch { /* fine */ } return }
    withTransition(() => s.go(to))
  }
  const daysId = v.name === 'days' ? (v.id && s.stopMap[v.id] ? v.id : v.id || (s.todayN ? s.dayStop(s.todayN)?.id : '') || s.stops[0]?.id || '') : ''
  const idx = TABS.findIndex(t => t.id === tab)
  const badge = (t: TabId) => (s.tabDots[t] ? <i className="tabdot" data-dot aria-label="Something changed here" /> : null)
  const dd = s.decOf('dates'), w = s.decOf('when')
  const when = dd.locked ? datesText(dd.locked.payload) : s.start && s.datesSure ? datesText({ start: ymd(s.start), end: s.end ? ymd(s.end) : '' }) : w.locked ? s.rail.find(r => r.id === 'when')?.answer || '' : ''
  const others = s.peers.filter(p => !p.you)

  return <StoreProvider value={s}><SceneProvider>
    <div className="app v6">
      <nav className="tabbar" aria-label="Main" style={{ ['--i' as any]: idx, ['--c' as any]: idx < 2 ? idx : idx + 1 }}>
        <span className="tab-ind" aria-hidden />
        {TABS.map((t, i) => <a key={t.id} href={'#' + (t.id === 'home' ? 'home' : t.id)} className={'tab t' + i + (tab === t.id ? ' on' : '')} aria-current={tab === t.id ? 'page' : undefined} onClick={e => { e.preventDefault(); open(t.id) }}>
          <span className="tab-ic"><t.icon size={22} aria-hidden />{badge(t.id)}</span><span className="tab-l">{t.label}</span>
        </a>)}
        <button type="button" className="tab-plus" aria-label="Save a spot" title="Save a spot" disabled={!s.canEdit} onClick={() => s.setCapture(v.name === 'days' && daysId ? { city: s.stopMap[daysId]?.city } : {})}><Plus size={26} aria-hidden /></button>
        <a className={'tab tab-set' + (s.sheet === 'settings' ? ' on' : '')} href="#settings" aria-label="Settings" title="Settings" onClick={e => { e.preventDefault(); s.openSheet('settings') }}><span className="tab-ic"><Settings size={20} aria-hidden /></span><span className="tab-l">Settings</span></a>
      </nav>

      <div className="app-main">
        <header className="top top6">
          <div className="wrap top-in">
            <button type="button" className="brand" aria-haspopup="dialog" aria-label={name + '. Switch trip'} onClick={() => s.openSheet('trips')}>
              <h1>{name}<ChevronDown size={17} aria-hidden /></h1>
              <p className="meta">{when ? <b>{when}</b> : 'Dates open'}{s.daysToGo != null && s.daysToGo > 0 ? <span> · {s.daysToGo} days</span> : s.inTrip ? <span> · on the trip</span> : null}</p>
            </button>
            <div className="top-r">
              {s.offline && <button type="button" className="sync offline" onClick={() => s.retry()} aria-label="Offline. Try again"><CloudOff size={14} aria-hidden />Offline</button>}
              <button type="button" className="here6" aria-haspopup="dialog" aria-label={'People: ' + s.persons.map(p => String(p.name)).join(', ') + (others.length ? '. ' + others.map(p => p.name).join(', ') + ' here now' : '')} onClick={() => s.openSheet('people')}>
                {s.persons.slice(0, 4).map(p => <span key={p.id} className={'avatar' + (p.id === s.uid ? ' me' : '') + (s.peers.some(x => x.id === p.id) && p.id !== s.uid ? ' herenow' : '')} style={{ ['--pc' as any]: s.colorOf(p.id) }}>{String(p.name).slice(0, 1).toUpperCase()}</span>)}
                {s.persons.length > 4 && <span className="avatar more">+{s.persons.length - 4}</span>}
              </button>
            </div>
          </div>
        </header>

        <div className={'wrap shell view-' + v.name + ' tab-' + tab}>
          <main className="canvas" id="main" key={tab}>
            {s.offline && <div className="banner">You’re offline. This is the last copy saved on this device, and changes won’t save until you’re back. <button type="button" className="link" onClick={() => s.retry()}>Try again</button></div>}
            {tab === 'home' && <Trip />}
            {tab === 'wallet' && <Book />}
            {tab === 'chat' && <Chat />}
            {tab === 'days' && (s.stops.length ? <>
              <LiveMap />
              <DaysView id={daysId} day={v.name === 'days' ? v.day : undefined} />
            </> : <div className="empty first days-empty"><p><b>No days to plan yet.</b> Lock in a route on the Trip tab and its days show up here.</p><button type="button" className="btn pri" onClick={() => s.setStep('route')}>Open the route</button></div>)}
          </main>
        </div>
      </div>
    </div>

    {s.sheet === 'pack' && <PackSheet />}
    {s.sheet === 'check' && <CheckSheet />}
    {s.sheet === 'settings' && <SettingsSheet />}
    {s.sheet === 'trips' && <TripsSheet />}
    {s.sheet === 'polls' && <PollsSheet />}
    {s.sheet === 'people' && <PeopleSheet />}
    {s.ideasFor && <IdeasSheet />}
    {s.capture && <Capture />}
    {s.spotSheet && <SpotSheet />}
    {s.flightForm && <FlightSheet />}
    {s.deck && <DeckSheet />}
    {s.viewer && <CatchUp />}
    <Celebrate />
    <Toasts />
  </SceneProvider></StoreProvider>
}
