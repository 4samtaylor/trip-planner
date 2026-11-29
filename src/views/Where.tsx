/* Where and Route: the user's interactive map. Each of you taps the places you'd love and sets the nights;
   then routes are cards you get in on, or change. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, GripVertical, Heart, Minus, Plus, Search, X } from 'lucide-react'
import { useStore } from '../store'
import type { Store } from '../store'
import { useFocusPin, useScene, SmallMap } from '../components/LiveMap'
import type { Pin, Scene } from '../components/LiveMap'
import ProposalCard, { DriftLine, Face, Fold } from '../components/Proposal'
import MiniRoute from '../components/MiniRoute'
import { FindSheet, routeScene, useFind } from './six'
import { CANDS, candOf } from '../lib/expert'
import { PLANNER, cityKeyOf, isIn, legsOf, plannerRoutes, routeDiff, routeNights, routeRemoves, sameRoute } from '../lib/decide'
import type { Leg6, Pick, Prop } from '../lib/decide'
import { useVisualHeight } from '../components/SearchSheet'
import { textSearch } from '../lib/gmaps'
import { km } from '../lib/geo'

type Cand = { key: string; name: string; lat: number; lng: number; vibe?: string; placeId?: string }
function useCands(): Cand[] {
  const s = useStore()
  return useMemo(() => s.japan ? CANDS.map(c => ({ key: cityKeyOf(c.city), name: c.city, lat: c.lat, lng: c.lon, vibe: c.vibe }))
      : (s.citiesCache || []).filter(c => typeof c.lat === 'number').slice(0, 12).map(c => ({ key: cityKeyOf(c.name), name: c.name, lat: c.lat, lng: c.lng, vibe: c.vibe, placeId: c.placeId })), [s.japan, s.citiesCache])
}
const vibeOf = (name: string, cands: Cand[]) => cands.find(c => c.name.toLowerCase() === name.toLowerCase())?.vibe || candOf(name)?.vibe || ''
const word = (n: number) => n + (n === 1 ? ' night' : ' nights')

export function NightsMeter({ used, total, label }: { used: number; total: number | null; label: string }) {
  const over = total != null && used > total
  const pct = total ? Math.min(100, (used / total) * 100) : Math.min(100, used * 8)
  return <div className={'nmeter' + (over ? ' over' : used === total ? ' full' : '')} role="img" aria-label={label + ': ' + used + (total != null ? ' of ' + total : '') + ' nights'}>
    <span className="nm-l">{label}</span><span className="nm-bar"><i style={{ width: pct + '%' }} /></span><b>{used}{total != null ? ' of ' + total : ''}</b>
  </div>
}

/* ---------------------------------------------------------------- Where */
export function WherePanel() {
  const s = useStore()
  const cands = useCands()
  const [sel, setSel] = useState<string | null>(null)
  const find = useFind()
  const focusPin = useFocusPin()
  const me = s.uid
  const mine = s.picksOf(me)
  const others = s.persons.filter(p => p.id !== me)
  const all = [...s.pickMap.values()]
  const myNights = Object.values(mine).reduce((a, p) => a + (Number(p.nights) || 0), 0)
  const pickOf = (c: { name: string; lat?: number; lng?: number; placeId?: string; vibe?: string; country?: string }): Pick => ({ name: c.name, ...(typeof c.lat === 'number' ? { lat: c.lat, lng: c.lng } : {}), ...(c.placeId ? { placeId: c.placeId } : {}), ...(c.country ? { country: c.country } : s.japan && candOf(c.name) ? { country: 'JP' } : {}), nights: s.suggestNights(c.name) })
  const add = (key: string, c: Parameters<typeof pickOf>[0], nights?: number) => { if (!s.guard()) return; s.setPick(key, { ...pickOf(c), ...(nights ? { nights } : {}) }); setSel(key) }

  /* Faint labels for places nobody picked yet; a ring per person on the ones somebody did. */
  const scene: Scene = useMemo(() => {
    const pins: Pin[] = []
    for (const c of cands) if (!s.pickMap.has(c.key)) pins.push({ id: 'cand:' + c.key, kind: 'cand', lat: c.lat, lng: c.lng, title: c.name + ', tap to add it', pill: c.name, onClick: () => add(c.key, c) })
    for (const e of all) {
      const p = e.pick
      const pt = typeof p.lat === 'number' ? { lat: p.lat, lng: p.lng! } : s.ptOf({ city: p.name })
      if (!pt) continue
      const n = mine[e.key]?.nights ?? e.nights[e.who[0]]
      pins.push({ id: 'pick:' + e.key, kind: 'pick', lat: pt.lat, lng: pt.lng, title: p.name + ': ' + e.who.map(x => (x === me ? 'you' : s.nameOf(x))).join(' and ') + (e.who.length === 1 && e.who[0] !== me ? ' wants it' : ' want it'), pill: p.name + ' · ' + n, rings: e.who.map(x => s.colorOf(x)), active: sel === e.key, focusZoom: 7, onClick: () => setSel(e.key) })
    }
    return { key: 'where', pins, center: s.japan ? { lat: 35.4, lng: 136.6 } : (s.trip.dest && typeof s.trip.dest.lat === 'number' ? { lat: s.trip.dest.lat, lng: s.trip.dest.lng! } : { lat: 25, lng: 10 }), zoom: s.japan ? 6 : 5,
      fallback: <MiniRoute className="t6-mini" stops={all.map(e => ({ city: e.pick.name, ...(typeof e.pick.lat === 'number' ? { lat: e.pick.lat, lng: e.pick.lng } : s.ptOf({ city: e.pick.name }) || {}) }))} label={all.length ? 'Places picked: ' + all.map(e => e.pick.name).join(', ') : 'No places picked yet'} /> }
  }, [cands, s.pickMap, mine, sel, s.japan, s.colorOf]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  useEffect(() => { if (sel) focusPin('pick:' + sel) }, [sel, focusPin])

  /* Places for non-curated destinations: one text search, cached on the trip for everyone. */
  const g = s.maps.status === 'ready' ? s.maps.g : null
  useEffect(() => {
    if (s.japan || s.citiesCache || !g || !s.canEdit || !s.trip.dest?.name) return
    let on = true
    const d = s.trip.dest
    void Promise.resolve().then(() => textSearch(g, { query: 'cities to visit in ' + d.name, type: 'locality', ...(typeof d.lat === 'number' ? { center: { lat: d.lat, lng: d.lng! }, radius: 50000 } : {}), max: 12 })).then(list => {
      if (!on || !list.length) return
      void s.write('cache/cities', { list: list.filter(x => typeof x.lat === 'number').slice(0, 12).map(x => ({ name: x.name, placeId: x.placeId, lat: x.lat, lng: x.lng })), at: Date.now() }, { create: true, stamp: false })
    }).catch(() => {})
    return () => { on = false }
  }, [s.japan, s.citiesCache, g, s.canEdit, s.trip.dest?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  const entry = sel ? s.pickMap.get(sel) : undefined
  const minePick = sel ? mine[sel] : undefined
  const keysBy = (id: string) => all.filter(e => e.who.includes(id)).map(e => e.key)
  const shared = s.pids.length > 1 ? all.filter(e => s.pids.every(x => e.who.includes(x))) : []
  const chip = (key: string, n?: number) => { const e = s.pickMap.get(key); if (!e) return null; return <button key={key} type="button" className={'cchip' + (sel === key ? ' on' : '')} aria-pressed={sel === key} onClick={() => setSel(key)} data-chip={e.pick.name}>{e.pick.name} <b>{n ?? mine[key]?.nights ?? e.nights[e.who[0]]}</b></button> }
  const suggestRoute = async () => {
    const legs: Leg6[] = s.orderLegs(Object.entries(mine).map(([k, p]) => ({ cityKey: k, name: p.name, ...(p.placeId ? { placeId: p.placeId } : {}), ...(typeof p.lat === 'number' ? { lat: p.lat, lng: p.lng } : {}), ...(p.country ? { country: p.country } : {}), nights: Math.max(1, Number(p.nights) || 1) })))
    const st = s.decOf('route')
    const same = [...st.open, ...(st.locked ? [st.locked] : [])].find(p => p.by === me && sameRoute(legsOf(p), legs))
    if (!same) await s.propose('route', { legs }, st.locked ? { parent: st.locked.id } : {})
    s.setStep('route')
  }
  const friend = others[0] ? s.nameOf(others[0].id) : ''

  return <div className="p6 where" data-panel="where">
    <div className="tray" data-tray={sel || ''}>
      {!entry ? <p className="tray-hint">{all.length ? 'Tap a place on the map to set its nights, or a faint name to add it.' : 'Tap the places you’d love.' + (friend ? ' ' + friend + ' sees them as you go.' : ' Invite a friend and they see them as you go.')}</p>
        : <>
          <div className="tray-t"><b>{entry.pick.name}</b>{vibeOf(entry.pick.name, cands) && <span> · {vibeOf(entry.pick.name, cands).toLowerCase()}</span>}<button type="button" className="icon-btn sm tray-x" aria-label="Close" onClick={() => setSel(null)}><X size={16} /></button></div>
          {minePick ? <div className="tray-row">
            <span className="step48">
              <button type="button" aria-label={'One night fewer in ' + entry.pick.name} disabled={!s.canEdit || minePick.nights <= 1} onClick={() => s.setPick(sel!, { ...minePick, nights: minePick.nights - 1 })}><Minus size={20} /></button>
              <b aria-live="polite" data-nights>{word(minePick.nights)}</b>
              <button type="button" aria-label={'One more night in ' + entry.pick.name} disabled={!s.canEdit || minePick.nights >= 14} onClick={() => s.setPick(sel!, { ...minePick, nights: minePick.nights + 1 })}><Plus size={20} /></button>
            </span>
            <button type="button" className="link danger" disabled={!s.canEdit} onClick={() => { s.setPick(sel!, null); setSel(null) }}>Remove</button>
          </div> : <div className="tray-row">
            <p className="tray-their">{entry.who.map(x => s.nameOf(x)).join(' and ')} {entry.who.length === 1 ? 'wants' : 'want'} {entry.pick.name} · {word(entry.nights[entry.who[0]])}</p>
            <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => add(sel!, entry.pick, entry.nights[entry.who[0]])}><Heart size={16} aria-hidden />I want this too</button>
          </div>}
          {minePick && entry.who.filter(x => x !== me).length > 0 && <p className="tray-their small">{entry.who.filter(x => x !== me).map(x => s.nameOf(x) + ' wants ' + word(entry.nights[x])).join(' · ')}</p>}
        </>}
      <NightsMeter used={myNights} total={s.avail} label="Your nights" />
    </div>

    <div className="byp" aria-label="By person">
      <p className="t6-k">By person</p>
      {shared.length > 0 && <div className="byp-r both"><span className="byp-n"><Heart size={13} fill="currentColor" aria-hidden />{s.pids.length === 2 ? 'Both' : 'Everyone'}</span><span className="byp-c">{shared.map(e => chip(e.key))}</span></div>}
      {s.persons.slice().sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : 0)).map(p => { const ks = keysBy(p.id).filter(k => !shared.some(e => e.key === k)); return <div key={p.id} className="byp-r" data-person={s.nameOf(p.id)}>
        <span className="byp-n"><Face id={p.id} size="sm" />{p.id === me ? 'You' : s.nameOf(p.id)}</span>
        <span className="byp-c">{ks.length ? ks.map(k => chip(k, s.pickMap.get(k)!.nights[p.id])) : <em className="muted">{p.id === me ? 'Nothing yet' : 'Nothing yet'}</em>}</span>
      </div> })}
      <button type="button" className="find-b" disabled={!s.canEdit} onClick={find.show}><Search size={16} aria-hidden />Somewhere else</button>
    </div>
    {find.open && <FindSheet label="Find a place" hint="A city, a town or a region" types={['locality', 'administrative_area_level_1', 'administrative_area_level_2']} input={find.input} onClose={find.close}
      onPick={sp => add(cityKeyOf(sp.name), { name: sp.name, lat: sp.lat, lng: sp.lng, placeId: sp.placeId, country: sp.country })} />}

    <div className="t6-cta"><button type="button" className="btn pri big" disabled={!s.canEdit || !Object.keys(mine).length} onClick={() => void suggestRoute()}>Suggest my route<ArrowRight size={18} aria-hidden /></button></div>
  </div>
}

