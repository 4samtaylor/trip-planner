import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Copy, Layers, LogOut, Plus, X } from 'lucide-react'
import { Tapbacks, Thread } from './Social'
import { useFocusTrap } from '../lib/focus'
import { PushSetting } from './Push'
import { useStore } from '../store'
import { Checklist } from '../views/Book'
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
import { PastedStay, SpotPhoto, SpotPreview, SpotSuggest, readPaste, useMapsPaste } from './SpotBits'
import type { Preview } from '../lib/gmaps'

/* A panel that slides over the canvas. Escape or the X closes it. Not a browser dialog. */
export function Sheet({ title, sub, onClose, children, narrow }: { title: string; sub?: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useFocusTrap(ref)
  /* On a phone the sheet follows your thumb. Let go past a third of the way, or with a flick, and it leaves. */
  const drag = useRef<{ y: number; t: number; last: number; lastT: number; v: number } | null>(null)
  const phone = () => { try { return matchMedia('(max-width: 640px)').matches } catch { return false } }
  const down = (e: React.PointerEvent) => {
    if (!phone() || (e.target as HTMLElement).closest('button,a,input,select,textarea')) return
    drag.current = { y: e.clientY, t: e.timeStamp, last: e.clientY, lastT: e.timeStamp, v: 0 }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* fine */ }
    ref.current?.classList.add('dragging'); ref.current?.classList.remove('settle')
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current, el = ref.current
    if (!d || !el) return
    const dy = Math.max(0, e.clientY - d.y)
    const dt = Math.max(1, e.timeStamp - d.lastT)
    d.v = 0.7 * d.v + 0.3 * ((e.clientY - d.last) / dt); d.last = e.clientY; d.lastT = e.timeStamp
    el.style.transform = `translateY(${dy}px)`
    const dim = el.previousElementSibling as HTMLElement | null
    if (dim) dim.style.opacity = String(Math.max(0.2, 1 - dy / (el.offsetHeight || 600)))
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current, el = ref.current
    drag.current = null
    if (!d || !el) return
    el.classList.remove('dragging')
    const dy = Math.max(0, e.clientY - d.y)
    const dim = el.previousElementSibling as HTMLElement | null
    if (dy > el.offsetHeight * 0.33 || (d.v > 0.6 && dy > 24)) { el.classList.add('out'); if (dim) dim.style.opacity = '0'; setTimeout(onClose, 190) }
    else { el.classList.add('settle'); el.style.transform = ''; if (dim) dim.style.opacity = '' }
  }
  const grab = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up }
  return <div className="sheet-wrap">
    <div className="sheet-dim" onClick={onClose} aria-hidden />
    <div className={'sheet' + (narrow ? ' narrow' : '')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
      <div className="sheet-grab" aria-hidden {...grab} />
      <header className="sheet-h" {...grab}>
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        <button type="button" className="icon-btn" aria-label={'Close ' + title} onClick={onClose}><X size={20} /></button>
      </header>
      <div className="sheet-b">{children}</div>
    </div>
  </div>
}

