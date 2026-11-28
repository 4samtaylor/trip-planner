import { useState } from 'react'
import { ChevronDown, ExternalLink, X } from 'lucide-react'
import { useStore } from '../store'
import { balance, money, money2 } from '../lib/logic'
import { CATS } from '../lib/rules'
import { stayName } from '../lib/plan'
import type { BookRow } from '../lib/rules'
import type { Expense } from '../lib/types'
import { Avatar, CopyText, Empty, Head } from '../components/bits'
import { JPY_PER_USD } from '../lib/estimate'
import { Field } from '../components/Field'

function Row({ r }: { r: BookRow }) {
  const s = useStore()
  const ro = !s.canEdit
  const b = s.bookings[r.key]
  /* Flights and stays carry details, so ticking them opens the right form instead of flipping a bare switch. */
  const stop = r.stop ? s.stops.find(x => x.id === r.stop || x.city === r.stop) : undefined
  const toggle = () => {
    if (r.flight) { s.closeSheet(); s.setFlightForm({ flight: r.flight }); return }
    if (r.leg && !r.booked) { s.closeSheet(); s.setFlightForm({ leg: r.leg }); return }
    s.markBooked(r.key, r.place, !r.booked, r.item)
  }
  return <li className={'brow ' + r.tone + (r.booked ? ' booked' : '')} data-key={r.key}>
    <label className="bcheck"><input type="checkbox" checked={r.booked} disabled={ro} onChange={toggle} aria-label={(r.booked ? 'Booked: ' : 'Mark booked: ') + r.item} /></label>
    <div className="bitem">
      <b>{s.isNew(b, 'wallet') && <i className="newdot" />}{r.item}</b>
      {r.note && <span className="bnote">{r.note}</span>}
      {r.hint && !r.booked && <span className="bnote hint-act">{r.hint}</span>}
      {stop && <a className="bnote blink" href={'#d/stays/' + stop.id} onClick={e => { e.preventDefault(); s.setStep('stays', stop.id) }}>{stayName(stop) ? 'Open the stay' : 'Find a place to stay'}</a>}
      {r.place && <button type="button" className="link bnote blink" onClick={() => s.followTarget('place:' + r.place!.id)}>See the spot</button>}
      {r.flight && <button type="button" className="link bnote blink" onClick={() => { s.closeSheet(); s.setFlightForm({ flight: r.flight }) }}>Flight details</button>}
    </div>
    <div className="bwhen">
      <span className="bdate">{r.dateLabel || '–'}</span>
      {r.timeLabel && <span className="btime">{r.timeLabel}</span>}
    </div>
    <span className={'count ' + r.tone}>{r.countdown || (r.booked ? 'Booked' : '')}</span>
    <div className="bfields">
    <label className="bf own"><span>Who</span>
      <select value={r.owner} disabled={ro} aria-label={'Who books ' + r.item} onChange={e => { if (s.guard()) void s.setBooking(r.key, { owner: e.target.value || null }, 'owner') }}>
        <option value="">Nobody</option>
        {s.people.map(id => <option key={id} value={id}>{s.who(id)}</option>)}
      </select>
    </label>
    <label className="bf code"><span>Confirmation #</span>
      <Field value={r.code} ro={ro || !!r.flight} placeholder="Code" label={'Confirmation number for ' + r.item} onSave={v => { void s.setBooking(r.key, { code: v }); const st = stop && typeof stop.stay === 'object' && stop.stay ? stop : null; if (st) void s.setStop(st.id, { stay: { confirmation: v } }, 'stay') }} />
    </label>
    <label className="bf cost"><span>Cost $</span>
      <Field type="number" value={r.cost ?? ''} ro={ro || !!r.flight} placeholder="0" label={'Cost in dollars for ' + r.item}
        onSave={v => { const n = v === '' ? null : Number(v); void (r.place ? s.setPlace(r.place.id, { cost: n }, 'booking') : s.setBooking(r.key, { cost: n })) }} />
    </label>
    </div>
  </li>
}

