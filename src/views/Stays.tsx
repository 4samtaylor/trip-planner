/* Stays: Hotel or Airbnb for a stop, "Add your booking" by pasting the confirmation, and the booked stay card. */
import { useEffect, useRef, useState } from 'react'
import { BedDouble, Check, ExternalLink, Home, MapPin } from 'lucide-react'
import { useStore } from '../store'
import { Sheet } from '../components/Sheets'
import { CopyText } from '../components/bits'
import { parseBooking } from '../lib/bookparse'
import { fmtDay, parseYmd } from '../lib/dates'
import { money } from '../lib/logic'
import type { Booking, Stop } from '../lib/types'

export type StayKind = 'hotel' | 'airbnb'
const kindKey = (key: string, id: string) => 'v6.staykind.' + key + '.' + id
export function useStayKind(key: string, id: string, booked?: StayKind): [StayKind, (k: StayKind) => void] {
  const [k, setK] = useState<StayKind>(() => { try { return (localStorage.getItem(kindKey(key, id)) as StayKind) || booked || 'hotel' } catch { return booked || 'hotel' } })
  useEffect(() => { try { setK((localStorage.getItem(kindKey(key, id)) as StayKind) || booked || 'hotel') } catch { /* fine */ } }, [key, id]) // eslint-disable-line react-hooks/exhaustive-deps
  return [k, (x: StayKind) => { setK(x); try { localStorage.setItem(kindKey(key, id), x) } catch { /* fine */ } }]
}
export function StayChoice({ value, onPick }: { value: StayKind; onPick: (k: StayKind) => void }) {
  return <div className="seg6" role="radiogroup" aria-label="Hotel or Airbnb" data-stay-kind>
    <button type="button" role="radio" aria-checked={value === 'hotel'} className={value === 'hotel' ? 'on' : ''} onClick={() => onPick('hotel')}><BedDouble size={16} aria-hidden />Hotel</button>
    <button type="button" role="radio" aria-checked={value === 'airbnb'} className={value === 'airbnb' ? 'on' : ''} onClick={() => onPick('airbnb')}><Home size={16} aria-hidden />Airbnb</button>
  </div>
}

const fmt = (v?: string) => { const d = v ? parseYmd(v) : null; return d ? fmtDay(d).replace(/^\w+, /, '') : '' }
export const amountText = (b: Pick<Booking, 'amount' | 'currency' | 'cost'>) =>
  b.amount != null && b.currency && b.currency !== 'USD' ? (b.currency === 'JPY' ? '¥' + Math.round(b.amount).toLocaleString('en-US') : b.amount.toLocaleString('en-US') + ' ' + b.currency) : b.cost != null ? money(b.cost) : b.amount != null ? money(b.amount) : ''