/* ---------------------------------------------------------------- Route */
function RouteBody({ p }: { p: Prop }) {
  const s = useStore()
  const legs = legsOf(p)
  return <ol className="rbody">{legs.map((l, i) => <li key={l.cityKey}>{i > 0 && <i aria-hidden>→</i>}<b>{l.name}</b> <span>{l.nights}</span></li>)}{!legs.length && <li className="muted">No stops</li>}
    {s.japan ? null : null}</ol>
}
function RouteMeta({ p }: { p: Prop }) {
  const s = useStore()
  const legs = legsOf(p), n = routeNights(legs)
  const parent = p.parent ? s.props.find(x => x.id === p.parent) : null
  const diff = parent ? routeDiff(legsOf(parent), legs) : ''
  const locked = s.decisions.find(d => d.id === 'route')?.lock?.prop === p.id
  const gone = locked ? [] : routeRemoves(legs, s.stops)
  const spots = gone.reduce((a, st) => a + s.placesOfStop(st.id).length, 0)
  return <>{gone.length > 0 && <p className="rremove" data-removes>Removes {gone.map(x => x.city).join(' and ')}{spots ? ', keeps ' + (gone.length === 1 ? 'its ' : 'their ') + spots + (spots === 1 ? ' spot' : ' spots') : ''}.</p>}<p className="rmeta"><span className={!locked && s.avail === n ? 'ok' : ''}>{word(n)}{!locked && s.avail != null && n !== s.avail ? ' · trip is ' + s.avail : ''}{!locked && s.avail === n ? ' ✓' : ''}</span>{diff && !locked && <em className="rdiff">{diff}</em>}</p></>
}

