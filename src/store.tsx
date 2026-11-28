import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { inviteLink, stripNulls, useCloud, useCol, useDocData } from './lib/cloud'
import { PATH_OK, safeId } from './lib/backend'
import { addDays, ago, daysBetween, parseYmd, today, weekday } from './lib/dates'
import { consensus, isMust, isPicked, voteOf } from './lib/logic'
import { CATS, CAT_OF, LINE, RULES, bookingKey, buildBookRows, dirUrl, isBooked, leg, slug, transitUrl } from './lib/rules'
import { CANDS, LENGTHS, bestOrder, candOf, coreFor, hostFor, slotLabel } from './lib/expert'
import { chainDays, fitNights, nightsOf, remap, stayName, stayOf, stopOfPlace, totalNights } from './lib/plan'
import type { DraftItem } from './lib/plan'
import { bestSlot, hasPt, km, orderByTravel, travelGuess } from './lib/geo'
import type { Pt } from './lib/geo'
import { airportOf, useAirports } from './lib/airports'
import { cleanLegs, flightId, okLeg } from './lib/flights'
import { candKey, dayNodes } from './lib/days'
import type { DayNode } from './lib/days'
import { keep, loadGoogle, onAuthFailure } from './lib/gmaps'
import type { G } from './lib/gmaps'
import type { Booking, Cand, Comment, Day, Expense, Flight, Item, Leg, MapsConfig, Person, Place, Q, Seen, SheetId, Slot, Spot, Stay, Stop, Trip, View, Vote } from './lib/types'

export const MAX_MUST = 3
export type ToastT = { id: number; msg: string; undo?: () => void }
export type Activity = { key: string; by: string; at: number; text: string; fresh: boolean; live: boolean }
export type Peer = { id: string; name: string; you: boolean; stop: string }
type WriteOpts = { create?: boolean | 'ifMissing'; kind?: string; stamp?: boolean }
type Op = { path: string; kind: 'set' | 'update' | 'delete'; data?: Record<string, any>; undo: { kind: 'set' | 'update' | 'delete'; data?: Record<string, any> }; wkind?: string }
export type MapsState = { status: 'off' | 'loading' | 'ready' | 'error'; g: G | null }
export type AddStopOpts = { spot?: Spot; asSide?: string | null }

const COLORS = ['indigo', 'vermilion', 'green', 'amber', 'plum', 'teal']