function Timeline() {
  const s = useStore()
  const todo = s.bookRows.filter(r => !r.booked)
  const counts: Record<string, number> = {}
  todo.forEach(r => { counts[r.owner || ''] = (counts[r.owner || ''] || 0) + 1 })
  const ids = [...s.people, ''].filter((id, i, a) => a.indexOf(id) === i)
  return <section className="panel" id="sec-bookings">
    <Head title="To book" sub={s.datesOk ? 'Sorted by what’s due first. Flights and stays you save show up here on their own.' : 'Set your trip dates and every deadline fills in.'}
      right={!s.datesOk ? <button type="button" className="btn pri" onClick={() => s.setStep('when')}>Choose dates</button> : undefined} />
    <div className="split" aria-label="Who is booking what">
      <span className="split-l">Left to book</span>
      {ids.map(id => <span key={id || 'none'} className={'split-i' + (!id && counts[''] ? ' warn' : '')}><Avatar id={id || null} /> {id ? s.who(id) : 'Nobody'} <b>{counts[id] || 0}</b></span>)}
    </div>
    {s.loading ? <Empty>Loading bookings…</Empty> : <ul className="blist">
      <li className="bhead" aria-hidden><span /><span>Item</span><span>When</span><span /><span>Who</span><span>Confirmation #</span><span>Cost $</span></li>
      {s.bookRows.map(r => <Row key={r.key} r={r} />)}</ul>}
  </section>
}

function Budget() {
  const s = useStore()
  const ro = !s.canEdit
  const { byCat, planned, booked, target, extra } = s.budget
  const t = s.travelers
  const each = (n: number) => (n ? money(n / t) + ' each' : ' ')
  const e = s.est
  const scale = Math.max(e.total, e.target, 1)
  const pct = (n: number) => (n / scale) * 100 + '%'
  const rate = (k: 'hotel' | 'food' | 'fun', label: string, unit: string) => <label className="rate"><span>{label}</span>
    <Field type="number" value={s.trip.est?.[k] ?? ''} ro={ro} placeholder={String(Math.round(e.rates[k]))} label={label + ' estimate in dollars'} onSave={v => s.setTrip({ est: { [k]: v === '' ? null : Number(v) } })} /><small>{unit}</small></label>
  return <section className="panel" id="sec-budget">
    <Head title="Budget" sub="Costs on bookings and spots add up here. Anything not priced yet gets an estimate you can change." />
    <div className="budget-snap wide" data-budget>
      <p className="bs-top"><b>{money(e.total) === '–' ? '$0' : money(e.total)}</b><span>estimated total{t > 1 ? ' · ' + (money(e.perPerson) === '–' ? '$0' : money(e.perPerson)) + ' each' : ''}</span></p>
      <div className="bs-bar" role="img" aria-label={money(e.booked) + ' booked, ' + money(e.planned) + ' planned, ' + money(e.estimated) + ' estimated'}>
        <i className="bk" style={{ width: pct(e.booked) }} /><i className="pl" style={{ width: pct(e.planned) }} /><i className="es" style={{ width: pct(e.estimated) }} />
        {e.target > 0 && <u style={{ left: pct(e.target) }} title={'Target ' + money(e.target)} />}
      </div>
      <ul className="bs-key"><li className="bk"><i />Booked<b>{money(e.booked)}</b></li><li className="pl"><i />Planned<b>{money(e.planned)}</b></li><li className="es"><i />Estimate<b>{money(e.estimated)}</b></li></ul>
      {e.lines.some(l => l.estimated > 0) && <details className="est"><summary>How the estimate is made</summary>
        <ul className="est-lines">{e.lines.filter(l => l.estimated > 0).map(l => <li key={l.cat}><span><b>{l.cat}</b><small>{l.note}</small></span><em>{money(l.estimated)} <i>estimate</i></em></li>)}</ul>
        <div className="rates">{rate('hotel', 'Hotel', 'a room a night')}{rate('food', 'Food', 'a day each')}{rate('fun', 'Things to do', 'a day each')}</div>
        <p className="hint">{s.japan ? 'Defaults for Japan: a ¥18,000 room and ¥6,000 of food a day each, at ¥' + JPY_PER_USD + ' to the dollar. ' : ''}Type your own numbers and the estimate follows. A price on a booking always replaces the guess.</p>
      </details>}
    </div>
    <div className="stats3">
      <label className="stat edit"><span>Target per person (USD)</span>
        <Field type="number" value={target ? Math.round(target / t) : ''} ro={ro} placeholder="e.g. 3500" label="Budget target per person" onSave={v => s.setTrip({ budget: v === '' ? null : Number(v) * t })} />
        <small>{target ? money(target) + ' total for ' + t : 'For ' + t + ' travelers'}</small></label>
      <div className="stat"><span>Planned</span><b>{money(planned)}</b><small>{each(planned)}</small></div>
      <div className="stat"><span>Booked so far</span><b>{money(booked)}</b><small>{each(booked)}</small></div>
    </div>
    {target > 0 && <div className="meter-wrap">
      <div className="meter" role="img" aria-label={money(planned) + ' planned of ' + money(target)}><i className={planned > target ? 'over' : ''} style={{ width: Math.min(100, planned / target * 100) + '%' }} /><i className="bk" style={{ width: Math.min(100, booked / target * 100) + '%' }} /></div>
      <p className="hint">{planned > target ? <b className="bad">{money(planned - target)} over the target</b> : <><b>{money(target - planned)}</b> left to plan</>}</p>
    </div>}
    <div className="tablewrap">
      <table className="bud">
        <thead><tr><th>Category</th><th>Bookings</th><th>Extra</th><th>Planned</th><th>Each</th></tr></thead>
        <tbody>{CATS.map(c => { const tot = byCat[c].plan + extra(c); return <tr key={c}>
          <td>{c}</td><td>{money(byCat[c].plan)}</td>
          <td><Field type="number" value={s.trip.extras?.[c] ?? ''} ro={ro} placeholder="0" label={'Extra for ' + c} onSave={v => s.setTrip({ extras: { [c]: v === '' ? null : Number(v) } })} /></td>
          <td>{money(tot)}</td><td className="muted">{money(tot / t)}</td></tr> })}</tbody>
        <tfoot><tr><td>Total</td><td>{money(CATS.reduce((a, c) => a + byCat[c].plan, 0))}</td><td>{money(CATS.reduce((a, c) => a + extra(c), 0))}</td><td>{money(planned)}</td><td>{money(planned / t)}</td></tr></tfoot>
      </table>
    </div>
    <label className="trav">Travelers
      <Field type="number" value={t} ro={ro} min="1" max="8" label="Number of travelers" onSave={v => s.setTrip({ travelers: Math.max(1, Math.min(8, Math.round(Number(v) || 2))) })} />
    </label>
  </section>
}

