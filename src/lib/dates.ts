/* Calendar dates are kept as UTC noon so they never shift with the viewer's time zone. */
export const DAY = 864e5

export function parseYmd(s?: string | null): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d, 12))
  return isNaN(+dt) ? null : dt
}
export const ymd = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: Date, n: number) => new Date(+d + n * DAY)
export const daysBetween = (a: Date, b: Date) => Math.round((+b - +a) / DAY)
export function today(): Date {
  const n = new Date()
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), 12))
}
export const fmtDay = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
export function fmtDate(d: Date): string {
  const far = d.getUTCFullYear() !== today().getUTCFullYear() && Math.abs(daysBetween(today(), d)) > 300
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: far ? 'numeric' : undefined, timeZone: 'UTC' })
}
export const weekday = (d: Date) => d.getUTCDay()

/* The real instant of a wall-clock time in Japan (JST is UTC+9, no daylight saving). */
export function jstInstant(d: Date, h: number, m = 0): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h - 9, m))
}
function clock(inst: Date, timeZone: string): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(inst)
  const g = (t: string) => parts.find(p => p.type === t)?.value || ''
  const min = g('minute')
  return { day: g('month') + ' ' + g('day'), time: g('hour') + (min === '00' ? '' : ':' + min) + g('dayPeriod').toLowerCase() }
}
/* "Mar 10, 10:00 JST": the release time as Japan sees it. */
export function jstLabel(inst: Date): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false }).format(inst)
  return clock(inst, 'Asia/Tokyo').day + ', ' + p + ' JST'
}
/* The viewer's own time zone, from the browser. Pacific gets its plain name. */
export function localZone(inst: Date): { tz: string | undefined; name: string } {
  let tz: string | undefined
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone } catch { tz = undefined }
  if (tz === 'America/Los_Angeles') return { tz, name: 'Pacific' }
  let name = 'your time'
  try { name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(inst).find(p => p.type === 'timeZoneName')?.value || name } catch { /* keep the fallback */ }
  return { tz, name }
}
/* The calendar date (as UTC noon) and clock time of an instant where the viewer is. */
export function localOf(inst: Date): { date: Date; time: string; zone: string } {
  const z = localZone(inst)
  const date = new Date(Date.UTC(inst.getFullYear(), inst.getMonth(), inst.getDate(), 12))
  let time: string
  try { time = clock(inst, z.tz || 'UTC').time } catch { time = inst.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) }
  if (!z.tz) time = inst.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return { date, time, zone: z.name }
}
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, now - at) / 1000
  if (s < 90) return 'just now'
  if (s < 3600) return Math.round(s / 60) + 'm ago'
  if (s < 86400) return Math.round(s / 3600) + 'h ago'
  if (s < 86400 * 14) return Math.round(s / 86400) + 'd ago'
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
