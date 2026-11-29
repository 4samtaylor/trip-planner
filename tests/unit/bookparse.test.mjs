/* Pasted booking confirmations: what we can read out of them. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBooking } from '../../src/lib/bookparse.ts'

test('an Airbnb confirmation', () => {
  const t = `Reservation confirmed
You're going to Kyoto!
Machiya House near Gion
Check-in
Tue, Apr 13
4:00 PM
Checkout
Fri, Apr 16
11:00 AM
Address
123-4 Gionmachi Minamigawa, Higashiyama-ku, Kyoto
Confirmation code
HMABC12345
Total (USD) $742.18
https://www.airbnb.com/rooms/12345678`
  const p = parseBooking(t, { year: 2027 })
  assert.equal(p.kind, 'airbnb')
  assert.equal(p.from, '2027-04-13'); assert.equal(p.to, '2027-04-16')
  assert.equal(p.code, 'HMABC12345')
  assert.equal(p.amount, 742.18); assert.equal(p.currency, 'USD')
  assert.equal(p.checkin, '4:00 PM')
  assert.equal(p.url, 'https://www.airbnb.com/rooms/12345678')
  assert.match(p.name, /Kyoto|Machiya/)
  assert.match(p.address, /Gionmachi/)
})

test('a Booking.com confirmation in yen', () => {
  const t = `Your booking at Hotel Gracery Shinjuku is confirmed.
Booking number: 4012.556.789
Confirmation number: 4012556789
Check-in: Monday 6 April 2027 (from 14:00)
Check-out: Thursday 9 April 2027 (until 11:00)
Address: 1-19-1 Kabukicho, Shinjuku-ku, Tokyo 160-8466, Japan
Total price ¥ 98,400`
  const p = parseBooking(t)
  assert.equal(p.kind, 'hotel')
  assert.equal(p.name, 'Hotel Gracery Shinjuku')
  assert.equal(p.from, '2027-04-06'); assert.equal(p.to, '2027-04-09')
  assert.equal(p.code, '4012556789')
  assert.equal(p.amount, 98400); assert.equal(p.currency, 'JPY')
  assert.equal(p.checkin, '14:00')
  assert.match(p.address, /Kabukicho/)
})

test('nothing useful: empty fields, no crash', () => {
  const p = parseBooking('see you soon!')
  assert.deepEqual([p.name, p.from, p.to, p.code, p.amount], ['', '', '', '', null])
})

test('arrival details: check-out time, door code, Wi-Fi', () => {
  const p = parseBooking(`Check-in: Apr 6, 2027 after 3:00 PM\nCheck-out: Apr 9, 2027 by 10:00 AM\nDoor code: 4821#\nWiFi network: Kanra-Guest\nWiFi password: sakura2027`)
  assert.equal(p.checkout, '10:00 AM')
  assert.equal(p.door, '4821#')
  assert.equal(p.wifi, 'Kanra-Guest · sakura2027')
})

test('a Booking.com confirmation number with dots', () => {
  const p = parseBooking(`Booking confirmation
Hotel Gracery Shinjuku
Confirmation number: 4821.337.905
PIN code: 8841
Check-in Tuesday, April 6, 2027 (from 2:00 PM)
Check-out Friday, April 9, 2027 (until 11:00 AM)
Total price US$612.40`, { year: 2027 })
  assert.equal(p.code, '4821.337.905')
  assert.equal(p.from, '2027-04-06'); assert.equal(p.to, '2027-04-09')
  assert.equal(p.amount, 612.4)
})