/* Before you go: the to-dos and the packing list, in one place. */
export function PackSheet() {
  const s = useStore()
  return <Sheet title="Before you go" sub={s.daysToGo != null && s.daysToGo > 0 ? s.daysToGo + ' days to go.' : undefined} onClose={s.closeSheet} narrow>
    <Checklist group="To do" />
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
    <PushSetting />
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
  /* Someone else put this forward and you haven't answered yet. */
  const by = p.by || (Object.entries(p.votes || {}).filter(([, v]) => v === 'yes').length === 1 ? Object.entries(p.votes || {}).find(([, v]) => v === 'yes')![0] : '')
  const suggester = by && by !== s.uid && !voteOf(p, s.uid) ? by : ''
  return <li className={'prow' + (open ? ' open' : '')} data-id={p.id}>
    <div className="prow-main">
      <Dots p={p} />
      <SpotPhoto p={p} className="sm" />
      <button type="button" className="prow-name" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{s.isNew(p, 'days') && <i className="newdot" />}{p.name}</b>
        <span>{suggester ? <em className="sugg">{s.nameOf(suggester)} suggested</em> : null}{suggester ? ' · ' : ''}{p.city !== stop.city ? p.city + ' · ' : ''}{p.type}{onDay ? ' · Day ' + onDay + ', ' + slotLabel(normSlot(p.slot)).toLowerCase() : ''}</span>
      </button>
      <VoteSeg p={p} />
      <StarBtn p={p} />
      <Tapbacks target={'place:' + p.id} label={p.name} />
    </div>
    {open && <div className="prow-more">
      {p.note && <p>{p.note}</p>}
      {p.rating ? <p><Rating s={p} /></p> : null}
      {PLACE_TIP[p.id] && <p className="tip">{PLACE_TIP[p.id]}</p>}
      {closureNote(p.id) && <p className="tip warn">{closureNote(p.id)}</p>}
      <p className="prow-meta"><FriendLine p={p} /><PlaceLinks p={p} /></p>
      <Thread target={'place:' + p.id} />
      <div className="prow-acts">
        {dayNs.length > 0 && <label className="mini-sel">Put on
          <select value={onDay ? onDay + ':' + normSlot(p.slot) : ''} disabled={!s.canEdit} aria-label={'Day and time for ' + p.name}
            onChange={e => { const v = e.target.value; if (!v) s.schedule(p, null, null); else { const [d, sl] = v.split(':'); s.schedule(p, Number(d), sl as Slot) } }}>
            <option value="">No day yet</option>
            {dayNs.map(n => <optgroup key={n} label={'Day ' + n + (s.dateOf(n) ? ' · ' + fmtDay(s.dateOf(n)!) : '')}>{SLOTS.map(sl => <option key={sl.id} value={n + ':' + sl.id}>Day {n} · {sl.label}</option>)}</optgroup>)}
          </select></label>}
        <Menu label={'More for ' + p.name} items={[...(voteOf(p, s.uid) ? [{ label: 'Take back my vote', onPick: () => s.clearVote(p) }] : []), { label: 'Drop from the trip', danger: true, onPick: () => s.setStatus(p, 'Skip') }]} />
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
  const mineN = all.filter(p => groupOf(p, s.uid, s.friend) === 'mine').length
  return <Sheet title={'Spots in ' + stop.city} sub="Vote yes, maybe or pass. Star up to 3 must-haves. Put any of them on a day." onClose={close}>
    <div className="g-actions ideas-top">
      {mineN > 0 && <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => { close(); s.setDeck({ stop: stop.id }) }}><Layers size={15} aria-hidden />Vote on {mineN} {mineN === 1 ? 'spot' : 'spots'}</button>}
      <button type="button" className={'btn' + (mineN ? '' : ' pri')} disabled={!s.canEdit} onClick={() => s.setCapture({ city: stop.city })}><Plus size={15} aria-hidden />Save a spot</button>
    </div>
    {!all.length && <div className="empty"><p>No spots in {stop.city} yet. Save the first one, or find places from any part of a day.</p></div>}
    {GROUPS.map(g => {
      const rows = all.filter(p => groupOf(p, s.uid, s.friend) === g)
      if (!rows.length) return null
      const hide = g === 'out' && !showOut
      return <div key={g} className={'pgroup ' + g} data-group={g}>
        <h4>{g === 'out' ? <button type="button" className="link" aria-expanded={showOut} onClick={() => setShowOut(!showOut)}>{LABEL[g]} ({rows.length})</button> : <>{LABEL[g]} <span>{rows.length}</span></>}</h4>
        {g === 'talk' && <p className="g-sub small">One of you said yes, the other passed. Talk about it.</p>}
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
  const [pv, setPv] = useState<Preview | null>(null)
  /* Paste anything: a Google Maps link runs one search into the preview; a Booking or Airbnb link becomes a stay. */
  const pasted = readPaste(url || name)
  const mapsState = useMapsPaste(pasted?.kind === 'maps' ? pasted.query : '', p => { setPv(p) })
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
    const st = s.stops.find(x => x.city.toLowerCase() === final.toLowerCase())
    s.notify(final === 'Somewhere' ? 'Saved. It’ll wait until it has a stop.' : 'Saved to ' + final + (s.stops.length && !on ? '. ' + final + ' isn’t on the route yet.' : ''), () => { void s.removeDoc('places', { id }, name.trim()) }, st ? { label: 'View in Days', run: () => s.go({ name: 'days', id: st.id }) } : undefined, 6000)
    close()
  }
  if (pv) return <Sheet title="Save a spot" onClose={close} narrow><SpotPreview pv={pv} preset={preset} onBack={() => setPv(null)} onDone={close} /></Sheet>
  if (pasted?.kind === 'stay') return <Sheet title="Save a stay" onClose={close} narrow><PastedStay ps={pasted} preset={preset} onDone={close} /></Sheet>
  return <Sheet title="Save a spot" sub="A café, a view, a hike, an onsen. Type it and pick it, we’ll find the stop it’s near." onClose={close} narrow>
    <form className="capture" onSubmit={save}>
      <label className="fl">Name, or paste a link<input value={name} onChange={e => { const v = e.target.value; if (/^https:\/\/\S+$/.test(v.trim()) && !url) { setUrl(v.trim()); setName('') } else setName(v) }} placeholder="e.g. hike Mount Fuji" autoFocus maxLength={300} /></label>
      <SpotSuggest text={name} onPick={setPv} />
      {pasted?.kind === 'maps' && <p className="tip" data-maps-paste>{mapsState === 'busy' ? 'Looking up that Google Maps link…' : pasted.query ? 'Couldn’t find “' + pasted.query + '”. Type the name instead.' : 'That link doesn’t say which place. Type the name instead.'}</p>}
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
      <div className="g-actions"><button className="btn pri" disabled={!name.trim() || busy || badUrl || !s.canEdit}>Save spot</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
    </form>
  </Sheet>
}
