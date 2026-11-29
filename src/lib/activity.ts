/* Catch-up: turn the server's change log into a few cards a person can read in ten seconds.
   Pure functions, so the grouping rules can be tested without a browser. */
import type { Place, Stop } from './types'

export type ActRow = { id: number | string; path: string; op: 'create' | 'update' | 'delete'; by: string | null; at: string; before: any; after: any }
export type Link = { tab: 'home' | 'map' | 'days' | 'wallet'; stop?: string; day?: number; spots?: boolean; poll?: string; step?: string }
export type CardLine = { text: string; before?: string; after?: string; sub?: string; target?: string }
export type Card = {
  id: string; by: string; at: number; kind: string
  first: number                 // when its earliest change happened; `at` is the latest. Both are the server's times.
  title: string                 // a verb phrase: "added 3 spots in Kyoto"
  lines: CardLine[]
  see?: Link; seeLabel?: string
  target: string                // what a reaction on the card lands on
  paths: string[]               // the docs it touched, for the "new" dots
  count: number                 // how many changes it stands for
}
export type Ctx = {
  me: string | null
  stops: Stop[]
  places: Record<string, Place>
  nameOf: (id?: string | null) => string
  bookingLabel?: (key: string) => string
  targetLabel?: (target: string) => string
  dayStop?: (n: number) => string | null     // the stop id a day belongs to
  propOf?: (id: string) => { dec?: string; payload?: any } | undefined
}

/* Kept here (not imported) so this file runs on its own in the unit tests. */
const SLOT: Record<string, string> = { bfast: 'Breakfast', am: 'Morning', lunch: 'Lunch', pm: 'Afternoon', dinner: 'Dinner', eve: 'Night' }
const slotLabel = (s?: string | null) => SLOT[s || ''] || 'Morning'

export const GROUP_MS = 30 * 60 * 1000
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const nightsText = (n: number) => n + (n === 1 ? ' night' : ' nights')
const usd = (n: unknown) => (Number(n) > 0 ? '$' + Math.round(Number(n)).toLocaleString('en-US') : '')
const cut = (s: unknown, n = 80) => { const t = String(s ?? '').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t }
const list = (xs: string[], max = 3) => (xs.length <= max ? xs.join(', ') : xs.slice(0, max).join(', ') + ' +' + (xs.length - max))
const stayNameOf = (v: any): string => (typeof v === 'string' ? v : isObj(v) && typeof v.name === 'string' ? v.name : '')
function fnv8(text: string): string {
  let h = 0x811c9dc5
  for (const b of new TextEncoder().encode(text)) { h ^= b; h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}
/* A reaction or comment target as a doc id. Non-ASCII parts get a short hash so different names never share one. */
export const safeKey = (s: string) => s.replace(/[^A-Za-z0-9_.:-]+/g, '-').slice(0, 70) + (/[^\x00-\x7F]/.test(s) ? '-' + fnv8(s) : '')

type Ev = { kind: string; scope: string; by: string; at: number; path: string; d: Record<string, any> }

/* v6 proposals, said plainly. Kept here so this file still runs on its own. */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const stepOfDec = (dec: string) => (dec === 'when' || dec === 'dates' ? 'when' : dec === 'route' ? 'route' : dec === 'airports' ? 'flights' : 'stays')
const ymdText = (x: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x || ''); return m ? MON[+m[2] - 1] + ' ' + +m[3] : '' }
export function propWords(dec: string, pay: any, stopCity = ''): string {
  if (!pay) return 'a plan'
  if (dec === 'when') return pay.month ? ({ early: 'early ', mid: 'mid ', late: 'late ' } as Record<string, string>)[pay.part || ''] + MONTH[(pay.month - 1 + 12) % 12] + (pay.nights ? ', ' + pay.nights + ' nights' : '') : (pay.season || 'a time') + ', ' + pay.nights + ' nights'
  if (dec === 'dates') return ymdText(pay.start) + ' to ' + ymdText(pay.end)
  if (dec === 'route') return (Array.isArray(pay.legs) ? pay.legs : []).map((l: any) => l.name + ' ' + l.nights).join(' → ') || 'a route'
  if (dec === 'airports') return pay.in + ' in, ' + pay.out + ' home'
  if (dec.startsWith('area:')) return pay.name + (stopCity ? ' in ' + stopCity : '')
  return String(pay.name || 'a place') + (stopCity ? ' in ' + stopCity : '')
}
function legDiff(from: any[], to: any[]): string {
  const a = new Map(from.map(l => [l.cityKey, l])), b = new Map(to.map(l => [l.cityKey, l]))
  const out: string[] = []
  for (const l of to) { const o = a.get(l.cityKey); if (!o) out.push('+' + l.name + ' ' + l.nights); else if (o.nights !== l.nights) out.push((l.nights > o.nights ? '+' : '−') + Math.abs(l.nights - o.nights) + ' ' + l.name) }
  for (const l of from) if (!b.has(l.cityKey)) out.push('−' + l.name)
  return out.join(', ')
}