function Costs() {
  const s = useStore()
  const ro = !s.canEdit
  const me = s.uid || ''
  const [f, setF] = useState<{ what: string; amount: string; paidBy: string; split: Expense['split'] }>({ what: '', amount: '', paidBy: '', split: 'even' })
  const paidBy = f.paidBy || me
  const net = balance(s.expenses, s.uid)
  const other = (id: string) => (id === me ? s.friendName : 'you')
  const splitText = (e: Expense) => e.split === 'payer' ? 'just ' + (e.paidBy === me ? 'you' : s.nameOf(e.paidBy)) : e.split === 'other' ? 'all for ' + other(e.paidBy || '') : 'split evenly'
  function add(ev: React.FormEvent) {
    ev.preventDefault()
    const amt = Math.round(Number(f.amount) * 100) / 100
    if (!f.what.trim() || !(amt > 0) || !s.guard()) return
    void s.write('expenses/e' + Date.now().toString(36), { what: f.what.trim().slice(0, 120), amount: amt, paidBy, split: f.split || 'even', at: Date.now() }, { create: true, kind: 'expense' })
    setF({ what: '', amount: '', paidBy: f.paidBy, split: f.split })
  }
  return <section className="panel" id="sec-costs">
    <Head title="Shared costs" sub="Log what one of you paid for both. The balance keeps itself." />
    <p className={'balance' + (net === 0 ? ' even' : '')} aria-live="polite">
      {!s.expenses.length ? 'Nothing logged yet' : net === 0 ? 'You’re all square' : net > 0 ? <>{s.friend ? s.nameOf(s.friend) : 'Your friend'} owes you <b>{money2(net)}</b></> : <>You owe {s.friend ? s.nameOf(s.friend) : 'your friend'} <b>{money2(-net)}</b></>}
    </p>
    <ul className="exp">
      {s.expenses.map(e => <li key={e.id}>
        <span className="exp-w">{String(e.what || 'Cost')}</span>
        <span className="exp-m">{s.who(e.paidBy)} paid · {splitText(e)}</span>
        <b>{money2(Number(e.amount) || 0)}</b>
        <button type="button" className="icon-btn sm" disabled={ro} aria-label={'Remove cost: ' + String(e.what || '')} onClick={() => s.removeDoc('expenses', e, String(e.what || 'the cost'))}><X size={14} /></button>
      </li>)}
    </ul>
    <form className="exp-add" onSubmit={add}>
      <label className="fl what">What<input value={f.what} onChange={e => setF({ ...f, what: e.target.value })} placeholder="e.g. Ryokan deposit" disabled={ro} /></label>
      <label className="fl">Amount (USD)<input type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} placeholder="0" disabled={ro} /></label>
      <label className="fl">Paid by<select value={paidBy} onChange={e => setF({ ...f, paidBy: e.target.value })} disabled={ro}>
        {s.people.length ? s.people.map(id => <option key={id} value={id}>{s.who(id)}</option>) : <option value="">You</option>}</select></label>
      <label className="fl">Split<select value={f.split} onChange={e => setF({ ...f, split: e.target.value as Expense['split'] })} disabled={ro}>
        <option value="even">Split evenly</option>
        <option value="payer">Just {paidBy === me ? 'me' : s.nameOf(paidBy)}</option>
        <option value="other">Just {paidBy === me ? (s.friend ? s.nameOf(s.friend) : 'them') : 'me'}</option></select></label>
      <button className="btn pri" disabled={ro || !f.what.trim() || !(Number(f.amount) > 0)}>Add cost</button>
    </form>
    {!s.friend && s.canEdit && <p className="hint">Your friend shows up in “Paid by” once they open the page.</p>}
  </section>
}

