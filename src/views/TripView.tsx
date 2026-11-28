import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, BedDouble, CalendarRange, ChevronRight, PlaneLanding, PlaneTakeoff, Route as RouteIcon } from 'lucide-react'
import { useStore } from '../store'
import TripMap from '../components/TripMap'
import { HeroOver, useFocusPin, useScene } from '../components/LiveMap'
import type { Pin, Scene } from '../components/LiveMap'
import PlaceSearch, { FoundCard, isRegion } from '../components/PlaceSearch'
import type { Found } from '../components/PlaceSearch'
import { Menu } from '../components/bits'
import { Ring } from '../components/ui'
import { Tapbacks } from '../components/Social'
import { NightsBar, Stepper, useSteps } from '../components/Guide'
import { stopParts } from '../lib/steps'
import { CANDS, candOf, coreFor, hostFor } from '../lib/expert'
import { nightsOf, stayName } from '../lib/plan'
import { fmtDate, fmtDay, parseYmd } from '../lib/dates'
import { placeBasics } from '../lib/gmaps'
import { hasPt } from '../lib/geo'
import type { Stop } from '../lib/types'

function StopRow({ st, i, parts }: { st: Stop; i: number; parts: ReturnType<typeof stopParts> }) {
  const s = useStore()
  const ds = s.daysOfStop(st.id)
  const dates = s.stopDates(st.id)
  const stay = stayName(st), booked = s.lodgingBooked(st)
  const filled = ds.filter(n => s.nodesOf(n).some(x => x.chosen.length)).length
  const vals = [
    parts.stay === 'skipped' ? null : stay ? (booked ? 1 : 0.6) : parts.stay === 'done' ? 1 : st.area ? 0.3 : 0,
    parts.days === 'skipped' ? null : parts.days === 'done' ? 1 : ds.length ? filled / ds.length : 0,
  ].filter((v): v is number => v != null)
  const value = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 1
  const peer = s.peers.find(p => !p.you && p.stop === st.id)
  const next = s.stops[i + 1]
  const l = next ? s.legInfo(st, next) : null
  const ideas = s.placesOfStop(st.id).length
  return <li className="srow" data-stop={st.id}>
    <div className="srow-main">
      <span className="srow-n" aria-hidden>{i + 1}</span>
      <a className="srow-c" href={'#stop/' + st.id} onClick={e => { e.preventDefault(); s.go({ name: 'stop', id: st.id }) }} aria-label={'Place ' + (i + 1) + ': ' + st.city}>
        <small>Place {i + 1}</small>
        <b>{st.city}{peer && <span className="avatar sm" title={peer.name + ' is looking at this'}>{peer.name.slice(0, 1).toUpperCase()}</span>}</b>
        <span>{dates ? fmtDay(dates.from).replace(/^\w+, /, '') + ' to ' + fmtDay(dates.to).replace(/^\w+, /, '') : candOf(st.city)?.vibe || nightsOf(st) + (nightsOf(st) === 1 ? ' night' : ' nights')}{(st.sideTrips || []).length > 0 ? ' · day trips: ' + st.sideTrips!.join(', ') : ''}</span>
      </a>
      <Ring value={value} label={Math.round(value * 100) + '% planned'} />
      <Stepper id={st.id} small />
      <span className="srow-move">
        <button type="button" className="icon-btn sm" disabled={!s.canEdit || i === 0} aria-label={'Move ' + st.city + ' earlier'} onClick={() => s.moveStop(st.id, -1)}><ArrowUp size={15} /></button>
        <button type="button" className="icon-btn sm" disabled={!s.canEdit || i === s.stops.length - 1} aria-label={'Move ' + st.city + ' later'} onClick={() => s.moveStop(st.id, 1)}><ArrowDown size={15} /></button>
      </span>
      <Menu label={'More for ' + st.city} items={[{ label: 'Take ' + st.city + ' off the route', danger: true, onPick: () => s.removeCity(st.city) }]} />
    </div>
    <div className="srow-sub">
      <a className={'srow-link' + (stay ? (booked ? ' ok' : '') : parts.stay === 'todo' ? ' ask' : '')} href={'#stop/' + st.id} onClick={e => { e.preventDefault(); s.go({ name: 'stop', id: st.id }) }}>
        <BedDouble size={15} aria-hidden /><span>{stay ? stay + (booked ? ' · booked' : '') : st.area ? st.area + ' · find a hotel' : 'Where to sleep?'}</span><ChevronRight size={14} aria-hidden />
      </a>
      <a className="srow-link" href={'#days/' + st.id} onClick={e => { e.preventDefault(); s.go({ name: 'days', id: st.id }) }}>
        <CalendarRange size={15} aria-hidden /><span>{filled ? filled + ' of ' + ds.length + (ds.length === 1 ? ' day' : ' days') + ' shaped' : ideas ? 'Your days · ' + ideas + (ideas === 1 ? ' spot' : ' spots') : 'Your days'}</span><ChevronRight size={14} aria-hidden />
      </a>
      <Tapbacks target={'stop:' + st.id} label={st.city} />
    </div>
    {peer && <p className="srow-peer"><i aria-hidden />{peer.name} is looking at {st.city}</p>}
    {next && l && <p className="srow-leg"><span className="srow-leg-l" aria-hidden /><span>{st.city} to {next.city}: <b>{l.text}</b></span><a href={l.url} target="_blank" rel="noopener noreferrer">Directions</a></p>}
  </li>
}