/* What one log row means. A row can say more than one thing (a vote and a day in the same write). */
export function eventsOf(r: ActRow, ctx: Ctx): Ev[] {
  /* A lock row may be written by my client for someone else's tap, so lock rows are judged by who completed them. */
  if (!r.by || (r.by === ctx.me && !(r.path.startsWith('decisions/') && isObj(r.after) && isObj((r.after as any).lock)))) return []
  const at = Date.parse(r.at)
  if (isNaN(at)) return []
  const [col, id] = r.path.split('/')
  const b = isObj(r.before) ? r.before : null, a = isObj(r.after) ? r.after : null
  const out: Ev[] = []
  const ev = (kind: string, scope: string, d: Record<string, any> = {}) => out.push({ kind, scope, by: r.by!, at, path: r.path, d })
  const changed = (k: string) => !same(b?.[k], a?.[k])
  /* A big doc comes with no before and after. Say that it changed, from what we can see now. */
  const blind = r.op === 'update' && (!b || !a)

  if (col === 'props' && a && typeof a.dec === 'string') {
    if (id.startsWith('m-')) return out
    const city = a.dec.includes(':') ? ctx.stops.find(s => s.id === a.dec.slice(a.dec.indexOf(':') + 1))?.city || '' : ''
    const words = propWords(a.dec, a.payload, city)
    if (r.op === 'create' && a.by === r.by) {
      const parent = a.parent ? ctx.propOf?.(a.parent) : undefined
      const diff = a.dec === 'route' && parent?.payload?.legs && Array.isArray(a.payload?.legs) ? legDiff(parent.payload.legs, a.payload.legs) : ''
      ev('prop-new', a.dec, { id, dec: a.dec, words, diff, city })
    } else if (r.op !== 'create' && b && !b.in?.[r.by] && a.in?.[r.by]) ev('prop-in', a.dec, { id, dec: a.dec, words, city })
    return out
  }
  if (col === 'picks' && a && id === r.by) {
    const bc = isObj(b?.cities) ? b!.cities : {}, ac = isObj(a.cities) ? a.cities : {}
    const added = Object.keys(ac).filter(k => isObj(ac[k]) && !ac[k].mig && !isObj(bc[k])).map(k => cut(ac[k].name, 40))
    if (added.length) ev('picks', '', { names: added })
    return out
  }
  if (col === 'decisions' && a && isObj(a.lock) && a.lock.prop && (!isObj(b?.lock) || b!.lock.prop !== a.lock.prop)) {
    if (a.lock.method === 'migrated') return out
    const city = id.includes(':') ? ctx.stops.find(s => s.id === id.slice(id.indexOf(':') + 1))?.city || '' : ''
    /* Credit the lock to the tap that completed it. Any client may have written the row. */
    const who = typeof a.lock.completedBy === 'string' ? a.lock.completedBy : typeof a.lock.by === 'string' ? a.lock.by : r.by
    if (who === ctx.me) return out
    out.push({ kind: 'dec-lock', scope: '', by: who, at, path: r.path, d: { dec: id, a: cut(a.a, 80), city, lockAt: Number(a.lock.at) || at } })
    return out
  }
  if (col === 'decisions' && a && 'lock' in a) return out
  if (r.by === ctx.me) return out
  if (col === 'nudges') return out
  if (col === 'places') {
    const cur = a || b || ctx.places[id] || {}
    const name = cut(cur.name || 'a spot', 60), city = String(cur.city || '')
    if (r.op === 'create') ev('spot-add', city, { id, name, type: cur.type, rating: cur.rating })
    else if (r.op === 'delete') ev('spot-remove', '', { id, name })
    else if (blind) ev('touch', '', { label: name, link: { tab: 'days', spots: true, city } })
    else {
      const bv = b!.votes?.[r.by] ?? null, av = a!.votes?.[r.by] ?? null
      if (bv !== av && av) ev('vote', '', { id, name, vote: av, city })
      if (!b!.must?.[r.by] && a!.must?.[r.by]) ev('must', '', { id, name, city })
      if (changed('day') || changed('slot')) ev('plan', '', { id, name, day: a!.day ?? null, slot: a!.slot ?? null, from: b!.day ?? null, city })
      if (changed('status') && a!.status === 'Skip') ev('drop', '', { id, name })
      if (changed('note') && a!.note) ev('note', '', { id, name, note: cut(a!.note, 120), city })
    }
  } else if (col === 'stops') {
    const cur = a || b || {}
    const city = String(cur.city || ctx.stops.find(s => s.id === id)?.city || 'a stop')
    if (r.op === 'create') ev('stop-add', '', { id, city, nights: Number(cur.nights) || 0 })
    else if (r.op === 'delete') ev('stop-remove', '', { id, city })
    else if (blind) ev('touch', '', { label: city, link: { tab: 'map', stop: id } })
    else {
      if (changed('nights')) ev('nights', '', { id, city, from: Number(b!.nights) || 0, to: Number(a!.nights) || 0 })
      if (changed('order')) ev('reorder', '', { id, city, from: b!.order ?? 0, to: a!.order ?? 0 })
      if (changed('stay')) { const st = isObj(a!.stay) ? a!.stay : null; ev('stay', id, { id, city, name: stayNameOf(a!.stay), was: stayNameOf(b!.stay), price: st?.price, code: st?.confirmation, rating: st?.rating }) }
      else if (changed('area') && a!.area) ev('area', id, { id, city, area: a!.area })
      const bs = isObj(b!.shortlist) ? b!.shortlist : {}, as = isObj(a!.shortlist) ? a!.shortlist : {}
      for (const k of Object.keys(as)) if (!bs[k] && isObj(as[k])) ev('shortlist', id, { id, city, key: k, name: cut(as[k].name, 60), rating: as[k].rating })
    }
  } else if (col === 'days') {
    const n = Number(id.replace(/^d/, '')) || 0
    if (blind || r.op === 'delete') { if (blind) ev('touch', '', { label: 'Day ' + n, link: { tab: 'days', day: n } }) }
    else {
      const bs = isObj(b?.slots) ? b!.slots : {}, as = isObj(a?.slots) ? a!.slots : {}
      for (const slot of Object.keys(as)) {
        const x = isObj(as[slot]) ? as[slot] : {}, y = isObj(bs[slot]) ? bs[slot] : {}
        const xc = isObj(x.candidates) ? x.candidates : {}, yc = isObj(y.candidates) ? y.candidates : {}
        if (x.chosen && x.chosen !== y.chosen) { const c = xc[x.chosen] || {}; ev('pick', '', { day: n, slot, key: x.chosen, name: cut(c.name || 'a place', 60), rating: c.rating }) }
        for (const k of Object.keys(xc)) {
          if (!isObj(xc[k])) continue
          if (!yc[k]) { if (x.chosen !== k || x.chosen === y.chosen) ev('cand', '', { day: n, slot, key: k, name: cut(xc[k].name, 60), rating: xc[k].rating }) }
          else { const bv = yc[k].votes?.[r.by] ?? null, av = xc[k].votes?.[r.by] ?? null; if (av && av !== bv) ev('vote', '', { id: 'd' + n + ':' + slot + ':' + k, name: cut(xc[k].name, 60), vote: av, cand: true, day: n }) }
        }
      }
      if (!same(b?.notes, a?.notes) && a?.notes) ev('day-note', '', { day: n, note: cut(a.notes, 120) })
    }
  } else if (col === 'bookings') {
    const lodging = id.startsWith('lodging-')
    const was = b?.status === 'booked', now = a?.status === 'booked'
    if (lodging) { if (now && !was) ev('stay', id.slice(8), { id: id.slice(8), booked: true, price: a?.cost, code: a?.code }) }
    else if (r.op !== 'delete') {
      const label = ctx.bookingLabel?.(id) || ctx.places[id]?.name || 'a booking'
      if (now && !was) ev('booked', '', { key: id, label, cost: a?.cost, code: a?.code })
      else if (a && (b?.owner ?? null) !== (a.owner ?? null)) ev('owner', '', { key: id, label, owner: a.owner ?? null })
    }
  } else if (col === 'flights') {
    const cur = a || b || {}
    if (r.op === 'create') ev('flight', '', { from: cur.from, to: cur.to, price: cur.price, code: cur.code, airline: cur.airline, number: cur.number })
    else if (r.op === 'delete') ev('flight-remove', '', { from: cur.from, to: cur.to })
  } else if (col === 'trip' && a) {
    if (r.op === 'create') { /* the first doc of a new trip: nothing to tell */ }
    else if (blind) ev('touch', '', { label: 'the trip details', link: { tab: 'home' } })
    else {
      if (changed('start') || changed('end')) ev('dates', '', { from: [b!.start || '', b!.end || ''], to: [a.start || '', a.end || ''] })
      if (changed('name') && a.name) ev('rename', '', { name: cut(a.name, 60) })
      if (changed('budget') && a.budget) ev('budget', '', { to: a.budget, from: b!.budget || 0 })
    }
  } else if (col === 'checklist') {
    const cur = a || b || {}
    if (r.op === 'create') ev('todo-add', '', { text: cut(cur.text, 60) })
    else if (a && b && !b.done && a.done) ev('todo-done', '', { text: cut(cur.text, 60) })
  } else if (col === 'decisions' && a) {
    const q = cut(a.q, 80)
    if (r.op === 'create') ev('poll-new', '', { id, q, options: Array.isArray(a.options) ? a.options : [] })
    else if (!blind) {
      if (a.a && a.a !== b!.a) ev('poll-lock', '', { id, q, a: cut(a.a, 60) })
      else { const av = a.votes?.[r.by], bv = b!.votes?.[r.by]; if (av != null && av !== bv) ev('poll-vote', '', { id, q, a: cut(Array.isArray(a.options) ? a.options[av] ?? av : av, 60) }) }
    }
  } else if (col === 'expenses') {
    if (r.op === 'create' && a) ev('expense', '', { what: cut(a.what || 'something', 60), amount: a.amount })
  } else if (col === 'comments') {
    if (r.op === 'create' && a && a.text) ev('comment', '', { id, target: String(a.target || (a.placeId ? 'place:' + a.placeId : '')), text: cut(a.text, 140), mine: Array.isArray(a.mentions) && !!ctx.me && a.mentions.includes(ctx.me) })
  } else if (col === 'reactions') {
    const av = a?.[r.by], bv = b?.[r.by]
    if (typeof av === 'string' && av && av !== bv) ev('reaction', '', { target: id, emoji: av })
  } else if (col === 'people') {
    if (r.op === 'create' && a && id === r.by) ev('joined', '', { name: cut(a.name, 40) })
  }
  return out
}

