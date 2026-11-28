import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { AWAJI, BIWA, FUJI, HONSHU, KYUSHU, SADO, SHIKOKU, land, placeLabels, projector, relax, smooth } from '../lib/geo'
import type { Node } from '../lib/geo'
import { CANDS, candOf, coreFor, legShort } from '../lib/expert'
import { leg } from '../lib/rules'
import { nightsOf } from '../lib/plan'

/* The big picture: a schematic of Honshu with your stops as stations on a line. */
export default function TripMap() {
  const s = useStore()
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(720)
  const [sel, setSel] = useState<string | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setW(Math.max(280, Math.round(el.clientWidth)))
    fit()
    let ro: ResizeObserver | null = null
    try { ro = new ResizeObserver(fit); ro.observe(el) } catch { addEventListener('resize', fit) }
    return () => { ro?.disconnect(); removeEventListener('resize', fit) }
  }, [])
  const small = w < 520
  const h = Math.round(w / (small ? 1.42 : 1.9))   // a schematic for when there is no Maps key
  const proj = useMemo(() => projector(w, h), [w, h])
  const shapes = useMemo(() => ({
    honshu: land(HONSHU, proj, 0.55), shikoku: land(SHIKOKU, proj), kyushu: land(KYUSHU, proj), awaji: land(AWAJI, proj), sado: land(SADO, proj), biwa: land(BIWA, proj),
  }), [proj])

  const stops = s.stops
  const core = coreFor(s.trip.length, s.avail)
  const lc = (x: string) => x.toLowerCase()
  const stopOfCity = (c: string) => stops.find(x => lc(x.city) === lc(c))
  const hostOfSide = (c: string) => stops.find(x => (x.sideTrips || []).some(t => lc(t) === lc(c)))

  type Mark = { key: string; city: string; lon: number; lat: number; role: 'stop' | 'side' | 'cand'; n?: number }
  const marks: Mark[] = useMemo(() => {
    const out: Mark[] = []
    const seen = new Set<string>()
    stops.forEach((st, i) => { const c = candOf(st.city); if (c) { out.push({ key: st.city, city: st.city, lon: c.lon, lat: c.lat, role: 'stop', n: i + 1 }); seen.add(lc(st.city)) } })
    CANDS.forEach(c => { if (!seen.has(lc(c.city))) out.push({ key: c.city, city: c.city, lon: c.lon, lat: c.lat, role: hostOfSide(c.city) ? 'side' : 'cand' }) })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops])

  const layout = useMemo(() => {
    const R = { stop: small ? 11 : 13, side: small ? 5.5 : 6.5, cand: small ? 4.5 : 5.5 }
    const nodes: Node[] = marks.map(m => { const [x, y] = proj(m.lon, m.lat); return { key: m.key, x, y, x0: x, y0: y, r: R[m.role] } })
    const moved = relax(nodes, small ? 3 : 5)
    const at: Record<string, Node> = {}
    moved.forEach(n => { at[n.key] = n })
    /* Train-time pills go down first so the names keep clear of them. */
    const pills: { key: string; x: number; y: number; w: number; t: string; title: string }[] = []
    stops.slice(0, -1).forEach((st, i) => {
      const a = at[st.city], b = at[stops[i + 1].city], t = legShort(st.city, stops[i + 1].city)
      if (!a || !b || !t || Math.hypot(a.x - b.x, a.y - b.y) < (small ? 74 : 70)) return
      pills.push({ key: st.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: t.length * 6.2 + 12, t, title: st.city + ' to ' + stops[i + 1].city + ': ' + (leg(st.city, stops[i + 1].city) || '') })
    })
    /* Two pills on top of each other (out and back along the same track): nudge them apart. */
    pills.forEach((p, i) => pills.slice(0, i).forEach(q => { if (Math.abs(p.x - q.x) < (p.w + q.w) / 2 && Math.abs(p.y - q.y) < 19) { p.y = q.y + 20 } }))
    const labels = placeLabels(marks.map(m => {
      const stop = m.role === 'stop'
      const fs = stop ? (small ? 11.5 : 13) : (small ? 9.5 : 11)
      const prefer = /Tokyo|Kawaguchiko|Kinosaki|Kyoto|Himeji|Hiroshima/.test(m.city) ? 1 : /Kobe/.test(m.city) ? 5 : /Nara/.test(m.city) ? 4 : 0
      const base = candOf(m.city)?.kind === 'base'
      return { key: m.key, x: at[m.key].x, y: at[m.key].y, r: at[m.key].r, w: (m.city.length + (stop ? 3 : 0)) * fs * 0.6 + 4, h: fs + 2, prefer, rank: stop ? 0 : base ? 1 : 2 }
    }).sort((a, b) => a.rank - b.rank || b.r - a.r), { w, h }, pills.map(p => ({ x: p.x - p.w / 2, y: p.y - 9, w: p.w, h: 18 })))
    return { at, labels, pills }
  }, [marks, proj, small, w, h, stops])

  const line = stops.map(st => layout.at[st.city]).filter(Boolean)
  const routeD = line.length > 1 ? smooth(line.map(n => [n.x, n.y] as [number, number]), false, 0.6) : ''
  const sel0 = sel ? CANDS.find(c => c.city === sel) : null
  const edge = (city: string, out: boolean) => {
    const n = layout.at[city]
    if (!n) return null
    const east = (candOf(city)?.lon || 0) > 137.5
    const to: [number, number] = east ? [w + 6, n.y + (out ? 46 : 22)] : [n.x - (out ? 30 : 8), h + 6]
    const mid: [number, number] = east ? [(n.x + to[0]) / 2, n.y + (out ? 44 : 4)] : [n.x - (out ? 34 : 2), (n.y + to[1]) / 2]
    return { d: `M${n.x},${n.y}Q${mid[0]},${mid[1]} ${to[0]},${to[1]}`, lx: east ? w - 8 : to[0] + 8, ly: east ? to[1] - 7 : h - 9, anchor: east ? 'end' as const : 'start' as const }
  }
  const flyIn = stops.length ? edge(stops[0].city, false) : null
  const flyOut = stops.length > 1 ? edge(stops[stops.length - 1].city, true) : null
  const others = s.peers.filter(p => !p.you && p.stop && p.stop !== 'trip')
  const ideasIn = (city: string) => s.live.filter(p => lc(p.city) === lc(city)).length

  return <div className="map-card" ref={box}>
    <svg className="map" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="group" aria-label={stops.length ? 'Map of your route: ' + stops.map(x => x.city).join(', ') : 'Map of places you could visit'}>
      <defs>
        <pattern id="sea" width="26" height="12" patternUnits="userSpaceOnUse"><path d="M0 9 Q6.5 5 13 9 T26 9" className="wave" /></pattern>
        <filter id="lift" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#1d2b57" floodOpacity=".10" /></filter>
      </defs>
      <rect width={w} height={h} className="sea" />
      <rect width={w} height={h} fill="url(#sea)" />
      <g filter="url(#lift)">
        <path d={shapes.kyushu} className="land far" />
        <path d={shapes.shikoku} className="land far" />
        <path d={shapes.honshu} className="land" />
        <path d={shapes.awaji} className="land" />
        <path d={shapes.sado} className="land far" />
      </g>
      <path d={shapes.biwa} className="lake" />
      {(() => { const [fx, fy] = proj(FUJI[0], FUJI[1]); return <g className="fuji" aria-hidden><path d={`M${fx - 9},${fy + 5}L${fx - 2.5},${fy - 6}Q${fx},${fy - 7.5} ${fx + 2.5},${fy - 6}L${fx + 9},${fy + 5}Z`} /><path className="snow" d={`M${fx - 4.4},${fy - 2.8}L${fx - 2.5},${fy - 6}Q${fx},${fy - 7.5} ${fx + 2.5},${fy - 6}L${fx + 4.4},${fy - 2.8}L${fx + 2},${fy - 4}L${fx},${fy - 2.6}L${fx - 2},${fy - 4}Z`} /></g> })()}
      {!small && <g className="sea-name" aria-hidden>
        <text x={proj(134.2, 36.75)[0]} y={proj(134.2, 36.75)[1]}>SEA OF JAPAN</text>
        <text x={proj(137.4, 33.55)[0]} y={proj(137.4, 33.55)[1]}>PACIFIC OCEAN</text>
      </g>}

      {flyIn && <path d={flyIn.d} className="fly" />}
      {flyOut && <path d={flyOut.d} className="fly" />}
      {flyIn && !small && <text className="fly-t" x={flyIn.lx} y={flyIn.ly} textAnchor={flyIn.anchor}>{'✈ arrive'}</text>}
      {flyOut && !small && <text className="fly-t" x={flyOut.lx} y={flyOut.ly} textAnchor={flyOut.anchor}>{'home ✈'}</text>}

      {marks.map(m => { const n = layout.at[m.key]; return Math.hypot(n.x - n.x0, n.y - n.y0) > 5 ? <g key={'l' + m.key} className="lead" aria-hidden><line x1={n.x0} y1={n.y0} x2={n.x} y2={n.y} /><circle cx={n.x0} cy={n.y0} r={1.8} /></g> : null })}
      {marks.filter(m => m.role === 'side').map(m => { const host = hostOfSide(m.city); const a = host && layout.at[host.city], b = layout.at[m.key]; return a && b ? <line key={m.key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="spur" /> : null })}
      {routeD && <path d={routeD} className="route-bg" />}
      {routeD && <path d={routeD} className="route" />}
      {layout.pills.map(p => <g key={p.key} className="leg-t" transform={`translate(${p.x},${p.y})`}><title>{p.title}</title><rect x={-p.w / 2} y={-9} width={p.w} height={18} rx={9} /><text y={3.6} textAnchor="middle">{p.t}</text></g>)}

      {marks.slice().sort((a, b) => (a.role === 'stop' ? 1 : 0) - (b.role === 'stop' ? 1 : 0)).map(m => {
        const n = layout.at[m.key], l = layout.labels[m.key]
        const st = m.role === 'stop' ? stopOfCity(m.city) : undefined
        const both = false, any = false
        const sug = !stops.length && (core.stops.some(([c]) => c === m.city) || core.sides.includes(m.city))
        const base = candOf(m.city)?.kind === 'base'
        const cls = 'mk ' + m.role + (stops.length && m.role === 'cand' ? ' off' : '') + (sel === m.city ? ' sel' : '') + (both ? ' both' : any ? ' any' : '') + (sug ? ' sug' : '')
        const peer = st ? others.find(p => p.stop === st.id) : undefined
        const nn = st ? nightsOf(st) : 0
        const fs = m.role === 'stop' ? (small ? 11.5 : 13) : (small ? 9.5 : 11)
        const label = m.role === 'stop' ? m.city + ', stop ' + m.n + ', ' + nn + (nn === 1 ? ' night' : ' nights') : m.city + (m.role === 'side' ? ', day trip' : any ? ', picked' : ', not on the route')
        return <g key={m.key} className={cls} style={{ transform: `translate(${n.x}px,${n.y}px)` }} tabIndex={0} role="button" aria-label={label}
          onClick={() => (st ? s.go({ name: 'stop', id: st.id }) : setSel(sel === m.city ? null : m.city))}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (st) s.go({ name: 'stop', id: st.id }); else setSel(sel === m.city ? null : m.city) } }}>
          <circle r={Math.max(n.r + 5, 11)} className="hit" />
          {(both || (sug && !any)) && <circle r={n.r + 4.5} className="halo" />}
          {m.role === 'side' ? <rect className="dot" x={-n.r * 0.8} y={-n.r * 0.8} width={n.r * 1.6} height={n.r * 1.6} rx={1.5} transform="rotate(45)" /> : <circle r={n.r} className="dot" />}
          {m.role === 'stop' && <text className="num" y={small ? 4 : 4.6} textAnchor="middle">{m.n}</text>}
          {!(m.role !== 'stop' && !base && l.clash > (small ? 6 : 60) && sel !== m.city) && <g transform={`translate(${l.x - n.x},${l.y - n.y})`}>
            <text className="nm" textAnchor={l.anchor} y={fs * 0.82} style={{ fontSize: fs }}>{m.city}{m.role === 'stop' && <tspan className="nn" dx={4}>{nn}n</tspan>}</text>
          </g>}
          {peer && <g className="peer" transform={`translate(${n.r - 1},${-n.r + 1})`}><circle r={8} /><text y={3.4} textAnchor="middle">{peer.name.slice(0, 1).toUpperCase()}</text><title>{peer.name + ' is looking at ' + m.city}</title></g>}
        </g>
      })}
    </svg>
    {sel0 && <div className="map-pop" role="status">
      <div>
        <b>{sel0.city}</b><span className="mp-n">{sel0.nightsText}</span>
        <p>{sel0.vibe}. {ideasIn(sel0.city) ? ideasIn(sel0.city) + (ideasIn(sel0.city) === 1 ? ' spot' : ' spots') + ' on your list.' : ''}</p>
      </div>
      {hostOfSide(sel0.city)
          ? <button type="button" className="btn sm" disabled={!s.canEdit} onClick={() => { s.removeCity(sel0.city); setSel(null) }}>Remove day trip</button>
          : <button type="button" className="btn sm pri" disabled={!s.canEdit} onClick={() => { s.addStop(sel0.city); setSel(null) }}>Add to the trip</button>}
      <button type="button" className="icon-btn sm" aria-label="Close" onClick={() => setSel(null)}>×</button>
    </div>}
    {!stops.length && !sel0 && <p className="map-hint">{s.loading ? 'Loading your trip…' : 'Every dot is a place you could go. Tap one to see it.'}</p>}
  </div>
}
