/* One stop: where you sleep. Search hotels on the map, shortlist together, check prices elsewhere, and bring the booking back. */
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, BedDouble, CalendarRange, Check, ExternalLink, Heart, Images, MapPin, Search, TrainFront } from 'lucide-react'
import { useStore } from '../store'
import { useFocusPin, useScene } from '../components/LiveMap'
import type { Pin, Scene } from '../components/LiveMap'
import { CopyText } from '../components/bits'
import { MiniVote, Photos, Rating, VoteDots } from '../components/ui'
import { Tapbacks } from '../components/Social'
import { money } from '../lib/logic'
import { ratesFor } from '../lib/estimate'
import type { Photo } from '../lib/gmaps'
import { Field } from '../components/Field'
import { Stepper } from '../components/Guide'
import { CANDS, LUGGAGE_TIP, STAY_TIP, areasFor, candOf, nightsAdvice, weighted } from '../lib/expert'
import { nightsOf, stayOf } from '../lib/plan'
import { fmtDay, ymd } from '../lib/dates'
import { distText, hasPt, km } from '../lib/geo'
import { mapsLink, placeDetails, placePhotos, textSearch } from '../lib/gmaps'
import { safeUrl } from '../lib/rules'
import type { Spot, Stay, Stop } from '../lib/types'

const enc = encodeURIComponent
export function priceLinks(name: string, city: string, a: string, b: string, n: number) {
  const dates = a && b ? `&checkin=${a}&checkout=${b}` : ''
  return {
    google: `https://www.google.com/travel/search?q=${enc(name + ' ' + city)}${dates}&adults=${n}`,
    booking: `https://www.booking.com/searchresults.html?ss=${enc(name + ', ' + city)}${dates}&group_adults=${n}&no_rooms=1`,
    airbnb: `https://www.airbnb.com/s/${enc(city)}/homes?${a && b ? `checkin=${a}&checkout=${b}&` : ''}adults=${n}`,
  }
}

/* "We booked this": the few things worth bringing back from the booking site. */
function BookForm({ stop, spot, onDone, manual }: { stop: Stop; spot: Partial<Spot> & { name?: string }; onDone: () => void; manual?: { picking: boolean; setPicking: (b: boolean) => void; pin: { lat: number; lng: number } | null } }) {
  const s = useStore()
  const d = s.stopDates(stop.id)
  const cur = stayOf(stop)
  const same = !!cur && !manual && cur.placeId === spot.placeId
  const [name, setName] = useState(spot.name || ''), [url, setUrl] = useState('')
  const [price, setPrice] = useState(same && cur?.price ? String(cur.price) : ''), [code, setCode] = useState(same ? cur?.confirmation || '' : '')
  const [by, setBy] = useState(s.uid || ''), [a, setA] = useState(d ? ymd(d.from) : ''), [b, setB] = useState(d ? ymd(d.to) : '')
  const badUrl = !!url.trim() && !/^https:\/\//.test(url.trim())
  const save = (booked: boolean) => (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!name.trim() || badUrl) return
    const pin = manual?.pin
    const stay: Stay = { name: name.trim().slice(0, 120), placeId: spot.placeId, lat: pin?.lat ?? spot.lat, lng: pin?.lng ?? spot.lng, address: spot.address, rating: spot.rating, ratings: spot.ratings,
      url: url.trim() || spot.website || undefined, mapsUrl: spot.mapsUrl, price: price === '' ? null : Number(price), confirmation: code.trim().slice(0, 60), bookedBy: by || s.uid || undefined, checkin: a || undefined, checkout: b || undefined }
    s.saveStay(stop, stay, booked)
    onDone()
  }
  return <form className="bookform" onSubmit={save(true)} aria-label={'Booking details for ' + (spot.name || 'your stay')}>
    {manual && <>
      <label className="fl wide">Name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Gion townhouse" maxLength={120} autoFocus /></label>
      <label className="fl wide">Link<input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" inputMode="url" /></label>
      {badUrl && <p className="tip warn wide">Links need to start with https://</p>}
      {s.maps.status === 'ready' && <div className="wide pick-row">
        <button type="button" className={'btn sm' + (manual.picking ? ' on' : '')} onClick={() => manual.setPicking(!manual.picking)}><MapPin size={14} aria-hidden />{manual.pin ? 'Move the pin' : 'Pick on map'}</button>
        <span className="muted">{manual.picking ? 'Tap the map where it is.' : manual.pin ? 'Pin dropped. Walking times will use it.' : 'So walking times start from the right spot.'}</span>
      </div>}
    </>}
    <label className="fl">Check in<input type="date" value={a} onChange={e => setA(e.target.value)} /></label>
    <label className="fl">Check out<input type="date" value={b} min={a || undefined} onChange={e => setB(e.target.value)} /></label>
    <label className="fl">Total price (USD)<input type="number" inputMode="decimal" min="0" value={price} onChange={e => setPrice(e.target.value)} placeholder="0" /></label>
    <label className="fl">Confirmation code<input value={code} onChange={e => setCode(e.target.value)} placeholder="Code" maxLength={60} /></label>
    <label className="fl wide">Who booked it<select value={by} onChange={e => setBy(e.target.value)}>{s.people.map(id => <option key={id} value={id}>{s.who(id)}</option>)}</select></label>
    <div className="g-actions wide">
      <button className="btn pri" disabled={!s.canEdit || !name.trim() || badUrl}>Save booking</button>
      {manual && <button type="button" className="btn" disabled={!s.canEdit || !name.trim() || badUrl} onClick={() => save(false)()}>Not booked yet, just save it</button>}
      <button type="button" className="btn quiet" onClick={onDone}>Cancel</button>
    </div>
  </form>
}