/* The booked stay, as a card: dates, cost, code, link. On the stop and in Wallet. */
export function BookedStay({ b, city }: { b: Booking; city?: string }) {
  const s = useStore()
  const nights = b.from && b.to ? Math.round((Date.parse(b.to + 'T12:00:00Z') - Date.parse(b.from + 'T12:00:00Z')) / 864e5) : 0
  return <article className={'bstay ' + (b.kind || 'hotel')} data-booked-stay>
    <p className="bstay-k">{b.kind === 'airbnb' ? <Home size={14} aria-hidden /> : <BedDouble size={14} aria-hidden />}{b.kind === 'airbnb' ? 'Airbnb' : 'Hotel'}{city ? ' · ' + city : ''}<span className="bstay-ok"><Check size={13} aria-hidden />Booked{b.owner ? ' by ' + s.who(b.owner) : ''}</span></p>
    <h4>{b.name || 'Your stay'}</h4>
    {(b.from || b.to) && <p className="bstay-d">{fmt(b.from)}{b.to ? ' to ' + fmt(b.to) : ''}{nights > 0 ? ' · ' + nights + (nights === 1 ? ' night' : ' nights') : ''}{b.checkin ? ' · check-in ' + b.checkin : ''}</p>}
    {b.address && <p className="bstay-a"><MapPin size={13} aria-hidden /><CopyText text={b.address} label="address" /><a href={'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(b.address)} target="_blank" rel="noopener noreferrer">Directions ↗</a></p>}
    {(b.checkout || b.door || b.wifi || b.arrival) && <dl className="bstay-arr" data-arrival>
      {b.checkout && <><dt>Check-out</dt><dd>{b.checkout}</dd></>}
      {b.door && <><dt>Door code</dt><dd><CopyText text={b.door} label="door code" /></dd></>}
      {b.wifi && <><dt>Wi-Fi</dt><dd>{b.wifi}</dd></>}
      {b.arrival && <><dt>Note</dt><dd>{b.arrival}</dd></>}
    </dl>}
    <div className="bstay-f">
      {amountText(b) && <b className="bstay-c">{amountText(b)}</b>}
      {b.code && <CopyText text={b.code} label="confirmation code" />}
      {b.url && /^https:\/\//.test(b.url) && <a href={b.url} target="_blank" rel="noopener noreferrer">Open the listing<ExternalLink size={12} aria-hidden /></a>}
    </div>
  </article>
}

/* Paste the confirmation; we fill in what we can read, you fix the rest. Nothing leaves the device but what you save. */
export function BookingSheet({ st, kind, onClose }: { st: Stop; kind: StayKind; onClose: () => void }) {
  const s = useStore()
  const dates = s.stopDates(st.id)
  const year = dates ? dates.from.getFullYear() : s.start ? s.start.getFullYear() : new Date().getFullYear()
  const [text, setText] = useState('')
  const [f, setF] = useState({ name: '', address: '', from: '', to: '', checkin: '', checkout: '', door: '', wifi: '', arrival: '', amount: '', currency: 'USD', code: '', url: '', kind: kind as StayKind })
  const [read, setRead] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  const parse = (t: string) => {
    setText(t)
    if (t.trim().length < 20) return
    const p = parseBooking(t, { year })
    setF(x => ({ ...x, name: p.name || x.name, address: p.address || x.address, from: p.from || x.from, to: p.to || x.to, checkin: p.checkin || x.checkin, checkout: p.checkout || x.checkout, door: p.door || x.door, wifi: p.wifi || x.wifi, amount: p.amount != null ? String(p.amount) : x.amount, currency: p.currency || x.currency, code: p.code || x.code, url: p.url || x.url, kind: /airbnb/i.test(t) ? 'airbnb' : x.kind }))
    setRead(true)
  }
  const badUrl = !!f.url.trim() && !/^https:\/\//.test(f.url.trim())
  const fromUrl = (u: string) => { try { const x = new URL(u); const m = /\/hotel\/[a-z]{2}\/([^./]+)/.exec(x.pathname); return m ? m[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : /airbnb\./.test(x.host) ? 'Airbnb in ' + st.city : '' } catch { return '' } }
  const name = f.name.trim() || fromUrl(f.url.trim())
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name || badUrl || busy) return
    setBusy(true)
    const ok = await s.bookStay(st, { name, address: f.address.trim(), from: f.from, to: f.to, checkin: f.checkin.trim(), checkout: f.checkout.trim(), door: f.door.trim(), wifi: f.wifi.trim(), arrival: f.arrival.trim(), amount: f.amount ? Number(f.amount) : null, currency: f.currency.trim().toUpperCase(), code: f.code.trim(), url: f.url.trim(), kind: f.kind })
    setBusy(false)
    if (ok) { s.celebrate('lock', 'Booked'); onClose() }
  }
  return <Sheet title="Add your booking" sub={'Your stay in ' + st.city + '. Paste the confirmation email or text, we’ll fill in what we can.'} onClose={onClose} narrow>
    <form className="capture bsheet" onSubmit={save} data-booking-sheet>
      <label className="fl">Paste the confirmation<textarea value={text} onChange={e => parse(e.target.value)} rows={4} placeholder="Paste the whole email. It stays on this phone." /></label>
      {read && <p className="tip" data-read>Here’s what we found. Check it over.</p>}
      <StayChoice value={f.kind} onPick={k => set('kind', k)} />
      <label className="fl">Place<input value={f.name} onChange={e => set('name', e.target.value)} placeholder={fromUrl(f.url) || 'e.g. Hotel Kanra'} maxLength={120} name="bname" /></label>
      <label className="fl">Listing link<input value={f.url} onChange={e => set('url', e.target.value)} placeholder="https://" inputMode="url" autoComplete="off" name="burl" /></label>
      {badUrl && <p className="tip warn">Links need to start with https://</p>}
      <div className="row2"><label className="fl">Check-in<input type="date" value={f.from} onChange={e => set('from', e.target.value)} name="bfrom" /></label><label className="fl">Check-out<input type="date" value={f.to} onChange={e => set('to', e.target.value)} name="bto" /></label></div>
      <div className="row2"><label className="fl">Total<input value={f.amount} onChange={e => set('amount', e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" placeholder="0" name="bamount" /></label><label className="fl">Currency<input value={f.currency} onChange={e => set('currency', e.target.value.replace(/[^A-Za-z]/g, '').slice(0, 3))} maxLength={3} name="bcur" /></label></div>
      <div className="row2"><label className="fl">Confirmation code<input value={f.code} onChange={e => set('code', e.target.value)} maxLength={40} name="bcode" /></label><label className="fl">Check-in time<input value={f.checkin} onChange={e => set('checkin', e.target.value)} placeholder="3:00 PM" maxLength={20} name="btime" /></label></div>
      <label className="fl">Address<input value={f.address} onChange={e => set('address', e.target.value)} maxLength={200} name="baddr" /></label>
      <p className="t6-k">For arrival (optional)</p>
      <div className="row2"><label className="fl">Check-out time<input value={f.checkout} onChange={e => set('checkout', e.target.value)} placeholder="11:00 AM" maxLength={20} name="bout" /></label><label className="fl">Door code<input value={f.door} onChange={e => set('door', e.target.value)} maxLength={20} name="bdoor" /></label></div>
      <label className="fl">Wi-Fi<input value={f.wifi} onChange={e => set('wifi', e.target.value)} placeholder="Network · password" maxLength={80} name="bwifi" /></label>
      <label className="fl">Note for arrival<input value={f.arrival} onChange={e => set('arrival', e.target.value)} placeholder="e.g. key in the box by the door" maxLength={200} name="bnote" /></label>
      <div className="g-actions"><button className="btn pri" disabled={!name || badUrl || busy || !s.canEdit}>Save booking</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  </Sheet>
}

/* Coming back from Booking or Airbnb: one prompt to paste the confirmation. "Not yet" is remembered for this stop. */
export function useReturnPrompt(key: string): { out: () => void; ask: boolean; dismiss: () => void; clear: () => void } {
  const left = useRef(false)
  const [ask, setAsk] = useState(false)
  const k = 'v6.return.' + key
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible' && left.current) { left.current = false; try { if (localStorage.getItem(k) !== '1') setAsk(true) } catch { setAsk(true) } } }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [k])
  useEffect(() => setAsk(false), [k])
  return { out: () => { left.current = true }, ask, dismiss: () => { setAsk(false); try { localStorage.setItem(k, '1') } catch { /* fine */ } }, clear: () => setAsk(false) }
}
/* What a link-out fills in, said before you go. */
export function handoffText(city: string, from: Date | null, to: Date | null, guests: number) {
  const d = (x: Date) => fmtDay(x).replace(/^\w+, /, '')
  return [city, from && to ? d(from) + ' to ' + d(to) : 'no dates yet', guests + (guests === 1 ? ' guest' : ' guests'), 'prices may differ'].join(' · ')
}
