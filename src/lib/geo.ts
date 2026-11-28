/* A hand-drawn schematic of central and western Honshu. Points are approximate lon/lat, good enough to be recognisable. */
export type LL = [number, number]

export const HONSHU: LL[] = [
  [130.92, 33.95], [131.25, 33.93], [131.57, 34.02], [131.8, 34.03], [132.1, 33.93], [132.22, 34.15], [132.45, 34.36], [132.57, 34.22],
  [132.92, 34.32], [133.2, 34.38], [133.4, 34.45], [133.75, 34.45], [133.95, 34.45], [134.0, 34.6], [134.38, 34.74], [134.68, 34.77],
  [135.0, 34.64], [135.2, 34.68], [135.42, 34.65], [135.35, 34.45], [135.15, 34.22], [135.15, 33.88], [135.37, 33.72], [135.76, 33.44],
  [136.0, 33.72], [136.2, 34.07], [136.87, 34.27], [136.9, 34.48], [136.52, 34.72], [136.65, 34.97], [136.85, 35.05], [136.92, 34.7],
  [136.97, 34.9], [137.22, 34.82], [137.33, 34.75], [137.02, 34.58], [137.6, 34.66], [138.22, 34.6], [138.4, 34.95], [138.52, 35.0],
  [138.7, 35.12], [138.87, 35.08], [138.77, 34.9], [138.85, 34.6], [138.97, 34.67], [139.12, 34.97], [139.08, 35.1], [139.17, 35.25],
  [139.55, 35.3], [139.63, 35.14], [139.68, 35.28], [139.65, 35.45], [139.78, 35.63], [140.1, 35.6], [139.9, 35.37], [139.82, 35.3],
  [139.83, 34.98], [139.9, 34.9], [140.1, 35.1], [140.32, 35.15], [140.45, 35.5], [140.87, 35.73], [140.63, 36.0], [140.6, 36.32],
  [140.67, 36.6], [140.97, 36.95], [141.0, 37.8], [141.05, 38.6],
  [139.5, 38.6], [139.05, 37.95], [138.55, 37.37], [138.25, 37.18], [137.86, 37.05], [137.4, 36.83], [137.22, 36.76], [137.0, 36.86],
  [137.05, 37.1], [137.33, 37.5], [136.9, 37.4], [136.72, 37.15], [136.77, 36.9], [136.6, 36.6], [136.3, 36.33], [136.13, 36.2],
  [135.97, 35.98], [136.07, 35.67], [135.75, 35.5], [135.35, 35.5], [135.22, 35.77], [135.0, 35.68], [134.82, 35.65], [134.23, 35.54],
  [133.75, 35.52], [133.33, 35.45], [133.3, 35.58], [132.63, 35.43], [132.5, 35.2], [132.07, 34.9], [131.83, 34.68], [131.4, 34.42],
  [131.18, 34.38], [130.87, 34.3],
]
export const SHIKOKU: LL[] = [
  [132.02, 33.35], [132.72, 33.85], [133.0, 34.07], [133.3, 33.97], [133.65, 34.13], [134.05, 34.35], [134.63, 34.23], [134.6, 34.05],
  [134.75, 33.85], [134.18, 33.25], [133.55, 33.5], [133.25, 33.38], [132.98, 32.73], [132.7, 32.92], [132.52, 33.22], [132.4, 33.45],
]
export const KYUSHU: LL[] = [
  [130.7, 33.93], [130.98, 33.85], [131.7, 33.65], [131.5, 33.3], [131.95, 32.95], [131.7, 32.2], [129.9, 32.2], [129.9, 33.45], [130.4, 33.62],
]
export const AWAJI: LL[] = [[135.02, 34.6], [134.95, 34.3], [134.75, 34.2], [134.68, 34.3], [134.88, 34.52]]
export const SADO: LL[] = [[138.52, 38.32], [138.57, 38.07], [138.45, 37.82], [138.22, 37.82], [138.32, 38.0], [138.25, 38.22]]
export const BIWA: LL[] = [[136.18, 35.5], [136.28, 35.32], [136.1, 35.12], [135.9, 34.98], [135.92, 35.15], [136.02, 35.3], [136.07, 35.48]]
export const FUJI: LL = [138.73, 35.36]

export const BOUNDS = { lon0: 131.5, lon1: 140.8, lat0: 33.2, lat1: 37.2 }
const KX = Math.cos((35.2 * Math.PI) / 180)

