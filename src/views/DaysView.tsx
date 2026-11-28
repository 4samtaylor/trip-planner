/* Your days: pick a stop, open a day, and fill each part of it. Tap any part to find a spot for it. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BedDouble, Check, ChevronDown, ExternalLink, Lightbulb, Luggage, MapPin, Plane, Plus, TrainFront, X } from 'lucide-react'
import { useStore } from '../store'
import { useScene } from '../components/LiveMap'
import type { Pin, Scene } from '../components/LiveMap'
import Finder from '../components/Finder'
import { CopyText } from '../components/bits'
import { MiniVote, Rating, VoteDots } from '../components/ui'
import { Tapbacks } from '../components/Social'
import { money } from '../lib/logic'
import { isPicked } from '../lib/logic'
import { Field } from '../components/Field'
import { ONLY_SLOT, slotLabel } from '../lib/expert'
import { draftDays, paceOf, stayOf } from '../lib/plan'
import { dayMapsUrl } from '../lib/days'
import type { DayNode, NodeSpot } from '../lib/days'
import { closedOn, dirUrl } from '../lib/rules'
import { fmtDay } from '../lib/dates'
import { hasPt, walkText } from '../lib/geo'
import type { Pt } from '../lib/geo'
import { mapsLink } from '../lib/gmaps'
import type { Flight, Stop } from '../lib/types'

const PACE_N = { relaxed: 1, balanced: 2, packed: 3 } as const
const PACE_WORD = { relaxed: 'Relaxed', balanced: 'Balanced', packed: 'Packed' } as const
function DraftPreview({ stop }: { stop: Stop }) {
  const s = useStore()
  const d = s.draft
  const ref = useRef<HTMLDivElement>(null)
  const shown = !!d && d.stopId === stop.id
  useEffect(() => { if (shown) try { ref.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) } catch { /* fine */ } }, [shown])
  if (!d || d.stopId !== stop.id) return null
  const rest = (key: string) => { const items = d.items.filter(x => x.key !== key); s.setDraft(items.length ? { ...d, items } : null) }
  const accept = async (key: string) => { const it = d.items.find(x => x.key === key); if (it && s.guard()) { await s.acceptDraft(it, stop.city); rest(key) } }
  const acceptAll = async () => {
    if (!s.guard()) return
    const items = d.items.slice()
    s.setDraft(null)
    const done: NonNullable<Awaited<ReturnType<typeof s.acceptDraft>>>[] = []
    for (const it of items) { const r = await s.acceptDraft(it, stop.city); if (r) done.push(r) }
    /* Undo takes back exactly this: everything goes back to where it was. */
    s.notify(done.length + ' things placed on your ' + stop.city + ' days', () => {
      done.forEach(r => { if (r.created) void s.erase('places/' + r.created); else if (r.moved) void s.setPlace(r.moved.id, r.moved.prev, 'plan') })
    })
  }
  return <div className="draft" ref={ref} role="region" aria-label="Draft day plan">
    <div className="draft-h">
      <div><b>A first draft</b><span>Nothing is saved until you accept it.</span></div>
      <div className="draft-b"><button type="button" className="btn pri sm" onClick={acceptAll}>Accept all {d.items.length}</button><button type="button" className="btn sm" onClick={() => s.setDraft(null)}>Discard</button></div>
    </div>
    <ul>{d.items.map(it => <li key={it.key}>
      <span className="draft-w">Day {it.day} · {slotLabel(it.slot)}</span>
      <span className="draft-n">{it.name}{it.why && <em>{it.why}</em>}</span>
      <button type="button" className="icon-btn sm ok" aria-label={'Accept ' + it.name} onClick={() => accept(it.key)}><Check size={15} /></button>
      <button type="button" className="icon-btn sm" aria-label={'Leave out ' + it.name} onClick={() => rest(it.key)}><X size={15} /></button>
    </li>)}</ul>
  </div>
}

function FlightRow({ f, kind }: { f: Flight; kind: 'in' | 'out' }) {
  const s = useStore()
  const a = s.airport(kind === 'in' ? f.to : f.from)
  return <div className="move fly">
    <Plane size={18} aria-hidden />
    <div><b>{kind === 'in' ? 'Flight in' : 'Flight home'}: {f.from} to {f.to}{[f.airline, f.number].filter(Boolean).length ? ' · ' + [f.airline, f.number].filter(Boolean).join(' ') : ''}</b>
      <span>{[f.departTime ? 'Leaves ' + f.departTime : '', f.arriveTime ? 'lands ' + f.arriveTime : '', a ? a.name : ''].filter(Boolean).join(' · ') || 'Times not saved yet'}</span></div>
    {f.code && <CopyText text={f.code} label="flight confirmation code" />}
  </div>
}

