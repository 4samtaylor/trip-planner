/* A small picture of the route: the stops in their real positions, joined by one line. With `draw`, the line is drawn
   stop to stop and each pin pops in as the line reaches it. */
import type { MiniStop } from '../lib/trips'

export default function MiniRoute({ stops, draw, numbers, className, label }: { stops: MiniStop[]; draw?: boolean; numbers?: boolean; className?: string; label?: string }) {
  const W = 200, H = 110, pad = numbers ? 20 : 12
  const has = stops.filter(s => typeof s.lat === 'number' && typeof s.lng === 'number')
  let pts: [number, number][]
  if (has.length === stops.length && stops.length > 1) {
    const lats = has.map(s => s.lat!), lngs = has.map(s => s.lng!)
    const kx = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180)
    const x0 = Math.min(...lngs) * kx, x1 = Math.max(...lngs) * kx, y0 = Math.min(...lats), y1 = Math.max(...lats)
    const sc = Math.min((W - pad * 2) / Math.max(x1 - x0, 0.0001), (H - pad * 2) / Math.max(y1 - y0, 0.0001))
    const ox = (W - (x1 - x0) * sc) / 2, oy = (H - (y1 - y0) * sc) / 2
    pts = has.map(s => [ox + (s.lng! * kx - x0) * sc, H - oy - (s.lat! - y0) * sc])
  } else {
    /* No coordinates: a gentle wave, so a trip still has a shape. */
    const n = Math.max(stops.length, 1)
    pts = stops.map((_, i) => [n === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (n - 1), H / 2 + (n === 1 ? 0 : Math.sin(i * 1.9) * (H / 5))])
  }
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')
  const n = pts.length
  return <svg className={'mroute' + (draw ? ' draw' : '') + (className ? ' ' + className : '')} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label || (stops.length ? 'Route: ' + stops.map(s => s.city).join(', ') : 'No stops yet')} preserveAspectRatio="xMidYMid meet">
    {n > 1 && <path className="mini-halo" d={d} pathLength={1} />}
    {n > 1 && <path className="mini-line" d={d} pathLength={1} />}
    {pts.map((p, i) => <g key={i} className="mini-pin" style={{ ['--d' as any]: (n > 1 ? (i / (n - 1)) * 900 : 0) + 'ms' }} transform={`translate(${p[0].toFixed(1)} ${p[1].toFixed(1)})`}>
      <circle r={numbers ? 8 : 5} />
      {numbers && <text y="3.2" textAnchor="middle">{i + 1}</text>}
    </g>)}
    {!n && <text className="mini-none" x={W / 2} y={H / 2 + 4} textAnchor="middle">Your route will draw here</text>}
  </svg>
}