/* Same person, same kind of change, within half an hour: one card. Votes always fold into one. */
export function groupEvents(evs: Ev[]): Ev[][] {
  const sorted = evs.slice().sort((x, y) => x.at - y.at)
  const groups: Ev[][] = []
  const open = new Map<string, Ev[]>()
  for (const e of sorted) {
    const key = e.by + '|' + e.kind + '|' + e.scope
    const g = open.get(key)
    if (g && (e.kind === 'vote' || e.at - g[g.length - 1].at <= GROUP_MS)) g.push(e)
    else { const ng = [e]; open.set(key, ng); groups.push(ng) }
  }
  return groups
}

const stopLink = (ctx: Ctx, city?: string): string | undefined => { const c = (city || '').toLowerCase(); return ctx.stops.find(s => s.city.toLowerCase() === c || (s.sideTrips || []).some(t => t.toLowerCase() === c))?.id }
const star = (r?: number) => (r ? ' (' + Number(r).toFixed(1) + '★)' : '')
const dateText = (ymd: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '' }
/* The latest word on each thing, in the order things were first touched. */
function lastBy(g: Ev[], key: (e: Ev) => string): Ev[] {
  const m = new Map<string, Ev>()
  for (const e of g) { const p = m.get(key(e)); m.set(key(e), { ...e, d: { ...e.d, first: p ? p.d.first : e.d.from } }) }
  return [...m.values()]
}

