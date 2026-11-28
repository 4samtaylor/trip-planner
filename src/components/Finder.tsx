/* The spot finder: tap a part of the day and see what's good nearby, with your hotel on the map.
   Your own saved ideas come first, then the best of what Google knows within a short walk. */
import { useEffect, useMemo, useState } from 'react'
import { BedDouble, Check, ExternalLink, Images, MapPin, Plus, Search, X } from 'lucide-react'
import { useStore } from '../store'
import { useFocusPin } from './LiveMap'
import type { Pin } from './LiveMap'
import { MiniVote, Photos, Rating, VoteDots } from './ui'
import type { Photo } from '../lib/gmaps'
import { SLOTS, slotFind, slotLabel, weighted } from '../lib/expert'
import type { FindChip } from '../lib/expert'
import { stayOf } from '../lib/plan'
import { consensus, voteOf } from '../lib/logic'
import { hasPt, km, walkText } from '../lib/geo'
import type { Pt } from '../lib/geo'
import { mapsLink, nearby, openAt, placeDetails, placePhotos, textSearch } from '../lib/gmaps'
import { closedOn } from '../lib/rules'
import { fmtDay } from '../lib/dates'
import type { Place, Slot, Spot, Stop } from '../lib/types'

type Sort = 'top' | 'near' | 'popular'
const SORTS: [Sort, string][] = [['top', 'Top rated'], ['near', 'Closest'], ['popular', 'Popular']]
const clock = (m: number) => { const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm') }

function SpotDetail({ spot, city, slot, onAdd, onPick, weekday, onMore }: { spot: Spot; city: string; slot: Slot; onAdd: (s: Spot) => void; onPick: (s: Spot) => void; weekday: number | null; onMore: (s: Spot) => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const [more, setMore] = useState<Spot | null>(null)
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; if (g && spot.placeId) placeDetails(g, spot.placeId).then(d => { if (on) { setMore(d); onMore(d) } }).catch(() => {}); return () => { on = false } }, [g, spot.placeId])
  const full = { ...spot, ...(more || {}) }
  const today = weekday != null && full.hours ? full.hours[(weekday + 6) % 7] : null
  const showPhotos = async () => { if (!g || !spot.placeId) return; setBusy(true); try { setPhotos(await placePhotos(g, spot.placeId)) } catch { setPhotos([]) } finally { setBusy(false) } }
  const label = slotLabel(slot)
  return <div className="fd" data-detail={spot.placeId}>
    {full.address && <p className="hd-a"><MapPin size={14} aria-hidden />{full.address}</p>}
    {full.hours ? <details className="fd-hours"><summary>{today || 'Opening hours'}</summary><ul>{full.hours.map(h => <li key={h}>{h}</li>)}</ul></details> : more ? null : spot.placeId && g ? <p className="muted small">Checking opening hours…</p> : null}
    <p className="hd-links">
      <a href={mapsLink(full, city)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden />Open in Google Maps</a>
      {g && spot.placeId && !photos && <button type="button" className="link" disabled={busy} onClick={showPhotos}><Images size={14} aria-hidden />{busy ? 'Loading…' : 'Photos'}</button>}
    </p>
    {photos && <Photos list={photos} name={spot.name} />}
    <div className="g-actions">
      <button type="button" className="btn pri" disabled={!s.canEdit} onClick={() => onPick(full)}><Check size={15} aria-hidden />Pick it</button>
      <button type="button" className="btn" disabled={!s.canEdit} onClick={() => onAdd(full)}><Plus size={15} aria-hidden />Add to {label}</button>
    </div>
  </div>
}

export default function Finder({ stop, day, slot, onPins }: { stop: Stop; day: number; slot: Slot; onPins: (p: { key: string; pins: Pin[]; center?: Pt } | null) => void }) {
  const s = useStore()
  const g = s.maps.status === 'ready' ? s.maps.g : null
  const focusPin = useFocusPin()
  const find = useMemo(() => slotFind(slot, s.japan), [slot, s.japan])
  const nodes = s.nodesOf(day)
  const node = nodes.find(n => n.slot === slot)!
  const stay = stayOf(stop)
  /* What sits either side of this part of the day, so you can pick with the rest of the day in mind. */
  const around = useMemo(() => {
    const i = nodes.findIndex(n => n.slot === slot)
    const say = (n?: typeof nodes[number]) => (n && n.chosen.length ? n.label.toLowerCase() + ' at ' + n.chosen[0].name : '')
    return { before: say(nodes.slice(0, i).reverse().find(n => n.chosen.length)), after: say(nodes.slice(i + 1).find(n => n.chosen.length)) }
  }, [nodes, slot])
  /* Start from where you'll be: the spot before this one, or the hotel, or the middle of town. */
  const anchor = useMemo(() => {
    const before = nodes.slice(0, SLOTS.findIndex(x => x.id === slot)).reverse().flatMap(n => n.chosen.slice().reverse()).find(hasPt)
    if (before) return { name: before.name, pt: { lat: before.lat!, lng: before.lng! }, hotel: false }
    if (stay && hasPt(stay)) return { name: stay.name, pt: { lat: stay.lat, lng: stay.lng }, hotel: true }
    const c = s.ptOf(stop)
    return c ? { name: 'the centre of ' + stop.city, pt: c, hotel: false } : null
  }, [nodes, slot, stay, stop, s.ptOf]) // eslint-disable-line react-hooks/exhaustive-deps
  const [wide, setWide] = useState(false)
  const [sort, setSort] = useState<Sort>('top')
  const [chip, setChip] = useState<FindChip | null>(null)
  const [q, setQ] = useState(''), [asked, setAsked] = useState('')
  const [list, setList] = useState<Spot[] | null>(null)
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [byName, setByName] = useState('')
  const [known, setKnown] = useState<Record<string, Spot>>({})   // opening hours we've looked up this visit
  const radius = wide ? 2000 : 800
  const aKey = anchor ? anchor.pt.lat.toFixed(4) + ',' + anchor.pt.lng.toFixed(4) : ''

  useEffect(() => {
    if (!g || !anchor) { setList(null); return }
    let on = true
    setBusy(true); setFailed(false)
    const run = asked ? textSearch(g, { query: asked, center: anchor.pt, radius: Math.max(radius, 1500) })
      : chip?.text ? textSearch(g, { query: chip.text + ' in ' + stop.city, center: anchor.pt, radius })
      : nearby(g, { center: anchor.pt, radius, types: chip?.types || find.types, anyType: !chip?.types && find.anyType })
    run.then(r => { if (on) setList(r) }).catch(() => { if (on) { setList([]); setFailed(true) } }).finally(() => { if (on) setBusy(false) })
    return () => { on = false }
  }, [g, aKey, radius, chip, asked, find, stop.city]) // eslint-disable-line react-hooks/exhaustive-deps

  const weekday = s.weekdayOf(day)
  const dist = (x: Spot) => (anchor && hasPt(x) ? km(anchor.pt, x) : 99)
  const sorted = useMemo(() => (list || []).slice().sort((a, b) => (sort === 'near' ? dist(a) - dist(b) : sort === 'popular' ? (b.ratings || 0) - (a.ratings || 0) : weighted(b) - weighted(a))), [list, sort, aKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const here = new Set([...node.chosen, ...node.also].map(x => x.placeId || x.idea?.id).filter(Boolean) as string[])
  const ideas = useMemo(() => s.placesOfStop(stop.id).filter(p => find.ideaTypes.includes(p.type) && consensus(p) !== 'out' && voteOf(p, s.uid) !== 'pass' && !(p.day === day && p.slot === slot))
    .sort((a, b) => Number(!!a.day) - Number(!!b.day) || (a.order ?? 0) - (b.order ?? 0)).slice(0, 8), [s.placesOfStop, stop.id, find, s.uid, day, slot]) // eslint-disable-line react-hooks/exhaustive-deps

  /* Tell the map what to show: the hotel, where you're starting from, and the numbered results. */
  const sig = sorted.map(x => x.placeId).join(',') + '|' + sel
  useEffect(() => {
    const pins: Pin[] = []
    if (stay && hasPt(stay)) pins.push({ id: 'hotel', kind: 'hotel', lat: stay.lat, lng: stay.lng, title: 'Your hotel: ' + stay.name })
    if (anchor && !anchor.hotel) pins.push({ id: 'anchor', kind: anchor.name.startsWith('the centre') ? 'stop' : 'spot', lat: anchor.pt.lat, lng: anchor.pt.lng, title: anchor.name, label: anchor.name.startsWith('the centre') ? '•' : undefined })
    sorted.forEach((x, i) => { if (hasPt(x)) pins.push({ id: 'r:' + x.placeId, kind: 'result', lat: x.lat, lng: x.lng, label: String(i + 1), title: x.name, active: sel === x.placeId, onClick: () => setSel(x.placeId || null) }) })
    ideas.forEach(p => { if (hasPt(p)) pins.push({ id: 'i:' + p.id, kind: 'idea', lat: p.lat, lng: p.lng, title: p.name + ', from your spots' }) })
    onPins({ key: 'find:' + day + slot + aKey + radius + (chip?.label || '') + asked + (list ? list.length : 'x'), pins, center: anchor?.pt })
  }, [sig, aKey, stay?.placeId, ideas.length, radius]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPins(null), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sel) focusPin('r:' + sel) }, [sel, focusPin])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') s.setFinder(null) }
    document.addEventListener('keydown', key)
    document.documentElement.dataset.finder = '1'
    return () => { document.removeEventListener('keydown', key); delete document.documentElement.dataset.finder }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const label = slotLabel(slot), d = s.dateOf(day)
  const add = (sp: Spot & { ideaId?: string }, pick: boolean) => { s.addCand(day, slot, sp, pick); if (pick) s.setFinder(null); else setSel(null) }
  const ideaSpot = (p: Place): Spot & { ideaId: string } => ({ ideaId: p.id, name: p.name, placeId: p.placeId, lat: p.lat, lng: p.lng, rating: p.rating, ratings: p.ratings, price: p.price, mapsUrl: p.mapsUrl, address: p.address, type: p.type })

  return <aside className="finder" role="region" aria-label={'Find a spot for ' + label.toLowerCase() + ' on day ' + day}>
    <header className="finder-h">
      <div><p className="g-kicker">Day {day}{d ? ' · ' + fmtDay(d) : ''} · {stop.city}</p><h2>{label}</h2></div>
      <button type="button" className="icon-btn" aria-label="Close the spot finder" onClick={() => s.setFinder(null)}><X size={20} /></button>
    </header>
    <div className="finder-b">
      {(around.before || around.after) && <p className="finder-around" data-around>{around.before ? 'After ' + around.before : ''}{around.before && around.after ? ' · ' : ''}{around.after ? 'Before ' + around.after : ''}</p>}
      {anchor && <p className="finder-from">{anchor.hotel ? <BedDouble size={15} aria-hidden /> : <MapPin size={15} aria-hidden />}<span>{anchor.hotel ? 'From your hotel, ' + anchor.name : 'From ' + anchor.name}</span></p>}

      {(node.chosen.length > 0 || node.also.length > 0) && <section className="finder-sec" aria-label="On this slot now">
        <h3>{node.chosen.length ? 'Your pick' : 'You’re deciding between'}</h3>
        <ul className="flist">
          {node.chosen.map(x => <li key={x.key} className="frow picked"><div className="frow-main"><span className="frow-t"><b>{x.name}</b><span><Rating s={x} /><small>Picked</small></span></span>
            <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => (x.idea && !x.cand ? s.schedule(x.idea, null, null) : s.pickCand(day, slot, null))}>Undo pick</button></div></li>)}
          {node.also.map(x => <li key={x.key} className="frow" data-cand={x.key}><div className="frow-main">
            <span className="frow-t"><b>{x.name}</b><span><Rating s={x} />{x.by && <small>{s.who(x.by)} added</small>}</span></span>
            <VoteDots votes={x.votes} />
            <MiniVote votes={x.votes} label={x.name} onVote={v => s.voteCand(day, slot, x.key, v)} />
            <button type="button" className="btn sm pri" disabled={!s.canEdit} onClick={() => { s.pickCand(day, slot, x.key); s.setFinder(null) }}>Pick</button>
            <button type="button" className="icon-btn sm" disabled={!s.canEdit} aria-label={'Remove ' + x.name} onClick={() => s.dropCand(day, slot, x.key)}><X size={15} /></button>
          </div></li>)}
        </ul>
      </section>}

      {ideas.length > 0 && <section className="finder-sec" aria-label="From your spots">
        <h3>From your spots</h3>
        <ul className="flist">{ideas.map(p => { const c = closedOn(p.id, weekday); return <li key={p.id} className="frow" data-idea={p.id}><div className="frow-main">
          <span className="frow-t"><b>{p.name}</b><span><small>{p.type}{p.city !== stop.city ? ' · ' + p.city : ''}{p.day ? ' · on Day ' + p.day : ''}{anchor && hasPt(p) ? ' · ' + walkText(anchor.pt, p) : ''}</small>{c && <small className="warn">{c.text.replace('. Check before going.', '')}</small>}</span></span>
          <VoteDots votes={p.votes} />
          <button type="button" className="btn sm" disabled={!s.canEdit || here.has(p.id)} onClick={() => add(ideaSpot(p), false)}>Add</button>
          <button type="button" className="btn sm pri" disabled={!s.canEdit} onClick={() => add(ideaSpot(p), true)}>Pick</button>
        </div></li> })}</ul>
      </section>}

      <section className="finder-sec" aria-label="Top nearby">
        <h3>{asked ? 'Results for “' + asked + '”' : 'Top nearby'}</h3>
        {g ? <>
          <form className="hsearch sm" onSubmit={e => { e.preventDefault(); setAsked(q.trim()); setChip(null); setSel(null) }}>
            <Search size={16} aria-hidden />
            <input value={q} onChange={e => { setQ(e.target.value); if (!e.target.value) setAsked('') }} placeholder={slot === 'lunch' || slot === 'dinner' ? 'Search: ramen, or a name' : 'Search by name or kind'} aria-label={'Search for ' + label.toLowerCase()} />
            {asked && <button type="button" className="icon-btn sm" aria-label="Clear search" onClick={() => { setQ(''); setAsked('') }}><X size={15} /></button>}
          </form>
          <div className="chips scroll" role="group" aria-label="Narrow it down">
            {find.chips.map(c => <button key={c.label} type="button" className={'chip' + (chip?.label === c.label ? ' on' : '')} aria-pressed={chip?.label === c.label} onClick={() => { setChip(chip?.label === c.label ? null : c); setAsked(''); setQ(''); setSel(null) }}>{c.label}</button>)}
          </div>
          <div className="finder-sort">
            <div className="segc" role="group" aria-label="Sort">{SORTS.map(([id, t]) => <button key={id} type="button" className={sort === id ? 'on' : ''} aria-pressed={sort === id} onClick={() => setSort(id)}>{t}</button>)}</div>
            <button type="button" className="link" aria-pressed={wide} onClick={() => setWide(!wide)}>{wide ? 'Within 2 km. Closer?' : 'Within 800 m. Look further?'}</button>
          </div>
          {!anchor ? <p className="tip">We don’t know where {stop.city} is on the map yet. Add it again from the map search to see what’s nearby.</p>
            : busy && !list ? <p className="muted pad">Looking around {anchor.name}…</p>
            : failed ? <p className="tip warn">The search didn’t answer. Try again in a moment.</p>
            : !sorted.length ? <p className="tip">Nothing within {wide ? '2 km' : '800 m'}. {wide ? 'Try a search instead.' : 'Try looking further.'}</p>
            : <ol className={'flist' + (busy ? ' busy' : '')}>{sorted.map((x, i) => {
              const open = sel === x.placeId, isOpen = openAt(known[x.placeId || ''] || x, weekday, find.minute)
              return <li key={x.placeId || x.name} className={'frow' + (open ? ' open' : '')} data-spot={x.placeId}>
                <div className="frow-main">
                  <span className="hrow-n" aria-hidden>{i + 1}</span>
                  <button type="button" className="frow-t" aria-expanded={open} onClick={() => setSel(open ? null : x.placeId || null)}>
                    <b>{x.name}</b>
                    <span><Rating s={x} /><small>{walkText(anchor.pt, x)}</small>{isOpen != null && <small className={isOpen ? 'ok' : 'warn'}>{isOpen ? 'Open at ' + clock(find.minute) : 'Closed at ' + clock(find.minute)}</small>}</span>
                  </button>
                  {here.has(x.placeId || '') ? <span className="tag ok">Added</span> : <button type="button" className="icon-btn add" disabled={!s.canEdit} aria-label={'Add ' + x.name + ' to ' + label} onClick={() => add(x, false)}><Plus size={18} /></button>}
                </div>
                {open && <SpotDetail spot={x} city={stop.city} slot={slot} weekday={weekday} onAdd={sp => add(sp, false)} onPick={sp => add(sp, true)} onMore={d => setKnown(k => (d.placeId && !k[d.placeId] ? { ...k, [d.placeId]: d } : k))} />}
              </li> })}</ol>}
        </> : <>
          <p className="tip">Nearby search needs a Google Maps key. You can still add a spot by name.</p>
          <form className="addrow" onSubmit={e => { e.preventDefault(); const t = byName.trim(); if (t) { add({ name: t }, false); setByName('') } }}>
            <input value={byName} onChange={e => setByName(e.target.value)} placeholder={'A place for ' + label.toLowerCase()} aria-label={'Add a place for ' + label.toLowerCase() + ' by name'} maxLength={120} />
            <button className="btn" disabled={!s.canEdit || !byName.trim()}>Add</button>
          </form>
        </>}
      </section>
    </div>
  </aside>
}
