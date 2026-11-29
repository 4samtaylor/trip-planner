/* Read what we can out of a pasted booking confirmation (Airbnb, Booking.com, a hotel's own email). Client-side only,
   nothing is sent anywhere. Every field is a guess the person can correct before saving. */
export type Parsed = { name: string; address: string; from: string; to: string; checkin: string; checkout: string; door: string; wifi: string; amount: number | null; currency: string; code: string; url: string; kind: 'airbnb' | 'hotel' }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const ymdOf = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y + '-' + pad(m) + '-' + pad(d) : '')
const ISO = '(?:USD|EUR|GBP|JPY|AUD|CAD|CHF|KRW|THB|SGD|HKD|TWD|CNY|NZD|MXN)\\b'
const SYM: Record<string, string> = { '$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '円': 'JPY', 'A$': 'AUD', 'C$': 'CAD' }

type Hit = { at: number; ymd: string }
/* Every date in the text, with where it is. Years are filled in from `year` when missing. */
function datesIn(t: string, year: number): Hit[] {
  const out: Hit[] = []
  const add = (at: number, ymd: string) => { if (ymd && !out.some(h => h.at === at)) out.push({ at, ymd }) }
  for (const m of t.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) add(m.index!, ymdOf(+m[1], +m[2], +m[3]))
  for (const m of t.matchAll(/\b(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/g)) add(m.index!, ymdOf(+m[1], +m[2], +m[3]))
  /* Apr 6, 2027 · April 6 · Mon, Apr 6 */
  for (const m of t.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/gi)) add(m.index!, ymdOf(m[3] ? +m[3] : year, MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]))
  /* 6 April 2027 · 6 Apr */
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(20\d{2}))?\b/gi)) add(m.index!, ymdOf(m[3] ? +m[3] : year, MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]))
  return out.sort((a, b) => a.at - b.at)
}
const after = (t: string, re: RegExp, hits: Hit[]) => { const m = re.exec(t); if (!m) return ''; return hits.find(h => h.at >= m.index && h.at - m.index < 80)?.ymd || '' }

export function parseBooking(text: string, o: { year?: number } = {}): Parsed {
  const t = String(text || '').replace(/\r/g, '').slice(0, 20000)
  const lines = t.split('\n').map(x => x.trim()).filter(Boolean)
  const year = o.year || new Date().getFullYear()
  const hits = datesIn(t, year)
  let from = after(t, /check[\s-]?in|arriv/i, hits), to = after(t, /check[\s-]?out|depart/i, hits)
  if (!from && hits[0]) from = hits[0].ymd
  if ((!to || to <= from) && from) to = hits.map(h => h.ymd).filter(x => x > from).sort()[0] || ''
  if (from && to && to < from) [from, to] = [to, from]

  const codes = [...t.matchAll(/(?:confirmation|reservation|booking|itinerary)\s*(?:code|number|no\.?|#|id)?\s*(?:is)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,19}|\d{3,4}(?:\.\d{3}){2,3})(?![A-Z0-9])/gi)].map(m => m[1]).filter(x => /\d/.test(x))
  /* A plain code wins; Booking.com's dotted number (4821.337.905) is used when it is all there is. */
  const code = (codes.find(x => !x.includes('.')) || codes[0] || /\b(HM[A-Z0-9]{8})\b/.exec(t)?.[1] || '').toUpperCase()

  let amount: number | null = null, currency = ''
  const money = new RegExp(String.raw`(?:grand\s+total|total\s*(?:price|cost|amount|paid|\([A-Z]{3}\))?|amount\s+paid|you\s+paid|price)\s*[:\-]?\s*(US\$|A\$|C\$|[$€£¥])?[ \t]*(${ISO})?[ \t]*([\d][\d,]*(?:\.\d{1,2})?)[ \t]*(円|${ISO})?`, 'i').exec(t)
  if (money) {
    const n = Number(money[3].replace(/,/g, ''))
    if (isFinite(n) && n > 0) { amount = n; currency = (money[4] ? SYM[money[4]] || money[4].toUpperCase() : money[2] ? money[2].toUpperCase() : '') || SYM[money[1] || ''] || '' }
  }
  if (!currency && /\(([A-Z]{3})\)/.test(money?.[0] || '')) currency = /\(([A-Z]{3})\)/.exec(money![0])![1]

  const timeM = /check[\s-]?in[\s\S]{0,60}?\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})/i.exec(t)
  const checkin = timeM ? timeM[1].replace(/\s+/g, ' ').toUpperCase().replace(/(AM|PM)/, ' $1').replace('  ', ' ').trim() : ''

  const outM = /check[\s-]?out[\s\S]{0,60}?\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})/i.exec(t)
  const checkout = outM ? outM[1].replace(/\s+/g, ' ').toUpperCase().replace(/(\d)(AM|PM)/, '$1 $2').trim() : ''
  const door = /(?:door|lock|key ?box|lockbox|entry|access)\s*(?:code|pin)?\s*(?:is)?\s*[:]?\s*([0-9A-Z#*]{3,10})(?![0-9A-Z])/i.exec(t)?.[1] || ''
  const wifiM = /wi-?fi[^\n]{0,40}?(?:password|pw|pass(?:code)?|key)\s*[:\-]?\s*(\S{4,40})/i.exec(t)
  const wifiN = /wi-?fi\s*(?:network|name|ssid)\s*[:\-]?\s*([^\n]{2,40})/i.exec(t)
  const wifi = [wifiN?.[1]?.trim(), wifiM?.[1]].filter(Boolean).join(' · ')
  const url = (/https:\/\/[^\s<>"')]+/.exec(t)?.[0] || '').replace(/[.,]+$/, '')
  const kind: Parsed['kind'] = /airbnb/i.test(t) ? 'airbnb' : 'hotel'

  let name = ''
  const nm = /(?:your (?:stay|reservation|booking) (?:at|in)|reservation (?:at|for)|booked at|welcome to|you're going to|you’re going to|booking confirmation[:\-]?\s*for)\s+([^\n.!]{3,80})/i.exec(t)
  if (nm) name = nm[1].trim()
  if (!name) name = lines.find(l => /\b(hotel|inn|ryokan|hostel|resort|apartment|house|suites?|lodge|villa|guesthouse|machiya)\b/i.test(l) && l.length <= 80 && !/check|total|policy|cancel/i.test(l)) || ''
  name = name.replace(/\s+(?:is confirmed|has been confirmed).*$/i, '').replace(/[,:]$/, '').trim()

  let address = ''
  const ad = /address\s*[:\-]?\s*([^\n]{6,140})/i.exec(t)
  if (ad) address = ad[1].trim()
  if (!address) address = lines.find(l => l.length <= 140 && /(\d+[-–]\d+|\d+\s+\w+\s+(street|st\.?|road|rd\.?|avenue|ave\.?)|chome|[一-龯]+区|\b\d{3}-\d{4}\b)/i.test(l) && !/total|price|code|confirmation|\b20\d{2}\b/i.test(l)) || ''

  return { name, address, from, to, checkin, checkout, door: /\d/.test(door) ? door : '', wifi, amount, currency, code, url, kind }
}