type Route = { view: View; sheet: SheetId }
function parseHash(): Partial<Route> & { today?: boolean; legacyDay?: number } {
  const h = decodeURIComponent(location.hash.replace(/^#/, ''))
  if (!h) return {}
  if (h === 'book' || h === 'bookings' || h === 'money') return { sheet: 'book' }
  if (h === 'pack') return { sheet: 'pack' }
  if (h === 'check') return { sheet: 'check' }
  if (h === 'settings') return { sheet: 'settings' }
  if (h === 'today') return { today: true }
  const m = h.match(/^stop\/([\w.:-]+)$/)
  if (m) return { view: { name: 'stop', id: m[1] }, sheet: null }
  const d = h.match(/^days\/([\w.:-]+)(?:\/(\d{1,2}))?$/)
  if (d) return { view: { name: 'days', id: d[1], day: d[2] ? Number(d[2]) : undefined }, sheet: null }
  const o = h.match(/^day\/(\d{1,2})$/)
  if (o) return { legacyDay: Number(o[1]) }
  return { view: { name: 'trip' }, sheet: null }
}
const hashOf = (r: Route) => '#' + (r.sheet || (r.view.name === 'stop' ? 'stop/' + r.view.id : r.view.name === 'days' ? 'days/' + r.view.id + (r.view.day ? '/' + r.view.day : '') : 'trip'))

export function useTripStore() {
  const cloud = useCloud()
  const { db, backend, state } = cloud
  const [toasts, setToasts] = useState<ToastT[]>([])
  const [pending, setPending] = useState(0)
  const [wrote, setWrote] = useState(false)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const [cached, setCached] = useState(false)
  const toastId = useRef(0)

  /* ----- toasts: up to 3 stacked. Each Undo keeps its own 6 seconds. ----- */
  const dismiss = useCallback((id: number) => setToasts(ts => ts.filter(t => t.id !== id)), [])
  const notify = useCallback((msg: string, undo?: () => void) => {
    const id = ++toastId.current
    setToasts(ts => {
      const keepT = ts.filter(t => t.undo || undo)
      return [...keepT, { id, msg, undo }].slice(-3)
    })
    setTimeout(() => dismiss(id), undo ? 6000 : 3500)
  }, [dismiss])

  const onErr = useCallback((path: string, e: any) => {
    if (e?.code === 'not_granted') return
    notify('Couldn’t load ' + path.split('/')[0] + '. Try reopening the page.')
  }, [notify])
  const opts = useMemo(() => ({ onErr, onMeta: setCached }), [onErr])

  /* ----- live data: one subscription each ----- */
  const placesRaw = useCol<Place>(db, 'places', opts)
  const stopsRaw = useCol<Stop>(db, 'stops', opts)
  const daysRaw = useCol<Day>(db, 'days', opts)
  const itemsRaw = useCol<Item>(db, 'checklist', opts)
  const qsRaw = useCol<Q>(db, 'decisions', opts)
  const bookingsRaw = useCol<Booking>(db, 'bookings', opts)
  const expensesRaw = useCol<Expense>(db, 'expenses', opts)
  const commentsRaw = useCol<Comment>(db, 'comments', opts)
  const flightsRaw = useCol<Flight>(db, 'flights', opts)
  const peopleRaw = useCol<Person>(db, 'people', opts)
  const seenRaw = useCol<Seen>(db, 'seen', opts)
  const tripDoc = useDocData<Trip>(db, 'trip/main', opts)
  const mapsDoc = useDocData<MapsConfig>(db, 'config/maps', opts)

  const loading = state === 'loading' || (state === 'ready' && (placesRaw === null || tripDoc === null || stopsRaw === null || peopleRaw === null))
  const places = useMemo(() => (placesRaw || []).filter(p => p && typeof p.name === 'string').map(p => ({ ...p, city: p.city || 'Somewhere', type: p.type || 'Sight' })), [placesRaw])
  const stops = useMemo(() => (stopsRaw || []).filter(s => s && typeof s.city === 'string' && s.city).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)), [stopsRaw])
  const days = useMemo(() => daysRaw || [], [daysRaw])
  const items = useMemo(() => (itemsRaw || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [itemsRaw])
  const qs = useMemo(() => (qsRaw || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [qsRaw])
  const expenses = useMemo(() => (expensesRaw || []).slice().sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), [expensesRaw])
  const comments = useMemo(() => (commentsRaw || []).slice().sort((a, b) => (a.at ?? 0) - (b.at ?? 0)), [commentsRaw])
  const flights = useMemo(() => (flightsRaw || []).filter(f => f && f.from && f.to).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.order ?? 0) - (b.order ?? 0)), [flightsRaw])
  const persons = useMemo(() => (peopleRaw || []).filter(p => p && typeof p.name === 'string' && p.name.trim()), [peopleRaw])
  const trip: Trip = useMemo(() => tripDoc?.data || {}, [tripDoc])
  const bookings = useMemo(() => Object.fromEntries((bookingsRaw || []).map(b => [b.id, b])) as Record<string, Booking>, [bookingsRaw])
  const dayMap = useMemo(() => Object.fromEntries(days.map(d => [d.id, d])) as Record<string, Day>, [days])
  const placeMap = useMemo(() => Object.fromEntries(places.map(p => [p.id, p])) as Record<string, Place>, [places])
  const stopMap = useMemo(() => Object.fromEntries(stops.map(p => [p.id, p])) as Record<string, Stop>, [stops])

  /* ----- who you are. No accounts: you pick your name once on each device. ----- */
  const known = peopleRaw !== null && !!cloud.uid && persons.some(p => p.id === cloud.uid)
  const uid = known ? cloud.uid : null
  const needWho = state === 'ready' && peopleRaw !== null && !known
  const me = persons.find(p => p.id === uid) || null

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])
  const ro = state === 'denied'
  const canEdit = state === 'ready' && !!uid && !!db
  const offline = cloud.offline || !online || (cached && cloud.offline)
  const sync: 'view' | 'offline' | 'saving' | 'saved' = !canEdit ? 'view' : offline ? 'offline' : pending > 0 ? 'saving' : 'saved'

  /* ----- writes ----- */
  const fail = useCallback((e: any) => {
    const c = e?.code
    if (c === 'not_granted') notify('This link doesn’t open a trip, so changes won’t save.')
    else if (c === 'unavailable') notify('Can’t reach the shared plan right now. Try again in a moment.')
    else if (c === 'gone') notify('That was removed a moment ago, so there was nothing to change.')
    else if (c === 'invalid_argument') notify(/too_big|too large/.test(String(e?.message)) ? 'That’s too big to save. Try trimming a note or two.' : 'Couldn’t save that. Something in it isn’t allowed.')
    else notify('That didn’t save. Try again in a moment.')
  }, [notify])

  /* Does this doc exist, as far as we can see right now? null when we can't tell yet. */
  const existsRef = useRef<(path: string) => boolean | null>(() => null)
  existsRef.current = (path: string) => {
    if (path === 'trip/main') return tripDoc ? !!tripDoc.exists : null
    if (path === 'config/maps') return mapsDoc ? !!mapsDoc.exists : null
    const [col, id] = path.split('/')
    const rows: { id: string }[] | null = col === 'places' ? placesRaw : col === 'stops' ? stopsRaw : col === 'days' ? daysRaw : col === 'checklist' ? itemsRaw : col === 'decisions' ? qsRaw : col === 'bookings' ? bookingsRaw
      : col === 'expenses' ? expensesRaw : col === 'comments' ? commentsRaw : col === 'flights' ? flightsRaw : col === 'people' ? peopleRaw : col === 'seen' ? seenRaw : null
    return rows ? rows.some(r => r.id === id) : null
  }

  /* update() for a doc we can see, with nested merge. A doc we can't see is created or merged in one step by the database.
     If a doc we could see has vanished, someone removed it: we say so instead of bringing it back. */
  const write = useCallback(async (path: string, data: Record<string, any>, o: WriteOpts = {}): Promise<boolean> => {
    const who = cloud.uid
    if (!db || !who || ro) return false
    const full = o.stamp === false ? data : { ...data, updatedBy: who, updatedAt: Date.now(), updatedKind: o.kind || 'edit' }
    const existed = existsRef.current(path)
    setPending(n => n + 1); setWrote(true)
    try {
      if (!PATH_OK.test(path)) throw Object.assign(new Error('invalid_path'), { code: 'invalid_argument' })
      if (o.create === true) await db.doc(path).set(stripNulls(full))
      else if (o.create === 'ifMissing' || !existed) await db.doc(path).merge(full)
      else {
        try { await db.doc(path).update(full) }
        catch (e: any) {
          if (e?.code !== 'not_found') throw e
          /* Never guess. Ask whether the doc is really missing before deciding what happened. */
          const snap = await db.doc(path).get()
          if (snap?.exists) await db.doc(path).update(full)
          else throw Object.assign(new Error('gone'), { code: 'gone' })
        }
      }
      return true
    } catch (e) { fail(e); return false }
    finally { setPending(n => n - 1) }
  }, [db, cloud.uid, ro, fail])

  const erase = useCallback(async (path: string): Promise<boolean> => {
    if (!db || !cloud.uid || ro) return false
    setPending(n => n + 1); setWrote(true)
    try { if (!PATH_OK.test(path)) throw Object.assign(new Error('invalid_path'), { code: 'invalid_argument' }); await db.doc(path).delete(); return true }
    catch (e) { fail(e); return false }
    finally { setPending(n => n - 1) }
  }, [db, cloud.uid, ro, fail])

  const removeDoc = useCallback(async (col: string, row: { id: string } & Record<string, any>, label: string) => {
    if (!db || !uid || ro) return
    const { id, ...rest } = row
    if (await erase(col + '/' + id)) notify('Removed ' + label, () => { void write(col + '/' + id, rest, { create: true, stamp: false }) })
  }, [db, uid, ro, notify, write, erase])

  /* Several writes that belong to one action, with one Undo for all of them. */
  const runOps = useCallback((ops: Op[]) => {
    ops.forEach(op => { void (op.kind === 'delete' ? erase(op.path) : write(op.path, op.data || {}, { create: op.kind === 'set' ? 'ifMissing' : false, kind: op.wkind })) })
  }, [erase, write])
  /* Undo is polite: it only puts back the fields this action changed, and it leaves alone anything the other person has touched since. */
  const whoRef = useRef<(id?: string | null) => string>(() => 'Your friend')
  const undoOps = useCallback(async (ops: Op[], since: number) => {
    if (!db || !uid) return
    let kept = 0, by = ''
    for (const op of ops.slice().reverse()) {
      let cur: any = null, exists = false
      try { const snap = await db.doc(op.path).get(); exists = !!snap?.exists; cur = exists ? snap.data() : null } catch { continue }
      const theirs = exists && cur?.updatedBy && cur.updatedBy !== uid && (cur.updatedAt || 0) >= since
      if (theirs) { kept++; by = cur.updatedBy; continue }
      if (op.undo.kind === 'delete') { if (exists) void erase(op.path) }
      else if (op.undo.kind === 'set') {
        /* Bringing back something this action removed. If it is somehow there again, leave it be. */
        if (exists) { kept++; by = cur?.updatedBy || by } else void write(op.path, op.undo.data || {}, { create: 'ifMissing', kind: op.wkind })
      } else if (exists) void write(op.path, op.undo.data || {}, { kind: op.wkind })
    }
    if (kept) notify((by && by !== uid ? whoRef.current(by) : 'Your friend') + ' changed ' + (kept === 1 ? 'this' : kept + ' of these') + ', kept theirs.')
  }, [db, uid, erase, write, notify])

  /* ----- people ----- */
  const people = useMemo(() => {
    const count: Record<string, number> = {}
    const add = (k?: string | null) => { if (k && typeof k === 'string') count[k] = (count[k] || 0) + 1 }
    persons.forEach(p => { add(p.id); add(p.id) })
    places.forEach(p => { Object.keys(p.votes || {}).forEach(add); Object.keys(p.must || {}).forEach(add); add(p.bookedBy) })
    ;(bookingsRaw || []).forEach(b => add(b.owner))
    expenses.forEach(e => add(e.paidBy)); comments.forEach(c => add(c.by))
    const others = Object.keys(count).filter(k => k !== uid).sort((a, b) => count[b] - count[a])
    return uid ? [uid, ...others] : others
  }, [persons, places, bookingsRaw, expenses, comments, uid])
  const friend = people.find(p => p !== uid) || null

  const names = useMemo(() => Object.fromEntries(persons.map(p => [p.id, String(p.name || '').trim().split(' ')[0] || 'Friend'])) as Record<string, string>, [persons])
  const nameOf = useCallback((id?: string | null) => (!id ? '' : names[id] || 'Friend'), [names])
  const who = useCallback((id?: string | null) => (!id ? 'Nobody' : id === uid ? 'You' : names[id] || 'Friend'), [names, uid])
  const friendName = friend ? nameOf(friend) : 'your friend'
  whoRef.current = nameOf

  const joinAs = useCallback((id: string) => { cloud.chooseMe(id) }, [cloud])
  const joinNew = useCallback(async (name: string) => {
    const n = name.trim().slice(0, 40)
    if (!n || !db) return false
    const id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    try { await db.doc('people/' + id).set({ name: n, color: COLORS[persons.length % COLORS.length] }) }
    catch (e) { fail(e); return false }
    cloud.chooseMe(id)
    return true
  }, [db, persons.length, cloud, fail])

  /* ----- who is here right now (never authority, never saved) ----- */
  const [peersRaw, setPeersRaw] = useState<{ id: string; stop?: string; name?: string }[]>([])
  useEffect(() => { if (!backend) return; return backend.presence.onPeers(list => setPeersRaw(list.slice(0, 8))) }, [backend])
  const peers: Peer[] = useMemo(() => peersRaw.map(p => ({ id: p.id, you: p.id === uid, stop: p.stop || '', name: p.id === uid ? 'You' : names[p.id] || (p.name || '').split(' ')[0] || 'Friend' })), [peersRaw, names, uid])

  /* ----- "since you last looked". Nothing is written on load: the mark is saved when you say "Got it" or leave. ----- */
  const [prevSeen, setPrevSeen] = useState<number | null>(null)
  const [caughtUp, setCaughtUp] = useState(false)
  const sessionStart = useRef(Date.now())
  const [liveSeen, setLiveSeen] = useState(0)
  const seenDone = useRef(false)
  const markSeen = useCallback(() => {
    if (!db || !uid || ro) return
    try { void Promise.resolve(db.doc('seen/' + uid).set({ at: Date.now() })).catch(() => {}) } catch { /* not worth a toast */ }
  }, [db, uid, ro])
  useEffect(() => {
    if (!db || !uid || ro || seenRaw === null || seenDone.current) return
    seenDone.current = true
    const mine = seenRaw.find(s => s.id === uid)
    setPrevSeen(typeof mine?.at === 'number' ? mine.at : null)
    const leaveMark = () => { if (document.visibilityState === 'hidden') markSeen() }
    addEventListener('pagehide', markSeen); document.addEventListener('visibilitychange', leaveMark)
  }, [db, uid, ro, seenRaw, markSeen])
  const catchUp = useCallback(() => { setCaughtUp(true); markSeen() }, [markSeen])
  const isNew = useCallback((s?: { updatedBy?: string; updatedAt?: number }) => !!(s && prevSeen && !caughtUp && s.updatedBy && s.updatedBy !== uid && (s.updatedAt || 0) > prevSeen), [prevSeen, uid, caughtUp])

  /* ----- flights and airports ----- */
  const airports = useAirports()
  const legs = useMemo(() => cleanLegs(trip.flightPlan), [trip.flightPlan])
  const airport = useCallback((code?: string | null) => airportOf(airports, code), [airports])
  const okLegs = useMemo(() => legs.filter(okLeg), [legs])
  const arrive = airport(legs[0]?.to), depart = airport(legs.length > 1 ? legs[legs.length - 1].from : legs[0]?.to)
  const startPt: Pt | null = arrive ? { lat: arrive.lat, lng: arrive.lng } : null
  const endPt: Pt | null = depart ? { lat: depart.lat, lng: depart.lng } : null
  const travelers = Math.max(1, Math.round(Number(trip.travelers) || 2))

  /* ----- nights and dates. Nights are the scarce thing, so everything is counted in them. ----- */
  const start = parseYmd(trip.start), endRaw = parseYmd(trip.end)
  const placed = totalNights(stops)
  const exact = start && endRaw && +endRaw > +start ? daysBetween(start, endRaw) : null
  const avail: number | null = exact ?? (LENGTHS.find(l => l.id === trip.length)?.nights ?? null)
  const tripNights = stops.length ? placed : avail
  /* With real dates the trip ends when you fly home, however the nights are placed so far. */
  const end = exact != null ? endRaw : start && tripNights != null ? addDays(start, tripNights) : endRaw
  const nights = tripNights
  const datesOk = !!start
  const datesSure = !!start && !!(trip.guide?.when === 'done' || trip.length === 'dates' || endRaw)
  const nDays = tripNights != null ? Math.min(tripNights + 1, 30) : 7
  const dateOf = useCallback((n: number) => (start && datesSure ? addDays(start, n - 1) : null), [start?.getTime(), datesSure]) // eslint-disable-line react-hooks/exhaustive-deps
  const weekdayOf = useCallback((n: number) => { const d = dateOf(n); return d ? weekday(d) : null }, [dateOf])
  const now = today()
  const inTrip = !!(datesSure && stops.length && start && end && +now >= +start && +now <= +end)
  const todayN = inTrip ? daysBetween(start!, now) + 1 : null
  const daysToGo = start && datesSure ? daysBetween(now, start) : null
  const chain = useMemo(() => chainDays(stops), [stops])
  const dayStop = useCallback((n: number): Stop | null => (chain[n - 1] ? stopMap[chain[n - 1].stopId] || null : stops[stops.length - 1] || null), [chain, stopMap, stops])
  const daysOfStop = useCallback((id: string) => chain.map((d, i) => (d.stopId === id ? i + 1 : 0)).filter(Boolean), [chain])
  const stopDates = useCallback((id: string) => { const ds = daysOfStop(id); const a = ds.length ? dateOf(ds[0]) : null; const st = stopMap[id]; return a && st ? { from: a, to: addDays(a, nightsOf(st)) } : null }, [daysOfStop, dateOf, stopMap])

  /* ----- is this a Japan trip? The curated advice and release rules only apply there. ----- */
  const japan = useMemo(() => {
    if (arrive) return arrive.country === 'JP'
    if (stops.length) return stops.some(s => s.country === 'JP' || !!candOf(s.city))
    return places.some(p => !!candOf(p.city))
  }, [arrive, stops, places])
  const ptOf = useCallback((st: Stop | { city: string; lat?: number; lng?: number }): Pt | null => {
    if (hasPt(st)) return { lat: st.lat, lng: st.lng }
    const c = candOf(st.city)
    return c ? { lat: c.lat, lng: c.lon } : null
  }, [])
  /* The nearest city on the Japan line to an airport, for the curated route order. */
  const lineCity = useCallback((p: Pt | null) => {
    if (!p) return null
    const best = CANDS.filter(c => c.kind === 'base').map(c => ({ c, d: km(p, { lat: c.lat, lng: c.lon }) })).sort((a, b) => a.d - b.d)[0]
    return best && best.d < 90 ? best.c.city : null
  }, [])
  const flyIn = trip.flyIn || lineCity(startPt) || 'Tokyo', flyOut = trip.flyOut || lineCity(endPt) || 'Osaka'

  /* ----- navigation: plain hash routes ----- */
  const [route, setRoute] = useState<Route>(() => { const h = parseHash(); return { view: h.view || { name: 'trip' }, sheet: h.sheet || null } })
  const [wantToday, setWantToday] = useState(() => !location.hash || !!parseHash().today)
  const [wantDay, setWantDay] = useState<number | null>(() => parseHash().legacyDay ?? null)
  useEffect(() => {
    const f = () => { const h = parseHash(); if (h.today) { setWantToday(true); return } if (h.legacyDay) { setWantDay(h.legacyDay); return } setRoute(r => ({ view: h.view || r.view, sheet: h.sheet === undefined ? null : h.sheet })) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  const nav = useCallback((r: Route, scroll = true) => {
    setWantToday(false)
    setRoute(r)
    try { history.replaceState(null, '', location.pathname + location.search + hashOf(r)) } catch { /* sandboxed */ }
    if (scroll) try { window.scrollTo(0, 0) } catch { /* no window */ }
  }, [])
  const narrow = () => { try { return matchMedia('(max-width: 899px)').matches } catch { return false } }
  const [guideOpen, setGuideOpen] = useState(() => !narrow())
  const [finder, setFinder] = useState<{ day: number; slot: Slot } | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  /* On a phone the guide is a bottom sheet. It folds away when you zoom into a stop, and comes back on the trip. */
  const go = useCallback((view: View, scroll = true) => {
    if (narrow()) setGuideOpen(false)
    setFinder(null)
    /* Zooming into a stop lets the guide talk about that stop. */
    if (view.name !== 'trip') setFocus(null)
    nav({ view, sheet: null }, scroll)
  }, [nav])
  /* During the trip, the page opens on today. */
  useEffect(() => {
    if (!tripDoc || !stopsRaw) return
    if (wantToday) { setWantToday(false); const st = todayN ? dayStop(todayN) : null; if (st && todayN) go({ name: 'days', id: st.id, day: todayN }) }
    if (wantDay) { const st = dayStop(wantDay); setWantDay(null); if (st) go({ name: 'days', id: st.id, day: wantDay }) }
  }, [wantToday, wantDay, tripDoc, stopsRaw, todayN, go, dayStop])
  const openSheet = useCallback((sheet: SheetId) => nav({ view: route.view, sheet }, false), [nav, route.view])
  const closeSheet = useCallback(() => nav({ view: route.view, sheet: null }, false), [nav, route.view])
  const view = route.view, sheet = route.sheet

  const here = view.name === 'trip' ? 'trip' : view.id
  useEffect(() => { if (!backend || !uid) return; void backend.presence.track({ id: uid, name: names[uid] || '', stop: here }) }, [backend, uid, here, names])

  /* ----- the map: a key in Settings turns it on ----- */
  const apiKey = (mapsDoc?.data.apiKey || '').trim()
  const mapId = (mapsDoc?.data.mapId || '').trim()
  const [maps, setMaps] = useState<MapsState>({ status: 'off', g: null })
  useEffect(() => {
    if (!apiKey) { setMaps({ status: 'off', g: null }); return }
    let on = true
    setMaps(m => (m.status === 'ready' ? m : { status: 'loading', g: null }))
    onAuthFailure(() => { if (on) setMaps({ status: 'error', g: null }) })
    loadGoogle(apiKey).then(g => { if (on) setMaps({ status: 'ready', g }) }).catch(() => { if (on) setMaps({ status: 'error', g: null }) })
    return () => { on = false }
  }, [apiKey])

  /* ----- derived lists ----- */
  const live = useMemo(() => places.filter(p => p.status !== 'Skip'), [places])
  const stopOf = useCallback((p: Place) => stopOfPlace(p, stops), [stops])
  const placesOfStop = useCallback((id: string) => { const st = stopMap[id]; return st ? live.filter(p => stopOfPlace(p, stops)?.id === id) : [] }, [live, stops, stopMap])
  const offRoute = useMemo(() => (stops.length ? live.filter(p => !stopOfPlace(p, stops)) : []), [live, stops])
  const stays = useMemo(() => Object.fromEntries(stops.filter(s => stayName(s)).map(s => [s.city, stayName(s)])), [stops])
  const bookRows = useMemo(() => buildBookRows({
    places, days, nDays, bookings, start: datesSure ? start : null, end: datesSure ? end || null : null, picked: isPicked,
    bases: stops.length ? stops.map(s => s.city) : undefined, baseIds: stops.map(s => safeId(s.id) || 'stop'), stays, japan, travelers, legs: okLegs, booked: flights,
  }), [places, days, nDays, bookings, start?.getTime(), end?.getTime(), datesSure, stops, stays, japan, travelers, okLegs, flights]) // eslint-disable-line react-hooks/exhaustive-deps
  const placeBooked = useCallback((p: Place) => isBooked(bookings[bookingKey(p)], p), [bookings])
  const myMust = useMemo(() => live.filter(p => isMust(p, uid)), [live, uid])
  const splits = useMemo(() => live.filter(p => consensus(p) === 'talk' && p.status !== 'Must-do' && p.status !== 'Booked' && p.status !== 'Done'), [live])
  const scheduled = useCallback((n: number) => live.filter(p => p.day === n && n <= nDays).sort((a, b) => (a.slotOrder ?? 0) - (b.slotOrder ?? 0)), [live, nDays])
  const nodesOf = useCallback((n: number): DayNode[] => dayNodes(scheduled(n), dayMap['d' + n], placeMap), [scheduled, dayMap, placeMap])

  /* ----- budget ----- */
  const budget = useMemo(() => {
    const m: Record<string, { plan: number; booked: number }> = {}
    CATS.forEach(c => { m[c] = { plan: 0, booked: 0 } })
    live.forEach(p => {
      const c = CAT_OF[p.type] || 'Spending money', v = Number(p.cost) || 0
      m[c].plan += v
      if (placeBooked(p)) m[c].booked += v
    })
    bookRows.filter(r => !r.place).forEach(r => {
      const c = r.cat || 'Spending money', v = Number(r.cost) || 0
      m[c].plan += v
      if (r.booked) m[c].booked += v
    })
    const extra = (c: string) => Number(trip.extras?.[c]) || 0
    const planned = CATS.reduce((s, c) => s + m[c].plan + extra(c), 0)
    const booked = CATS.reduce((s, c) => s + m[c].booked, 0)
    return { byCat: m, planned, booked, target: Number(trip.budget) || 0, extra }
  }, [live, bookRows, placeBooked, trip.extras, trip.budget])

  /* ----- actions ----- */
  const guard = useCallback(() => {
    if (canEdit) return true
    notify(ro ? 'This link doesn’t open a trip, so changes won’t save.' : !uid ? 'Tell us who you are first, then you can make changes.' : 'Still loading. Try again in a moment.')
    return false
  }, [canEdit, ro, uid, notify])

  const setTrip = useCallback((d: Partial<Trip>, kind = 'trip') => write('trip/main', d, { kind }), [write])
  const setDay = useCallback((n: number, d: Partial<Day>) => write('days/d' + n, d, { kind: 'day' }), [write])
  const setPlace = useCallback((id: string, d: Partial<Place>, kind = 'edit') => write('places/' + id, d, { kind }), [write])
  const setBooking = useCallback((key: string, d: Partial<Booking>, kind = 'booking') => write('bookings/' + key, d, { kind }), [write])
  const setStop = useCallback((id: string, d: Record<string, any>, kind = 'stop') => write('stops/' + id, d, { kind }), [write])
  const setPerson = useCallback((id: string, d: Partial<Person>) => write('people/' + id, d, { stamp: false }), [write])

  /* The guide remembers what you finished and what you skipped. One small write per answer. */
  const mark = useCallback((id: string, v: 'done' | 'skipped' | null) => { if (!guard()) return; void setTrip({ guide: { [id]: v } }, 'guide') }, [guard, setTrip])

  const vote = useCallback((p: Place, v: Vote, toggle = true) => {
    if (!guard() || !uid) return
    const cur = voteOf(p, uid)
    if (cur === v && !toggle) return
    void setPlace(p.id, { votes: { [uid]: cur === v ? null : v } }, 'vote')
  }, [guard, uid, setPlace])

  const toggleMust = useCallback((p: Place) => {
    if (!guard() || !uid) return
    const on = isMust(p, uid)
    if (!on && myMust.length >= MAX_MUST) { notify('You’ve used all 3 must-haves. Unstar one to swap.'); return }
    void setPlace(p.id, { must: { [uid]: on ? null : true } }, 'must')
    if (!on) notify(myMust.length + 1 >= MAX_MUST ? 'Must-have saved. That’s all 3.' : 'Must-have saved. ' + (MAX_MUST - myMust.length - 1) + ' left.')
  }, [guard, uid, myMust.length, notify, setPlace])

  const setStatus = useCallback((p: Place, status: string, say?: string) => {
    if (!guard()) return
    const prev = p.status || 'Idea'
    if (prev === status) return
    const key = bookingKey(p), prevB = bookings[key]?.status ?? null
    const was = isBooked(bookings[key], p), nowB = status === 'Booked' || status === 'Done'
    const syncB = status === 'Skip' ? false : was !== nowB
    void setPlace(p.id, { status }, status === 'Skip' ? 'skip' : 'status')
    if (syncB) void setBooking(key, { status: nowB ? 'booked' : 'todo' }, 'booked')
    notify(say || (status === 'Skip' ? 'Dropped ' + p.name : prev === 'Skip' ? 'Brought back ' + p.name : p.name + ' marked ' + status), () => {
      void setPlace(p.id, { status: prev }, 'status')
      if (syncB) void setBooking(key, { status: prevB }, 'booked')
    })
  }, [guard, notify, setPlace, setBooking, bookings])

  const markBooked = useCallback((key: string, p: Place | undefined, on: boolean, label: string) => {
    if (!guard()) return
    const prevB = bookings[key]?.status ?? null, prevS = p?.status || 'Idea'
    const nextS = !p ? null : on ? (prevS === 'Booked' || prevS === 'Done' ? null : 'Booked') : (prevS === 'Booked' || prevS === 'Done' ? 'Idea' : null)
    void setBooking(key, { status: on ? 'booked' : 'todo' }, 'booked')
    if (p && nextS) void setPlace(p.id, { status: nextS }, 'status')
    notify(on ? label + ' marked booked' : label + ' is back on the to-book list', () => {
      void setBooking(key, { status: prevB }, 'booked')
      if (p && nextS) void setPlace(p.id, { status: prevS }, 'status')
    })
  }, [guard, notify, setBooking, setPlace, bookings])

  const schedule = useCallback((p: Place, day: number | null, slot: Slot | null, quiet = false) => {
    if (!guard()) return
    const prev = { day: p.day ?? null, slot: p.slot ?? null, slotOrder: p.slotOrder ?? null }
    void setPlace(p.id, day ? { day, slot: slot || 'am', slotOrder: Date.now() } : { day: null, slot: null, slotOrder: null }, 'plan')
    if (quiet) return
    const label = day ? p.name + ' is on Day ' + day + ', ' + slotLabel(slot).toLowerCase() + (prev.day && prev.day !== day ? '. Moved from Day ' + prev.day + '.' : '') : p.name + ' taken off Day ' + prev.day
    notify(label, () => { void setPlace(p.id, prev, 'plan') })
  }, [guard, notify, setPlace])

  const addPlace = useCallback(async (np: { name: string; city: string; type?: string; note?: string; url?: string; spot?: Spot }, o: { day?: number; slot?: Slot; quiet?: boolean } = {}) => {
    if (!guard() || !uid) return null
    const order = Math.max(0, ...places.map(p => p.order || 0)) + 10
    const id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 36).toString(36)
    const url = (np.url || '').trim()
    const ok = await write('places/' + id, {
      name: np.name.trim().slice(0, 120), city: np.city.trim() || 'Somewhere', type: np.type || 'Sight', note: (np.note || '').trim().slice(0, 400), url: /^https:\/\//.test(url) ? url : '',
      status: 'Idea', order, votes: { [uid]: 'yes' }, ...(np.spot ? keep(np.spot) : {}), ...(o.day ? { day: o.day, slot: o.slot || 'am', slotOrder: Date.now() } : {}),
    }, { create: true, kind: 'add' })
    return ok ? id : null
  }, [guard, uid, places, write])

  const copy = useCallback(async (text: string, say = 'Copied') => {
    try { await navigator.clipboard.writeText(text); notify(say); return true } catch { notify('Couldn’t copy. Press and hold to select it.'); return false }
  }, [notify])

  /* ----- the chain of beds ----- */
  /* Stop ids go into doc paths, so they are plain letters, digits and dashes. A name with none of those (東京) gets a random id. */
  const stopId = useCallback((city: string) => {
    const base = safeId(slug(city)).replace(/[.:]/g, '-') || 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    return stopMap[base] && stopMap[base].city.toLowerCase() !== city.trim().toLowerCase() ? base + '-' + Date.now().toString(36).slice(-3) : base
  }, [stopMap])
  /* Apply a new chain. Plans follow their stop; anything whose day is gone becomes unscheduled. One Undo for everything. */
  const commitChain = useCallback((next: Stop[], label: string, wkind = 'route') => {
    if (!guard()) return
    const ops: Op[] = []
    const keepS = (s: Stop) => { const { id: _id, updatedAt: _a, updatedBy: _b, updatedKind: _k, ...rest } = s; return rest }
    next.forEach((s, i) => {
      const old = stopMap[s.id]
      const want = { ...keepS(s), order: (i + 1) * 10, nights: nightsOf(s), sideTrips: s.sideTrips || [] }
      if (!old) ops.push({ path: 'stops/' + s.id, kind: 'set', data: want, undo: { kind: 'delete' }, wkind: 'add' })
      else {
        const d: Record<string, any> = {}
        if ((old.order ?? 0) !== want.order) d.order = want.order
        if (nightsOf(old) !== want.nights) d.nights = want.nights
        if (JSON.stringify(old.sideTrips || []) !== JSON.stringify(want.sideTrips)) d.sideTrips = want.sideTrips
        if (Object.keys(d).length) {
          const back: Record<string, any> = {}
          Object.keys(d).forEach(k => { back[k] = (old as any)[k] ?? (k === 'sideTrips' ? [] : 0) })
          ops.push({ path: 'stops/' + s.id, kind: 'update', data: d, undo: { kind: 'update', data: back }, wkind: d.nights !== undefined ? 'nights' : wkind })
        }
      }
    })
    stops.filter(s => !next.some(n => n.id === s.id)).forEach(s => ops.push({ path: 'stops/' + s.id, kind: 'delete', undo: { kind: 'set', data: stripNulls(keepS(s)) }, wkind: 'remove' }))
    const { moves, dayWrites, orphans } = remap(stops, next, places, days)
    moves.forEach(m => ops.push({ path: 'places/' + m.id, kind: 'update', data: m.to, undo: { kind: 'update', data: m.from }, wkind: 'plan' }))
    /* A slot's candidates move as a whole. Clear the slot first, then write what belongs there, so two days never blend. */
    const blank = (c: Record<string, any>) => Object.fromEntries(Object.keys(c).map(k => [k, null]))
    const some = (c: Record<string, any>) => Object.fromEntries(Object.entries(c).filter(([, v]) => v))
    dayWrites.forEach(w => {
      const moved = Object.values(w.to.slots).some(Boolean) || Object.values(w.from.slots).some(Boolean)
      ops.push({ path: 'days/d' + w.n, kind: 'update', data: { ...w.to, slots: blank(w.to.slots) }, undo: { kind: 'update', data: { ...w.from, slots: some(w.from.slots) } }, wkind: 'day' })
      if (moved) ops.push({ path: 'days/d' + w.n, kind: 'update', data: { slots: some(w.to.slots) }, undo: { kind: 'update', data: { slots: blank(w.from.slots) } }, wkind: 'day' })
    })
    if (!ops.length) return
    runOps(ops)
    const since = Date.now()
    notify(label + (orphans ? ' ' + orphans + (orphans === 1 ? ' day plan moves' : ' day plans move') + ' to unscheduled.' : ''), () => { void undoOps(ops, since) })
  }, [guard, stopMap, stops, places, days, runOps, undoOps, notify])

  const suggestNights = useCallback((city: string) => {
    const core = coreFor(trip.length, avail).stops.find(([c]) => c.toLowerCase() === city.toLowerCase())
    return core ? core[1] : Math.max(1, candOf(city)?.nights || 2)
  }, [trip.length, avail])

  /* Build the first chain from picked cities. Bases become stops, in the order that saves travel; day trips hang off a base. */
  const buildRoute = useCallback((cities: string[]) => {
    if (!guard() || !cities.length) return
    const bases = cities.filter(c => (candOf(c)?.kind || 'base') === 'base')
    const sides = cities.filter(c => candOf(c)?.kind === 'side')
    const loose = sides.filter(c => !hostFor(c, bases))
    const stopCities = bestOrder([...bases, ...loose], flyIn, flyOut)
    const draft: Stop[] = stopCities.map(c => { const k = candOf(c); return { id: stopId(c), city: c, nights: 1, sideTrips: sides.filter(x => hostFor(x, bases) === c), ...(k ? { lat: k.lat, lng: k.lon, country: 'JP' } : {}) } })
    const fit = avail != null ? fitNights(draft, Math.max(avail, draft.length), suggestNights) : { nights: draft.map(s => suggestNights(s.city)), why: '' }
    commitChain(draft.map((s, i) => ({ ...s, nights: fit.nights[i] })), 'Route built: ' + stopCities.join(', ') + '.' + (fit.why ? ' ' + fit.why : ''))
  }, [guard, flyIn, flyOut, avail, stopId, suggestNights, commitChain])

  const allPts = useCallback((list: { city: string; lat?: number; lng?: number }[]) => list.every(s => !!ptOf(s)), [ptOf])
  const addStop = useCallback((city: string, o: AddStopOpts = {}) => {
    if (!guard()) return
    const c = city.trim().slice(0, 60)
    if (!c) return
    const cities = stops.map(s => s.city)
    if (cities.some(x => x.toLowerCase() === c.toLowerCase())) { notify(c + ' is already on the route.'); return }
    const cand = candOf(c)
    const host = o.asSide === undefined ? (cand?.kind === 'side' && !o.spot ? hostFor(c, cities) : null) : o.asSide
    if (host) {
      const h = stops.find(s => s.city.toLowerCase() === host.toLowerCase())
      if (h) { commitChain(stops.map(s => (s.id === h.id ? { ...s, sideTrips: [...(s.sideTrips || []).filter(t => t.toLowerCase() !== c.toLowerCase()), c] } : s)), c + ' added as a day trip from ' + h.city + '.'); return }
    }
    /* A new overnight stop: take it out of anyone's day trips and slot it where it saves travel. */
    const cleaned: Stop[] = stops.map(s => ({ ...s, sideTrips: (s.sideTrips || []).filter(t => t.toLowerCase() !== c.toLowerCase()) }))
    const sp = o.spot
    const fresh: Stop = { id: stopId(c), city: c, nights: Math.max(1, cand?.nights || (stops.length ? 2 : 3)), sideTrips: [],
      ...(sp && hasPt(sp) ? { lat: sp.lat, lng: sp.lng } : cand ? { lat: cand.lat, lng: cand.lon } : {}),
      ...(sp?.placeId ? { placeId: sp.placeId } : {}), ...(sp?.country ? { country: sp.country } : cand ? { country: 'JP' } : {}) }
    let idx = cleaned.length
    /* Along Japan's main line we know the order by heart. Anywhere else, the map decides. */
    if ([...cities, c].every(x => LINE.some(l => l.toLowerCase() === x.toLowerCase()))) {
      const order = bestOrder([...cities, c], flyIn, flyOut)
      const before = order.slice(0, order.indexOf(c)).reverse().find(x => cities.includes(x))
      idx = before ? cleaned.findIndex(s => s.city === before) + 1 : 0
    } else if (allPts([...cleaned, fresh])) idx = bestSlot<Stop>(cleaned, fresh, ptOf, startPt, endPt)
    const next = cleaned.slice()
    next.splice(idx, 0, fresh)
    commitChain(next, c + ' added as Place ' + (idx + 1) + '.')
  }, [guard, stops, flyIn, flyOut, stopId, commitChain, notify, allPts, ptOf, startPt, endPt])

  const removeCity = useCallback((city: string) => {
    if (!guard()) return
    const c = city.toLowerCase()
    const st = stops.find(s => s.city.toLowerCase() === c)
    if (st) commitChain(stops.filter(s => s.id !== st.id), st.city + ' taken off the route.')
    else commitChain(stops.map(s => ({ ...s, sideTrips: (s.sideTrips || []).filter(t => t.toLowerCase() !== c) })), city + ' day trip removed.')
  }, [guard, stops, commitChain])

  const setNights = useCallback((id: string, n: number) => {
    const st = stopMap[id]
    if (!st) return
    const v = Math.max(1, Math.min(14, n))
    if (v === nightsOf(st)) return
    commitChain(stops.map(s => (s.id === id ? { ...s, nights: v } : s)), st.city + (v < nightsOf(st) ? ' drops to ' : ' goes up to ') + v + (v === 1 ? ' night.' : ' nights.'), 'nights')
  }, [stopMap, stops, commitChain])

  const moveStop = useCallback((id: string, dir: -1 | 1) => {
    const i = stops.findIndex(s => s.id === id), j = i + dir
    if (i < 0 || j < 0 || j >= stops.length) return
    const next = stops.slice(); const [x] = next.splice(i, 1); next.splice(j, 0, x)
    commitChain(next, x.city + ' moved ' + (dir < 0 ? 'earlier' : 'later') + '.')
  }, [stops, commitChain])

  /* The order we would suggest: from where you land to where you fly home. */
  const bestChain = useMemo(() => {
    if (stops.length < 2) return stops
    if (stops.every(s => LINE.some(l => l.toLowerCase() === s.city.toLowerCase()))) return bestOrder(stops.map(s => s.city), flyIn, flyOut).map(c => stops.find(s => s.city === c)!).filter(Boolean)
    if (allPts(stops) && (startPt || endPt)) return orderByTravel(stops, ptOf, startPt, endPt)
    return stops
  }, [stops, allPts, ptOf, startPt, endPt, flyIn, flyOut])
  const orderIsBest = bestChain.length !== stops.length || bestChain.every((s, i) => s.id === stops[i].id)
  const reorderBest = useCallback(() => {
    if (orderIsBest) return false
    commitChain(bestChain, 'Route reordered to save travel.')
    return true
  }, [bestChain, orderIsBest, commitChain])

  const fitAll = useCallback(() => {
    if (avail == null || !stops.length) return
    const fit = fitNights(stops, Math.max(avail, stops.length), suggestNights)
    commitChain(stops.map((s, i) => ({ ...s, nights: fit.nights[i] })), 'Nights spread across ' + stops.length + ' stops.' + (fit.why ? ' ' + fit.why : ''), 'nights')
  }, [avail, stops, suggestNights, commitChain])

  /* How you get from one stop to the next: the timetable where we know it, an honest guess where we don't. */
  const legInfo = useCallback((a: Stop, b: Stop): { text: string; short: string; url: string; guess: boolean } => {
    const known = leg(a.city, b.city)
    const pa = ptOf(a), pb = ptOf(b)
    const q = (s: Stop) => s.city + (s.country === 'JP' || candOf(s.city) ? ', Japan' : '')
    if (known) { const m = known.match(/~?(\d+h\d*|\d+ to \d+ min|\d+ ?min)/); return { text: known, short: m ? m[1].replace(' min', 'm').replace(' to ', '-') : 'train', url: transitUrl(a.city, b.city), guess: false } }
    if (pa && pb) { const g = travelGuess(pa, pb); return { text: g.text, short: g.text.replace(/^about /, '~').replace(' by air', ' ✈'), url: dirUrl(q(a), q(b), 'transit'), guess: true } }
    return { text: 'check the route', short: 'route', url: dirUrl(q(a), q(b), 'transit'), guess: true }
  }, [ptOf])

  /* ----- flights ----- */
  const setFlightPlan = useCallback((next: Leg[], extra: Partial<Trip> = {}) => {
    if (!guard()) return
    const clean = next.map(l => ({ from: (l.from || '').toUpperCase().slice(0, 3), to: (l.to || '').toUpperCase().slice(0, 3), date: parseYmd(l.date) ? l.date : '' }))
    const dated = clean.filter(l => l.date).map(l => l.date).sort()
    const d: Partial<Trip> = { flightPlan: clean, ...extra }
    /* The first and last flight are the trip dates. */
    if (dated.length >= 2 && dated[dated.length - 1] > dated[0]) Object.assign(d, { start: dated[0], end: dated[dated.length - 1], length: 'dates' })
    void setTrip(d, 'flights')
  }, [guard, setTrip])
  const saveFlight = useCallback(async (f: Partial<Flight> & { from: string; to: string; date: string }, id?: string) => {
    if (!guard() || !uid) return false
    const fid = id || flightId()
    const data = { from: f.from, to: f.to, date: f.date, airline: (f.airline || '').trim().slice(0, 40) || null, number: (f.number || '').trim().slice(0, 12) || null, departTime: f.departTime || null, arriveTime: f.arriveTime || null,
      price: f.price ? Number(f.price) : null, priceIsTotal: !!f.priceIsTotal, code: (f.code || '').trim().slice(0, 40) || null, bookedBy: f.bookedBy || uid, order: f.order ?? flights.length }
    const ok = await write('flights/' + fid, data, { create: id ? false : true, kind: 'booked' })
    if (ok) notify(id ? 'Flight updated' : 'Flight saved: ' + f.from + ' to ' + f.to, id ? undefined : () => { void erase('flights/' + fid) })
    return ok
  }, [guard, uid, flights.length, write, notify, erase])
  const removeFlight = useCallback((f: Flight) => { void removeDoc('flights', f, 'the ' + f.from + ' to ' + f.to + ' flight') }, [removeDoc])

  /* ----- stays ----- */
  /* Keyed by the stop's id, which is always safe in a path. For the cities already planned, the id is the old slug. */
  const lodgingKey = useCallback((st: Stop) => 'lodging-' + (safeId(st.id) || 'stop'), [])
  const lodgingBooked = useCallback((st: Stop) => bookings[lodgingKey(st)]?.status === 'booked', [bookings, lodgingKey])
  const STAY_KEYS: (keyof Stay)[] = ['placeId', 'name', 'lat', 'lng', 'address', 'rating', 'ratings', 'url', 'mapsUrl', 'price', 'confirmation', 'bookedBy', 'checkin', 'checkout']
  const saveStay = useCallback((st: Stop, stay: Stay | null, booked: boolean) => {
    if (!guard() || !uid) return
    const key = lodgingKey(st), prevB = bookings[key], prevStay = stayOf(st)
    const full = (v: Stay | null) => (v ? Object.fromEntries(STAY_KEYS.map(k => [k, v[k] ?? null])) : null)
    void setStop(st.id, { stay: full(stay), ...(typeof st.stay === 'string' || st.stayUrl ? { stayUrl: null } : {}) }, 'stay')
    void setBooking(key, { status: booked ? 'booked' : 'todo', code: stay?.confirmation || '', cost: stay?.price ?? null, ...(booked ? { owner: stay?.bookedBy || uid } : {}) }, 'booked')
    notify(!stay ? 'Stay cleared for ' + st.city : booked ? stay.name + ' is booked for ' + st.city : stay.name + ' saved for ' + st.city, () => {
      void setStop(st.id, { stay: typeof st.stay === 'string' ? st.stay : full(prevStay), ...(st.stayUrl ? { stayUrl: st.stayUrl } : {}) }, 'stay')
      void setBooking(key, { status: prevB?.status ?? null, code: prevB?.code ?? '', cost: prevB?.cost ?? null, owner: prevB?.owner ?? null }, 'booked')
    })
  }, [guard, uid, lodgingKey, bookings, setStop, setBooking, notify]) // eslint-disable-line react-hooks/exhaustive-deps
  /* Heart a hotel. Tap again to take your heart back; the last heart gone removes it from the shortlist. */
  const toggleShort = useCallback((st: Stop, sp: Spot) => {
    if (!guard() || !uid || !sp.placeId) return
    const cur = st.shortlist?.[sp.placeId]
    if (cur?.votes?.[uid] === 'yes') {
      const others = Object.entries(cur.votes || {}).some(([k, v]) => k !== uid && v)
      void setStop(st.id, { shortlist: { [sp.placeId]: others ? { votes: { [uid]: null } } : null } }, 'shortlist')
      return
    }
    void setStop(st.id, { shortlist: { [sp.placeId]: { name: sp.name, lat: sp.lat ?? null, lng: sp.lng ?? null, rating: sp.rating ?? null, ratings: sp.ratings ?? null, price: sp.price ?? null, url: sp.mapsUrl ?? null, address: sp.address ?? null, ...(cur ? {} : { by: uid }), votes: { [uid]: 'yes' } } } }, 'shortlist')
    if (!cur) notify(sp.name + ' is on the shortlist for ' + st.city)
  }, [guard, uid, setStop, notify])
  const voteShort = useCallback((st: Stop, placeId: string, v: Vote) => {
    if (!guard() || !uid) return
    const cur = st.shortlist?.[placeId]?.votes?.[uid]
    void setStop(st.id, { shortlist: { [placeId]: { votes: { [uid]: cur === v ? null : v } } } }, 'shortlist')
  }, [guard, uid, setStop])

  /* ----- your days: candidates for a part of the day, and the one you pick ----- */
  const addCand = useCallback((n: number, slot: Slot, sp: Spot & { ideaId?: string }, pick: boolean) => {
    if (!guard() || !uid) return
    const idea = sp.ideaId ? placeMap[sp.ideaId] : undefined
    if (idea && pick) { schedule(idea, n, slot); return }
    const key = candKey(sp)
    const plan = dayMap['d' + n]?.slots?.[slot]
    const had = plan?.candidates?.[key], prevChosen = plan?.chosen ?? null
    const cand: Cand = { ...keep(sp), name: sp.name.slice(0, 120), ...(sp.ideaId ? { ideaId: sp.ideaId } : {}), ...(sp.open ? { open: sp.open } : {}), by: had?.by || uid, at: had?.at || Date.now(), votes: { [uid]: 'yes' } }
    void setDay(n, { slots: { [slot]: { candidates: { [key]: cand }, ...(pick ? { chosen: key } : {}) } } })
    notify(pick ? sp.name + ' is your pick for Day ' + n + ', ' + slotLabel(slot).toLowerCase() : sp.name + ' added to Day ' + n + ', ' + slotLabel(slot).toLowerCase() + ' with your yes', () => {
      void setDay(n, { slots: { [slot]: { ...(had ? {} : { candidates: { [key]: null } }), ...(pick ? { chosen: prevChosen } : {}) } } } as any)
    })
  }, [guard, uid, placeMap, dayMap, schedule, setDay, notify])
  const voteCand = useCallback((n: number, slot: Slot, key: string, v: Vote) => {
    if (!guard() || !uid) return
    const cur = dayMap['d' + n]?.slots?.[slot]?.candidates?.[key]?.votes?.[uid]
    void setDay(n, { slots: { [slot]: { candidates: { [key]: { votes: { [uid]: cur === v ? null : v } } } } } } as any)
  }, [guard, uid, dayMap, setDay])
  const pickCand = useCallback((n: number, slot: Slot, key: string | null) => {
    if (!guard()) return
    const plan = dayMap['d' + n]?.slots?.[slot]
    const prev = plan?.chosen ?? null
    const c = key ? plan?.candidates?.[key] : null
    const idea = c?.ideaId ? placeMap[c.ideaId] : undefined
    if (idea) { schedule(idea, n, slot); return }
    void setDay(n, { slots: { [slot]: { chosen: key } } })
    notify(key ? (c?.name || 'That') + ' is your pick for ' + slotLabel(slot).toLowerCase() : 'Back to deciding ' + slotLabel(slot).toLowerCase(), () => { void setDay(n, { slots: { [slot]: { chosen: prev } } }) })
  }, [guard, dayMap, placeMap, schedule, setDay, notify])
  const dropCand = useCallback((n: number, slot: Slot, key: string) => {
    if (!guard()) return
    const plan = dayMap['d' + n]?.slots?.[slot]
    const c = plan?.candidates?.[key]
    if (!c) return
    void setDay(n, { slots: { [slot]: { candidates: { [key]: null }, ...(plan?.chosen === key ? { chosen: null } : {}) } } } as any)
    notify('Removed ' + c.name, () => { void setDay(n, { slots: { [slot]: { candidates: { [key]: c }, ...(plan?.chosen === key ? { chosen: key } : {}) } } }) })
  }, [guard, dayMap, setDay, notify])

  /* Accept one drafted item: one write. Returns how to take it back. */
  const acceptDraft = useCallback(async (it: DraftItem, city: string): Promise<{ created?: string; moved?: { id: string; prev: { day: number | null; slot: Slot | null; slotOrder: number | null } } } | null> => {
    const p = it.placeId ? placeMap[it.placeId] : undefined
    if (p) { const prev = { day: p.day ?? null, slot: p.slot ?? null, slotOrder: p.slotOrder ?? null }; schedule(p, it.day, it.slot, true); return { moved: { id: p.id, prev } } }
    if (it.newIdea) { const id = await addPlace({ name: it.newIdea.name, city, type: it.newIdea.type, note: it.newIdea.note }, { day: it.day, slot: it.slot, quiet: true }); return id ? { created: id } : null }
    return null
  }, [placeMap, schedule, addPlace])

  /* ----- activity from other people ----- */
  const activity = useMemo<Activity[]>(() => {
    type Ev = { by: string; at: number; kind: string; col: string; label: string }
    const evs: Ev[] = []
    const add = (col: string, s: { updatedBy?: string; updatedAt?: number; updatedKind?: string }, label: string) => {
      if (s.updatedBy && s.updatedBy !== uid && typeof s.updatedAt === 'number') evs.push({ by: s.updatedBy, at: s.updatedAt, kind: s.updatedKind || 'edit', col, label })
    }
    places.forEach(p => add('places:' + (stopOfPlace(p, stops)?.city || p.city), p, p.name))
    stops.forEach(s => add('stops', s, s.city + '|' + nightsOf(s) + '|' + stayName(s)))
    days.forEach(d => add('days', d, 'Day ' + d.id.replace(/^d/, '')))
    flights.forEach(f => add('flights', f, f.from + ' to ' + f.to))
    ;(bookingsRaw || []).forEach(b => { if (!(b.id.startsWith('lodging-') && b.updatedKind === 'booked')) add('bookings', b, RULES.find(r => r.key === b.id)?.item || placeMap[b.id]?.name || (b.id.startsWith('lodging-') ? 'lodging' : 'a booking')) })
    items.forEach(i => add('checklist', i, i.text)); qs.forEach(q => add('decisions', q, q.q))
    if (trip.updatedKind !== 'guide' && trip.updatedKind !== 'pick') add('trip', trip, 'the trip')
    expenses.forEach(e => add('expenses', e, String(e.what || 'a cost')))
    comments.forEach(c => { if (c.by && c.by !== uid && c.at) evs.push({ by: c.by, at: c.at, kind: 'comment', col: 'comments', label: placeMap[c.placeId || '']?.name || 'a place' }) })
    evs.sort((a, b) => b.at - a.at)
    const groups: { e: Ev; n: number }[] = []
    for (const e of evs) {
      const g = groups.find(x => x.e.by === e.by && x.e.kind === e.kind && x.e.col === e.col && Math.abs(x.e.at - e.at) < 6 * 36e5 && (e.col.startsWith('places') || ['days', 'checklist'].includes(e.col)))
      if (g) g.n++; else groups.push({ e, n: 1 })
    }
    const text = ({ e, n }: { e: Ev; n: number }): string => {
      const many = n > 1
      if (e.col.startsWith('places:')) {
        const city = e.col.slice(7)
        if (e.kind === 'vote') return many ? 'voted on ' + n + ' ideas in ' + city : 'voted on ' + e.label
        if (e.kind === 'must') return many ? 'changed ' + n + ' must-haves' : 'starred ' + e.label
        if (e.kind === 'plan') return many ? 'planned ' + n + ' things in ' + city : 'put ' + e.label + ' on a day'
        if (e.kind === 'add') return many ? 'added ' + n + ' ideas in ' + city : 'added ' + e.label + ' in ' + city
        if (e.kind === 'skip') return many ? 'dropped ' + n + ' ideas in ' + city : 'dropped ' + e.label
        return many ? 'updated ' + n + ' ideas in ' + city : 'updated ' + e.label
      }
      if (e.col === 'stops') {
        const [city, nn, stay] = e.label.split('|')
        if (e.kind === 'nights') return 'set ' + city + ' to ' + nn + (nn === '1' ? ' night' : ' nights')
        if (e.kind === 'add') return 'added ' + city + ' to the route'
        if (e.kind === 'stay') return stay ? 'chose ' + stay + ' in ' + city : 'changed the stay in ' + city
        if (e.kind === 'shortlist') return 'shortlisted a hotel in ' + city
        return 'updated ' + city
      }
      if (e.col === 'days') return many ? 'worked on ' + n + ' days' : 'worked on ' + e.label
      if (e.col === 'flights') return 'saved the ' + e.label + ' flight'
      if (e.col === 'bookings') return (e.kind === 'booked' ? 'booked ' : e.kind === 'owner' ? 'changed who books ' : 'updated ') + e.label
      if (e.col === 'checklist') return many ? 'ticked ' + n + ' list items' : 'updated “' + e.label + '”'
      if (e.col === 'decisions') return (e.kind === 'add' ? 'asked “' : 'answered “') + e.label + '”'
      if (e.col === 'expenses') return 'added a cost: ' + e.label
      if (e.col === 'comments') return 'commented on ' + e.label
      if (e.kind === 'flights') return 'changed the flights or dates'
      return 'changed the trip details'
    }
    /* fresh: happened while you were away. live: happened while you have the page open, and you haven't looked yet. */
    return groups.slice(0, 8).map((g, i) => ({ key: i + ':' + g.e.at, by: g.e.by, at: g.e.at, text: text(g), live: g.e.at > sessionStart.current && g.e.at > liveSeen,
      fresh: !!prevSeen && !caughtUp && g.e.at > prevSeen && g.e.at <= sessionStart.current }))
  }, [places, stops, days, flights, bookingsRaw, items, qs, trip, expenses, comments, placeMap, uid, prevSeen, caughtUp, liveSeen])
  const seeLive = useCallback(() => { setLiveSeen(Date.now()); markSeen() }, [markSeen])

  /* ----- small bits of screen state the guide and the canvas share ----- */
  const [later, setLater] = useState<string[]>([])
  const [capture, setCapture] = useState<{ city?: string; spot?: Spot; name?: string } | null>(null)
  const [draft, setDraft] = useState<{ stopId: string; items: DraftItem[]; by: 'rules' } | null>(null)
  const [flightForm, setFlightForm] = useState<{ leg?: Leg; flight?: Flight } | null>(null)
  const [ideasFor, setIdeasFor] = useState<string | null>(null)
  const [barAsk, setBarAsk] = useState<'' | 'dates' | 'from'>('')   // the guide can ask the flight bar to open a field

  return {
    state, loading, ro, canEdit, sync, uid, me, friend, friendName, people, persons, who, nameOf, peers, needWho, joinAs, joinNew,
    tripKey: cloud.key, invite: cloud.key ? inviteLink(cloud.key) : '', leave: cloud.leave, retry: () => backend?.retry(), offline,
    toasts, notify, dismiss, guard, copy,
    places, live, placeMap, stops, stopMap, days, dayMap, items, qs, trip, tripExists: !!tripDoc?.exists, bookings, bookRows, expenses, comments, flights,
    start, end, nights, avail, placed, datesOk, datesSure, exactDates: exact != null, nDays, dateOf, weekdayOf, inTrip, todayN, daysToGo, dayStop, daysOfStop, stopDates,
    view, sheet, go, openSheet, closeSheet,
    myMust, splits, scheduled, nodesOf, placeBooked, budget, travelers, markBooked, stopOf, placesOfStop, offRoute,
    write, removeDoc, setTrip, setDay, setPlace, setBooking, setStop, setPerson, mark, vote, toggleMust, setStatus, schedule, addPlace,
    commitChain, buildRoute, addStop, removeCity, setNights, moveStop, reorderBest, orderIsBest, fitAll, suggestNights, lodgingKey, lodgingBooked, acceptDraft, legInfo, ptOf,
    japan, legs, okLegs, airports, airport, arrive, depart, startPt, endPt, setFlightPlan, saveFlight, removeFlight,
    saveStay, toggleShort, voteShort, addCand, voteCand, pickCand, dropCand,
    maps, apiKey, mapId, mapsReady: !!mapsDoc,
    activity, isNew, prevSeen, catchUp, caughtUp, seeLive, ago, wrote, undoOps, erase,
    focus, setFocus, guideOpen, setGuideOpen, later, setLater, capture, setCapture, draft, setDraft,
    finder, setFinder, flightForm, setFlightForm, ideasFor, setIdeasFor, barAsk, setBarAsk,
  }
}

export type Store = ReturnType<typeof useTripStore>
const Ctx = createContext<Store | null>(null)
export const StoreProvider = Ctx.Provider
export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('Store missing')
  return s
}
