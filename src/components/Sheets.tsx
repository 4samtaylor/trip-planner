import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Copy, LogOut, Plus, X } from 'lucide-react'
import { useStore } from '../store'
import Book, { Checklist } from '../views/Book'
import { checkPlan } from '../lib/checks'
import { ALIASES, CANDS, PLACE_TIP, SLOTS, normSlot, slotLabel } from '../lib/expert'
import { TYPES, closureNote } from '../lib/rules'
import { byConsensus, consensus, voteOf } from '../lib/logic'
import type { Cat } from '../lib/logic'
import { flightForLeg, legLabel } from '../lib/flights'
import { fmtDay, parseYmd } from '../lib/dates'
import { loadedMapsKey } from '../lib/gmaps'
import type { Flight, Place, Slot, Stop } from '../lib/types'
import { Dots, Menu, StarBtn, VoteSeg } from './bits'
import { FriendLine, PlaceLinks, Rating } from './ui'
import { Field } from './Field'
import { AirportField } from './FlightBar'

/* A panel that slides over the canvas. Escape or the X closes it. Not a browser dialog. */
export function Sheet({ title, sub, onClose, children, narrow }: { title: string; sub?: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => { document.removeEventListener('keydown', key); try { prev?.focus?.() } catch { /* gone */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div className="sheet-wrap">
    <div className="sheet-dim" onClick={onClose} aria-hidden />
    <div className={'sheet' + (narrow ? ' narrow' : '')} role="region" aria-label={title} tabIndex={-1} ref={ref}>
      <header className="sheet-h">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        <button type="button" className="icon-btn" aria-label={'Close ' + title} onClick={onClose}><X size={20} /></button>
      </header>
      <div className="sheet-b">{children}</div>
    </div>
  </div>
}

export function BookSheet() {
  const s = useStore()
  return <Sheet title="Bookings and money" sub="What to book, who has it, and what it costs." onClose={s.closeSheet}><Book /></Sheet>
}

export function PackSheet() {
  const s = useStore()
  return <Sheet title="Pack list" sub={s.daysToGo != null && s.daysToGo > 0 ? s.daysToGo + ' days to go.' : undefined} onClose={s.closeSheet} narrow>
    <Checklist group="Pack" />
    <section className="panel note"><p>Pack light. You’ll carry your bag up station stairs more often than you think. Slip-on shoes save time wherever shoes come off.</p></section>
  </Sheet>
}

export function CheckSheet() {
  const s = useStore()
  const found = checkPlan(s)
  const warn = found.filter(f => f.tone === 'warn'), tips = found.filter(f => f.tone === 'tip')
  return <Sheet title="Check our plan" sub={!found.length ? undefined : warn.length ? warn.length + ' to fix, ' + tips.length + ' to consider.' : tips.length + ' to consider.'} onClose={s.closeSheet} narrow>
    {!found.length && <div className="empty good"><p>Nothing to flag. The route, nights, stays and days all hold together.</p></div>}
    <ul className="finds">
      {[...warn, ...tips].map(f => <li key={f.id} className={f.tone} data-find={f.id}>
        <div><b>{f.text}</b>{f.detail && <span>{f.detail}</span>}</div>
        {f.fix && <button type="button" className="btn sm" onClick={() => { if (!/^(Add|Move|Remind)/.test(f.fix!.label)) s.closeSheet(); f.fix!.run() }}>{f.fix.label}</button>}
      </li>)}
    </ul>
  </Sheet>
}

/* Settings: the invite link, the map key, and who you are on this device. */
export function SettingsSheet() {
  const s = useStore()
  const [confirmLeave, setConfirmLeave] = useState(false)
  const saveKey = (apiKey: string) => {
    if (!s.guard()) return
    const k = apiKey.trim()
    void s.write('config/maps', { apiKey: k || null }, { kind: 'settings' }).then(ok => {
      if (!ok) return
      s.notify(k ? 'Maps key saved. The live map is on for everyone on this trip.' : 'Maps key removed.')
      /* Google's script loads once per page, so a different key needs a fresh page. */
      if (k && loadedMapsKey() && loadedMapsKey() !== k) setTimeout(() => location.reload(), 600)
    })
  }
  return <Sheet title="Settings" onClose={s.closeSheet} narrow>
    <section className="panel set">
      <h3>Invite link</h3>
      <p className="g-sub">Anyone with this link can open and edit the trip. Send it only to the person you’re travelling with.</p>
      <div className="g-actions"><button type="button" className="btn pri" disabled={!s.invite} onClick={() => s.copy(s.invite, 'Invite link copied')}><Copy size={15} aria-hidden />Copy invite link</button></div>
    </section>
    <section className="panel set">
      <h3>You</h3>
      <label className="fl">Your name<Field value={s.me?.name || ''} ro={!s.canEdit} label="Your name" onSave={v => { const n = v.trim().slice(0, 40); if (n && s.uid) void s.setPerson(s.uid, { name: n }) }} /></label>
      <div className="set-air"><span className="fl-t">Home airport</span><AirportField label="Home airport" value={s.me?.homeAirport || ''} onPick={c => { if (s.uid) void s.setPerson(s.uid, { homeAirport: c }) }} /></div>
      <label className="fl">Trip name<Field value={s.trip.name || ''} ro={!s.canEdit} placeholder="Our trip" label="Trip name" onSave={v => { void s.setTrip({ name: v.trim().slice(0, 60) || null } as any) }} /></label>
    </section>
    <section className="panel set">
      <h3>Google Maps</h3>
      <p className="g-sub">{s.maps.status === 'ready' ? 'The live map and search are on.' : s.maps.status === 'error' ? 'Google didn’t accept this key. Check that Maps JavaScript API and Places API (New) are enabled and the key allows this site.' : 'Add a Google Maps key to see the live map and search. Everything else works without one.'}</p>
      <label className="fl">Maps API key<Field value={s.apiKey} ro={!s.canEdit} placeholder="AIza…" label="Google Maps API key" onSave={saveKey} /></label>
      <label className="fl">Map ID <span className="opt">optional, for a custom map style</span><Field value={s.mapId} ro={!s.canEdit} placeholder="Leave empty for the built-in style" label="Google Map ID" onSave={v => { void s.write('config/maps', { mapId: v.trim() || null }, { kind: 'settings' }) }} /></label>
      <p className="hint">The key is saved with the trip, so you both get the map. In Google Cloud, restrict it to this website so nobody else can use it.</p>
    </section>
    <section className="panel set">
      <h3>This device</h3>
      {!confirmLeave ? <button type="button" className="btn" onClick={() => setConfirmLeave(true)}><LogOut size={15} aria-hidden />Leave this trip on this device</button>
        : <div className="callout warn"><div><p>This device will forget the trip. Nothing is deleted, and the invite link opens it again.</p>
          <div className="g-actions"><button type="button" className="btn danger" onClick={() => s.leave()}>Leave the trip</button><button type="button" className="btn" onClick={() => setConfirmLeave(false)}>Stay</button></div></div></div>}
    </section>
  </Sheet>
}

/* "We booked a flight": the handful of facts worth bringing back from the airline. */
export function FlightSheet() {
  const s = useStore()
  const init = s.flightForm!
  const open = s.okLegs.filter(l => !flightForLeg(l, s.flights))
  const [leg, setLeg] = useState(init.flight ? { from: init.flight.from, to: init.flight.to, date: init.flight.date } : init.leg || open[0] || s.okLegs[0])
  const f0: Partial<Flight> = init.flight || {}
  const [f, setF] = useState({ airline: f0.airline || '', number: f0.number || '', departTime: f0.departTime || '', arriveTime: f0.arriveTime || '', price: f0.price ? String(f0.price) : '', priceIsTotal: !!f0.priceIsTotal, code: f0.code || '', bookedBy: f0.bookedBy || s.uid || '' })
  const close = () => s.setFlightForm(null)
  const set = (d: Partial<typeof f>) => setF({ ...f, ...d })
  if (!leg) return <Sheet title="We booked a flight" onClose={close} narrow><div className="empty"><p>Set your airports and dates in the bar at the top first.</p></div></Sheet>
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const ok = await s.saveFlight({ ...leg, ...f, price: f.price === '' ? null : Number(f.price) }, init.flight?.id)
    if (ok) close()
  }
  const d = parseYmd(leg.date)
  return <Sheet title={init.flight ? 'Flight details' : 'We booked a flight'} sub={leg.from + ' to ' + leg.to + (d ? ' · ' + fmtDay(d) : '')} onClose={close} narrow>
    <form className="capture fform" onSubmit={save}>
      {!init.flight && s.okLegs.length > 1 && <div className="chips" role="group" aria-label="Which flight">
        {s.okLegs.map((l, i) => <button key={i} type="button" className={'chip' + (l.from === leg.from && l.to === leg.to && l.date === leg.date ? ' on' : '')} aria-pressed={l.from === leg.from && l.to === leg.to} onClick={() => setLeg(l)}>{legLabel(l)}{flightForLeg(l, s.flights) ? ' ✓' : ''}</button>)}
      </div>}
      <div className="two">
        <label className="fl">Airline<input value={f.airline} onChange={e => set({ airline: e.target.value })} placeholder="e.g. ANA" maxLength={40} autoFocus /></label>
        <label className="fl">Flight number<input value={f.number} onChange={e => set({ number: e.target.value })} placeholder="e.g. NH107" maxLength={12} /></label>
        <label className="fl">Leaves {leg.from}<input type="time" value={f.departTime} onChange={e => set({ departTime: e.target.value })} /></label>
        <label className="fl">Lands {leg.to}<input type="time" value={f.arriveTime} onChange={e => set({ arriveTime: e.target.value })} /></label>
        <label className="fl">Price (USD)<input type="number" inputMode="decimal" min="0" value={f.price} onChange={e => set({ price: e.target.value })} placeholder="0" /></label>
        <label className="fl">Price is<select value={f.priceIsTotal ? 'total' : 'each'} onChange={e => set({ priceIsTotal: e.target.value === 'total' })}><option value="each">Per person</option><option value="total">Total for {s.travelers}</option></select></label>
        <label className="fl">Confirmation code<input value={f.code} onChange={e => set({ code: e.target.value })} placeholder="Code" maxLength={40} /></label>
        <label className="fl">Who booked it<select value={f.bookedBy} onChange={e => set({ bookedBy: e.target.value })}>{s.people.map(id => <option key={id} value={id}>{s.who(id)}</option>)}</select></label>
      </div>
      <div className="g-actions">
        <button className="btn pri" disabled={!s.canEdit}>Save flight</button>
        <button type="button" className="btn" onClick={close}>Cancel</button>
        {init.flight && <button type="button" className="btn quiet danger" disabled={!s.canEdit} onClick={() => { s.removeFlight(init.flight!); close() }}>Remove</button>}
      </div>
    </form>
  </Sheet>
}

/* ---------- the ideas bucket for a stop ---------- */
type Grp = 'both' | 'talk' | 'one' | 'wait' | 'mine' | 'maybe' | 'out'
const GROUPS: Grp[] = ['mine', 'both', 'talk', 'one', 'wait', 'maybe', 'out']
function groupOf(p: Place, me: string | null, friend: string | null): Grp {
  const c: Cat = consensus(p)
  if (c === 'both' || c === 'talk' || c === 'out') return c
  const mine = voteOf(p, me), theirs = friend ? voteOf(p, friend) : undefined
  if (!mine) return 'mine'
  if (!theirs) return 'wait'
  return c === 'one' ? 'one' : 'maybe'
}
function PlaceRow({ p, stop, dayNs }: { p: Place; stop: Stop; dayNs: number[] }) {
  const s = useStore()
  const [open, setOpen] = useState(false)
  const onDay = p.day && dayNs.includes(p.day) ? p.day : null
  return <li className={'prow' + (open ? ' open' : '')} data-id={p.id}>
    <div className="prow-main">
      <Dots p={p} />
      <button type="button" className="prow-name" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{s.isNew(p) && <i className="newdot" />}{p.name}</b>
        <span>{p.city !== stop.city ? p.city + ' · ' : ''}{p.type}{onDay ? ' · Day ' + onDay + ', ' + slotLabel(normSlot(p.slot)).toLowerCase() : ''}</span>
      </button>
      <VoteSeg p={p} />
      <StarBtn p={p} />
    </div>
    {open && <div className="prow-more">
      {p.note && <p>{p.note}</p>}
      {p.rating ? <p><Rating s={p} /></p> : null}
      {PLACE_TIP[p.id] && <p className="tip">{PLACE_TIP[p.id]}</p>}
      {closureNote(p.id) && <p className="tip warn">{closureNote(p.id)}</p>}
      <p className="prow-meta"><FriendLine p={p} /><PlaceLinks p={p} /></p>
      <div className="prow-acts">
        {dayNs.length > 0 && <label className="mini-sel">Put on
          <select value={onDay ? onDay + ':' + normSlot(p.slot) : ''} disabled={!s.canEdit} aria-label={'Day and time for ' + p.name}
            onChange={e => { const v = e.target.value; if (!v) s.schedule(p, null, null); else { const [d, sl] = v.split(':'); s.schedule(p, Number(d), sl as Slot) } }}>
            <option value="">No day yet</option>
            {dayNs.map(n => <optgroup key={n} label={'Day ' + n + (s.dateOf(n) ? ' · ' + fmtDay(s.dateOf(n)!) : '')}>{SLOTS.map(sl => <option key={sl.id} value={n + ':' + sl.id}>Day {n} · {sl.label}</option>)}</optgroup>)}
          </select></label>}
        <Menu label={'More for ' + p.name} items={[{ label: 'Drop from the trip', danger: true, onPick: () => s.setStatus(p, 'Skip') }]} />
      </div>
    </div>}
  </li>
}
export function IdeasSheet() {
  const s = useStore()
  const stop = s.ideasFor ? s.stopMap[s.ideasFor] : undefined
  const [showOut, setShowOut] = useState(false)
  const close = () => s.setIdeasFor(null)
  if (!stop) return null
  const all = s.placesOfStop(stop.id).slice().sort(byConsensus)
  const dayNs = s.daysOfStop(stop.id)
  const fname = s.friend ? s.nameOf(s.friend) : 'your friend'
  const LABEL: Record<Grp, string> = { mine: 'For you to vote on', both: 'Both want', talk: 'Talk about', one: 'One of you', wait: 'Waiting on ' + fname, maybe: 'Maybe', out: 'Passed' }
  return <Sheet title={'Ideas for ' + stop.city} sub="Vote yes, maybe or pass. Star up to 3 must-haves. Put any of them on a day." onClose={close}>
    <div className="g-actions ideas-top"><button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => s.setCapture({ city: stop.city })}><Plus size={15} aria-hidden />Add an idea</button></div>
    {!all.length && <div className="empty"><p>No ideas for {stop.city} yet. Add the first one, or find spots from any part of a day.</p></div>}
    {GROUPS.map(g => {
      const rows = all.filter(p => groupOf(p, s.uid, s.friend) === g)
      if (!rows.length) return null
      const hide = g === 'out' && !showOut
      return <div key={g} className={'pgroup ' + g} data-group={g}>
        <h4>{g === 'out' ? <button type="button" className="link" aria-expanded={showOut} onClick={() => setShowOut(!showOut)}>{LABEL[g]} ({rows.length})</button> : <>{LABEL[g]} <span>{rows.length}</span></>}</h4>
        {g === 'talk' && <p className="g-sub small">One of you said yes, the other passed.</p>}
        {!hide && <ul className="plist">{rows.map(p => <PlaceRow key={p.id} p={p} stop={stop} dayNs={dayNs} />)}</ul>}
      </div>
    })}
  </Sheet>
}

/* Catch an idea the moment it shows up. We work out where it belongs. */
function ruleCity(text: string, cities: string[]): string | null {
  const t = ' ' + text.toLowerCase() + ' '
  for (const c of cities) if (t.includes(c.toLowerCase())) return c
  for (const [k, v] of Object.entries(ALIASES)) if (t.includes(k)) return v
  return null
}
export function Capture() {
  const s = useStore()
  const preset = s.capture?.city
  const [name, setName] = useState(s.capture?.name || ''), [url, setUrl] = useState(''), [type, setType] = useState('Sight'), [note, setNote] = useState('')
  const [city, setCity] = useState<string | null>(preset || null)
  const [busy, setBusy] = useState(false)
  const routeCities = [...s.stops.map(x => x.city), ...s.stops.flatMap(x => x.sideTrips || [])]
  const all = [...new Set([...routeCities, ...(s.japan ? CANDS.map(c => c.city) : []), ...s.places.map(p => p.city)])].filter(c => c !== 'Japan' && c !== 'Somewhere')
  const guess = preset || ruleCity(name + ' ' + url + ' ' + note, all)
  const final = city ?? guess ?? 'Somewhere'
  const close = () => s.setCapture(null)
  const dupe = name.trim() && s.places.find(p => p.name.toLowerCase() === name.trim().toLowerCase())
  const badUrl = !!url.trim() && !/^https:\/\//.test(url.trim())
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy || badUrl) return
    setBusy(true)
    const id = await s.addPlace({ name, city: final, type, note, url })
    setBusy(false)
    if (!id) return
    const on = routeCities.some(c => c.toLowerCase() === final.toLowerCase())
    s.notify(final === 'Somewhere' ? 'Saved, with your yes. It’ll wait until it has a place.' : 'Filed under ' + final + ', with your yes.' + (s.stops.length && !on ? ' ' + final + ' isn’t on the route yet.' : ''), () => { void s.removeDoc('places', { id }, name.trim()) })
    close()
  }
  return <Sheet title="Add an idea" sub="A café, a view, a shop. We’ll file it in the right place." onClose={close} narrow>
    <form className="capture" onSubmit={save}>
      <label className="fl">What is it?<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Cafe Mai:lish" autoFocus maxLength={120} /></label>
      {dupe && <p className="tip warn">{dupe.name} is already on the list, in {dupe.city}.</p>}
      <label className="fl">Link (optional)<input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" inputMode="url" /></label>
      {badUrl && <p className="tip warn">Links need to start with https://</p>}
      <div className="cap-city">
        <span className="fl-t">Where?</span>
        <p className="cap-guess">{city == null && guess && !preset ? 'Looks like ' : ''}<b>{final === 'Somewhere' ? 'Not sure yet' : final}</b>{city == null && !guess ? '. Pick a place if you know it.' : ''}</p>
        <div className="chips">
          {[...new Set([...routeCities, ...(guess ? [guess] : [])])].slice(0, 8).map(c => <button key={c} type="button" className={'chip' + (final === c ? ' on' : '')} aria-pressed={final === c} onClick={() => setCity(c)}>{c}</button>)}
          {all.some(c => !routeCities.includes(c)) && <select value={routeCities.includes(final) || final === guess ? '' : final} onChange={e => setCity(e.target.value || null)} aria-label="Another place">
            <option value="">Another place…</option>
            {all.filter(c => !routeCities.includes(c)).map(c => <option key={c} value={c}>{c}</option>)}
            <option value="Somewhere">Not sure yet</option>
          </select>}
        </div>
      </div>
      <label className="fl">Kind<select value={type} onChange={e => setType(e.target.value)}>{TYPES.slice(0, 9).map(t => <option key={t}>{t}</option>)}</select></label>
      <label className="fl">Why (optional)<input value={note} onChange={e => setNote(e.target.value)} placeholder="One line so you both remember" maxLength={300} /></label>
      <div className="g-actions"><button className="btn pri" disabled={!name.trim() || busy || badUrl || !s.canEdit}>Save idea</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </form>
  </Sheet>
}