function NodeRow({ stop, n, node, from, open }: { stop: Stop; n: number; node: DayNode; from: (Pt & { name: string }) | null; open: () => void }) {
  const s = useStore()
  const wd = s.weekdayOf(n)
  const chosen = node.chosen, also = node.also
  const split = also.filter(x => { const v = Object.values(x.votes || {}); return v.includes('yes') && v.includes('pass') })
  const dir = (x: NodeSpot) => dirUrl(from ? from.lat + ',' + from.lng : stop.city, hasPt(x) ? x.lat + ',' + x.lng : x.name + ', ' + stop.city, 'walking')
  return <li className={'node' + (chosen.length ? ' has' : also.length ? ' maybe' : '') + (node.meal ? ' meal' : '')} data-slot={node.slot}>
    <button type="button" className="node-l" onClick={open} aria-label={(chosen.length ? 'Change ' : 'Find a spot for ') + node.label.toLowerCase() + ' on day ' + n}>
      <i aria-hidden />{node.label}
    </button>
    <div className="node-b">
      {chosen.map(x => { const c = x.idea ? closedOn(x.idea.id, wd) : null; const only = x.idea ? ONLY_SLOT[x.idea.id] : null; return <div className="spot" key={x.key} data-spot={x.key}>
        <div className="spot-t">
          <b>{x.name}</b>
          <span><Rating s={x} />{from && hasPt(x) && <small>{walkText(from, x)}</small>}<a href={dir(x)} target="_blank" rel="noopener noreferrer">Directions</a></span>
          {c && <small className={'warn' + (c.sure ? ' sure' : '')}>{c.text}</small>}
          {only && !only.slots.includes(node.slot) && <small className="warn">{only.text}</small>}
        </div>
        <button type="button" className="icon-btn sm" disabled={!s.canEdit} aria-label={'Take ' + x.name + ' off ' + node.label.toLowerCase()} onClick={() => (x.idea && !x.cand ? s.schedule(x.idea, null, null) : s.pickCand(n, node.slot, null))}><X size={15} /></button>
      </div> })}
      {also.length > 0 && (chosen.length > 0
        ? <p className="also">Also considered: {also.map(x => x.name).join(', ')}</p>
        : <ul className="cands">{also.map(x => <li key={x.key} data-cand={x.key}>
          <span className="cand-t"><b>{x.name}</b><span>{x.by && x.by !== s.uid && !(s.uid && x.votes?.[s.uid]) && <em className="sugg">{s.nameOf(x.by)} suggested</em>}<Rating s={x} />{from && hasPt(x) && <small>{walkText(from, x)}</small>}</span></span>
          <VoteDots votes={x.votes} />
          <MiniVote votes={x.votes} label={x.name} onVote={v => s.voteCand(n, node.slot, x.key, v)} />
          <Tapbacks target={'cand:d' + n + ':' + node.slot + ':' + x.key} label={x.name} />
          <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => { s.pickCand(n, node.slot, x.key); s.celebrate('lock') }}>Pick</button>
        </li>)}</ul>)}
      {split.length > 0 && !chosen.length && <p className="tip warn">You two see {split[0].name} differently.</p>}
      {!chosen.length && !also.length && <button type="button" className="node-add" onClick={open}><Plus size={14} aria-hidden />{node.meal ? 'Find a place' : 'Find something to do'}</button>}
      {(chosen.length > 0 || also.length > 0) && <button type="button" className="link small" onClick={open}>{chosen.length ? 'Change' : 'See more options'}</button>}
    </div>
  </li>
}