function HotelDetail({ stop, spot, onClose }: { stop: Stop; spot: Spot; onClose?: () => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [more, setMore] = useState<Spot | null>(null)
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [booking, setBooking] = useState(false)
  useEffect(() => { let on = true; setMore(null); setPhotos(null); if (g && spot.placeId) placeDetails(g, spot.placeId).then(d => { if (on) setMore(d) }).catch(() => {}); return () => { on = false } }, [g, spot.placeId])
  const full = { ...spot, ...(more || {}) }
  const d = s.stopDates(stop.id)
  const links = priceLinks(spot.name, stop.city, d ? ymd(d.from) : '', d ? ymd(d.to) : '', s.travelers)
  const web = safeUrl(full.website)
  const isStay = stayOf(stop)?.placeId === spot.placeId && !!spot.placeId
  const showPhotos = async () => { if (!g || !spot.placeId) return; setBusy(true); try { setPhotos(await placePhotos(g, spot.placeId)) } catch { setPhotos([]) } finally { setBusy(false) } }
  return <div className="hdetail" data-detail={spot.placeId}>
    {full.address && <p className="hd-a"><MapPin size={14} aria-hidden />{full.address}</p>}
    <p className="hd-links">
      <a href={mapsLink(full, stop.city)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Reviews and photos on Google Maps</a>
      {web && <a href={web} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Website</a>}
      {g && spot.placeId && !photos && <button type="button" className="link" disabled={busy} onClick={showPhotos}><Images size={14} aria-hidden />{busy ? 'Loading…' : 'Photos'}</button>}
    </p>
    {photos && <Photos list={photos} name={spot.name} />}
    <div className="hd-prices">
      <span className="fl-t">Check prices{d ? ' for ' + fmtDay(d.from).replace(/^\w+, /, '') + ' to ' + fmtDay(d.to).replace(/^\w+, /, '') : ''}, {s.travelers} {s.travelers === 1 ? 'traveler' : 'travelers'}</span>
      <div className="chips">
        <a className="chip" href={links.google} target="_blank" rel="noopener noreferrer">Google Hotels<ExternalLink size={12} aria-hidden /></a>
        <a className="chip" href={links.booking} target="_blank" rel="noopener noreferrer">Booking.com<ExternalLink size={12} aria-hidden /></a>
        <a className="chip" href={links.airbnb} target="_blank" rel="noopener noreferrer">Airbnb nearby<ExternalLink size={12} aria-hidden /></a>
      </div>
    </div>
    {booking ? <BookForm stop={stop} spot={full} onDone={() => { setBooking(false); onClose?.() }} />
      : <div className="g-actions">
        <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => setBooking(true)}><Check size={15} aria-hidden />{isStay && s.lodgingBooked(stop) ? 'Edit booking' : 'We booked this'}</button>
      </div>}
  </div>
}

export default function StopView({ id }: { id: string }) {
  const s = useStore()
  const stop = s.stopMap[id]
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const focusPin = useFocusPin()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<{ label: string; list: Spot[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [manual, setManual] = useState(false)
  const [picking, setPicking] = useState(false)
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [changing, setChanging] = useState(false)
  useEffect(() => { setRes(null); setSel(null); setManual(false); setPicking(false); setPin(null); setQ(''); setChanging(false) }, [id])
  const center = stop ? s.ptOf(stop) : null
  /* Picking a spot on the map: bring the map into view first. */
  useEffect(() => { if (picking) try { window.scrollTo({ top: 0, behavior: 'smooth' }) } catch { /* fine */ } }, [picking])
  const stay = stayOf(stop)
  const short = useMemo(() => Object.entries(stop?.shortlist || {}).filter((e): e is [string, NonNullable<typeof e[1]>] => !!e[1] && typeof e[1].name === 'string').map(([placeId, v]) => ({ placeId, ...v, mapsUrl: v.url || undefined } as Spot & { votes?: Record<string, any>; by?: string })), [stop?.shortlist])

  const scene: Scene | null = useMemo(() => {
    if (!stop) return null
    const pins: Pin[] = []
    const shown = new Set<string>()
    ;(res?.list || []).forEach((h, i) => { if (hasPt(h)) { shown.add(h.placeId || ''); pins.push({ id: 'h:' + h.placeId, kind: 'result', lat: h.lat, lng: h.lng, label: String(i + 1), title: h.name, active: sel === h.placeId, onClick: () => setSel(h.placeId || null) }) } })
    short.forEach(h => { if (hasPt(h) && !shown.has(h.placeId || '')) pins.push({ id: 'h:' + h.placeId, kind: 'result', lat: h.lat, lng: h.lng, label: '♥', title: h.name + ', on your shortlist', active: sel === h.placeId, onClick: () => setSel(h.placeId || null) }) })
    if (stay && hasPt(stay)) pins.push({ id: 'stay', kind: 'hotel', lat: stay.lat, lng: stay.lng, title: 'Sleeping at ' + stay.name })
    if (pin) pins.push({ id: 'pin', kind: 'found', lat: pin.lat, lng: pin.lng, title: 'Your stay' })
    if (!pins.length && center) pins.push({ id: 'c', kind: 'stop', lat: center.lat, lng: center.lng, label: String(s.stops.indexOf(stop) + 1), title: stop.city })
    return { key: 'stop:' + id + ':' + (res ? res.label + res.list.length : '') + (stay?.placeId || ''), pins, center: center || undefined, zoom: 13, picking, onClick: picking ? at => { setPin(at); setPicking(false) } : undefined }
  }, [stop, res, short, stay, pin, picking, sel, center, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  useEffect(() => { if (sel) focusPin('h:' + sel) }, [sel, focusPin])

  if (!stop) return <section className="canvas-page"><a className="back" href="#trip" onClick={e => { e.preventDefault(); s.go({ name: 'trip' }) }}><ArrowLeft size={16} aria-hidden />The trip</a><div className="empty"><p>{s.loading ? 'Loading…' : 'That stop isn’t on the route any more.'}</p></div></section>
  const i = s.stops.findIndex(x => x.id === id), prev = s.stops[i - 1], next = s.stops[i + 1]
  const n = nightsOf(stop), dates = s.stopDates(id)
  const adv = nightsAdvice(stop.city, n)
  const areas = areasFor(stop.city)
  const booked = s.lodgingBooked(stop)
  const spotN = s.placesOfStop(id).length, dayN = s.daysOfStop(id)
  const peer = s.peers.find(p => !p.you && p.stop === id)
  const brow = s.bookings[s.lodgingKey(stop)]
  const search = async (text: string, label: string) => {
    if (!g) { s.notify('Add a Google Maps key in Settings to search hotels here.'); return }
    setBusy(true); setSel(null)
    try {
      const list = await textSearch(g, { query: text, type: 'lodging', center: center || undefined, radius: 6000 })
      setRes({ label, list: list.slice().sort((a, b) => weighted(b) - weighted(a)) })
    } catch { s.notify('The hotel search didn’t answer. Try again in a moment.') } finally { setBusy(false) }
  }
  const pickArea = (name: string) => {
    if (s.canEdit && stop.area !== name) void s.setStop(stop.id, { area: name }, 'stay')
    void search('hotels in ' + name.replace(/ or /g, ' ') + ', ' + stop.city, name)
  }
  const sideCands = CANDS.filter(c => c.kind === 'side' && (c.hosts || []).includes(stop.city) && !s.stops.some(x => x.city === c.city || (x.sideTrips || []).includes(c.city)))
  const l = next ? s.legInfo(stop, next) : null
  /* What this stop would cost to sleep in, from Google's price level. A guess, and it says so. */
  const nts = nightsOf(stop), rooms = Math.ceil(s.travelers / 2)
  const stayGuess = (price?: number | null) => { const base = ratesFor(s.japan, s.trip.est).hotel; const k = price == null ? 1 : [0.5, 0.6, 1, 1.7, 2.8][Math.max(0, Math.min(4, price))]; return nts + (nts === 1 ? ' night' : ' nights') + (dates ? ', ' + fmtDay(dates.from).replace(/^\w+, /, '') + ' to ' + fmtDay(dates.to).replace(/^\w+, /, '') : '') + ' · about ' + money(Math.round(base * k * nts * rooms / 10) * 10) + ' (estimate)' }
  const row = (h: Spot & { votes?: Record<string, any> }, rank?: number) => {
    const sh = h.placeId ? stop.shortlist?.[h.placeId] : null
    const mine = !!(s.uid && sh?.votes?.[s.uid] === 'yes')
    const open = sel === h.placeId
    return <li key={h.placeId || h.name} className={'hrow' + (open ? ' open' : '')} data-hotel={h.placeId}>
      <div className="hrow-main">
        {rank != null && <span className="hrow-n" aria-hidden>{rank}</span>}
        <button type="button" className="hrow-t" aria-expanded={open} onClick={() => setSel(open ? null : h.placeId || null)}>
          <b>{h.name}</b>
          <span><Rating s={h} />{center && hasPt(h) ? <small>{distText(km(center, h))} from the centre</small> : null}</span>
          <small className="hrow-est">{stayGuess(h.price)}</small>
        </button>
        {sh && <VoteDots votes={sh.votes} />}
        <button type="button" className={'icon-btn heart' + (mine ? ' on' : '')} aria-pressed={mine} disabled={!s.canEdit || !h.placeId} aria-label={(mine ? 'Take off the shortlist: ' : 'Shortlist ') + h.name} onClick={() => s.toggleShort(stop, h)}><Heart size={18} fill={mine ? 'currentColor' : 'none'} /></button>
      </div>
      {open && <HotelDetail stop={stop} spot={h} onClose={() => setSel(null)} />}
    </li>
  }
  const split = short.filter(h => { const v = Object.values(h.votes || {}); return v.includes('yes') && v.includes('pass') })

  return <section className="canvas-page stop-page">
    <div className="crumbs">
      <a className="back" href="#trip" onClick={e => { e.preventDefault(); s.go({ name: 'trip' }) }}><ArrowLeft size={16} aria-hidden />The trip</a>
      <span className="crumb-nav">
        {prev && <a href={'#stop/' + prev.id} onClick={e => { e.preventDefault(); s.go({ name: 'stop', id: prev.id }) }}><ArrowLeft size={14} aria-hidden />{prev.city}</a>}
        {next && <a href={'#stop/' + next.id} onClick={e => { e.preventDefault(); s.go({ name: 'stop', id: next.id }) }}>{next.city}<ArrowRight size={14} aria-hidden /></a>}
      </span>
    </div>
    <header className="stop-h">
      <span className="stop-num">{i + 1}</span>
      <div>
        <h2>{stop.city}</h2>
        <p>{dates ? fmtDay(dates.from) + ' to ' + fmtDay(dates.to) : candOf(stop.city)?.vibe || 'Place ' + (i + 1)}</p>
      </div>
      <Stepper id={id} />
    </header>
    <p className="stop-facts" data-facts>
      <span>{stay ? (booked ? 'Stay booked' : 'Stay picked, not booked') : 'No stay yet'}</span>
      <a href={'#days/' + id} onClick={e => { e.preventDefault(); s.go({ name: 'days', id }); s.setIdeasFor(id) }}>{spotN} {spotN === 1 ? 'spot' : 'spots'}</a>
      <a href={'#days/' + id} onClick={e => { e.preventDefault(); s.go({ name: 'days', id }) }}>{dayN.filter(n => s.nodesOf(n).some(x => x.chosen.length)).length} of {dayN.length} days planned</a>
      {peer && <span className="peer"><i aria-hidden />{peer.name} is looking at {stop.city}</span>}
    </p>
    {(candOf(stop.city) || adv.tone === 'warn') && <p className={'advice ' + adv.tone}>{adv.text}</p>}
    <nav className="seg-nav" aria-label={stop.city}>
      <span className="on" aria-current="page"><BedDouble size={15} aria-hidden />Stay</span>
      <a href={'#days/' + id} onClick={e => { e.preventDefault(); s.go({ name: 'days', id }) }}><CalendarRange size={15} aria-hidden />Your days</a>
    </nav>

    {stay && !changing && <section className={'staycard' + (booked ? ' booked' : '')} aria-label={'Your stay in ' + stop.city}>
      <p className="staycard-k">{booked ? 'Booked' : 'Staying at'}</p>
      <h3>{stay.name}</h3>
      {stay.address && <p className="hd-a"><MapPin size={14} aria-hidden />{stay.address}</p>}
      <p className="staycard-m">
        <Rating s={stay} />
        {(stay.checkin || dates) && <span>{stay.checkin && stay.checkout ? stay.checkin.slice(5).replace('-', '/') + ' to ' + stay.checkout.slice(5).replace('-', '/') : dates ? fmtDay(dates.from).replace(/^\w+, /, '') + ' to ' + fmtDay(dates.to).replace(/^\w+, /, '') : ''}</span>}
        {stay.price ? <span>${Math.round(stay.price).toLocaleString('en-US')}</span> : null}
        {stay.bookedBy && booked && <span>{s.who(stay.bookedBy)} booked</span>}
      </p>
      {(stay.confirmation || brow?.code) && <p className="staycard-c"><span className="fl-t">Confirmation</span><CopyText text={stay.confirmation || brow?.code || ''} label="confirmation code" big /></p>}
      <div className="g-actions">
        <a className="btn sm" href={mapsLink(stay, stop.city)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Open in Google Maps</a>
        {safeUrl(stay.url) && <a className="btn sm" href={safeUrl(stay.url)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Booking page</a>}
        <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => setChanging(true)}>{booked ? 'Edit booking' : 'We booked this'}</button>
        <button type="button" className="btn sm quiet" disabled={!s.canEdit} onClick={() => s.saveStay(stop, null, false)}>Change hotel</button>
      </div>
    </section>}
    {stay && changing && <section className="staycard"><p className="staycard-k">Booking details</p><h3>{stay.name}</h3><BookForm stop={stop} spot={{ ...stay, price: undefined, website: stay.url }} onDone={() => setChanging(false)} /></section>}

    <section className="blk" id="stay">
      <div className="blk-h"><h3>{stay ? 'Looking for somewhere else?' : 'Find a hotel in ' + stop.city}</h3></div>
      <form className="hsearch" onSubmit={e => { e.preventDefault(); const t = q.trim(); void search(t ? (/hotel|ryokan|hostel|inn|stay/i.test(t) ? t : t + ' hotel') + ', ' + stop.city : 'hotels in ' + stop.city, t || stop.city) }}>
        <Search size={18} aria-hidden />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={'Search hotels in ' + stop.city} aria-label={'Search hotels in ' + stop.city} />
        <button className="btn pri" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      <div className="areas" role="group" aria-label="Neighbourhoods">
        {areas.map(a => <button key={a.name} type="button" className={'area' + (stop.area === a.name ? ' on' : '')} aria-pressed={stop.area === a.name} onClick={() => pickArea(a.name)}>
          <b>{a.name}{a.pick && <span className="tag-pick">Our pick</span>}</b><small>{a.why}</small>
        </button>)}
      </div>
      {STAY_TIP[stop.city] && <p className="tip">{STAY_TIP[stop.city]}</p>}
      {!g && s.maps.status !== 'loading' && <p className="tip">Hotel search needs a Google Maps key. Until then, pick a neighbourhood above and add your hotel by name below.</p>}

      {res && <div className="hres" aria-live="polite">
        <p className="hres-h"><b>{res.list.length ? res.list.length + ' places to stay' : 'No hotels found'}</b><span>{res.label}, best rated first</span></p>
        <ol className="hlist">{res.list.map((h, k) => row(h, k + 1))}</ol>
      </div>}
    </section>

    {short.length > 0 && <section className="blk" id="shortlist">
      <div className="blk-h"><h3>Shortlist</h3><span className="muted small">Heart the ones you like. You both see every vote.</span></div>
      {split.length > 0 && <p className="tip warn">You two see {split[0].name} differently. Talk it through before you book.</p>}
      <ul className="hlist short">{short.map(h => <li key={h.placeId} className={'hrow' + (sel === 's:' + h.placeId ? ' open' : '')} data-short={h.placeId}>
        <div className="hrow-main">
          <button type="button" className="hrow-t" aria-expanded={sel === 's:' + h.placeId} onClick={() => setSel(sel === 's:' + h.placeId ? null : 's:' + h.placeId)}>
            <b>{h.name}</b><span><Rating s={h} />{h.by ? <small className={h.by !== s.uid && !(s.uid && h.votes?.[s.uid]) ? 'sugg' : ''}>{h.by !== s.uid && !(s.uid && h.votes?.[s.uid]) ? s.nameOf(h.by) + ' suggested' : s.who(h.by) + ' added'}</small> : null}</span>
            <small className="hrow-est">{stayGuess(h.price)}</small>
          </button>
          <VoteDots votes={h.votes} />
          <MiniVote votes={h.votes} label={h.name} onVote={v => s.voteShort(stop, h.placeId!, v)} />
          <Tapbacks target={'short:' + stop.id + ':' + h.placeId} label={h.name} />
        </div>
        {sel === 's:' + h.placeId && <HotelDetail stop={stop} spot={h} onClose={() => setSel(null)} />}
      </li>)}</ul>
    </section>}

    <section className="blk">
      {!manual ? <button type="button" className="link" disabled={!s.canEdit} onClick={() => setManual(true)}>Booked an Airbnb or something not on the map?</button>
        : <><div className="blk-h"><h3>Add your stay by hand</h3></div><BookForm stop={stop} spot={{}} manual={{ picking, setPicking, pin }} onDone={() => { setManual(false); setPicking(false); setPin(null) }} /></>}
    </section>

    {(sideCands.length > 0 || (stop.sideTrips || []).length > 0) && <section className="blk">
      <h3>Day trips from {stop.city}</h3>
      <ul className="sides">
        {(stop.sideTrips || []).map(t => <li key={t} className="on">
          <span><b>{t}</b><small>{candOf(t)?.sideText || 'Day trip'} · {s.live.filter(p => p.city === t).length} spots</small></span>
          <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.removeCity(t)}>Remove</button>
        </li>)}
        {sideCands.map(c => <li key={c.city}>
          <span><b>{c.city}</b><small>{c.vibe}. {c.sideText}</small></span>
          <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.addStop(c.city, { asSide: stop.city })}>Add</button>
        </li>)}
      </ul>
    </section>}

    {next && l && <section className="blk leg-blk">
      <h3><TrainFront size={16} aria-hidden /> On to {next.city}</h3>
      <p>{stop.city} to {next.city}: {l.text}. <a href={l.url} target="_blank" rel="noopener noreferrer">Directions</a></p>
      {s.japan && (nightsOf(next) === 1 || nightsOf(stop) === 1) && <p className="tip">{LUGGAGE_TIP}</p>}
    </section>}

    <section className="blk">
      <h3>Notes</h3>
      <Field multi value={stop.notes || ''} ro={!s.canEdit} placeholder={'Anything to remember about ' + stop.city} label={'Notes for ' + stop.city} onSave={v => { void s.setStop(stop.id, { notes: v.trim() || null }) }} />
    </section>
  </section>
}