export type Proj = (lon: number, lat: number) => [number, number]
/* Fit the bounds inside w by h, centred. A taller box stretches north-south a little: it is a schematic, and the room helps crowded Kansai. */
export function projector(w: number, h: number): Proj {
  const gw = (BOUNDS.lon1 - BOUNDS.lon0) * KX, gh = BOUNDS.lat1 - BOUNDS.lat0
  const kx = Math.min(w / gw, h / gh)
  const ky = Math.min(h / gh, kx * 1.3)
  const ox = (w - gw * kx) / 2, oy = (h - gh * ky) / 2
  return (lon, lat) => [ox + (lon - BOUNDS.lon0) * KX * kx, oy + (BOUNDS.lat1 - lat) * ky]
}

const r1 = (n: number) => Math.round(n * 10) / 10
/* A smooth curve through points (Catmull-Rom turned into beziers). */
export function smooth(pts: [number, number][], closed: boolean, tension = 0.5): string {
  const n = pts.length
  if (n < 2) return ''
  if (n === 2) return `M${r1(pts[0][0])},${r1(pts[0][1])}L${r1(pts[1][0])},${r1(pts[1][1])}`
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))])
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2)
    const c1: [number, number] = [p1[0] + ((p2[0] - p0[0]) * tension) / 3, p1[1] + ((p2[1] - p0[1]) * tension) / 3]
    const c2: [number, number] = [p2[0] - ((p3[0] - p1[0]) * tension) / 3, p2[1] - ((p3[1] - p1[1]) * tension) / 3]
    d += `C${r1(c1[0])},${r1(c1[1])} ${r1(c2[0])},${r1(c2[1])} ${r1(p2[0])},${r1(p2[1])}`
  }
  return d + (closed ? 'Z' : '')
}
export const land = (shape: LL[], proj: Proj, tension = 0.5) => smooth(shape.map(([a, b]) => proj(a, b)), true, tension)

export type Node = { key: string; x: number; y: number; r: number; x0: number; y0: number }
/* Nudge crowded markers apart, like a transit map does, while keeping them near their true spot. */
export function relax(nodes: Node[], gap = 4, rounds = 60): Node[] {
  const ns = nodes.map(n => ({ ...n }))
  for (let it = 0; it < rounds; it++) {
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j]
      let dx = b.x - a.x, dy = b.y - a.y
      let d = Math.hypot(dx, dy)
      const min = a.r + b.r + gap
      if (d >= min) continue
      if (d < 0.01) { dx = 1; dy = 0.3; d = 1 }
      const push = (min - d) / 2
      /* Bigger markers hold their ground. */
      const wa = b.r / (a.r + b.r), wb = a.r / (a.r + b.r)
      a.x -= (dx / d) * push * 2 * wa; a.y -= (dy / d) * push * 2 * wa
      b.x += (dx / d) * push * 2 * wb; b.y += (dy / d) * push * 2 * wb
    }
    for (const n of ns) { n.x += (n.x0 - n.x) * 0.04; n.y += (n.y0 - n.y) * 0.04 }
  }
  return ns
}

export type Box = { x: number; y: number; w: number; h: number }
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
export type LabelSpot = { x: number; y: number; anchor: 'start' | 'middle' | 'end'; clash: number }
/* Pick a side for each label where it sits least on markers, pills and other labels. Bigger markers choose first. */
export function placeLabels(items: { key: string; x: number; y: number; r: number; w: number; h: number; prefer?: number; rank?: number }[], bounds: { w: number; h: number }, fixed: Box[] = []) {
  const taken: Box[] = [...fixed, ...items.map(i => ({ x: i.x - i.r - 1, y: i.y - i.r - 1, w: i.r * 2 + 2, h: i.r * 2 + 2 }))]
  const out: Record<string, LabelSpot> = {}
  for (const it of items) {
    const g = 4, d = it.r * 0.6 + 2
    const mk = (x: number, y: number, anchor: LabelSpot['anchor']) => ({ box: { x: anchor === 'middle' ? x - it.w / 2 : anchor === 'end' ? x - it.w : x, y, w: it.w, h: it.h }, anchor, tx: x, ty: y })
    const opts = [
      mk(it.x, it.y + it.r + g, 'middle'), mk(it.x, it.y - it.r - g - it.h, 'middle'),
      mk(it.x + it.r + g, it.y - it.h / 2, 'start'), mk(it.x - it.r - g, it.y - it.h / 2, 'end'),
      mk(it.x + d, it.y + d, 'start'), mk(it.x - d, it.y + d, 'end'), mk(it.x + d, it.y - d - it.h, 'start'), mk(it.x - d, it.y - d - it.h, 'end'),
    ]
    const order = [...new Set([it.prefer ?? 0, 0, 1, 2, 3, 4, 5, 6, 7])]
    let best = order[0], bestScore = Infinity
    order.forEach((k, rank) => {
      const b = opts[k].box
      let score = taken.reduce((s, t) => s + overlap(b, t), 0) + rank * 0.5
      if (b.x < 3 || b.y < 3 || b.x + b.w > bounds.w - 3 || b.y + b.h > bounds.h - 3) score += 400
      if (score < bestScore) { bestScore = score; best = k }
    })
    taken.push(opts[best].box)
    out[it.key] = { x: opts[best].tx, y: opts[best].ty, anchor: opts[best].anchor, clash: bestScore }
  }
  return out
}

