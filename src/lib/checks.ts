/* "Check our plan": the things a careful travel agent would catch. All by rule, no AI needed. */
import type { Store } from '../store'
import { consensus, mustBy } from './logic'
import { BIG_TYPES, closedOn } from './rules'
import { ONLY_SLOT, candOf, hostFor, nightsAdvice, normSlot, slotLabel } from './expert'
import { nightsOf, stayName } from './plan'
import { buildSteps, chKey, stopParts } from './steps'

export type Finding = { id: string; tone: 'warn' | 'tip'; text: string; detail?: string; fix?: { label: string; run: () => void } }

export function checkPlan(s: Store): Finding[] {
  const out: Finding[] = []
  const stops = s.stops
  if (!stops.length) return [{ id: 'empty', tone: 'tip', text: 'No route yet.', detail: 'Pick your places and the checks start working.', fix: { label: 'Add places', run: () => { s.closeSheet(); s.setFocus('places'); s.go({ name: 'trip' }) } } }]
  const steps = buildSteps(s)
  const skippedCh = (c: number) => s.trip.guide?.[chKey(c)] === 'skipped'
  const toStep = (id: string) => () => { s.setFocus(id); s.setGuideOpen(true); s.go({ name: 'trip' }) }
  const toStop = (id: string) => () => s.go({ name: 'days', id })
  const toDay = (n: number) => () => { const st = s.dayStop(n); if (st) s.go({ name: 'days', id: st.id, day: n }) }

  /* nights */
  if (s.avail != null && s.placed !== s.avail) {
    const d = s.avail - s.placed
    out.push({ id: 'nights', tone: 'warn', text: d > 0 ? d + (d === 1 ? ' night has' : ' nights have') + ' no bed yet.' : 'You’ve placed ' + -d + ' more ' + (d === -1 ? 'night' : 'nights') + ' than you have.', detail: s.placed + ' of ' + s.avail + ' nights placed.', fix: { label: 'Fix nights', run: toStep('nights') } })
  }
  stops.forEach(st => {
    const a = nightsAdvice(st.city, nightsOf(st))
    if (a.tone === 'warn') out.push({ id: 'n:' + st.id, tone: 'tip', text: st.city + ': ' + a.text, fix: { label: 'Change nights', run: toStep('nights') } })
  })
  /* a lot of moving */
  const n = s.placed
  if (stops.length >= 4 && n / stops.length < 2) out.push({ id: 'moving', tone: 'tip', text: 'That’s a new bed every ' + (Math.round((n / stops.length) * 10) / 10) + ' nights.', detail: 'Each move costs about half a day. Consider turning one stop into a day trip.' })

  /* stays */
  const noStay = stops.filter(st => !stayName(st) && stopParts(steps, st.id).stay !== 'skipped')
  if (noStay.length) out.push({ id: 'stay', tone: 'warn', text: 'Nowhere to sleep yet in ' + noStay.map(x => x.city).join(', ') + '.', detail: noStay.some(x => /kyoto|hakone/i.test(x.city)) ? 'Kyoto and Hakone fill first.' : undefined, fix: { label: 'Find a hotel', run: () => s.go({ name: 'stop', id: noStay[0].id }) } })
  const unbooked = stops.filter(st => stayName(st) && !s.lodgingBooked(st))
  if (unbooked.length) out.push({ id: 'unbooked', tone: 'tip', text: stayName(unbooked[0]) + ' in ' + unbooked[0].city + ' isn’t booked yet' + (unbooked.length > 1 ? ', and ' + (unbooked.length - 1) + ' more' : '') + '.', fix: { label: 'Open ' + unbooked[0].city, run: () => s.go({ name: 'stop', id: unbooked[0].id }) } })
  /* flights that are planned but not booked */
  const legsOpen = s.okLegs.filter(l => !s.flights.some(f => f.from === l.from && f.to === l.to))
  if (legsOpen.length && s.daysToGo != null && s.daysToGo < 120) out.push({ id: 'flights', tone: 'tip', text: (legsOpen.length === 1 ? 'The ' + legsOpen[0].from + ' to ' + legsOpen[0].to + ' flight isn’t' : legsOpen.length + ' flights aren’t') + ' booked yet.', detail: 'Fares usually climb inside four months.', fix: { label: 'Find flights', run: toStep('flights') } })

  /* must-haves and yes-votes in places that are not on the route */
  const off = new Map<string, string[]>()
  s.offRoute.filter(p => mustBy(p).length || p.status === 'Must-do' || consensus(p) === 'both').forEach(p => off.set(p.city, [...(off.get(p.city) || []), p.name]))
  off.forEach((names, city) => {
    const host = hostFor(city, stops.map(x => x.city))
    out.push({ id: 'off:' + city, tone: 'warn', text: names[0] + (names.length > 1 ? ' and ' + (names.length - 1) + ' more' : '') + ' ' + (names.length > 1 ? 'are' : 'is') + ' on your list, but ' + city + ' isn’t on the route.',
      detail: host ? candOf(city)?.sideText : undefined, fix: { label: host ? 'Add as a day trip from ' + host : 'Add ' + city, run: () => s.addStop(city) } })
  })

  /* disagreements */
  if (s.splits.length && !skippedCh(5)) out.push({ id: 'splits', tone: 'warn', text: 'You disagree on ' + s.splits.length + (s.splits.length === 1 ? ' spot: ' + s.splits[0].name + '.' : ' spots.'), detail: 'Settle them before you book around them.', fix: { label: 'Talk it through', run: () => { s.setLater([]); toStep('talk:' + s.splits[0].id)() } } })

  /* days: closures, wrong time of day, pace, meal gaps */
  const anyPlanned = s.live.some(p => p.day)
  for (let d = 1; d <= s.nDays; d++) {
    const list = s.scheduled(d)
    const st = s.dayStop(d)
    for (const p of list) {
      const c = closedOn(p.id, s.weekdayOf(d))
      if (c) out.push({ id: 'closed:' + p.id, tone: c.sure ? 'warn' : 'tip', text: p.name + ' is on Day ' + d + '. ' + c.text, fix: { label: 'Open Day ' + d, run: toDay(d) } })
      const only = ONLY_SLOT[p.id]
      if (only && !only.slots.includes(normSlot(p.slot))) out.push({ id: 'slot:' + p.id, tone: 'warn', text: only.text + ', and it’s in your ' + slotLabel(normSlot(p.slot)).toLowerCase() + '.', fix: { label: 'Move to ' + slotLabel(only.slots[0]).toLowerCase(), run: () => s.schedule(p, d, only.slots[0]) } })
    }
    const sights = list.filter(p => ['am', 'pm'].includes(normSlot(p.slot))).length
    const bigs = list.filter(p => BIG_TYPES.includes(p.type))
    if (bigs.length >= 2) out.push({ id: 'big:' + d, tone: 'warn', text: 'Day ' + d + ' has two big things: ' + bigs.map(b => b.name).slice(0, 2).join(' and ') + '.', detail: 'Each takes most of a day.', fix: { label: 'Open Day ' + d, run: toDay(d) } })
    else if (sights > 3) out.push({ id: 'pace:' + d, tone: 'tip', text: 'Day ' + d + (st ? ' in ' + st.city : '') + ' is packed: ' + sights + ' sights.', detail: 'Three is a full day. Leave room to wander.', fix: { label: 'Open Day ' + d, run: toDay(d) } })
  }
  if (anyPlanned && !skippedCh(5)) stops.forEach(st => {
    if (stopParts(steps, st.id).days === 'skipped') return
    const ds = s.daysOfStop(st.id)
    const planned = ds.flatMap(d => s.scheduled(d))
    if (!planned.length) return
    const dinnerless = ds.filter(d => !(st === stops[stops.length - 1] && d === ds[ds.length - 1] && ds.length > 1)).filter(d => !s.scheduled(d).some(p => normSlot(p.slot) === 'dinner'))
    if (!dinnerless.length) return
    /* A known dinner spot on the shortlist that isn't on a day yet. */
    const cand = s.placesOfStop(st.id).find(p => !p.day && ONLY_SLOT[p.id]?.slots.includes('dinner') && consensus(p) !== 'out' && consensus(p) !== 'talk')
    if (cand) out.push({ id: 'dinner:' + st.id, tone: 'tip', text: 'No dinner plan in ' + st.city + ': ' + ONLY_SLOT[cand.id].text + '.', fix: { label: 'Add to Day ' + dinnerless[0] + ' dinner', run: () => s.schedule(cand, dinnerless[0], 'dinner') } })
    else if (dinnerless.length === ds.length) out.push({ id: 'dinner:' + st.id, tone: 'tip', text: 'No dinner planned in ' + st.city + ' yet.', detail: 'Fine to wing it. Popular places need a booking.', fix: { label: 'Open ' + st.city, run: toStop(st.id) } })
  })
  /* must-haves not on a day, once days are being planned */
  if (anyPlanned && !skippedCh(5)) {
    const loose = s.live.filter(p => mustBy(p).length && !p.day && s.stopOf(p))
    if (loose.length) out.push({ id: 'must', tone: 'tip', text: (loose.length === 1 ? loose[0].name + ' is a must-have' : loose.length + ' must-haves are') + ' not on a day yet.', fix: { label: 'Open ' + s.stopOf(loose[0])!.city, run: toStop(s.stopOf(loose[0])!.id) } })
  }

  /* luggage: a one-night onsen stop between two cities */
  stops.forEach((st, i) => {
    if (s.japan && i > 0 && i < stops.length - 1 && nightsOf(st) === 1 && /hakone|kinosaki|kawaguchiko|miyajima/i.test(st.city)) {
      const before = s.daysOfStop(stops[i - 1].id).slice(-1)[0]
      if (before && !s.dayMap['d' + before]?.forward) out.push({ id: 'bags:' + st.id, tone: 'tip', text: 'Send your bags from ' + stops[i - 1].city + ' straight to ' + stops[i + 1].city + '.', detail: 'Take a small overnight bag to ' + st.city + '. About ¥2,500 a bag, from the hotel front desk.',
        fix: { label: 'Remind us on Day ' + before, run: () => { if (s.guard()) { void s.setDay(before, { forward: true }); s.notify('Reminder added to Day ' + before, () => { void s.setDay(before, { forward: null }) }) } } } })
    }
  })

  /* bookings with a clock on them */
  const due = !s.datesSure ? [] : s.bookRows.filter(r => !r.booked && (r.tone === 'late' || r.tone === 'open' || r.tone === 'soon'))
  const late = due.filter(r => r.tone === 'late')
  if (late.length) out.push({ id: 'late', tone: 'warn', text: late.length + (late.length === 1 ? ' booking is' : ' bookings are') + ' past the book-by date: ' + late.slice(0, 2).map(r => r.item).join(', ') + (late.length > 2 ? '…' : '') + '.', fix: { label: 'Open bookings', run: () => s.openSheet('book') } })
  const unowned = !s.datesSure ? [] : s.bookRows.filter(r => !r.booked && !r.owner && r.days != null && r.days <= 30 && r.tone !== 'late')
  if (unowned.length) out.push({ id: 'owner', tone: 'tip', text: 'Nobody is handling ' + unowned[0].item + (unowned.length > 1 ? ' and ' + (unowned.length - 1) + ' more' : '') + '.', detail: unowned[0].dateLabel, fix: { label: 'Open bookings', run: () => s.openSheet('book') } })
  if (!s.datesSure) out.push({ id: 'dates', tone: 'tip', text: 'No start date yet, so booking deadlines can’t be worked out.', fix: { label: 'Choose dates', run: toStep('dates') } })
  return out
}