export function Checklist({ group }: { group: 'To do' | 'Pack' }) {
  const s = useStore()
  const ro = !s.canEdit
  const [text, setText] = useState('')
  const mine = s.items.filter(i => (i.group || 'To do') === group)
  const done = mine.filter(i => i.done).length
  return <section className="panel" id="sec-check">
    <Head title={group === 'Pack' ? 'Pack' : 'Before you go'} sub={done + ' of ' + mine.length + ' done'} />
    <ul className="checks">
      {mine.map(i => <li key={i.id} className={i.done ? 'done' : ''}>
        <label><input type="checkbox" checked={!!i.done} disabled={ro} onChange={() => { if (s.guard()) void s.write('checklist/' + i.id, { done: !i.done }, { kind: 'check' }) }} /><span>{i.text}</span></label>
        <button type="button" className="icon-btn sm" disabled={ro} aria-label={'Remove ' + i.text} onClick={() => s.removeDoc('checklist', i, '“' + i.text + '”')}><X size={14} /></button>
      </li>)}
    </ul>
    <form className="addrow" onSubmit={e => {
      e.preventDefault(); const t = text.trim(); if (!t || !s.guard()) return
      void s.write('checklist/c' + Date.now().toString(36), { text: t, group, done: false, order: Math.max(0, ...s.items.map(x => x.order || 0)) + 10 }, { create: true, kind: 'add' }); setText('')
    }}>
      <input value={text} onChange={e => setText(e.target.value)} placeholder={group === 'Pack' ? 'Add something to pack' : 'Add a to-do'} aria-label={group === 'Pack' ? 'Add something to pack' : 'Add a to-do'} disabled={ro} />
      <button className="btn" disabled={ro || !text.trim()}>Add</button>
    </form>
  </section>
}

/* Everything booked, as passes: the name, when, and the code in big type. Tap a code to copy it. */
function Passes() {
  const s = useStore()
  const rows = s.bookRows.filter(r => r.booked)
  if (!rows.length) return null
  return <section className="panel" id="sec-booked">
    <Head title="Booked" sub="Tap a code to copy it." />
    <ul className="passes">{rows.map(r => { const stop = r.stop ? s.stops.find(x => x.id === r.stop || x.city === r.stop) : undefined; return <li key={r.key} className="bpass" data-pass={r.key}>
      <span className="bpass-k">{r.flight ? 'Flight' : r.key.startsWith('lodging') ? 'Stay' : r.cat || 'Booking'}</span>
      <b>{stop && stayName(stop) ? stayName(stop) : r.item}</b>
      <small>{[stop && stayName(stop) ? stop.city : '', r.note && !(stop && stayName(stop)) ? r.note : '', r.owner ? s.who(r.owner) + ' booked' : '', r.cost ? money(r.cost) : ''].filter(Boolean).join(' · ')}</small>
      {r.code ? <CopyText text={r.code} label={'confirmation code for ' + r.item} big /> : <span className="bpass-none">No code saved</span>}
    </li> })}</ul>
  </section>
}