/* The plan that stands: the card whose stops and nights are the stops as they are now. */
const sameStops = (legs: Leg6[], stops: { id: string; city: string; nights?: any }[]) => legs.length === stops.length && legs.every((l, i) => (l.cityKey === stops[i].id || l.name.toLowerCase() === stops[i].city.toLowerCase()) && Number(l.nights) === (Number(stops[i].nights) || 0))

/* The route locked at a different length than the trip: one tap to make the trip fit, or keep it as is. */
function NightsFit({ n }: { n: number }) {
  const s = useStore()
  const key = 'v6.keep.' + (s.tripKey || '') + '.nights.' + n + '-' + s.avail
  const [kept, setKept] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  const [busy, setBusy] = useState(false)
  if (s.avail == null || n === s.avail || n < 1 || kept || !s.canEdit) return null
  const start = typeof s.trip.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.trip.start) ? s.trip.start : ''
  const end = start ? new Date(Date.parse(start + 'T12:00:00Z') + n * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''
  const go = async () => { setBusy(true); try { await s.fitTrip(n) } finally { setBusy(false) } }
  return <div className="nfit" role="group" aria-label="Trip length" data-nights-fit>
    <p>The route is {n} nights, the trip is {s.avail}. <b>Make it {n} nights?</b></p>
    <div className="nfit-a">
      <button type="button" className="btn pri sm" disabled={busy} onClick={() => void go()} data-fit>{start ? 'Move end date to ' + end : 'Make it ' + n + ' nights'}</button>
      <button type="button" className="link" onClick={() => { setKept(true); try { localStorage.setItem(key, '1') } catch { /* fine */ } }}>Keep as is</button>
    </div>
  </div>
}