/* ---------- real-world distances (v4) ---------- */
export type Pt = { lat: number; lng: number }
export const hasPt = (p?: { lat?: number; lng?: number } | null): p is Pt => !!p && typeof p.lat === 'number' && typeof p.lng === 'number'
export function km(a: Pt, b: Pt): number {
  const R = 6371, r = Math.PI / 180
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}
/* Streets are never straight: about 1.3 times the crow's flight, at an easy 4.8 km/h. */
export const walkMin = (a: Pt, b: Pt) => Math.max(1, Math.round((km(a, b) * 1.3 * 60) / 4.8))
export function walkText(a?: { lat?: number; lng?: number } | null, b?: { lat?: number; lng?: number } | null): string {
  if (!hasPt(a) || !hasPt(b)) return ''
  const d = km(a, b), m = walkMin(a, b)
  if (m <= 30) return m + ' min walk'
  return d < 10 ? d.toFixed(1) + ' km away' : Math.round(d) + ' km away'
}
export const distText = (d: number) => (d < 1 ? Math.round(d * 100) * 10 + ' m' : d < 10 ? d.toFixed(1) + ' km' : Math.round(d) + ' km')

/* A rough door-to-door time between two stops when we have no timetable. Always shown with "about". */
export function travelGuess(a: Pt, b: Pt): { text: string; mode: 'transit' | 'flight' } {
  const d = km(a, b)
  const fmt = (min: number) => { const r = Math.max(15, Math.round(min / 15) * 15), h = Math.floor(r / 60), m = r % 60; return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm' }
  if (d > 700) return { text: 'about ' + fmt(d / 13 + 150) + ' by air', mode: 'flight' }
  return { text: 'about ' + fmt(d * 1.25 / (d > 150 ? 1.6 : 1.0) + 20), mode: 'transit' }
}

const dist = (a: Pt | null, b: Pt | null) => (a && b ? km(a, b) : 0)
/* The order that saves travel: start near where you land, finish near where you fly home, nearest neighbour in between. */
export function orderByTravel<T>(items: T[], pt: (t: T) => Pt | null, start: Pt | null, end: Pt | null): T[] {
  const withPt = items.filter(i => pt(i)), without = items.filter(i => !pt(i))
  if (withPt.length < 2) return items
  const rest = withPt.slice()
  let last: T | null = null
  if (end && rest.length > 1) {
    /* Keep the stop closest to the way out for the end, unless it is also the only sensible first stop. */
    last = rest.slice().sort((x, y) => km(pt(x)!, end) - km(pt(y)!, end))[0]
    rest.splice(rest.indexOf(last), 1)
  }
  const out: T[] = []
  let cur: Pt | null = start || (last && end ? null : pt(rest[0]))
  if (!cur) {
    /* No arrival point: begin with whatever is farthest from the end, so the line runs one way. */
    const far = rest.slice().sort((x, y) => km(pt(y)!, end!) - km(pt(x)!, end!))[0]
    cur = pt(far)
  }
  while (rest.length) {
    const next = rest.slice().sort((x, y) => km(pt(x)!, cur!) - km(pt(y)!, cur!))[0]
    rest.splice(rest.indexOf(next), 1)
    out.push(next); cur = pt(next)
  }
  if (last) out.push(last)
  return [...out, ...without]
}
/* Where a new stop adds the least travel, leaving the order you already chose alone. */
export function bestSlot<T>(items: T[], add: T, pt: (t: T) => Pt | null, start: Pt | null, end: Pt | null): number {
  const p = pt(add)
  if (!p) return items.length
  let best = items.length, cost = Infinity
  /* Start from the end and only move earlier for a real saving, so a tie keeps the order you added things in. */
  for (let i = items.length; i >= 0; i--) {
    const a = i === 0 ? start : pt(items[i - 1]), b = i === items.length ? end : pt(items[i])
    if ((i > 0 && !a) || (i < items.length && !b)) continue
    const c = dist(a, p) + dist(p, b) - dist(a, b)
    if (c < cost - 15) { cost = c; best = i }
  }
  return best
}
