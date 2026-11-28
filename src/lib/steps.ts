/* The guide's path. Same seven chapters for everyone, in the order decisions depend on each other. */
import type { Store } from '../store'
import { voteOf } from './logic'
import { nightsOf, stayName } from './plan'
import { flightForLeg, okLeg } from './flights'

export const CHAPTERS = ['Dates & flights', 'Places', 'Route & nights', 'Stays', 'Your days', 'Book', 'Go']
export type StepKind = 'news' | 'dates' | 'flights' | 'places' | 'route' | 'nights' | 'stay' | 'talk' | 'days' | 'book' | 'pack'
export type Step = {
  id: string; ch: number; kind: StepKind; stopId?: string; placeId?: string
  title: string; line: string; status: 'todo' | 'done' | 'skipped'
  note?: string
}
/* Chapter flags have their own names in v4, so an old "skip chapter 6" can never land on the wrong chapter. */
const CH_KEYS = ['c:dates', 'c:places', 'c:route', 'c:stays', 'c:days', 'c:book', 'c:go']
export const chKey = (ch: number) => CH_KEYS[ch - 1] || 'c:' + ch

export function buildSteps(s: Store): Step[] {
  const g = s.trip.guide || {}
  const out: Step[] = []
  const flag = (id: string) => g[id] || null
  /* v3 skipped "Things to do" and "Days" separately. Either one means the days chapter was skipped. */
  const chSkipped = (ch: number) => flag(chKey(ch)) === 'skipped' || (ch === 5 && g.ch7 === 'skipped' && flag(chKey(5)) == null) || (ch === 4 && g.ch5 === 'skipped' && flag(chKey(4)) == null)
  const add = (st: Omit<Step, 'status'>, done: boolean) => {
    const own = flag(st.id)
    const status: Step['status'] = done || own === 'done' ? 'done' : own === 'skipped' || chSkipped(st.ch) ? 'skipped' : 'todo'
    out.push({ ...st, status })
  }
  const legs = s.legs.filter(okLeg)
  add({ id: 'dates', ch: 1, kind: 'dates', title: s.exactDates ? 'Your dates' : 'When are you going?', line: s.exactDates ? 'your dates' : 'pick your dates' }, s.exactDates || (!!s.trip.length && !!s.trip.season) || flag('when') === 'done' || flag('length') === 'done')
  add({ id: 'flights', ch: 1, kind: 'flights', title: legs.length ? 'Find your flights.' : 'Where are you flying from and to?', line: legs.length ? 'find your flights' : 'set your airports' }, legs.length > 0 && legs.every(l => !!flightForLeg(l, s.flights)))
  add({ id: 'places', ch: 2, kind: 'places', title: 'Which places call to you?', line: 'add your places' }, s.stops.length > 0)
  if (s.stops.length) {
    add({ id: 'route', ch: 3, kind: 'route', title: 'Here’s the order that saves the most travel.', line: 'check the route' }, false)
    const match = s.avail == null || s.placed === s.avail
    out.push({ id: 'nights', ch: 3, kind: 'nights', title: s.avail != null ? 'How do you want to split your ' + s.avail + ' nights?' : 'How many nights in each place?', line: 'split your nights',
      status: flag('nights') === 'skipped' || (chSkipped(3) && flag('nights') !== 'done') ? 'skipped' : flag('nights') === 'done' && match ? 'done' : 'todo' })
    s.stops.forEach(st => add({ id: 'stay:' + st.id, ch: 4, kind: 'stay', stopId: st.id, title: 'Where will you sleep in ' + st.city + '?', line: 'where to sleep in ' + st.city }, !!stayName(st) && s.lodgingBooked(st)))
    s.stops.forEach((st, i) => {
      const ds = s.daysOfStop(st.id)
      const filled = ds.length > 0 && ds.every(n => s.nodesOf(n).some(x => x.chosen.length > 0))
      const n = nightsOf(st)
      const mine = s.placesOfStop(st.id)
      const left = s.uid ? mine.filter(p => !voteOf(p, s.uid)).length : 0
      add({ id: 'days:' + st.id, ch: 5, kind: 'days', stopId: st.id, title: 'Let’s shape your ' + (ds.length === 1 ? 'day' : ds.length + ' days') + ' in ' + st.city + '.', line: 'shape your ' + (n === 1 ? 'day' : 'days') + ' in ' + st.city,
        note: i === 0 ? 'Places and beds are enough to travel on. Day plans are for people who like them.' : left ? left + (left === 1 ? ' idea' : ' ideas') + ' here still to vote on.' : undefined }, filled)
      s.splits.filter(p => s.stopOf(p)?.id === st.id && !s.later.includes(p.id)).forEach(p =>
        add({ id: 'talk:' + p.id, ch: 5, kind: 'talk', placeId: p.id, stopId: st.id, title: 'You two see ' + p.name + ' differently.', line: 'settle ' + p.name }, false))
    })
  }
  add({ id: 'book', ch: 6, kind: 'book', title: 'Here’s what to book, and when.', line: 'what to book and when' }, s.bookRows.length > 0 && s.bookRows.every(r => r.booked))
  add({ id: 'pack', ch: 7, kind: 'pack', title: 'Ready to go.', line: 'pack and go' }, false)
  return out
}

/* The first thing that still needs an answer. Skipped steps stay skipped until someone picks them up again. */
export const nextStep = (steps: Step[]) => steps.find(x => x.status === 'todo') || null

/* For one stop: which of its parts (stay, days) are still wanted. Skipped parts don't count against it. */
export function stopParts(steps: Step[], stopId: string) {
  const st = (kind: StepKind) => steps.find(x => x.kind === kind && x.stopId === stopId)?.status || 'todo'
  return { stay: st('stay'), days: st('days') }
}