function DayCard({ stop, n, open, toggle }: { stop: Stop; n: number; open: boolean; toggle: () => void }) {
  const s = useStore()
  const nodes = s.nodesOf(n)
  const d = s.dateOf(n), doc = s.dayMap['d' + n]
  const ds = s.daysOfStop(stop.id)
  const si = s.stops.findIndex(x => x.id === stop.id), prev = s.stops[si - 1], next = s.stops[si + 1]
  const arriving = ds[0] === n && !!prev, movingOn = false
  const first = n === 1, last = n === s.nDays
  const isToday = s.todayN === n
  const stay = stayOf(stop)
  const booked = s.lodgingBooked(stop)
  const code = stay?.confirmation || s.bookings[s.lodgingKey(stop)]?.code || ''
  const flightIn = first ? s.flights.find(f => f.to === s.arrive?.code) || s.flights[0] : undefined
  const flightOut = last && s.flights.length ? s.flights.slice().reverse().find(f => f.from === s.depart?.code && f !== flightIn) : undefined
  const chosen = nodes.flatMap(x => x.chosen)
  const pace = paceOf(s.scheduled(n))
  const url = dayMapsUrl(nodes, stay, stop.city)
  /* What today's picks add to the budget: a typed cost where there is one, otherwise a guess from the price level. */
  const GUESS = [0, 10, 25, 55, 100]
  const delta = chosen.reduce((a, x) => a + (Number(x.idea?.cost) > 0 ? Number(x.idea!.cost) : x.price != null ? GUESS[Math.max(0, Math.min(4, x.price))] * s.travelers : 0), 0)
  const guessed = chosen.some(x => !(Number(x.idea?.cost) > 0) && x.price != null && x.price > 0)
  const l = arriving ? s.legInfo(prev, stop) : null
  const hotelPt = stay && hasPt(stay) ? { lat: stay.lat, lng: stay.lng, name: stay.name } : null
  /* Each spot's walk is measured from the one before it, starting at the hotel. */
  let cursor: (Pt & { name: string }) | null = hotelPt
  void next; void movingOn
  return <section className={'dayc' + (open ? ' open' : '') + (isToday ? ' today' : '')} data-day={n} aria-label={'Day ' + n}>
    <button type="button" className="dayc-h" aria-expanded={open} onClick={toggle}>
      <span className="dayc-t">{isToday && <span className="today-tag">Today</span>}<b>Day {n}</b>{d && <span>{fmtDay(d)}</span>}</span>
      <span className="dayc-s">{chosen.length ? chosen.slice(0, 3).map(x => x.name).join(' · ') + (chosen.length > 3 ? ' +' + (chosen.length - 3) : '') : arriving ? 'Arrive from ' + prev.city : last ? 'Fly home' : 'Open'}</span>
      <ChevronDown size={18} aria-hidden />
    </button>
    {open && <div className="dayc-b">
      {flightIn && <FlightRow f={flightIn} kind="in" />}
      {arriving && l && <div className="move"><TrainFront size={18} aria-hidden /><div><b>{prev.city} to {stop.city}</b><span>{l.text}</span></div><a href={l.url} target="_blank" rel="noopener noreferrer">Directions</a></div>}
      {doc?.forward && <div className="move bags"><Luggage size={18} aria-hidden /><div><b>Send your bags ahead today</b><span>From the hotel front desk, before 9am if you can.</span></div>
        <button type="button" className="icon-btn sm" disabled={!s.canEdit} aria-label="Remove the luggage reminder" onClick={() => { void s.setDay(n, { forward: null }) }}><X size={15} /></button></div>}
      <div className={'sleep' + (stay ? '' : ' ask')}>
        <BedDouble size={18} aria-hidden />
        {stay ? <div><b>{last ? 'Waking up at ' : 'Sleeping at '}{stay.name}</b>
          <span>{stay.address || (booked ? 'Booked' : 'Not booked yet')}{stay.address && booked ? ' · booked' : ''}</span></div>
          : <div><b>Where are you sleeping?</b><span>Choose a hotel and walking times start from it.</span></div>}
        {stay ? <span className="sleep-a">{isToday && code && <CopyText text={code} label="hotel confirmation code" />}<a href={mapsLink(stay, stop.city)} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + stay.name + ' in Google Maps'}><MapPin size={15} aria-hidden />Map</a></span>
          : <a className="btn sm" href={'#stop/' + stop.id} onClick={e => { e.preventDefault(); s.go({ name: 'stop', id: stop.id }) }}>Find a hotel</a>}
      </div>
      <ol className="nodes">
        {nodes.map(node => {
          const from = cursor
          const lastPt = node.chosen.slice().reverse().find(hasPt)
          if (lastPt) cursor = { lat: lastPt.lat!, lng: lastPt.lng!, name: lastPt.name }
          return <NodeRow key={node.slot} stop={stop} n={n} node={node} from={from} open={() => s.setFinder({ day: n, slot: node.slot })} />
        })}
      </ol>
      {flightOut && <FlightRow f={flightOut} kind="out" />}
      {pace.level !== 'easy' && <p className={'pace ' + pace.level}>{pace.text}</p>}
      {delta > 0 && <p className="day-cost" data-day-cost>These picks add about <b>{money(delta)}</b> to the budget{guessed ? ' (estimate)' : ''}.</p>}
      <div className="dayc-f">
        {url && <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Open this day in Google Maps</a>}
        <label className="fl wide">Notes for the day
          <Field multi value={doc?.notes || ''} ro={!s.canEdit} placeholder="Anything to remember" label={'Notes for day ' + n} onSave={v => { void s.setDay(n, { notes: v.trim() || null }) }} />
        </label>
      </div>
    </div>}
  </section>
}