export function RoutePanel() {
  const s = useStore()
  const st = s.decOf('route')
  const [i, setI] = useState(0)
  const [edit, setEdit] = useState<{ base: Leg6[]; parent: string | null } | null>(null)
  const [people, setPeople] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const me = s.uid
  /* The planner's middle ground, once two people have picked. */
  const personal = useMemo(() => s.props.filter(p => p.dec === 'route' && p.by !== PLANNER && !p.retired).map(legsOf), [s.props])
  const planned = useMemo(() => plannerRoutes(s.picks, s.pids, s.orderLegs, legs => s.fitLegs(legs), personal), [s.picks, s.pids, s.orderLegs, s.fitLegs, personal])
  useEffect(() => { if (!st.locked) s.ensurePlanner('route', planned) }, [planned, st.locked]) // eslint-disable-line react-hooks/exhaustive-deps
  /* Reopened: the plan that stands, then the newest card from each person. Our picks and the rest wait under More options. */
  const reopened = !st.locked && s.decisions.some(d => d.id === 'route' && !d.lock)
  const standing = reopened ? st.open.find(p => sameStops(legsOf(p), s.stops)) || null : null
  const newest = reopened ? s.pids.map(id => st.open.filter(p => p.by === id && p !== standing).sort((a, b) => (b.at || 0) - (a.at || 0))[0]).filter((p): p is Prop => !!p).sort((a, b) => (b.at || 0) - (a.at || 0)) : []
  const cards = reopened ? [...(standing ? [standing] : []), ...newest] : (st.locked ? [st.locked, ...st.changes] : st.open).slice(0, 3)
  const rest = st.open.filter(p => !cards.includes(p))
  /* One "Our pick" per carousel: the first planner card says it, any other is just another idea. */
  const firstPick = cards.find(p => p.by === PLANNER)?.id
  const idx = Math.min(i, Math.max(0, cards.length - 1))
  const cur = cards[idx]
  useEffect(() => { if (i >= cards.length && cards.length) setI(0) }, [cards.length, i])
  /* Open on the card that is waiting on you, not on the plan you already know. Once, when the cards are first there. */
  const placed = useRef(false)
  useEffect(() => {
    if (placed.current || !cards.length) return
    placed.current = true
    const n = cards.findIndex(p => p.id !== st.locked?.id && p.by !== PLANNER && p.by !== me && !isIn(p, me))
    if (n > 0) { setI(n); requestAnimationFrame(() => { const el = track.current; if (el) el.scrollLeft = n * el.clientWidth }) }
  }, [cards.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const scene = useMemo(() => cur ? routeScene(s, legsOf(cur), { key: 'route:' + cur.id, color: s.colorOf(cur.by), locked: cur.id === st.locked?.id })
    : { key: 'route:none', pins: [], center: s.japan ? { lat: 35.4, lng: 136.6 } : { lat: 25, lng: 10 }, zoom: s.japan ? 6 : 2, fallback: <MiniRoute className="t6-mini" stops={[]} /> }, [cur, st.locked?.id, s.colorOf, s.japan]) // eslint-disable-line react-hooks/exhaustive-deps
  useScene(scene)
  /* Swiping the cards changes which route the map draws. */
  const onScroll = () => { const el = track.current; if (!el) return; const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); if (n !== idx && n >= 0 && n < cards.length) setI(n) }
  const goTo = (n: number) => { setI(n); const el = track.current; if (el) try { el.scrollTo({ left: n * el.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) } catch { el.scrollLeft = n * el.clientWidth } }
  const change = (p: Prop) => setEdit({ base: legsOf(p), parent: p.id })
  /* After Suggest this, the carousel moves to the new card once it is there. */
  const sent = useRef('')
  useEffect(() => { if (!sent.current) return; const n = cards.findIndex(p => p.id === sent.current); if (n >= 0) { sent.current = ''; requestAnimationFrame(() => goTo(n)) } }) // eslint-disable-line react-hooks/exhaustive-deps
  const solo = s.pids.length === 1
  const anyPicks = s.pickMap.size > 0

  return <div className="p6 route" data-panel="route">
    <DriftLine dec="route" />
    {!cards.length ? <div className="empty6">
      <p>{anyPicks ? 'No route yet. Suggest one from your places, or build one here.' : 'Pick a few places first, then suggest a route.'}</p>
      <div className="g-actions">{anyPicks ? <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => setEdit({ base: s.orderLegs([...s.pickMap.values()].filter(e => e.who.includes(me || '')).map(e => ({ cityKey: e.key, name: e.pick.name, lat: e.pick.lat, lng: e.pick.lng, nights: e.nights[me || ''] || 2 }))), parent: null })}>Build a route</button> : null}
        <button type="button" className={'btn' + (anyPicks ? '' : ' pri')} onClick={() => s.setStep('where')}>Go to Where</button></div>
    </div> : <>
      {st.locked && <NightsFit n={routeNights(legsOf(st.locked))} />}
      <div className="car-h">
        <button type="button" className="icon-btn" aria-label="Previous route" disabled={idx === 0} onClick={() => goTo(idx - 1)}><ChevronLeft size={20} /></button>
        <span aria-live="polite" data-car>{st.locked && idx === 0 ? 'The plan' : 'Route ' + (idx + 1) + ' of ' + cards.length}</span>
        <button type="button" className="icon-btn" aria-label="Next route" disabled={idx >= cards.length - 1} onClick={() => goTo(idx + 1)}><ChevronRight size={20} /></button>
      </div>
      <div className="car" ref={track} onScroll={onScroll}>
        {cards.map((p, k) => <div className="car-i" key={p.id} aria-hidden={k !== idx ? undefined : undefined}>
          <ProposalCard p={p} focus={k === idx} locked={p.id === st.locked?.id} solo={solo} title={p === standing ? 'The plan now' : p.label || null} pickWord={p.by === PLANNER && p.id !== firstPick ? 'Another idea' : undefined} meta={<RouteMeta p={p} />} onChange={() => change(p)}>
            <RouteBody p={p} />
          </ProposalCard>
        </div>)}
      </div>
      <Fold n={rest.length} label={reopened ? 'more options' : st.locked ? (rest.length === 1 ? 'other route' : 'other routes') : 'more'}>
        {rest.map(p => <ProposalCard key={p.id} p={p} solo={solo} title={p.label || null} pickWord={p.by === PLANNER ? 'Another idea' : undefined} meta={<RouteMeta p={p} />} onChange={() => change(p)}><RouteBody p={p} /></ProposalCard>)}
      </Fold>
    </>}
    {anyPicks && <div className="byp mini">
      <button type="button" className="byp-sum" aria-expanded={people} onClick={() => setPeople(!people)}><span className="t6-k">By person</span><span>{s.pids.length > 1 ? 'Both: ' + ([...s.pickMap.values()].filter(e => s.pids.every(x => e.who.includes(x))).map(e => e.pick.name).join(', ') || 'nothing yet') : [...s.pickMap.values()].map(e => e.pick.name).join(', ')}</span><ChevronRight size={16} style={{ transform: people ? 'rotate(90deg)' : undefined }} aria-hidden /></button>
      {people && s.persons.map(p => <div key={p.id} className="byp-r"><span className="byp-n"><Face id={p.id} size="sm" />{p.id === me ? 'You' : s.nameOf(p.id)}</span><span className="byp-c">{Object.values(s.picksOf(p.id)).map(x => <span key={x.name} className="cchip ro">{x.name} <b>{x.nights}</b></span>)}</span></div>)}
    </div>}
    {edit && <RouteEdit base={edit.base} parent={edit.parent} onClose={() => setEdit(null)} onSent={id => { sent.current = id }} />}
  </div>
}

/* ---------------------------------------------------------------- the edit sheet */
const draftKey = (s: Store) => 'v6.draft.' + (s.tripKey || '') + '.route'
export function RouteEdit({ base, parent, onClose, onSent }: { base: Leg6[]; parent: string | null; onClose: () => void; onSent?: (id: string) => void }) {
  const s = useStore()
  const box = useRef<HTMLDivElement>(null)
  useVisualHeight(box)
  const saved = useMemo<{ legs: Leg6[]; parent: string | null } | null>(() => { try { const v = JSON.parse(localStorage.getItem(draftKey(s)) || 'null'); return v && Array.isArray(v.legs) ? v : null } catch { return null } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [offer, setOffer] = useState(!!saved && !sameRoute(saved.legs, base))
  const [legs, setLegs] = useState<Leg6[]>(base)
  const [note, setNote] = useState('')
  const [drag, setDrag] = useState<{ i: number; dy: number; h: number } | null>(null)
  const find = useFind()
  const dirty = !sameRoute(legs, base)
  useEffect(() => { if (dirty) try { localStorage.setItem(draftKey(s), JSON.stringify({ legs, parent })) } catch { /* fine */ } }, [legs]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev } }, [])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !find.open) onClose() }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [find.open, onClose])
  const total = routeNights(legs)
  const set = (i: number, d: Partial<Leg6>) => setLegs(ls => ls.map((l, k) => (k === i ? { ...l, ...d } : l)))
  const move = (i: number, j: number) => setLegs(ls => { if (j < 0 || j >= ls.length || i === j) return ls; const n = ls.slice(); const [x] = n.splice(i, 1); n.splice(j, 0, x); return n })
  const addable = [...s.pickMap.values()].filter(e => !legs.some(l => l.cityKey === e.key))
  /* A place you add goes where it adds the least travel (never ahead of where you land), so the route does not double back. */
  const add = (l: Leg6) => setLegs(ls => {
    const pt = (x: Leg6) => (typeof x.lat === 'number' && typeof x.lng === 'number' ? { lat: x.lat, lng: x.lng } : null)
    const p = pt(l)
    if (!p || ls.length < 2 || ls.some(x => !pt(x))) return [...ls, l]
    let at = ls.length, best = km(pt(ls[ls.length - 1])!, p)
    for (let j = 1; j < ls.length; j++) { const a = pt(ls[j - 1])!, c = pt(ls[j])!; const extra = km(a, p) + km(p, c) - km(a, c); if (extra < best) { best = extra; at = j } }
    return [...ls.slice(0, at), l, ...ls.slice(at)]
  })
  const scene = useMemo(() => routeScene(s, legs, { key: 'edit:' + legs.map(l => l.cityKey).join(','), color: s.colorOf(s.uid) }), [legs]) // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    const id = await s.propose('route', { legs }, { parent, ...(note.trim() ? { note: note.trim() } : {}) })
    if (!id) return
    try { localStorage.removeItem(draftKey(s)) } catch { /* fine */ }
    onSent?.(id)
    onClose()
  }
  /* Drag a row by its handle. Arrow keys on the handle move it too. */
  const down = (i: number) => (e: React.PointerEvent) => { const row = (e.currentTarget as HTMLElement).closest('li') as HTMLElement; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* fine */ } setDrag({ i, dy: 0, h: row?.offsetHeight || 56 }); (e.currentTarget as any)._y = e.clientY }
  const mv = (e: React.PointerEvent) => { if (!drag) return; setDrag({ ...drag, dy: e.clientY - ((e.currentTarget as any)._y || e.clientY) }) }
  const up = () => { if (!drag) return; const j = Math.max(0, Math.min(legs.length - 1, drag.i + Math.round(drag.dy / drag.h))); move(drag.i, j); setDrag(null) }
  return createPortal(<div className="esheet" ref={box} role="dialog" aria-modal="true" aria-label="Change the route" data-edit-sheet>
    <div className="ssheet-top"><button type="button" className="icon-btn" aria-label="Back" onClick={onClose}><ArrowLeft size={22} /></button><b className="csheet-t">Your version of the route</b></div>
    <SmallMap scene={scene} className="es-map" />
    <div className="es-body">
      {offer && saved && <div className="es-offer" role="status"><span>Pick up your route edit?</span><button type="button" className="btn sm pri" onClick={() => { setLegs(saved.legs); setOffer(false) }}>Pick it up</button><button type="button" className="btn sm" onClick={() => { setOffer(false); try { localStorage.removeItem(draftKey(s)) } catch { /* fine */ } }}>Start fresh</button></div>}
      <NightsMeter used={total} total={s.avail} label="Nights" />
      <ol className="es-list">{legs.map((l, i) => <li key={l.cityKey} className={drag?.i === i ? 'drag' : ''} style={drag?.i === i ? { transform: 'translateY(' + drag.dy + 'px)' } : undefined} data-leg={l.name}>
        <button type="button" className="es-grip" aria-label={'Move ' + l.name + '. Drag, or use the arrow keys'} onPointerDown={down(i)} onPointerMove={mv} onPointerUp={up} onPointerCancel={() => setDrag(null)}
          onKeyDown={e => { if (e.key === 'ArrowUp') { e.preventDefault(); move(i, i - 1) } else if (e.key === 'ArrowDown') { e.preventDefault(); move(i, i + 1) } }}><GripVertical size={20} /></button>
        <span className="es-n">{i + 1}</span>
        <b className="es-c">{l.name}</b>
        <span className="step48 sm">
          <button type="button" aria-label={'One night fewer in ' + l.name} disabled={l.nights <= 1} onClick={() => set(i, { nights: l.nights - 1 })}><Minus size={18} /></button>
          <b>{l.nights}</b>
          <button type="button" aria-label={'One more night in ' + l.name} disabled={l.nights >= 14} onClick={() => set(i, { nights: l.nights + 1 })}><Plus size={18} /></button>
        </span>
        <button type="button" className="icon-btn sm" aria-label={'Remove ' + l.name} onClick={() => setLegs(ls => ls.filter((_x, k) => k !== i))}><X size={17} /></button>
      </li>)}</ol>
      <div className="es-add">
        <p className="t6-k">Add a place</p>
        <div className="byp-c">{addable.map(e => <button key={e.key} type="button" className="cchip" onClick={() => add({ cityKey: e.key, name: e.pick.name, ...(typeof e.pick.lat === 'number' ? { lat: e.pick.lat, lng: e.pick.lng } : {}), ...(e.pick.placeId ? { placeId: e.pick.placeId } : {}), ...(e.pick.country ? { country: e.pick.country } : {}), nights: e.nights[e.who[0]] || 2 })}><Plus size={13} aria-hidden />{e.pick.name}</button>)}
          <button type="button" className="cchip" onClick={find.show}><Search size={13} aria-hidden />Somewhere else</button></div>
      </div>
      <label className="fl es-note">A line about why (optional)<input value={note} onChange={e => setNote(e.target.value)} maxLength={140} placeholder="e.g. Kyoto gets 3 for the temples" /></label>
    </div>
    <div className="es-foot"><button type="button" className="btn pri big" disabled={!legs.length || !s.canEdit} onClick={() => void send()}>Suggest this</button></div>
    {find.open && <FindSheet label="Add a place" hint="A city, a town or a region" types={['locality', 'administrative_area_level_1', 'administrative_area_level_2']} input={find.input} onClose={find.close}
      onPick={sp => add({ cityKey: cityKeyOf(sp.name), name: sp.name, ...(typeof sp.lat === 'number' ? { lat: sp.lat, lng: sp.lng } : {}), ...(sp.placeId ? { placeId: sp.placeId } : {}), ...(sp.country ? { country: sp.country } : {}), nights: s.suggestNights(sp.name) })} />}
  </div>, document.body)
}