function cardOf(g: Ev[], ctx: Ctx): Card | null {
  const e0 = g[0], last = g[g.length - 1]
  const base = { id: e0.by + ':' + e0.kind + ':' + e0.scope + ':' + e0.at, by: e0.by, at: last.at, first: e0.at, kind: e0.kind, paths: [...new Set(g.map(e => e.path))], count: g.length }
  const mk = (title: string, lines: CardLine[], see: Link | undefined, seeLabel: string, target?: string): Card => ({ ...base, title, lines, see, seeLabel, target: target || lines.find(l => l.target)?.target || safeKey('act:' + base.id) })
  switch (e0.kind) {
    case 'spot-add': {
      const xs = lastBy(g, e => e.d.id), city = e0.scope
      const where = city && city !== 'Somewhere' && city !== 'Japan' ? ' in ' + city : ''
      return mk(xs.length === 1 ? 'suggested ' + xs[0].d.name + where : 'added ' + xs.length + ' spots' + where, xs.map(e => ({ text: e.d.name, sub: [e.d.type, e.d.rating ? Number(e.d.rating).toFixed(1) + '★' : ''].filter(Boolean).join(' · '), target: 'place:' + e.d.id })),
        { tab: 'days', stop: stopLink(ctx, city), spots: true }, xs.length === 1 ? 'See it' : 'See them')
    }
    case 'vote': {
      const xs = lastBy(g, e => e.d.id)
      const spots = xs.filter(e => !e.d.cand)
      const both = spots.filter(e => e.d.vote === 'yes' && ctx.me && ctx.places[e.d.id]?.votes?.[ctx.me] === 'yes').length
      const by = (v: string) => xs.filter(e => e.d.vote === v).map(e => e.d.name as string)
      const lines: CardLine[] = [['yes', 'Yes'], ['maybe', 'Maybe'], ['pass', 'Pass']].filter(([v]) => by(v).length).map(([v, w]) => ({ text: w + ' to ' + by(v).length, sub: list(by(v), 4) }))
      const city = spots.map(e => e.d.city as string).sort((p, q) => spots.filter(e => e.d.city === q).length - spots.filter(e => e.d.city === p).length)[0]
      return mk(xs.length === 1 ? 'said ' + xs[0].d.vote + ' to ' + xs[0].d.name : 'voted on ' + xs.length + ' spots' + (both ? ': you both want ' + both : ''), lines, { tab: 'days', stop: stopLink(ctx, city) || (xs[0].d.day ? ctx.dayStop?.(xs[0].d.day) || undefined : undefined), spots: !xs[0].d.cand, day: xs[0].d.cand ? xs[0].d.day : undefined }, 'See the votes')
    }
    case 'must': { const xs = lastBy(g, e => e.d.id); return mk(xs.length === 1 ? 'starred ' + xs[0].d.name + ' as a must-have' : 'starred ' + xs.length + ' must-haves', xs.map(e => ({ text: e.d.name, target: 'place:' + e.d.id })), { tab: 'days', stop: stopLink(ctx, xs[0].d.city), spots: true }, 'See it') }
    case 'plan': {
      const xs = lastBy(g, e => e.d.id).filter(e => !(e.d.day == null && (e.d.first ?? null) == null))
      if (!xs.length) return null
      const say = (e: Ev) => (e.d.day ? 'Day ' + e.d.day + ', ' + slotLabel(e.d.slot).toLowerCase() : 'no day yet')
      const on = xs.filter(e => e.d.day)
      const first = on[0] || xs[0]
      return mk(xs.length === 1 ? (first.d.day ? 'added ' + first.d.name + ' to ' + say(first) : 'took ' + first.d.name + ' off Day ' + (first.d.first ?? first.d.from)) : 'planned ' + xs.length + ' things for your days',
        xs.map(e => ({ text: e.d.name, sub: say(e), target: 'place:' + e.d.id })), { tab: 'days', stop: first.d.day ? ctx.dayStop?.(first.d.day) || stopLink(ctx, first.d.city) : stopLink(ctx, first.d.city), day: first.d.day || undefined }, 'See the day')
    }
    case 'drop': case 'spot-remove': { const xs = lastBy(g, e => e.d.id); return mk((e0.kind === 'drop' ? 'dropped ' : 'removed ') + (xs.length === 1 ? xs[0].d.name : xs.length + ' spots'), xs.length > 1 ? xs.map(e => ({ text: e.d.name })) : [], undefined, '') }
    case 'note': { const e = last; return mk('left a note on ' + e.d.name, [{ text: '“' + e.d.note + '”', target: 'place:' + e.d.id }], { tab: 'days', stop: stopLink(ctx, e.d.city), spots: true }, 'See it') }
    case 'stop-add': { const xs = lastBy(g, e => e.d.id); return mk(xs.length === 1 ? 'added ' + xs[0].d.city + ' to the route' : 'added ' + xs.length + ' stops: ' + list(xs.map(e => e.d.city)), xs.map(e => ({ text: e.d.city, sub: e.d.nights ? nightsText(e.d.nights) : '', target: 'stop:' + e.d.id })), { tab: 'map' }, 'See the route') }
    case 'stop-remove': { const xs = lastBy(g, e => e.d.id); return mk('took ' + list(xs.map(e => e.d.city)) + ' off the route', [], { tab: 'map' }, 'See the route') }
    case 'nights': {
      /* Several taps on a stepper are one change, and a change that ends where it began is no change. */
      const per = new Map<string, { city: string; from: number; to: number }>()
      for (const e of g) { const p = per.get(e.d.id); per.set(e.d.id, { city: e.d.city, from: p ? p.from : e.d.from, to: e.d.to }) }
      const xs = [...per.entries()].filter(([, v]) => v.from !== v.to)
      if (!xs.length) return null
      const title = 'moved ' + xs[0][1].city + ' to ' + nightsText(xs[0][1].to) + xs.slice(1, 3).map(([, v]) => ' · ' + v.city + ' now ' + v.to).join('')
      return mk(title, xs.map(([id, v]) => ({ text: v.city, before: nightsText(v.from), after: nightsText(v.to), target: 'stop:' + id })), { tab: 'map' }, 'See the route')
    }
    case 'reorder': {
      const per = new Map<string, { from: number; to: number }>()
      for (const e of g) { const p = per.get(e.d.id); per.set(e.d.id, { from: p ? p.from : e.d.from, to: e.d.to }) }
      if ([...per.values()].every(v => v.from === v.to)) return null
      return mk('changed the order of the route', [{ text: ctx.stops.map(s => s.city).join(' → ') || 'A new order', target: 'route:order' }], { tab: 'map' }, 'See the route')
    }
    case 'stay': {
      const id = e0.scope, stop = ctx.stops.find(s => s.id === id)
      const named = g.slice().reverse().find(e => e.d.name !== undefined)
      const name = (named ? named.d.name : '') || stayNameOf(stop?.stay)
      const city = named?.d.city || stop?.city || 'a stop'
      const booked = g.some(e => e.d.booked)
      const price = [...g].reverse().find(e => Number(e.d.price) > 0)?.d.price, code = [...g].reverse().find(e => e.d.code)?.d.code
      if (named && !name && !booked) return mk('cleared the stay in ' + city, [], { tab: 'map', stop: id }, 'See it', 'stop:' + id + ':stay')
      if (!name) return null
      const bits = [booked ? usd(price) : '', booked && code ? 'code saved' : ''].filter(Boolean)
      return mk((booked ? 'booked ' : 'picked ') + name + (booked ? '' : ' in ' + city) + bits.map(x => ' · ' + x).join(''), [{ text: name, sub: [city, named?.d.rating ? Number(named.d.rating).toFixed(1) + '★' : '', booked ? 'Booked' : 'Not booked yet'].filter(Boolean).join(' · '), before: named?.d.was && named.d.was !== name ? named.d.was : undefined, after: named?.d.was && named.d.was !== name ? name : undefined, target: 'stop:' + id + ':stay' }],
        { tab: 'map', stop: id }, 'See the stay')
    }
    case 'area': return mk('is looking at ' + last.d.area + ' in ' + last.d.city, [], { tab: 'map', stop: last.d.id }, 'See it', 'stop:' + last.d.id + ':stay')
    case 'shortlist': { const xs = lastBy(g, e => e.d.key); return mk(xs.length === 1 ? 'shortlisted ' + xs[0].d.name + ' in ' + xs[0].d.city : 'shortlisted ' + xs.length + ' hotels in ' + xs[0].d.city, xs.map(e => ({ text: e.d.name, sub: e.d.rating ? Number(e.d.rating).toFixed(1) + '★' : '', target: safeKey('short:' + e.d.id + ':' + e.d.key) })), { tab: 'map', stop: e0.d.id }, 'See the shortlist') }
    case 'pick': {
      const xs = lastBy(g, e => e.d.day + ':' + e.d.slot)
      const f = xs[0]
      return mk(xs.length === 1 ? 'picked ' + slotLabel(f.d.slot).toLowerCase() + ' on Day ' + f.d.day + ': ' + f.d.name + star(f.d.rating) : 'picked ' + xs.length + ' spots for your days', xs.map(e => ({ text: e.d.name + star(e.d.rating), sub: 'Day ' + e.d.day + ', ' + slotLabel(e.d.slot).toLowerCase(), target: safeKey('cand:d' + e.d.day + ':' + e.d.slot + ':' + e.d.key) })),
        { tab: 'days', stop: ctx.dayStop?.(f.d.day) || undefined, day: f.d.day }, 'See the day')
    }
    case 'cand': {
      const xs = lastBy(g, e => e.d.day + ':' + e.d.slot + ':' + e.d.key)
      const f = xs[0]
      return mk(xs.length === 1 ? 'suggested ' + f.d.name + ' for Day ' + f.d.day + ' ' + slotLabel(f.d.slot).toLowerCase() : 'suggested ' + xs.length + ' places for your days', xs.map(e => ({ text: e.d.name + star(e.d.rating), sub: 'Day ' + e.d.day + ', ' + slotLabel(e.d.slot).toLowerCase(), target: safeKey('cand:d' + e.d.day + ':' + e.d.slot + ':' + e.d.key) })),
        { tab: 'days', stop: ctx.dayStop?.(f.d.day) || undefined, day: f.d.day }, 'See the day')
    }
    case 'day-note': return mk('left a note on Day ' + last.d.day, [{ text: '“' + last.d.note + '”' }], { tab: 'days', stop: ctx.dayStop?.(last.d.day) || undefined, day: last.d.day }, 'See the day')
    case 'flight': { const xs = g; const f = xs[0].d; return mk(xs.length === 1 ? 'booked the ' + f.from + ' to ' + f.to + ' flight' + [usd(f.price), f.code ? 'code saved' : ''].filter(Boolean).map(x => ' · ' + x).join('') : 'booked ' + xs.length + ' flights', xs.map(e => ({ text: e.d.from + ' to ' + e.d.to, sub: [e.d.airline, e.d.number].filter(Boolean).join(' ') })), { tab: 'wallet' }, 'See it in Wallet') }
    case 'flight-remove': return mk('removed the ' + last.d.from + ' to ' + last.d.to + ' flight', [], { tab: 'wallet' }, 'See Wallet')
    case 'booked': { const xs = lastBy(g, e => e.d.key); return mk(xs.length === 1 ? 'booked ' + xs[0].d.label + [usd(xs[0].d.cost), xs[0].d.code ? 'code saved' : ''].filter(Boolean).map(x => ' · ' + x).join('') : 'booked ' + xs.length + ' things', xs.map(e => ({ text: e.d.label, sub: [usd(e.d.cost), e.d.code ? 'Code saved' : ''].filter(Boolean).join(' · ') })), { tab: 'wallet' }, 'See it in Wallet') }
    case 'owner': { const xs = lastBy(g, e => e.d.key); const f = xs[0]; const t = (e: Ev) => (e.d.owner === e.by ? 'took on ' : e.d.owner === ctx.me ? 'asked you to book ' : e.d.owner ? 'handed off ' : 'let go of ') + e.d.label; return mk(xs.length === 1 ? t(f) : 'changed who books ' + xs.length + ' things', xs.length > 1 ? xs.map(e => ({ text: e.d.label, sub: e.d.owner ? ctx.nameOf(e.d.owner) + ' has it' : 'Nobody has it' })) : [], { tab: 'wallet' }, 'See Wallet') }
    case 'dates': { const f = g[0].d.from as string[], t = last.d.to as string[]; if (same(f, t)) return null; const say = (x: string[]) => (x[0] ? dateText(x[0]) + (x[1] ? ' to ' + dateText(x[1]) : '') : 'No dates'); return mk('set the dates: ' + say(t), [{ text: 'Trip dates', before: f[0] ? say(f) : undefined, after: f[0] ? say(t) : undefined }], { tab: 'map' }, 'See the trip', 'trip:dates') }
    case 'rename': return mk('renamed the trip to ' + last.d.name, [], undefined, '')
    case 'budget': return mk('set the budget to ' + usd(last.d.to), [], { tab: 'wallet' }, 'See the budget', 'trip:budget')
    case 'todo-add': return mk(g.length === 1 ? 'added a to-do: ' + e0.d.text : 'added ' + g.length + ' to-dos', g.length > 1 ? g.map(e => ({ text: e.d.text })) : [], { tab: 'home' }, 'See the list')
    case 'todo-done': return mk(g.length === 1 ? 'ticked off ' + e0.d.text : 'ticked off ' + g.length + ' things', g.length > 1 ? g.map(e => ({ text: e.d.text })) : [], { tab: 'home' }, 'See the list')
    case 'poll-new': return mk('asked: ' + last.d.q, (last.d.options as string[]).slice(0, 4).map(o => ({ text: cut(o, 60) })), { tab: 'home', poll: last.d.id }, 'Answer', 'poll:' + last.d.id)
    case 'poll-vote': { const xs = lastBy(g, e => e.d.id); return mk(xs.length === 1 ? 'answered “' + xs[0].d.q + '”' : 'answered ' + xs.length + ' questions', xs.map(e => ({ text: e.d.a, sub: xs.length > 1 ? e.d.q : '', target: 'poll:' + e.d.id })), { tab: 'home', poll: xs[0].d.id }, 'See the poll') }
    case 'poll-lock': return mk('locked in ' + last.d.a, [{ text: last.d.q, target: 'poll:' + last.d.id }], { tab: 'home', poll: last.d.id }, 'See it')
    case 'expense': return mk(g.length === 1 ? 'paid ' + (usd(e0.d.amount) || 'for') + (usd(e0.d.amount) ? ' for ' : ' ') + e0.d.what : 'logged ' + g.length + ' shared costs', g.length > 1 ? g.map(e => ({ text: e.d.what, sub: usd(e.d.amount) })) : [], { tab: 'wallet' }, 'See Wallet')
    case 'comment': { const mine = g.some(e => e.d.mine); const label = ctx.targetLabel?.(last.d.target) || ''; return mk((mine ? 'mentioned you' : 'left a comment') + (label ? ' on ' + label : ''), g.map(e => ({ text: '“' + e.d.text + '”' })), linkOfTarget(last.d.target, ctx), 'See it', last.d.target || undefined) }
    case 'reaction': { const xs = lastBy(g, e => e.d.target); const label = (e: Ev) => ctx.targetLabel?.(e.d.target) || 'something of yours'; return mk(xs.length === 1 ? 'reacted ' + xs[0].d.emoji + ' to ' + label(xs[0]) : 'reacted to ' + xs.length + ' things', xs.length > 1 ? xs.map(e => ({ text: e.d.emoji + ' ' + label(e) })) : [], linkOfTarget(xs[0].d.target, ctx), 'See it', xs[0].d.target) }
    case 'joined': return mk('joined the trip', [], undefined, '')
    case 'prop-new': {
      const e = last, dec = e.d.dec as string
      const what = dec === 'route' ? 'a route' + (e.d.diff ? ': ' + e.d.diff : '') : dec === 'when' ? e.d.words : dec === 'dates' ? 'dates: ' + e.d.words : dec === 'airports' ? 'airports: ' + e.d.words : dec.startsWith('area:') ? 'staying in ' + e.d.words : e.d.words
      return mk('suggested ' + what, [{ text: e.d.words, target: 'prop:' + e.d.id }], { tab: 'home', step: stepOfDec(dec), ...(e.d.city ? { stop: dec.slice(dec.indexOf(':') + 1) } : {}) }, 'See it', 'prop:' + e.d.id)
    }
    case 'prop-in': { const e = last; return mk('is in on ' + e.d.words, [], { tab: 'home', step: stepOfDec(e.d.dec) }, 'See it', 'prop:' + e.d.id) }
    case 'dec-lock': { const e = last, dec = e.d.dec as string; const what = dec === 'route' ? 'the route' : dec === 'when' ? 'when' : dec === 'dates' ? 'the dates' : dec === 'airports' ? 'the airports' : dec.startsWith('area:') ? 'the ' + (e.d.city || '') + ' area' : 'the ' + (e.d.city || '') + ' stay'; return mk('locked in ' + what.replace('  ', ' ') + (e.d.a ? ': ' + e.d.a : ''), [], { tab: 'home', step: stepOfDec(dec) }, 'See it') }
    case 'picks': { const names = [...new Set(g.flatMap(e => e.d.names as string[]))]; return mk('picked ' + list(names, 4), [], { tab: 'home', step: 'where' }, 'See the map') }
    case 'touch': { const xs = lastBy(g, e => e.d.label); return mk('updated ' + list(xs.map(e => e.d.label)), [], xs[0].d.link.city ? { tab: 'days', stop: stopLink(ctx, xs[0].d.link.city), spots: true } : xs[0].d.link, 'See it') }
  }
  return null
}