export default function DaysView({ id, day }: { id: string; day?: number }) {
  const s = useStore()
  const stop = s.stopMap[id]
  const dayNs = stop ? s.daysOfStop(id) : []
  const firstOpen = () => (day && dayNs.includes(day) ? day : s.todayN && dayNs.includes(s.todayN) ? s.todayN : dayNs.find(n => !s.nodesOf(n).some(x => x.chosen.length)) || dayNs[0] || 0)
  const [open, setOpen] = useState<number[]>(() => [firstOpen()].filter(Boolean))
  const [active, setActive] = useState<number>(() => firstOpen())
  const [findPins, setFindPins] = useState<{ key: string; pins: Pin[]; center?: Pt } | null>(null)
  const seen = useRef('')
  useEffect(() => {
    const k = id + ':' + (day || '') + ':' + dayNs.join(',')
    if (seen.current === k || !dayNs.length) return
    seen.current = k
    const f = firstOpen(); setOpen([f].filter(Boolean)); setActive(f)
  }, [id, day, dayNs.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const fin = s.finder && dayNs.includes(s.finder.day) ? s.finder : null
  const stay = stayOf(stop)
  const center = stop ? s.ptOf(stop) : null
  const shown = fin ? fin.day : active

  const scene: Scene | null = useMemo(() => {
    if (!stop) return null
    if (fin && findPins) return { key: findPins.key, pins: findPins.pins, center: findPins.center || center || undefined, zoom: 15 }
    const pins: Pin[] = []
    if (stay && hasPt(stay)) pins.push({ id: 'hotel', kind: 'hotel', lat: stay.lat, lng: stay.lng, title: 'Sleeping at ' + stay.name })
    const nodes = shown ? s.nodesOf(shown) : []
    let k = 0
    nodes.forEach(nd => { nd.chosen.forEach(x => { if (hasPt(x)) pins.push({ id: 's:' + x.key, kind: 'spot', lat: x.lat, lng: x.lng, label: String(++k), title: nd.label + ': ' + x.name, onClick: () => s.setFinder({ day: shown, slot: nd.slot }) }) }); nd.also.forEach(x => { if (hasPt(x)) pins.push({ id: 'c:' + x.key, kind: 'idea', lat: x.lat, lng: x.lng, title: nd.label + ', maybe: ' + x.name }) }) })
    if (!pins.length && center) pins.push({ id: 'c', kind: 'stop', lat: center.lat, lng: center.lng, label: String(s.stops.indexOf(stop) + 1), title: stop.city })
    const path = [...(stay && hasPt(stay) ? [{ lat: stay.lat, lng: stay.lng }] : []), ...nodes.flatMap(nd => nd.chosen).filter(hasPt).map(x => ({ lat: x.lat!, lng: x.lng! }))]
    return { key: 'days:' + id + ':' + shown + ':' + pins.length, pins, line: path.length > 1 ? path : undefined, center: center || undefined, zoom: 13 }
  }, [stop, fin, findPins, stay, shown, s.nodesOf, center, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)

  if (!stop) return <section className="canvas-page"><a className="back" href="#trip" onClick={e => { e.preventDefault(); s.go({ name: 'trip' }) }}><ArrowLeft size={16} aria-hidden />The trip</a><div className="empty"><p>{s.loading ? 'Loading…' : 'That stop isn’t on the route any more.'}</p></div></section>
  const ideas = s.placesOfStop(id)
  const toVote = s.uid ? ideas.filter(p => !p.votes?.[s.uid!]).length : 0
  const wanted = ideas.filter(p => isPicked(p)).length
  const pace = stop.pace || 'balanced'
  const ruleDraft = () => {
    const items = draftDays(stop, dayNs, s.live, s.weekdayOf, s.stops[s.stops.length - 1]?.id === id, PACE_N[pace])
    if (!items.length) { s.notify('Nothing to place yet. Say yes to a few spots first.'); s.setIdeasFor(id); return }
    s.setDraft({ stopId: id, items, by: 'rules' })
  }
  const toggle = (n: number) => { setOpen(o => (o.includes(n) ? o.filter(x => x !== n) : [...o, n])); setActive(n) }

  return <section className="canvas-page days-page">
    <nav className="stabs" aria-label="Stops">
      {s.stops.map((st, i) => { const d = s.stopDates(st.id); const peer = s.peers.find(p => !p.you && p.stop === st.id); return <a key={st.id} href={'#days/' + st.id} className={st.id === id ? 'on' : ''} aria-current={st.id === id ? 'page' : undefined} onClick={e => { e.preventDefault(); s.go({ name: 'days', id: st.id }, false) }}>
        <b><i aria-hidden>{i + 1}</i>{st.city}{peer && <span className="avatar sm" title={peer.name + ' is here'}>{peer.name.slice(0, 1).toUpperCase()}</span>}</b>
        <span>{d ? fmtDay(d.from).replace(/^\w+, /, '') + ' to ' + fmtDay(d.to).replace(/^\w+, /, '') : s.daysOfStop(st.id).length + (s.daysOfStop(st.id).length === 1 ? ' day' : ' days')}</span>
      </a> })}
    </nav>
    <div className="pace6" data-pace={pace}>
      <p className="p6-h sm">How full should {stop.city} days be?</p>
      <div className="pace6-r" role="group" aria-label={'Pace in ' + stop.city}>
        {(['relaxed', 'balanced', 'packed'] as const).map(k => <button key={k} type="button" className={'cchip' + (pace === k ? ' on' : '')} aria-pressed={pace === k} disabled={!s.canEdit} onClick={() => { if (s.guard() && pace !== k) void s.setStop(id, { pace: k }, 'pace') }}>{PACE_WORD[k]}{pace === k && <Check size={13} strokeWidth={3} aria-hidden />}</button>)}
        <button type="button" className="btn pri sm" disabled={!s.canEdit} onClick={ruleDraft}>Draft these days</button>
      </div>
      <p className="g-sub small">{pace === 'relaxed' ? 'One thing a day, and the rest open.' : pace === 'packed' ? 'Up to three things a day.' : 'Two things a day, plus meals.'}{stayOf(stop) ? ' Staying at ' + stayOf(stop)!.name + '.' : ''}</p>
    </div>
    <div className="spots-strip" data-spots>
      <button type="button" className="spots-main" onClick={() => s.setIdeasFor(id)} aria-label={'Spots in ' + stop.city}>
        <Lightbulb size={18} aria-hidden />
        <span><b>Spots in {stop.city}</b><small>{ideas.length ? ideas.length + ' saved' + (wanted ? ' · ' + wanted + ' you both want' : '') : 'Nothing saved here yet'}</small></span>
      </button>
      {toVote > 0 && <button type="button" className="btn pri sm" onClick={() => s.setDeck({ stop: id })}>{toVote} to vote on</button>}
      <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => s.setCapture({ city: stop.city })}><Plus size={14} aria-hidden />Save a spot</button>
    </div>
    <DraftPreview stop={stop} />
    {!dayNs.length && <div className="empty"><p>No days here yet. Give {stop.city} a night on the trip page.</p></div>}
    <div className="dayl">{dayNs.map(n => <DayCard key={n} stop={stop} n={n} open={open.includes(n)} toggle={() => toggle(n)} />)}</div>
    <p className="g-sub small days-hint">Tap any part of a day to find a spot for it. Everything here is optional.</p>
    {fin && <Finder key={fin.day + fin.slot} stop={stop} day={fin.day} slot={fin.slot} onPins={setFindPins} />}
  </section>
}
