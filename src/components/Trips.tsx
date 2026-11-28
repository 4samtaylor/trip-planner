/* Many trips: the landing page, the trip switcher, joining with a link, duplicating and exporting. */
import { useEffect, useState } from 'react'
import { ChevronRight, Copy, CopyPlus, FileText, Link2, Plus, Settings } from 'lucide-react'
import { useStore } from '../store'
import { keyFromInvite } from '../lib/trips'
import type { TripEntry } from '../lib/trips'
import { fmtDate, parseYmd } from '../lib/dates'
import MiniRoute from './MiniRoute'
import { Sheet } from './Sheets'
import { Toasts } from './bits'

const datesOf = (t: TripEntry) => { const a = parseYmd(t.start), b = parseYmd(t.end); return a ? fmtDate(a) + (b ? ' to ' + fmtDate(b) : '') : 'Dates open' }

export function TripCard({ t, current, onOpen }: { t: TripEntry; current?: boolean; onOpen: () => void }) {
  const s = useStore()
  const fresh = !!t.lastChange && Date.parse(t.lastChange) > t.lastOpened + 5000
  return <button type="button" className={'tcard' + (current ? ' on' : '')} onClick={onOpen} aria-current={current ? 'true' : undefined} data-trip={t.name}>
    <MiniRoute stops={t.stops || []} className="tcard-map" />
    <span className="tcard-t"><b>{t.name || 'A trip'}{fresh && <i className="newdot" title="Something changed" />}</b>
      <small>{datesOf(t)}{t.stops?.length ? ' · ' + t.stops.length + (t.stops.length === 1 ? ' stop' : ' stops') : ''}</small>
      <small className="muted">{[current ? 'Open now' : fresh && t.lastChange ? 'Updated ' + s.ago(Date.parse(t.lastChange)) : '', (current ? s.role : t.role) === 'owner' ? 'You started this one' : 'You were invited'].filter(Boolean).join(' · ')}</small></span>
    <ChevronRight size={18} aria-hidden />
  </button>
}

export function JoinForm({ onJoin }: { onJoin: (key: string) => void }) {
  const [v, setV] = useState('')
  const key = keyFromInvite(v)
  return <form className="gate-f join" onSubmit={e => { e.preventDefault(); if (key) onJoin(key) }}>
    <label className="fl">Have an invite link? Paste it
      <input value={v} onChange={e => setV(e.target.value)} placeholder="https://…/trip-planner/?t=…" aria-label="Invite link" autoComplete="off" spellCheck={false} />
    </label>
    <button className="btn" disabled={!key}><Link2 size={16} aria-hidden />Open the trip</button>
  </form>
}

/* No trip open: start one, pick up one of yours, or paste an invite. */
export function Landing() {
  const s = useStore()
  useEffect(() => { s.refreshTrips() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const join = (key: string) => { location.href = location.pathname + '?t=' + encodeURIComponent(key) }
  return <div className="gate land"><div className="gate-card">
    <p className="gate-brand">Trip planner</p>
    <MiniRoute className="land-art" draw stops={[{ city: 'a', lat: 35.7, lng: 139.7 }, { city: 'b', lat: 35.2, lng: 139.0 }, { city: 'c', lat: 35.0, lng: 135.8 }, { city: 'd', lat: 34.4, lng: 132.5 }, { city: 'e', lat: 34.7, lng: 135.5 }]} label="" />
    <h1>Plan a trip together</h1>
    <p className="gate-p">One shared plan for the two of you: where, when, where to sleep and what to book.</p>
    <div className="gate-f"><button type="button" className="btn pri big" disabled={s.creating} onClick={() => { void s.createTrip() }}><Plus size={18} aria-hidden />{s.creating ? 'Starting…' : 'Start a new trip'}</button></div>
    {s.trips.length > 0 && <div className="land-trips"><h2>My trips</h2>{s.trips.map(t => <TripCard key={t.key} t={t} onOpen={() => s.switchTrip(t.key)} />)}</div>}
    <JoinForm onJoin={join} />
  </div><Toasts /></div>
}

/* Tap the trip name: your trips, a new one, join with a link, and the quiet housekeeping. */
export function TripsSheet() {
  const s = useStore()
  const [dup, setDup] = useState(false), [keep, setKeep] = useState(false)
  useEffect(() => { s.refreshTrips() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const join = (key: string) => { s.closeSheet(); s.switchTrip(key) }
  return <Sheet title="My trips" sub="Kept on this device." onClose={s.closeSheet} narrow>
    <section className="panel trips-list">
      {s.trips.map(t => <TripCard key={t.key} t={t} current={t.key === s.tripKey} onOpen={() => { s.closeSheet(); s.switchTrip(t.key) }} />)}
      <button type="button" className="btn pri wide" disabled={s.creating} onClick={() => { void s.createTrip() }}><Plus size={16} aria-hidden />{s.creating ? 'Starting…' : 'New trip'}</button>
    </section>
    <section className="panel"><h3 className="panel-t">Join with a link</h3><JoinForm onJoin={join} /></section>
    <section className="panel this-trip">
      <h3 className="panel-t">{s.trip.name || 'This trip'}</h3>
      <div className="rowlinks">
        <button type="button" onClick={() => s.copy(s.invite, 'Invite link copied')}><Copy size={16} aria-hidden />Copy invite link</button>
        <button type="button" onClick={() => s.copy(s.exportText(), 'Trip summary copied')}><FileText size={16} aria-hidden />Export a text summary</button>
        <button type="button" aria-expanded={dup} onClick={() => setDup(!dup)}><CopyPlus size={16} aria-hidden />Duplicate trip</button>
        {dup && <div className="dup">
          <p className="g-sub small">Makes a new trip with the same route, stays, spots and day plans. Good for a template, or for trying things out.</p>
          <label className="check"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /><span>Keep votes and bookings too</span></label>
          <button type="button" className="btn pri" disabled={s.creating || !s.canEdit} onClick={() => { s.closeSheet(); void s.duplicateTrip(keep) }}>{s.creating ? 'Copying…' : 'Make the copy'}</button>
        </div>}
        <button type="button" onClick={() => s.openSheet('settings')}><Settings size={16} aria-hidden />Trip settings</button>
      </div>
    </section>
  </Sheet>
}