/* Where a reaction or comment target lives in the app. */
export function linkOfTarget(target: string, ctx: Ctx): Link | undefined {
  const [k, a, b] = String(target || '').split(':')
  if (k === 'place') { const p = ctx.places[a]; return p ? (p.day ? { tab: 'days', stop: ctx.dayStop?.(p.day) || stopLink(ctx, p.city), day: p.day } : { tab: 'days', stop: stopLink(ctx, p.city), spots: true }) : undefined }
  if (k === 'stop' || k === 'short') return { tab: 'map', stop: b === 'stay' || k === 'short' ? a : undefined }
  if (k === 'cand') { const n = Number(a.replace(/^d/, '')); return { tab: 'days', stop: ctx.dayStop?.(n) || undefined, day: n } }
  if (k === 'poll') return { tab: 'home', poll: a }
  if (k === 'route' || k === 'trip') return { tab: 'map' }
  if (k === 'prop') { const p = ctx.propOf?.(a); const dec = p?.dec || 'route'; return { tab: 'home', step: stepOfDec(dec) } }
  return undefined
}

/* The whole thing: rows from get_activity in, cards out, newest first. */
export function buildCards(rows: ActRow[], ctx: Ctx): Card[] {
  const all = rows.flatMap(r => eventsOf(r, ctx))
  /* A lock changes the plan in a few writes (stops, trip). Those are the lock, not news of their own. */
  const locks = all.filter(e => e.kind === 'dec-lock')
  const PLAN = /^(stops|trip|bookings)\//
  const evs = all.filter(e => e.kind === 'dec-lock' || !PLAN.test(e.path) || !locks.some(l => l.by === e.by && e.at >= l.at - 15000 && e.at <= l.at + 90000))
  return groupEvents(evs).map(g => cardOf(g, ctx)).filter((c): c is Card => !!c).sort((a, b) => b.at - a.at)
}