export default function TripView() {
  const s = useStore()
  const [found, setFound] = useState<Found | null>(null)
  const [allPop, setAllPop] = useState(false)
  const [fitN, setFitN] = useState(0)
  /* Closing the card steps back to the whole route. */
  const closeFound = () => { setFound(null); setFitN(n => n + 1) }
  const focusPin = useFocusPin()
  const { steps } = useSteps(s)
  const g = s.maps.status === 'ready' ? s.maps.g : null

  const scene: Scene = useMemo(() => {
    const pins: Pin[] = []
    const pts = s.stops.map(st => ({ st, p: s.ptOf(st) }))
    pts.forEach(({ st, p }, i) => { if (p) pins.push({ id: 'stop:' + st.id, kind: 'stop', lat: p.lat, lng: p.lng, label: String(i + 1), title: 'Place ' + (i + 1) + ': ' + st.city, onClick: () => s.go({ name: 'stop', id: st.id }) }) })
    s.stops.forEach(st => (st.sideTrips || []).forEach(t => { const c = candOf(t); if (c) pins.push({ id: 'side:' + t, kind: 'side', lat: c.lat, lng: c.lon, title: t + ', day trip from ' + st.city }) }))
    const air: { lat: number; lng: number }[][] = []
    const first = pts.find(x => x.p)?.p, last = pts.slice().reverse().find(x => x.p)?.p
    if (s.arrive) { pins.push({ id: 'air:in', kind: 'airport', lat: s.arrive.lat, lng: s.arrive.lng, label: '✈', title: 'Land at ' + s.arrive.code + ', ' + s.arrive.city }); if (first) air.push([{ lat: s.arrive.lat, lng: s.arrive.lng }, first]) }
    if (s.depart && s.depart.code !== s.arrive?.code) { pins.push({ id: 'air:out', kind: 'airport', lat: s.depart.lat, lng: s.depart.lng, label: '✈', title: 'Fly home from ' + s.depart.code + ', ' + s.depart.city }) }
    if (s.depart && last) air.push([last, { lat: s.depart.lat, lng: s.depart.lng }])
    if (found && hasPt(found.spot)) pins.push({ id: 'found', kind: 'found', lat: found.spot.lat, lng: found.spot.lng, title: found.spot.name, focusZoom: found.region ? 8 : 13 })
    return {
      key: 'trip:' + s.stops.map(x => x.id).join(',') + ':' + (s.arrive?.code || '') + (s.depart?.code || '') + ':' + fitN,
      pins, line: pts.filter(x => x.p).map(x => x.p!), air,
      center: s.japan ? { lat: 35.4, lng: 136.6 } : { lat: 25, lng: 10 }, zoom: s.japan ? 6 : 2,
      onPoi: async placeId => {
        if (!g) return
        try { const spot = await placeBasics(g, placeId); setFound({ spot, region: isRegion(spot) }) } catch { s.notify('Couldn’t look that place up. Try again in a moment.') }
      },
      fallback: s.japan ? <TripMap /> : undefined,
    }
  }, [s.stops, s.arrive, s.depart, found, s.japan, g, s.ptOf, fitN]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  useEffect(() => { if (found) focusPin('found') }, [found, focusPin])

  const off = new Map<string, number>()
  s.offRoute.forEach(p => off.set(p.city, (off.get(p.city) || 0) + 1))
  const cities = s.stops.map(x => x.city)
  const core = coreFor(s.trip.length, s.avail)
  const coreCities = [...core.stops.map(([c]) => c), ...core.sides]
  const onRoute = (c: string) => s.stops.some(x => x.city === c || (x.sideTrips || []).includes(c))
  const popular = CANDS.filter(c => !onRoute(c.city)).sort((a, b) => Number(coreCities.includes(b.city)) - Number(coreCities.includes(a.city)))
  const d1 = parseYmd(s.legs[0]?.date), d2 = parseYmd(s.legs[s.legs.length - 1]?.date)

  return <section className="trip-view">
    <HeroOver>
      <PlaceSearch onFound={setFound} />
      {found && <FoundCard found={found} onClose={closeFound} />}
    </HeroOver>

    {s.japan && popular.length > 0 && <div className="pop" aria-label="Popular stops">
      <h3>Popular stops</h3>
      <ul>
        {(allPop ? popular : popular.slice(0, 5)).map(c => { const host = c.kind === 'side' ? hostFor(c.city, cities) : null; return <li key={c.city}>
          <button type="button" className="pop-c" disabled={!s.canEdit} onClick={() => s.addStop(c.city)} aria-label={'Add ' + c.city + (host ? ' as a day trip from ' + host : ' to the trip')}>
            <b>{c.city}</b><small>{c.vibe}</small><em>{host ? 'Day trip from ' + host : c.nightsText}</em>
          </button>
        </li> })}
        {!allPop && popular.length > 5 && <li><button type="button" className="pop-c more" onClick={() => setAllPop(true)}><b>{popular.length - 5} more</b><small>Onsen towns, castles, islands</small></button></li>}
      </ul>
    </div>}

    {s.stops.length > 0 ? <>
      <div className="strip-h">
        <h2>Your route</h2>
        <div className="strip-n"><NightsBar /><span className={s.avail != null && s.placed !== s.avail ? 'off' : ''}>{s.placed}{s.avail != null ? ' of ' + s.avail : ''} nights placed</span></div>
        {!s.orderIsBest && <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.reorderBest()}><RouteIcon size={14} aria-hidden />Best order</button>}
      </div>
      {s.arrive && <p className="air-row"><PlaneLanding size={16} aria-hidden /><span>Land at <b>{s.arrive.code}</b> {s.arrive.city}{d1 ? ' · ' + fmtDate(d1) : ''}</span></p>}
      <ol className="srows">{s.stops.map((st, i) => <StopRow key={st.id} st={st} i={i} parts={stopParts(steps, st.id)} />)}</ol>
      {s.depart && s.legs.length > 1 && <p className="air-row"><PlaneTakeoff size={16} aria-hidden /><span>Fly home from <b>{s.depart.code}</b> {s.depart.city}{d2 ? ' · ' + fmtDate(d2) : ''}</span></p>}
    </> : !s.loading && <div className="empty first">
      <p><b>No places yet.</b> Search the map above, or tap a city on it, to add your first stop.</p>
      {s.japan && <p className="muted">Or begin with a classic first trip: {core.stops.map(([c]) => c).join(', ')}.</p>}
      {s.japan && <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => s.buildRoute(coreCities)}>Start with our pick</button>}
    </div>}

    {s.stops.length > 0 && off.size > 0 && <div className="offroute">
      <h3>Spots waiting for a stop</h3>
      <ul>{[...off.entries()].map(([city, n]) => { const host = hostFor(city, cities); const known = !!candOf(city); return <li key={city}>
        <span><b>{city === 'Japan' || city === 'Somewhere' ? 'Somewhere' : city}</b><small>{n} {n === 1 ? 'spot' : 'spots'}: {s.offRoute.filter(p => p.city === city).slice(0, 2).map(p => p.name).join(', ')}{n > 2 ? '…' : ''}</small></span>
        {known && <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.addStop(city)}>{host ? 'Day trip from ' + host : 'Add to route'}</button>}
      </li> })}</ul>
    </div>}
  </section>
}