/* The one thing to book next, with who has it. Then two open lists and two folded rows. */
function NextUp() {
  const s = useStore()
  const todo = s.bookRows.filter(r => !r.booked).slice().sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999))
  const r = todo[0]
  const done = s.bookRows.filter(x => x.booked).length
  if (!s.bookRows.length) return <section className="panel next6"><p className="t6-k">Next to book</p><p className="g-sub">Nothing to book yet. Lock in a route and stays, and they line up here.</p></section>
  if (!r) return <section className="panel next6"><p className="t6-k">Next to book · {done} of {s.bookRows.length} done</p><p className="next6-ok"><b>Everything is booked.</b> Codes are below, tap to copy.</p></section>
  const stop = r.stop ? s.stops.find(x => x.id === r.stop || x.city === r.stop) : undefined
  const link = r.flight ? '' : stop ? 'https://www.booking.com/searchresults.html?ss=' + encodeURIComponent((stayName(stop) || stop.city) + ', ' + stop.city) : r.place?.url && /^https:\/\//.test(r.place.url) ? r.place.url : ''
  const book = () => { if (r.leg) { s.setFlightForm({ leg: r.leg }); return } s.markBooked(r.key, r.place, true, r.item) }
  return <section className="panel next6" data-next6={r.key}>
    <p className="t6-k">Next to book · {done} of {s.bookRows.length} done</p>
    <div className={'next6-c ' + r.tone}>
      <b>{stop && stayName(stop) ? stop.city + ' · ' + stayName(stop) : r.item}</b>
      <span>{[r.dateLabel, r.cost ? 'About ' + money(r.cost) : '', r.countdown].filter(Boolean).join(' · ') || r.note || 'No deadline'}</span>
      <span className="muted">{r.owner ? s.who(r.owner) + (r.owner === s.uid ? ' have it' : ' has it') : 'Nobody has it yet'}</span>
      <div className="g-actions">
        {link && <a className="btn" href={link} target="_blank" rel="noopener noreferrer">Book<ExternalLink size={13} aria-hidden /></a>}
        {!r.owner && <button type="button" className="btn" disabled={!s.canEdit} onClick={() => { if (s.guard() && s.uid) { void s.setBooking(r.key, { owner: s.uid }, 'owner'); s.celebrate('lock', 'It’s yours') } }}>I’ll book it</button>}
        <button type="button" className="btn pri" disabled={!s.canEdit} onClick={book}>Booked</button>
      </div>
    </div>
  </section>
}
function Folded({ title, n, children, open }: { title: string; n?: number; children: React.ReactNode; open?: boolean }) {
  return <details className="fold6" open={open}><summary><b>{title}</b>{n != null && <span>{n}</span>}<ChevronDown size={16} aria-hidden /></summary>{children}</details>
}

export default function Book() {
  const s = useStore()
  const todo = s.bookRows.filter(r => !r.booked).length, booked = s.bookRows.filter(r => r.booked).length
  return <section className="book wallet w6" aria-label="Wallet">
    <div className="page-h"><h2>Wallet</h2></div>
    <NextUp />
    <Folded title="To book" n={todo} open><Timeline /></Folded>
    <Folded title="Booked" n={booked} open={booked > 0}><Passes /></Folded>
    <Folded title="Budget"><Budget /></Folded>
    <Folded title="Shared costs"><Costs /></Folded>
    {s.japan && <Folded title="Rail pass or single tickets?"><section className="panel note" id="sec-rail">
      <p>A 7-day JR Pass (¥50,000) costs more than single tickets for Tokyo → Kyoto → Hiroshima → Osaka (~¥36–38k). Consider single tickets, or the Kansai-Hiroshima Area Pass (5 days, ¥17,000) for the western leg. Check <a href="https://japanrailpass.net" target="_blank" rel="noopener noreferrer">japanrailpass.net</a>.</p>
    </section></Folded>}
  </section>
}