/* One line for a toast or a notification: "Alex made 5 changes to Japan 2027: added 3 spots in Kyoto, booked a hotel". */
export function digest(cards: Card[], trip: string, nameOf: (id?: string | null) => string): string {
  if (!cards.length) return ''
  const who = [...new Set(cards.map(c => c.by))]
  const n = cards.reduce((a, c) => a + c.count, 0)
  const name = who.length === 1 ? nameOf(who[0]) : who.length + ' people'
  if (cards.length === 1) return name + ' ' + cards[0].title
  return name + ' made ' + n + ' changes' + (trip ? ' to ' + trip : '') + ': ' + cards.slice(0, 2).map(c => c.title).join(', ') + (cards.length > 2 ? ' and more' : '')
}

/* When there is more than fits: the newest cards as they are, and everything older folded into one honest summary. */
const KIND_WORD: Record<string, [string, string]> = {
  'spot-add': ['spot added', 'spots added'], vote: ['vote', 'votes'], must: ['must-have', 'must-haves'], plan: ['day plan', 'day plans'], pick: ['pick for a day', 'picks for your days'], cand: ['suggestion for a day', 'suggestions for your days'],
  nights: ['change to the nights', 'changes to the nights'], reorder: ['route change', 'route changes'], 'stop-add': ['stop added', 'stops added'], 'stop-remove': ['stop removed', 'stops removed'], stay: ['stay', 'stays'], shortlist: ['hotel shortlisted', 'hotels shortlisted'],
  flight: ['flight', 'flights'], booked: ['booking', 'bookings'], comment: ['comment', 'comments'], reaction: ['reaction', 'reactions'], 'poll-new': ['question', 'questions'], 'poll-vote': ['answer', 'answers'], 'poll-lock': ['decision', 'decisions'],
  'todo-add': ['to-do added', 'to-dos added'], 'todo-done': ['to-do ticked off', 'to-dos ticked off'], expense: ['shared cost', 'shared costs'],
}
export function capCards(cards: Card[], max = 12, more = false): Card[] {
  if (cards.length <= max && !more) return cards
  const top = cards.slice(0, max), rest = cards.slice(max)
  if (!rest.length && !more) return top
  const n = rest.reduce((a, c) => a + c.count, 0)
  const by = new Map<string, number>()
  rest.forEach(c => by.set(c.kind, (by.get(c.kind) || 0) + c.count))
  const lines = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ text: v + ' ' + (KIND_WORD[k] || ['other change', 'other changes'])[v === 1 ? 0 : 1] }))
  const who = [...new Set(rest.map(c => c.by))]
  const anchor = rest[0] || top[top.length - 1]
  return [...top, {
    id: 'older:' + (rest.length ? rest[rest.length - 1].first : anchor.first) + ':' + n, by: who.length === 1 ? who[0] : anchor.by, kind: 'older', count: n,
    at: rest.length ? Math.max(...rest.map(c => c.at)) : anchor.first - 1, first: rest.length ? Math.min(...rest.map(c => c.first)) : anchor.first - 1,
    title: n ? 'and ' + n + ' older ' + (n === 1 ? 'change' : 'changes') + (more ? ', plus more before that' : '') : 'and more changes before these',
    lines: lines.slice(0, 7), target: safeKey('act:older:' + anchor.first), paths: [...new Set(rest.flatMap(c => c.paths))],
  }]
}
