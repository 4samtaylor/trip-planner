import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createTripOnServer, inviteLink, stripNulls, tripRpc, useCloud, useCol, useDocData } from './lib/cloud'
import { buildCards, digest, linkOfTarget, safeKey } from './lib/activity'
import type { ActRow, Card, Link } from './lib/activity'
import { estimate, kmBetween, progress } from './lib/estimate'
import { copyDocs, tripEntry } from './lib/trips'
import { haptic } from './lib/motion'
import * as pushLib from './lib/push'
import type { PushState } from './lib/push'
import { PATH_OK, safeId } from './lib/backend'
import { addDays, ago, daysBetween, fmtDay as fmtLong, parseYmd, today, weekday } from './lib/dates'
import { consensus, isMust, isPicked, voteOf } from './lib/logic'
import { CATS, CAT_OF, LINE, bookingKey, buildBookRows, dirUrl, isBooked, leg, slug, transitUrl } from './lib/rules'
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
import { tabOf } from './lib/types'
import { CORE, PLANNER, QUESTION, ORDER, STEPS, answerOf, decState, drifted, everyoneIn, isIn, isV6Decision, kindOf, legsOf, lockFor, migratePlan, nightsBetween, parseStepHash, plannerNeedsWrite, readyToLock, seasonOf, lengthOf, stopOfDec } from './lib/decide'
import type { Decision, Lock, NewProp, Pick, Picks, Prop, StepId } from './lib/decide'
import type { Booking, Cand, ChatMsg, Comment, Day, Expense, Flight, Item, Leg, MapsConfig, Person, Place, Q, Reactions, Seen, SheetId, Slot, Spot, Stay, Stop, TabId, Trip, View, Vote } from './lib/types'

export const MAX_MUST = 3
export type ToastT = { id: number; msg: string; undo?: () => void; act?: { label: string; run: () => void } }
export type Celebration = { id: number; kind: 'lock' | 'match' | 'confetti'; text?: string }
export type Peer = { id: string; name: string; you: boolean; stop: string }
type WriteOpts = { create?: boolean | 'ifMissing'; kind?: string; stamp?: boolean }
type Op = { path: string; kind: 'set' | 'update' | 'delete'; data?: Record<string, any>; undo: { kind: 'set' | 'update' | 'delete'; data?: Record<string, any> }; wkind?: string }
export type MapsState = { status: 'off' | 'loading' | 'ready' | 'error'; g: G | null }
export type AddStopOpts = { spot?: Spot; asSide?: string | null }

/* One id per open page, for claims that must tell two devices of the same person apart. */
const CLIENT = Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
const COLORS = ['indigo', 'vermilion', 'green', 'amber', 'plum', 'teal']

type Route = { view: View; sheet: SheetId }
function parseHash(): Partial<Route> & { today?: boolean; legacyDay?: number; catchup?: boolean; step?: StepId; stop?: string } {
  const h = decodeURIComponent(location.hash.replace(/^#/, ''))
  if (!h || h === 'home' || h === 'trip' || h === 'map') return { view: { name: 'home' }, sheet: null }
  const st = parseStepHash(h)
  if (st) { const m = /^d\/[a-z]+\/([\w.:-]+)$/.exec(h); return { view: { name: 'home' }, sheet: null, step: st, ...(m ? { stop: m[1] } : {}) } }
  if (h === 'people') return { sheet: 'people' }
  /* The story viewer is gone: catch-up links open Chat. */
  if (h === 'catchup') return { view: { name: 'chat' }, sheet: null }
  if (h === 'wallet' || h === 'book' || h === 'bookings' || h === 'money') return { view: { name: 'wallet' }, sheet: null }
  if (h === 'chat' || h === 'polls') return { view: { name: 'chat' }, sheet: null }
  if (h === 'pack') return { sheet: 'pack' }
  if (h === 'check') return { sheet: 'check' }
  if (h === 'settings') return { sheet: 'settings' }
  if (h === 'trips') return { sheet: 'trips' }
  if (h === 'today') return { today: true }
  if (h === 'days') return { view: { name: 'days', id: '' }, sheet: null }
  const m = h.match(/^stop\/([\w.:-]+)$/)
  if (m) return { view: { name: 'home' }, sheet: null, step: 'stays', stop: m[1] }
  const d = h.match(/^days\/([\w.:-]+)(?:\/(\d{1,2}))?$/)
  if (d) return { view: { name: 'days', id: d[1], day: d[2] ? Number(d[2]) : undefined }, sheet: null }
  const o = h.match(/^day\/(\d{1,2})$/)
  if (o) return { legacyDay: Number(o[1]) }
  return { view: { name: 'home' }, sheet: null }
}
const hashOf = (r: Route, step?: StepId | null) => '#' + (r.sheet || (r.view.name === 'days' ? 'days' + (r.view.id ? '/' + r.view.id + (r.view.day ? '/' + r.view.day : '') : '') : r.view.name === 'wallet' ? 'wallet' : r.view.name === 'chat' ? 'chat' : step ? 'd/' + step : 'home'))
/* Each person gets a colour; v6 draws who wants what in it. */
export const PERSON_HEX: Record<string, string> = { indigo: '#3f51b5', vermilion: '#d4442a', green: '#2a8a52', amber: '#c98512', plum: '#8e3b8e', teal: '#13808c' }

/* "2027-01-01T10:00:00.123456+00:00" plus one microsecond, as text: JavaScript dates only keep milliseconds. */
function bumpMicro(iso: string): string {
  const m = /^(.*T\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(.*)$/.exec(iso)
  if (!m) return iso
  const us = Number((m[2] || '').padEnd(6, '0')) + 1
  if (us > 999999) return new Date(Date.parse(iso) + 1).toISOString()
  return m[1] + '.' + String(us).padStart(6, '0') + m[3]
}

export function useTripStore() {
  const cloud = useCloud()
  const { db, backend, state } = cloud
  const [toasts, setToasts] = useState<ToastT[]>([])
  const [pending, setPending] = useState(0)
  const [wrote, setWrote] = useState(false)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const [cached, setCached] = useState(false)
  const toastId = useRef(0)
  /* A trip is being made or copied on this device right now. Nothing else shows until its first docs are in. */
  const [setup, setSetup] = useState<null | 'new' | 'copy'>(null)

  /* ----- toasts: up to 3 stacked. Each Undo keeps its own 6 seconds. ----- */
  const dismiss = useCallback((id: number) => setToasts(ts => ts.filter(t => t.id !== id)), [])
  const notify = useCallback((msg: string, undo?: () => void, act?: { label: string; run: () => void }, ms?: number) => {
    const id = ++toastId.current
    setToasts(ts => {
      const keepT = ts.filter(t => t.undo || undo || act)
      return [...keepT, { id, msg, undo, act }].slice(-3)
    })
    setTimeout(() => dismiss(id), ms || (undo || act ? 6000 : 3500))
  }, [dismiss])
  /* Small wins: a check for a lock-in, a heart for a match, a little confetti for the big ones. One at a time. */
  const [celebration, setCelebration] = useState<Celebration | null>(null)
  const celN = useRef(0)
  const celebrate = useCallback((kind: Celebration['kind'], text?: string) => {
    const id = ++celN.current
    haptic(kind === 'lock' ? 10 : [10, 40, 14])
    setCelebration({ id, kind, text })
    setTimeout(() => setCelebration(c => (c && c.id === id ? null : c)), kind === 'lock' ? 900 : 1500)
  }, [])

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
  const reactionsRaw = useCol<Reactions>(db, 'reactions', opts)
  const flightsRaw = useCol<Flight>(db, 'flights', opts)
  const peopleRaw = useCol<Person>(db, 'people', opts)
  const seenRaw = useCol<Seen>(db, 'seen', opts)
  const propsRaw = useCol<Prop>(db, 'props', opts)
  const picksRaw = useCol<Picks>(db, 'picks', opts)
  const chatRaw = useCol<ChatMsg>(db, 'chat', opts)
  const tripDoc = useDocData<Trip>(db, 'trip/main', opts)
  const citiesDoc = useDocData<{ list?: { name: string; placeId?: string; lat: number; lng: number; vibe?: string }[]; at?: number }>(db, 'cache/cities', opts)
  const mapsDoc = useDocData<MapsConfig>(db, 'config/maps', opts)

  const loading = state === 'loading' || (state === 'ready' && (placesRaw === null || tripDoc === null || stopsRaw === null || peopleRaw === null || propsRaw === null || picksRaw === null || qsRaw === null))
  const places = useMemo(() => (placesRaw || []).filter(p => p && typeof p.name === 'string').map(p => ({ ...p, city: p.city || 'Somewhere', type: p.type || 'Sight' })), [placesRaw])
  const stops = useMemo(() => (stopsRaw || []).filter(s => s && typeof s.city === 'string' && s.city).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)), [stopsRaw])
  const days = useMemo(() => daysRaw || [], [daysRaw])
  const items = useMemo(() => (itemsRaw || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [itemsRaw])
  const qsAll = useMemo(() => (qsRaw || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [qsRaw])
  /* decisions/ holds the v5 questions and the v6 locks side by side. Each list only sees its own. */
  const qs = useMemo(() => qsAll.filter(q => !isV6Decision(q as any)), [qsAll])
  const decisions = useMemo(() => qsAll.filter(q => isV6Decision(q as any)) as unknown as Decision[], [qsAll])
  const props = useMemo(() => (propsRaw || []).filter(p => p && typeof p.dec === 'string' && p.payload && typeof p.payload === 'object'), [propsRaw])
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
  const needWho = state === 'ready' && peopleRaw !== null && !known && !setup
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
      : col === 'expenses' ? expensesRaw : col === 'comments' ? commentsRaw : col === 'reactions' ? reactionsRaw : col === 'flights' ? flightsRaw : col === 'people' ? peopleRaw : col === 'seen' ? seenRaw
      : col === 'props' ? propsRaw : col === 'picks' ? picksRaw : null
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

  /* ----- "since you last looked". The mark is always a time the database stamped, never this device's clock.
     It moves when you've looked at cards, or when you leave with nothing unseen. ----- */
  const [prevSeen, setPrevSeen] = useState<number | null>(null)
  const [seenMark, setSeenMark] = useState<number>(0)
  const [seenReady, setSeenReady] = useState(false)
  const seenDone = useRef('')
  const unseenRef = useRef(0)
  const wroteSeen = useRef(0)
  const markSeen = useCallback((at: number) => {
    if (!db || !uid || ro || !(at > 0) || at <= wroteSeen.current) return
    wroteSeen.current = at
    try { void Promise.resolve(db.doc('seen/' + uid).set({ at })).catch(() => {}) } catch { /* not worth a toast */ }
  }, [db, uid, ro])
  /* A different trip or person starts from nothing. Declared first so it runs before the mark is read. */
  useEffect(() => { seenDone.current = ''; setSeenReady(false); setPrevSeen(null); setSeenMark(0) }, [cloud.key, uid])
  useEffect(() => {
    if (!db || !backend || !uid || ro || seenRaw === null || seenDone.current === cloud.key + uid) return
    seenDone.current = cloud.key + uid
    const mine = seenRaw.find(s => s.id === uid)
    const at = typeof mine?.at === 'number' ? mine.at : null
    wroteSeen.current = at || 0
    if (at != null) { setPrevSeen(at); setSeenMark(at); setSeenReady(true); return }
    /* First time here: everything up to now counts as seen. "Now" is the database's last change, not our clock. */
    let on = true
    void backend.rpc('trip_info', {}).then((info: any) => Date.parse(String(info?.last_change || ''))).catch(() => NaN).then(t => {
      if (!on) return
      const base = t > 0 ? t : backend.serverAt()
      setPrevSeen(base || null); setSeenMark(base || 0); setSeenReady(true)
      if (base > 0) markSeen(base)
    })
    return () => { on = false }
  }, [db, backend, uid, ro, seenRaw, cloud.key, markSeen])
  useEffect(() => {
    if (!db || !backend || !uid || ro) return
    /* Leaving with things still unseen keeps the old mark, so they are waiting next time. */
    const leaveNow = () => { if (!unseenRef.current && seenDone.current) markSeen(backend.serverAt()) }
    const leaveMark = () => { if (document.visibilityState === 'hidden') leaveNow() }
    addEventListener('pagehide', leaveNow); document.addEventListener('visibilitychange', leaveMark)
    return () => { removeEventListener('pagehide', leaveNow); document.removeEventListener('visibilitychange', leaveMark) }
  }, [db, backend, uid, ro, markSeen])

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
  const avail: number | null = exact ?? (Number(trip.nights) > 0 ? Math.round(Number(trip.nights)) : LENGTHS.find(l => l.id === trip.length)?.nights ?? null)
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
  /* From 48 hours before the first flight (or the first day) until the last day, the trip opens on Today. */
  const firstOut = useMemo(() => { const f = (flightsRaw || []).filter(x => x?.date).map(x => x.date).sort()[0]; return f ? parseYmd(f) : null }, [flightsRaw])
  const goAt = firstOut && start ? Math.min(+firstOut, +start) : start ? +start : 0
  const todayOn = !!(datesSure && stops.length && goAt && end && +now >= goAt - 48 * 3600e3 && +now <= +end + 864e5)
  const todayCount = goAt && +now < goAt ? (Math.ceil((goAt - +now) / 3600e3) <= 24 ? 'Tomorrow' : 'In 2 days') : 'Today'
  const todayN = inTrip ? daysBetween(start!, now) + 1 : null
  const daysToGo = start && datesSure ? daysBetween(now, start) : null
  const chain = useMemo(() => chainDays(stops), [stops])
  const dayStop = useCallback((n: number): Stop | null => (chain[n - 1] ? stopMap[chain[n - 1].stopId] || null : stops[stops.length - 1] || null), [chain, stopMap, stops])
  const daysOfStop = useCallback((id: string) => chain.map((d, i) => (d.stopId === id ? i + 1 : 0)).filter(Boolean), [chain])
  const stopDates = useCallback((id: string) => { const ds = daysOfStop(id); const a = ds.length ? dateOf(ds[0]) : null; const st = stopMap[id]; return a && st ? { from: a, to: addDays(a, nightsOf(st)) } : null }, [daysOfStop, dateOf, stopMap])

  /* ----- is this a Japan trip? The curated advice and release rules only apply there. ----- */
  const japan = useMemo(() => {
    if (arrive) return arrive.country === 'JP'
    if (trip.dest?.country) return trip.dest.country === 'JP'
    if (stops.length) return stops.some(s => s.country === 'JP' || !!candOf(s.city))
    return places.some(p => !!candOf(p.city))
  }, [arrive, stops, places, trip.dest?.country])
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
  const [route, setRoute] = useState<Route>(() => { const h = parseHash(); return { view: h.view || { name: 'home' }, sheet: h.sheet || null } })
  /* v6: which decision the Trip tab has open, and which stop the Stays and Spots panels are on. */
  const [step, setStepRaw] = useState<StepId | null>(() => parseHash().step || null)
  const [focusStop, setFocusStop] = useState<string>(() => parseHash().stop || '')
  const stepRef = useRef<StepId | null>(step)
  stepRef.current = step
  const [wantCatchup, setWantCatchup] = useState(() => !!parseHash().catchup)
  const [wantToday, setWantToday] = useState(() => !location.hash || !!parseHash().today)
  const [wantDay, setWantDay] = useState<number | null>(() => parseHash().legacyDay ?? null)
  useEffect(() => {
    const f = () => { const h = parseHash(); if (h.today) { setWantToday(true); return } if (h.legacyDay) { setWantDay(h.legacyDay); return } if (h.catchup) setWantCatchup(true); if (h.step) setStepRaw(h.step); if (h.stop) setFocusStop(h.stop); setRoute(r => ({ view: h.view || r.view, sheet: h.sheet === undefined ? null : h.sheet })) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  const nav = useCallback((r: Route, scroll = true) => {
    setWantToday(false)
    setRoute(r)
    try { history.replaceState(null, '', location.pathname + location.search + hashOf(r, stepRef.current)) } catch { /* sandboxed */ }
    if (scroll) try { window.scrollTo(0, 0) } catch { /* no window */ }
  }, [])
  const narrow = () => { try { return matchMedia('(max-width: 899px)').matches } catch { return false } }
  const [guideOpen, setGuideOpen] = useState(() => !narrow())
  const [finder, setFinder] = useState<{ day: number; slot: Slot } | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  /* On a phone the guide is a bottom sheet. It folds away when you zoom into a stop, and comes back on the trip. */
  const go = useCallback((view0: View, scroll = true) => {
    if (narrow()) setGuideOpen(false)
    setFinder(null)
    /* There is no Map tab or stop page any more: the trip is Home, and a stop's stay is the Stays panel. */
    let view = view0
    if (view0.name === 'trip') { view = { name: 'home' }; if (stepRef.current !== 'route' && stepRef.current !== 'where') { stepRef.current = 'route'; setStepRaw('route') } }
    if (view0.name === 'stop') { view = { name: 'home' }; stepRef.current = 'stays'; setStepRaw('stays'); setFocusStop(view0.id) }
    /* Zooming into a stop lets the guide talk about that stop. */
    if (view.name === 'stop' || view.name === 'days') setFocus(null)
    nav({ view, sheet: null }, scroll)
  }, [nav])
  /* v6: open one decision on the Trip tab. Remembered per trip on this device, and in the address for sharing. */
  const stepStore = cloud.key ? 'v6.step.' + cloud.key : ''
  const setStep = useCallback((st: StepId, stop?: string) => {
    if (st === 'days') { go({ name: 'days', id: stop || '' }); return }
    if (st === 'book') { go({ name: 'wallet' }); return }
    stepRef.current = st
    setStepRaw(st)
    if (stop !== undefined) setFocusStop(stop)
    try { if (stepStore) localStorage.setItem(stepStore, st) } catch { /* fine */ }
    /* The map is at the top: bring it into view with the new step. */
    try { window.scrollTo({ top: 0, behavior: 'auto' }) } catch { /* no window */ }
    setRoute(r => {
      const next = r.view.name === 'home' ? { ...r, sheet: null } : { view: { name: 'home' } as View, sheet: null }
      try { history.replaceState(null, '', location.pathname + location.search + hashOf(next, st)) } catch { /* sandboxed */ }
      return next
    })
  }, [go, stepStore])
  /* During the trip, the page opens on today. */
  useEffect(() => {
    if (!tripDoc || !stopsRaw) return
    if (wantToday) { setWantToday(false); if (todayN) setStep('today') }
    if (wantDay) { const st = dayStop(wantDay); setWantDay(null); if (st) go({ name: 'days', id: st.id, day: wantDay }) }
  }, [wantToday, wantDay, tripDoc, stopsRaw, todayN, go, dayStop, setStep])
  const openSheet = useCallback((sheet: SheetId) => { if (sheet === 'book') nav({ view: { name: 'wallet' }, sheet: null }); else nav({ view: route.view, sheet }, false) }, [nav, route.view])
  const closeSheet = useCallback(() => nav({ view: route.view, sheet: null }, false), [nav, route.view])
  const view = route.view, sheet = route.sheet

  const here = view.name === 'stop' || view.name === 'days' ? view.id || 'trip' : 'trip'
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
    /* Offline, nothing is written: say so rather than lose it quietly. */
    if (canEdit && offline) { notify('You’re offline. Changes can wait until you’re back.'); return false }
    if (canEdit) return true
    notify(ro ? 'This link doesn’t open a trip, so changes won’t save.' : !uid ? 'Tell us who you are first, then you can make changes.' : 'Still loading. Try again in a moment.')
    return false
  }, [canEdit, offline, ro, uid, notify])

  const setTrip = useCallback((d: Partial<Trip>, kind = 'trip') => write('trip/main', d, { kind }), [write])
  const setDay = useCallback((n: number, d: Partial<Day>) => write('days/d' + n, d, { kind: 'day' }), [write])
  const setPlace = useCallback((id: string, d: Partial<Place>, kind = 'edit') => write('places/' + id, d, { kind }), [write])
  const setBooking = useCallback((key: string, d: Partial<Booking>, kind = 'booking') => write('bookings/' + key, d, { kind }), [write])
  const setStop = useCallback((id: string, d: Record<string, any>, kind = 'stop') => write('stops/' + id, d, { kind }), [write])
  const setPerson = useCallback((id: string, d: Partial<Person>) => write('people/' + id, d, { stamp: false }), [write])

  /* The guide remembers what you finished and what you skipped. One small write per answer. */
  const mark = useCallback((id: string, v: 'done' | 'skipped' | null) => { if (!guard()) return; void setTrip({ guide: { [id]: v } }, 'guide') }, [guard, setTrip])

  /* A vote is only ever set here, never cleared: tapping or swiping the answer you already gave keeps it.
     Taking a vote back is its own, named action (clearVote), with an Undo. */
  const vote = useCallback((p: Place, v: Vote) => {
    if (!guard() || !uid) return
    const cur = voteOf(p, uid)
    if (cur === v) return
    void setPlace(p.id, { votes: { [uid]: v } }, 'vote')
    /* You both said yes: a small moment. */
    if (v === 'yes' && cur !== 'yes' && Object.entries(p.votes || {}).some(([k, x]) => k !== uid && x === 'yes')) celebrate('match', p.name)
  }, [guard, uid, setPlace, celebrate])
  const clearVote = useCallback((p: Place) => {
    if (!guard() || !uid) return
    const cur = voteOf(p, uid)
    if (!cur) return
    void setPlace(p.id, { votes: { [uid]: null } }, 'vote')
    notify('Took back your ' + cur + ' on ' + p.name, () => { void setPlace(p.id, { votes: { [uid]: cur } }, 'vote') })
  }, [guard, uid, setPlace, notify])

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
      /* Google's facts first, so its raw type ("tourist_attraction") never replaces the kind we show (Sight, Food…). */
      ...(np.spot ? keep(np.spot) : {}),
      name: np.name.trim().slice(0, 120), city: np.city.trim() || 'Somewhere', type: np.type || 'Sight', note: (np.note || '').trim().slice(0, 400), url: /^https:\/\//.test(url) ? url : '',
      status: 'Idea', order, by: uid, votes: { [uid]: 'yes' }, ...(o.day ? { day: o.day, slot: o.slot || 'am', slotOrder: Date.now() } : {}),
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
  const commitChain = useCallback((next: Stop[], label: string, wkind = 'route', quiet = false): Op[] => {
    if (!guard()) return []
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
    if (!ops.length) return ops
    runOps(ops)
    if (quiet) return ops
    const since = Date.now()
    notify(label + (orphans ? ' ' + orphans + (orphans === 1 ? ' day plan moves' : ' day plans move') + ' to unscheduled.' : ''), () => { void undoOps(ops, since) })
    return ops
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
    if (st) void commitChain(stops.filter(s => s.id !== st.id), st.city + ' taken off the route.')
    else void commitChain(stops.map(s => ({ ...s, sideTrips: (s.sideTrips || []).filter(t => t.toLowerCase() !== c) })), city + ' day trip removed.')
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
  /* v6: the order for a suggested route. Along Japan's main line we know it; elsewhere nearest neighbour from where you land. */
  const orderLegs = useCallback(<T extends { name: string; lat?: number; lng?: number }>(legs: T[]): T[] => {
    if (legs.length < 2) return legs
    if (legs.every(l => LINE.some(x => x.toLowerCase() === l.name.toLowerCase()))) return bestOrder(legs.map(l => l.name), flyIn, flyOut).map(c => legs.find(l => l.name === c)!).filter(Boolean)
    const pt = (l: T) => (hasPt(l) ? { lat: l.lat, lng: l.lng } : ptOf({ city: l.name }))
    return orderByTravel(legs, pt, startPt, endPt)
  }, [flyIn, flyOut, ptOf, startPt, endPt])
  /* Nights fitted to the trip's total, keeping each close to what was asked. */
  const fitLegs = useCallback((legs: { name: string; nights: number }[]): number[] => {
    if (avail == null || !legs.length) return legs.map(l => l.nights)
    const want = new Map(legs.map(l => [l.name.toLowerCase(), l.nights]))
    return fitNights(legs.map((l, i) => ({ id: 'l' + i, city: l.name, nights: l.nights })), Math.max(avail, legs.length), c => want.get(c.toLowerCase()) || suggestNights(c)).nights
  }, [avail, suggestNights])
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

  /* ----- the social layer: tapbacks, short comments, polls ----- */
  const reactions = useMemo(() => Object.fromEntries((reactionsRaw || []).map(r => { const { id, ...rest } = r; return [id, Object.fromEntries(Object.entries(rest).filter(([k, v]) => typeof v === 'string' && v && !k.startsWith('updated'))) as Record<string, string>] })) as Record<string, Record<string, string>>, [reactionsRaw])
  const react = useCallback((target: string, emoji: string) => {
    if (!guard() || !uid) return
    const key = safeKey(target)
    const cur = reactions[key]?.[uid]
    haptic(8)
    void write('reactions/' + key, { [uid]: cur === emoji ? null : emoji }, { create: 'ifMissing', stamp: false })
  }, [guard, uid, reactions, write])
  const commentsOf = useCallback((target: string) => comments.filter(c => (c.target || (c.placeId ? 'place:' + c.placeId : '')) === target && c.text), [comments])
  const addComment = useCallback((target: string, text: string) => {
    const t = text.trim().slice(0, 280)
    if (!t || !guard() || !uid) return false
    /* @Alex in the text sends Alex a notification. */
    const mentions = persons.filter(p => p.id !== uid && new RegExp('@' + String(p.name).trim().split(' ')[0].replace(/[^\p{L}\p{N}]/gu, '') + '(?![\\p{L}\\p{N}])', 'iu').test(t)).map(p => p.id)
    void write('comments/c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), { target: safeKey(target), by: uid, text: t, at: Date.now(), ...(mentions.length ? { mentions } : {}) }, { create: true, stamp: false })
    return true
  }, [guard, uid, persons, write])
  const targetLabel = useCallback((target: string): string => {
    const [k, a, b, c] = String(target || '').split(':')
    if (k === 'place') return placeMap[a]?.name || 'a spot'
    if (k === 'stop') return b === 'stay' ? stayName(stopMap[a]) || 'the stay in ' + (stopMap[a]?.city || 'a stop') : stopMap[a]?.city || 'a stop'
    if (k === 'short') return stopMap[a]?.shortlist?.[target.split(':').slice(2).join(':')]?.name || 'a hotel'
    if (k === 'cand') return dayMap[a]?.slots?.[b]?.candidates?.[target.split(':').slice(3).join(':') || c]?.name || 'a place'
    if (k === 'poll') return qs.find(q => q.id === a)?.q || 'a question'
    if (k === 'route') return 'the route'
    if (k === 'prop') { const p = (propsRaw || []).find(x => x.id === a); return p ? (p.dec === 'route' ? 'a route' : p.dec === 'when' || p.dec === 'dates' ? 'the dates' : p.dec === 'airports' ? 'the airports' : String(p.payload?.name || 'a suggestion')) : 'a suggestion' }
    if (k === 'trip') return a === 'dates' ? 'the dates' : 'the trip'
    return 'an update'
  }, [placeMap, stopMap, dayMap, qs, propsRaw])
  const polls = useMemo(() => qs.filter(q => q && typeof q.q === 'string' && q.q.trim()), [qs])
  const openPolls = useMemo(() => polls.filter(q => !q.a), [polls])
  const askPoll = useCallback((q: string, options: string[], dec?: string | null): string | false => {
    const text = q.trim().slice(0, 140), opts = options.map(o => o.trim().slice(0, 60)).filter(Boolean).slice(0, 4)
    if (!text || !guard() || !uid) return false
    const id = 'q' + Date.now().toString(36)
    void write('decisions/' + id, { q: text, ...(opts.length >= 2 ? { options: opts } : {}), ...(dec ? { dec } : {}), by: uid, at: Date.now(), order: Math.max(0, ...qs.map(x => x.order || 0)) + 10 }, { create: true, kind: 'add' })
    return id
  }, [guard, uid, qs, write])
  /* Chat: one stream per trip. @Alex pings Alex. A poll is a question doc the message points at. */
  const mentionsIn = useCallback((t: string) => persons.filter(p => p.id !== uid && new RegExp('@' + String(p.name).trim().split(' ')[0].replace(/[^\p{L}\p{N}]/gu, '') + '(?![\\p{L}\\p{N}])', 'iu').test(t)).map(p => p.id), [persons, uid])
  const sendChat = useCallback((text: string, o: { poll?: string } = {}) => {
    const t = text.trim().slice(0, 1000)
    if ((!t && !o.poll) || !guard() || !uid) return false
    const mentions = mentionsIn(t)
    void write('chat/m' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), { by: uid, at: Date.now(), text: t, ...(mentions.length ? { mentions } : {}), ...(o.poll ? { poll: o.poll } : {}) }, { create: true, kind: 'chat', stamp: false })
    return true
  }, [guard, uid, mentionsIn, write])
  /* What the chat shows: messages, and questions asked before chat existed. Questions we seeded and nobody answered stay hidden. */
  const chat = useMemo(() => {
    const msgs = (chatRaw || []).filter(m => m && (typeof m.text === 'string' || m.poll)).map(m => ({ kind: 'msg' as const, at: Number(m.at) || 0, m }))
    const linked = new Set(msgs.map(x => x.m.poll).filter(Boolean))
    const past = polls.filter(q => !linked.has(q.id) && (q.by || q.a)).map(q => ({ kind: 'poll' as const, at: Number(q.at) || Number(q.updatedAt) || (q.order || 0), q }))
    /* Proposals and locks live in Chat too: a card is a message (I'm in works there), a lock is a grey line. */
    const cards = props.filter(p => p.by !== PLANNER && !p.id.startsWith('m-') && p.payload).map(p => ({ kind: 'prop' as const, at: Number(p.at) || 0, p }))
    const locks = decisions.filter(d => d.lock?.prop && d.lock.method !== 'migrated').map(d => ({ kind: 'sys' as const, at: Number(d.lock!.at) || 0, by: d.lock!.completedBy || d.lock!.by, text: 'locked in ' + (d.a || 'a decision'), dec: d.id }))
    return [...past, ...msgs, ...cards, ...locks].sort((a, b) => a.at - b.at)
  }, [chatRaw, polls, props, decisions])
  const [chatAt, setChatAt] = useState('')
  const openChatAt = useCallback((propId: string) => { setChatAt(propId); go({ name: 'chat' }) }, [go])
  const votePoll = useCallback((id: string, i: number) => {
    if (!guard() || !uid) return
    const cur = qs.find(q => q.id === id)?.votes?.[uid]
    haptic(8)
    void write('decisions/' + id, { votes: { [uid]: cur === i ? null : i } }, { kind: 'vote' })
  }, [guard, uid, qs, write])
  const lockPoll = useCallback((id: string, answer: string | null) => {
    if (!guard()) return
    const a = answer == null ? null : answer.trim().slice(0, 120)
    if (answer != null && !a) return
    void write('decisions/' + id, { a }, { kind: 'answer' })
    if (a) celebrate('lock', a)
  }, [guard, write, celebrate])

  /* ----- catch-up: the server's log of every change, turned into a few cards ----- */
  const [actRows, setActRows] = useState<ActRow[]>([])
  const [actLoaded, setActLoaded] = useState(false)
  const [actMore, setActMore] = useState(false)          // the log goes back further than we could fetch
  const viewedKey = cloud.chan ? 'tp:viewed:' + cloud.chan : ''
  const [viewedAt, setViewedAt] = useState<Record<string, number>>({})
  useEffect(() => { if (!viewedKey) return; try { const v = JSON.parse(localStorage.getItem(viewedKey) || '{}'); setViewedAt(v && typeof v === 'object' ? v : {}) } catch { setViewedAt({}) } }, [viewedKey])
  /* Cards you've already looked at on this device, so closing the viewer early doesn't bring them back. */
  const cardsKey = cloud.chan && uid ? 'tp:cards:' + cloud.chan + ':' + uid : ''
  const [viewedCards, setViewedCards] = useState<string[]>([])
  useEffect(() => { if (!cardsKey) { setViewedCards([]); return } try { const v = JSON.parse(localStorage.getItem(cardsKey) || '[]'); setViewedCards(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []) } catch { setViewedCards([]) } }, [cardsKey])
  const actSince = useRef(0)
  const fetchAct = useCallback(async () => {
    if (!backend || !uid || !seenReady || !prevSeen) { if (seenReady) setActLoaded(true); return }
    const floor = prevSeen - 30 * 864e5
    const since = Math.max(floor, Math.min(prevSeen, ...Object.values(viewedAt).filter(n => typeof n === 'number' && n > 0), actSince.current || Infinity))
    actSince.current = since
    /* The log comes newest first, a page at a time. Keep asking for the page before until we reach the mark. */
    const PAGE = 200
    const all = new Map<string, ActRow>()
    let before: string | null = null, more = false
    try {
      for (let page = 0; page < 12; page++) {
        const rows: ActRow[] = (await backend.rpc('get_activity', { p_since: new Date(since).toISOString(), p_limit: PAGE, ...(before ? { p_before: before } : {}) })) || []
        if (!Array.isArray(rows)) break
        const n0 = all.size
        rows.forEach(r => all.set(String(r.id), r))
        if (rows.length < PAGE) { more = false; break }
        more = true
        /* A full page that brought nothing new means the server can't page back any further. */
        if (all.size === n0) break
        /* One microsecond past the oldest row, so rows sharing its exact time are not skipped. Repeats are dropped by id. */
        before = bumpMicro(rows[rows.length - 1].at)
      }
    } catch { /* show what we have; an older server may not know p_before */ }
    if (all.size || !more) setActRows([...all.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)))
    setActMore(more); setActLoaded(true)
  }, [backend, uid, seenReady, prevSeen, viewedAt])
  const fetchRef = useRef(fetchAct)
  fetchRef.current = fetchAct
  useEffect(() => { setActRows([]); setActLoaded(false); setActMore(false); actSince.current = 0 }, [cloud.key, uid])
  useEffect(() => { if (backend && uid && seenReady) void fetchRef.current() }, [backend, uid, seenReady])
  useEffect(() => {
    if (!backend) return
    let t: any = null
    const un = backend.onRemote(r => { if (r.path.startsWith('seen/')) return; clearTimeout(t); t = setTimeout(() => { void fetchRef.current() }, 700) })
    return () => { un(); clearTimeout(t) }
  }, [backend])
  const actCtx = useMemo(() => ({ me: uid, stops, places: placeMap, nameOf, targetLabel, bookingLabel: (k: string) => bookRows.find(r => r.key === k)?.item || '', dayStop: (n: number) => dayStop(n)?.id || null, propOf: (id: string) => (propsRaw || []).find(p => p.id === id) }), [uid, stops, placeMap, nameOf, targetLabel, bookRows, dayStop, propsRaw])
  const cardKey = (c: Card) => c.id + ':' + c.count
  const cardsAll: Card[] = useMemo(() => (seenMark > 0 ? buildCards(actRows.filter(r => Date.parse(r.at) > seenMark), actCtx) : []), [actRows, seenMark, actCtx])
  const cards: Card[] = useMemo(() => cardsAll.filter(c => !viewedCards.includes(cardKey(c))), [cardsAll, viewedCards])
  const unseen = cards.reduce((a, c) => a + c.count, 0)
  unseenRef.current = actLoaded ? cards.length : 1
  const stories = useMemo(() => persons.filter(p => p.id !== uid).map(p => { const mine = cards.filter(c => c.by === p.id); return { id: p.id, name: names[p.id] || 'Friend', count: mine.reduce((a, c) => a + c.count, 0), cards: mine.length } }), [persons, uid, cards, names])
  const gotChange = actRows.some(r => r.by && r.by !== uid && !r.path.startsWith('seen/') && !r.path.startsWith('people/'))
  const [viewer, setViewer] = useState<{ by?: string } | null>(null)
  /* Closing the viewer, however it closes. `viewed` is what you actually looked at.
     The mark moves to the newest change only when nothing is left unlooked-at; otherwise it stops just short of the
     oldest card you haven't seen, and the ones you have are remembered on this device. Anything that arrived while
     the viewer was open was never shown, so it stays new. The mark is always one of the server's own times. */
  const closeViewer = useCallback((viewed: Card[]) => {
    setViewer(null)
    if (!viewed.length) return
    const keys = new Set([...viewedCards, ...viewed.map(cardKey)])
    const left = cardsAll.filter(c => !keys.has(cardKey(c)))
    const mark = left.length ? Math.min(...left.map(c => c.first)) - 1 : Math.max(...cardsAll.map(c => c.at), ...viewed.map(c => c.at))
    const keep = cardsAll.filter(c => keys.has(cardKey(c)) && c.at > mark).map(cardKey).slice(-80)
    setViewedCards(keep)
    if (cardsKey) try { localStorage.setItem(cardsKey, JSON.stringify(keep)) } catch { /* fine */ }
    if (mark > seenMark) { setSeenMark(mark); markSeen(mark) }
  }, [cardsKey, viewedCards, cardsAll, seenMark, markSeen])
  /* A change that lands while you're here gets one quiet toast. */
  const toasted = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!actLoaded) return
    const keys = cards.map(cardKey)
    if (!toasted.current) { toasted.current = new Set(keys); return }
    const fresh = cards.filter(c => !toasted.current!.has(cardKey(c)))
    keys.forEach(k => toasted.current!.add(k))
    if (fresh.length && !viewer && tabOf(route.view) !== 'home') notify(digest(fresh, '', nameOf), undefined, { label: 'See', run: () => { closeViewer(fresh); nav({ view: { name: 'chat' }, sheet: null }) } })
  }, [cards, actLoaded]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { toasted.current = null }, [cloud.key, uid])

  /* Dots on changed things, until you've been to the tab they live on. */
  const areaOf = (path: string): TabId => { const c = path.split('/')[0]; return c === 'places' || c === 'days' ? 'days' : c === 'bookings' || c === 'flights' || c === 'expenses' ? 'wallet' : c === 'chat' ? 'chat' : 'home' }
  const dotBase = useCallback((area: TabId) => viewedAt[area] ?? prevSeen ?? Infinity, [viewedAt, prevSeen])
  const isNew = useCallback((x?: { updatedBy?: string; updatedAt?: number }, area: TabId = 'days') => !!(x && x.updatedBy && x.updatedBy !== uid && (x.updatedAt || 0) > dotBase(area)), [uid, dotBase])
  const tab = tabOf(view)
  const tabDots = useMemo(() => {
    const out: Record<TabId, boolean> = { home: false, days: false, wallet: false, chat: false }
    for (const r of actRows) { if (!r.by || r.by === uid) continue; const a = areaOf(r.path); if (a !== 'home' && a !== tab && Date.parse(r.at) > dotBase(a)) out[a] = true }
    return out
  }, [actRows, uid, dotBase, tab])
  const lastTab = useRef<TabId>(tab)
  useEffect(() => {
    const prev = lastTab.current
    lastTab.current = tab
    if (prev === tab || !viewedKey) return
    const nowAt = backend?.serverAt() || 0
    if (!nowAt) return
    setViewedAt(v => { const next = { ...v, [prev]: nowAt }; try { localStorage.setItem(viewedKey, JSON.stringify(next)) } catch { /* fine */ } return next })
  }, [tab, viewedKey, backend])
  /* Follow a "See it" link to the exact place. */
  const follow = useCallback((l?: Link) => {
    if (!l) return
    if (l.tab === 'home') { go({ name: 'home' }); if (l.step) setStep(l.step as StepId, l.stop); if (l.poll) go({ name: 'chat' }) }
    else if (l.tab === 'wallet') go({ name: 'wallet' })
    else if (l.tab === 'map') { if (l.step) { go({ name: 'home' }); setStep(l.step as StepId, l.stop) } else go(l.stop && stopMap[l.stop] ? { name: 'stop', id: l.stop } : { name: 'trip' }) }
    else { const id = l.stop && stopMap[l.stop] ? l.stop : (l.day ? dayStop(l.day)?.id : '') || ''; go({ name: 'days', id, day: l.day }); if (l.spots && id) setIdeasFor(id) }
  }, [go, nav, stopMap, dayStop]) // eslint-disable-line react-hooks/exhaustive-deps
  const followTarget = useCallback((target: string) => follow(linkOfTarget(target, actCtx)), [follow, actCtx])

  /* ----- this trip on the My trips list, and the first-open walkthrough ----- */
  const entry = cloud.trips.find(t => t.key === cloud.key) || null
  const welcomeOn = state === 'ready' && !!uid && !!me && entry?.welcome === 'pending' && !me.onboarded
  const finishWelcome = useCallback(() => { if (cloud.key) cloud.patchTrip(cloud.key, { welcome: 'done' }); if (uid) void setPerson(uid, { onboarded: true }) }, [cloud, uid, setPerson])
  useEffect(() => { if (cloud.key && me?.onboarded && entry?.welcome === 'pending') cloud.patchTrip(cloud.key, { welcome: 'done' }) }, [cloud, me?.onboarded, entry?.welcome])
  useEffect(() => { if (state === 'denied' && cloud.key && tripEntry(cloud.key)) cloud.forget(cloud.key) }, [state, cloud])
  /* You own a trip you started. Older trips never wrote that down, so the only person on one is its owner too. */
  const role: 'owner' | 'guest' = !!uid && (trip.createdBy === uid || (!trip.createdBy && persons.length === 1 && persons[0].id === uid) || (!trip.createdBy && entry?.role === 'owner')) ? 'owner' : 'guest'
  useEffect(() => {
    if (state !== 'ready' || !cloud.key || !uid || !tripDoc?.exists || peopleRaw === null || setup) return
    if (role === 'owner' && entry && entry.role !== 'owner') cloud.patchTrip(cloud.key, { role: 'owner', lastOpened: entry.lastOpened })
    /* Write it down once, so it still holds when a second person joins. */
    if (role === 'owner' && !trip.createdBy && canEdit && !offline && db) void Promise.resolve(db.doc('trip/main').update({ createdBy: uid })).catch(() => { /* next visit will do */ })
  }, [state, cloud, uid, role, entry?.role, trip.createdBy, tripDoc?.exists, peopleRaw, setup, canEdit]) // eslint-disable-line react-hooks/exhaustive-deps
  const inviter = persons.find(p => p.id === trip.createdBy) || persons.find(p => p.id !== uid) || persons[0] || null
  /* Keep the list's name, dates and little route picture fresh. */
  const mini = useMemo(() => JSON.stringify({ name: trip.name || '', start: trip.start || null, end: trip.end || null, stops: stops.slice(0, 12).map(s => { const p = ptOf(s); return { city: s.city, ...(p ? { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 } : {}) } }) }), [trip.name, trip.start, trip.end, stops, ptOf])
  useEffect(() => {
    if (state !== 'ready' || !cloud.key || !tripDoc?.exists || stopsRaw === null) return
    const e = tripEntry(cloud.key)
    const m = JSON.parse(mini)
    if (e && JSON.stringify({ name: e.name || '', start: e.start || null, end: e.end || null, stops: e.stops || [] }) !== mini) cloud.patchTrip(cloud.key, { ...m, lastOpened: e.lastOpened })
  }, [mini, state, cloud, tripDoc?.exists, stopsRaw])
  useEffect(() => { if (apiKey) try { localStorage.setItem('tp:maps', JSON.stringify({ apiKey, ...(mapId ? { mapId } : {}) })) } catch { /* fine */ } }, [apiKey, mapId])
  const refreshTrips = useCallback(() => {
    cloud.trips.slice(0, 12).forEach(t => { if (t.key === cloud.key) return; void tripRpc('trip_info', { p_key: t.key }).then(info => { if (info && typeof info === 'object') cloud.patchTrip(t.key, { lastChange: info.last_change || null, lastOpened: t.lastOpened, ...(t.name ? {} : { name: String(info.name || '') }) }) }).catch(() => {}) })
  }, [cloud])

  /* ----- new trips, the wizard, duplicate and export ----- */
  const [wizardOpen, setWizardOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const pendingNew = useRef<{ key: string; name: string; me: string; docs?: Record<string, any> } | null>(null)
  const myNameHint = () => { try { return localStorage.getItem('tp:name') || '' } catch { return '' } }
  useEffect(() => { if (me?.name) try { localStorage.setItem('tp:name', String(me.name)) } catch { /* fine */ } }, [me?.name])
  const sayCreateErr = useCallback((e: any) => { notify(/rate_limited/.test(String(e?.message)) ? 'You’ve made a few trips just now. Try again in a little while.' : 'Couldn’t start a new trip. Check your connection and try again.') }, [notify])
  const newPersonId = () => 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  const createTrip = useCallback(async () => {
    if (creating) return
    /* This runs in the tap: a stand-in field takes focus now, so the "Where to?" field can keep the keyboard up. */
    try { (document.getElementById('kbd-warm') as HTMLInputElement | null)?.focus({ preventScroll: true }) } catch { /* fine */ }
    setCreating(true)
    try {
      const key = await createTripOnServer('New trip')
      /* You exist on the new trip before anything is written to it, so every write carries your name
         and the "who are you?" screen never shows. */
      const id = newPersonId()
      pendingNew.current = { key, name: 'New trip', me: id }
      setSetup('new')
      cloud.openTrip(key, { role: 'owner', welcome: 'done', name: 'New trip', me: id })
      nav({ view: { name: 'home' }, sheet: null })
    } catch (e) { sayCreateErr(e) } finally { setCreating(false) }
  }, [creating, cloud, nav, sayCreateErr])
  /* The first docs of a trip made on this device: you, then the trip (or, for a copy, every doc of the old one). */
  useEffect(() => {
    const p = pendingNew.current
    if (!p || p.key !== cloud.key || state !== 'ready' || !db || peopleRaw === null) return
    pendingNew.current = null
    void (async () => {
      try {
        if (p.docs) {
          const mine = 'people/' + p.me
          if (p.docs[mine]) await db.doc(mine).set(p.docs[mine])
          const rest = Object.entries(p.docs).filter(([path]) => path !== mine)
          /* Eight at a time: quick, without leaning on the server. */
          for (let i = 0; i < rest.length; i += 8) await Promise.all(rest.slice(i, i + 8).map(([path, data]) => db.doc(path).set(data)))
        } else {
          await db.doc('people/' + p.me).set({ name: myNameHint() || 'Me', color: COLORS[0], onboarded: true })
          await db.doc('trip/main').set({ name: p.name, nameAuto: true, createdBy: p.me, travelers: 2, wizard: { step: 0 }, v6: 1, updatedBy: p.me, updatedAt: Date.now(), updatedKind: 'trip' })
          let maps: any = null
          try { maps = JSON.parse(localStorage.getItem('tp:maps') || 'null') } catch { maps = null }
          if (maps?.apiKey) await db.doc('config/maps').set({ apiKey: String(maps.apiKey), ...(maps.mapId ? { mapId: String(maps.mapId) } : {}) })
          setWizardOpen(true)
        }
      } catch (e) { fail(e) } finally { setSetup(null) }
    })()
  }, [cloud, state, db, peopleRaw, fail])
  const wizStep = Math.max(0, Math.min(8, Number(trip.wizard?.step) || 0))
  const wizardPending = !!trip.wizard && !trip.wizard.done
  const setWizard = useCallback((step: number, done = false) => { void write('trip/main', { wizard: { step, ...(done ? { done: true } : {}) } }, { kind: 'guide' }) }, [write])
  const duplicateTrip = useCallback(async (keep: boolean) => {
    if (creating || !backend || !uid) return
    setCreating(true); setSetup('copy')
    try {
      const name = ((trip.name || 'Trip') + ' copy').slice(0, 60)
      const docs = copyDocs(backend.all(), { keep, me: uid, name })
      const key = await createTripOnServer(name)
      pendingNew.current = { key, name, me: uid, docs }
      cloud.openTrip(key, { role: 'owner', welcome: 'done', name, me: uid })
      nav({ view: { name: 'home' }, sheet: null })
      notify('Here’s your copy. ' + (keep ? 'Everything came along.' : 'Votes and bookings start fresh.'))
    } catch (e) { setSetup(null); sayCreateErr(e) } finally { setCreating(false) }
  }, [creating, backend, uid, trip.name, cloud, nav, notify, sayCreateErr])
  const switchTrip = useCallback((key: string) => { if (key === cloud.key) return; setViewer(null); setWizardOpen(false); cloud.openTrip(key); nav({ view: { name: 'home' }, sheet: null }) }, [cloud, nav])
  const exportText = useCallback(() => {
    const L: string[] = [trip.name || 'Our trip']
    if (start && datesSure) L.push(fmtLong(start) + (end ? ' to ' + fmtLong(end) : '') + (nights ? ' · ' + nights + ' nights' : ''))
    if (persons.length) L.push('With ' + persons.map(p => String(p.name)).join(', '))
    flights.forEach(f => L.push('Flight ' + f.from + ' to ' + f.to + ' · ' + f.date + ([f.airline, f.number].filter(Boolean).length ? ' · ' + [f.airline, f.number].filter(Boolean).join(' ') : '') + (f.code ? ' · code ' + f.code : '')))
    stops.forEach((st, i) => {
      const d = stopDates(st.id), stay = stayOf(st)
      L.push('', (i + 1) + '. ' + st.city + ' · ' + nightsOf(st) + (nightsOf(st) === 1 ? ' night' : ' nights') + (d ? ' · ' + fmtLong(d.from) + ' to ' + fmtLong(d.to) : ''))
      if (stay) L.push('   Stay: ' + stay.name + (lodgingBooked(st) ? ' (booked' + (stay.confirmation ? ', code ' + stay.confirmation : '') + ')' : ''))
      if ((st.sideTrips || []).length) L.push('   Day trips: ' + st.sideTrips!.join(', '))
      daysOfStop(st.id).forEach(n => { const picks = nodesOf(n).flatMap(x => x.chosen.map(c => x.label + ': ' + c.name)); if (picks.length) L.push('   Day ' + n + ': ' + picks.join(' · ')) })
      const want = placesOfStop(st.id).filter(isPicked).filter(p => !p.day).map(p => p.name)
      if (want.length) L.push('   Spots: ' + want.slice(0, 8).join(', ') + (want.length > 8 ? ' +' + (want.length - 8) : ''))
    })
    const todo = bookRows.filter(r => !r.booked).slice(0, 8).map(r => r.item)
    if (todo.length) L.push('', 'Still to book: ' + todo.join(', '))
    return L.join('\n')
  }, [trip.name, start, end, datesSure, nights, persons, flights, stops, stopDates, lodgingBooked, daysOfStop, nodesOf, placesOfStop, bookRows])

  /* ----- the dashboard numbers: an honest budget, and five progress rings ----- */
  const est = useMemo(() => estimate({
    japan, travelers, nights, target: budget.target, rates: trip.est || null,
    stops: stops.map(st => { const p = ptOf(st); const stay = stayOf(st); return { id: st.id, city: st.city, nights: nightsOf(st), hasCost: Number(stay?.price) > 0 || Number(bookings[lodgingKey(st)]?.cost) > 0, ...(p || {}) } }),
    legs: okLegs.map(l => { const f = flights.find(x => x.from === l.from && x.to === l.to); const a = airport(l.from), b = airport(l.to); return { km: a && b ? kmBetween(a, b) : null, booked: !!f, hasCost: !!f?.price || Number(bookings['leg-' + slug(l.from + '-' + l.to)]?.cost) > 0 } }),
    byCat: budget.byCat, extras: Object.fromEntries(CATS.map(c => [c, budget.extra(c)])),
  }), [japan, travelers, nights, budget, trip.est, stops, ptOf, bookings, lodgingKey, okLegs, flights, airport])
  const rings = useMemo(() => {
    const n = stops.length ? Math.min(placed + 1, 30) : 0
    let shaped = 0
    for (let i = 1; i <= n; i++) if (nodesOf(i).some(x => x.chosen.length)) shaped++
    return progress({
      datesSet: datesSure, legs: okLegs.length, legsBooked: okLegs.filter(l => flights.some(f => f.from === l.from && f.to === l.to)).length,
      stops: stops.length, nightsPlaced: placed, nightsAvail: avail,
      stays: stops.map(st => ({ picked: !!stayName(st), booked: lodgingBooked(st) })), days: n, daysShaped: shaped,
      toBook: bookRows.filter(r => !r.booked).length, booked: bookRows.filter(r => r.booked).length,
    })
  }, [datesSure, okLegs, flights, stops, placed, avail, lodgingBooked, nodesOf, bookRows])

  /* ----- voting as a swipe deck ----- */
  const [deck, setDeck] = useState<{ stop?: string; intro?: boolean } | null>(null)
  const toVote = useMemo(() => (uid ? live.filter(p => !voteOf(p, uid) && p.status !== 'Booked' && p.status !== 'Done') : []), [live, uid])

  /* ----- notifications ----- */
  const [push, setPush] = useState<PushState>('off')
  const refreshPush = useCallback(() => { void pushLib.pushState().then(st => setPush(st === 'on' && !tripEntry(cloud.key)?.push ? 'ask' : st)) }, [cloud.key])
  useEffect(() => { if (state === 'ready' && uid) refreshPush() }, [state, uid, refreshPush])
  const enablePush = useCallback(async () => {
    if (!backend || !uid || !cloud.key) return false
    const r = await pushLib.subscribe(cloud.chan)
    if ('error' in r) { if (r.error === 'blocked') { setPush('blocked'); notify('Notifications are blocked for this site. You can allow them in your browser settings.') } else notify('Couldn’t turn on notifications. Try again in a moment.'); return false }
    try { await backend.rpc('save_push_sub', { p_person: uid, p_sub: r.sub }) } catch { notify('Couldn’t turn on notifications. Try again in a moment.'); return false }
    cloud.patchTrip(cloud.key, { push: true, lastOpened: tripEntry(cloud.key)?.lastOpened })
    setPush('on'); celebrate('lock', 'Notifications on')
    return true
  }, [backend, uid, cloud, notify, celebrate])
  const disablePush = useCallback(async () => {
    if (!backend || !cloud.key) return
    const ep = await pushLib.currentEndpoint()
    if (ep) try { await backend.rpc('delete_push_sub', { p_endpoint: ep }) } catch { /* the server drops dead subscriptions on its own */ }
    cloud.patchTrip(cloud.key, { push: false, lastOpened: tripEntry(cloud.key)?.lastOpened })
    if (!cloud.trips.some(t => t.key !== cloud.key && t.push)) await pushLib.unsubscribe()
    setPush('ask'); notify('Notifications are off for this trip.')
  }, [backend, cloud, notify])


  /* =====================================================================================================
     v6: big calls are proposals. A card, "I'm in", and a lock when everyone is in. The lock writes the answer
     into the docs v5 already reads, so older screens and the rest of this app keep working unchanged.
     ===================================================================================================== */
  const pids = useMemo(() => persons.map(p => p.id).sort(), [persons])
  const colorOf = useCallback((id?: string | null) => { if (!id || id === PLANNER) return '#1d2b57'; const p = persons.find(x => x.id === id); return PERSON_HEX[p?.color || ''] || PERSON_HEX[COLORS[Math.max(0, pids.indexOf(id)) % COLORS.length]] }, [persons, pids])
  const picks = useMemo(() => (picksRaw || []).filter(p => p && pids.includes(p.id)), [picksRaw, pids])
  const picksOf = useCallback((id?: string | null): Record<string, Pick> => Object.fromEntries(Object.entries(picks.find(p => p.id === id)?.cities || {}).filter((e): e is [string, Pick] => !!e[1] && typeof e[1].name === 'string')), [picks])
  /* Every city anyone picked, with who wants it. */
  const pickMap = useMemo(() => {
    const m = new Map<string, { key: string; pick: Pick; who: string[]; nights: Record<string, number> }>()
    for (const pid of pids) for (const [k, v] of Object.entries(picksOf(pid))) {
      const cur = m.get(k) || { key: k, pick: v, who: [], nights: {} }
      cur.who.push(pid); cur.nights[pid] = Math.max(1, Number(v.nights) || 1)
      if (pid === uid) cur.pick = v
      m.set(k, cur)
    }
    return m
  }, [pids, picksOf, uid])
  const decOf = useCallback((dec: string) => decState(dec, props, decisions, uid), [props, decisions, uid])
  const laterOf = useCallback((dec: string) => !!trip.later?.[dec], [trip.later])
  const [justLocked, setJustLocked] = useState<string>('')
  const newPropId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  /* What a lock changed, kept so Undo can put exactly that back (and only where nobody has changed it since). */
  const undoBook = useRef(new Map<string, { ops: Op[]; since: number }>())
  const locking = useRef(new Set<string>())
  /* How many times this client has written a card's plan, so finishing a crossed lock can never loop. */
  const committed = useRef(new Map<string, number>())
  const [lockTick, setLockTick] = useState(0)
  const autoTries = useRef(new Map<string, number>())
  /* One write of some fields, with what they were before. */
  const fieldOp = (path: string, cur: Record<string, any> | undefined | null, data: Record<string, any>, wkind = 'lock'): Op => {
    if (!cur) return { path, kind: 'set', data, undo: { kind: 'delete' }, wkind }
    const before: Record<string, any> = {}
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && cur[k] && typeof cur[k] === 'object' && !Array.isArray(cur[k])) before[k] = Object.fromEntries(Object.keys(v).map(x => [x, cur[k][x] ?? null]))
      else before[k] = cur[k] === undefined ? null : JSON.parse(JSON.stringify(cur[k]))
    }
    return { path, kind: 'update', data, undo: { kind: 'update', data: before }, wkind }
  }

  /* What a locked card writes into the docs older screens read. Returns the writes, each with how to take it back. */
  const commitProp = useCallback((p: Prop): Op[] => {
    const k = kindOf(p.dec), pay = p.payload || {}
    const ops: Op[] = []
    let chain: Op[] = []
    if (k === 'when') {
      if (decisions.some(d => d.id === 'dates' && d.lock?.prop)) return []
      const n = Math.max(1, Math.round(Number(pay.nights) || 1))
      const hasDates = !!(trip.start && trip.end && trip.length === 'dates')
      ops.push(fieldOp('trip/main', trip, { nights: n, ...(pay.month ? { month: pay.month, season: seasonOf(pay.month) } : pay.season ? { season: pay.season } : {}), ...(hasDates ? {} : { length: lengthOf(n) }) }))
    } else if (k === 'dates') {
      const n = nightsBetween(pay)
      const fp = cleanLegs(trip.flightPlan)
      const legsNext = fp.length ? fp.map((l, i) => ({ ...l, date: i === 0 ? pay.start : i === fp.length - 1 ? pay.end : l.date })) : null
      ops.push(fieldOp('trip/main', trip, { start: pay.start, end: pay.end, nights: n, length: 'dates', guide: { when: 'done' }, ...(legsNext ? { flightPlan: legsNext } : {}) }))
    } else if (k === 'route') {
      const legs6 = legsOf(p)
      const taken = new Set<string>()
      const next: Stop[] = legs6.map(l => {
        const old = stops.find(s => s.id === l.cityKey) || stops.find(s => s.city.toLowerCase() === l.name.toLowerCase())
        if (old) { taken.add(old.id); return { ...old, nights: Math.max(1, l.nights) } }
        let id = safeId(l.cityKey || slug(l.name)).replace(/[.:]/g, '-') || 's' + Date.now().toString(36)
        while (taken.has(id) || stopMap[id]) id = id + '-' + Math.random().toString(36).slice(2, 4)
        taken.add(id)
        return { id, city: l.name, nights: Math.max(1, l.nights), sideTrips: [], ...(typeof l.lat === 'number' ? { lat: l.lat, lng: l.lng } : {}), ...(l.placeId ? { placeId: l.placeId } : {}), ...(l.country ? { country: l.country } : candOf(l.name) ? { country: 'JP' } : {}) }
      })
      chain = commitChain(next, '', 'route', true) || []
      ops.push(fieldOp('trip/main', trip, { guide: { route: 'done', nights: 'done' } }))
    } else if (k === 'airports') {
      const homes = new Map<string, string[]>()
      persons.forEach(x => { const h = (x.homeAirport || '').toUpperCase(); if (h) homes.set(h, [...(homes.get(h) || []), x.id]) })
      const a = trip.start || '', b = trip.end || ''
      const plan: Leg[] = homes.size ? [...homes.entries()].flatMap(([h, who]) => [{ from: h, to: pay.in, date: a, who }, { from: pay.out, to: h, date: b, who }])
        : [{ from: '', to: pay.in, date: a }, { from: pay.out, to: '', date: b }]
      ops.push(fieldOp('trip/main', trip, { flightPlan: plan, flyIn: airport(pay.in)?.city || null, flyOut: airport(pay.out)?.city || null }))
    } else if (k === 'area') {
      const st = stopMap[stopOfDec(p.dec)]
      if (st) ops.push(fieldOp('stops/' + st.id, st, { area: pay.name }, 'stay'))
    } else if (k === 'stay') {
      const st = stopMap[stopOfDec(p.dec)]
      if (!st) return []
      const stay: Record<string, any> = { name: pay.name }
      for (const f of ['placeId', 'lat', 'lng', 'rating', 'url', 'price']) stay[f] = pay[f] ?? null
      ops.push(fieldOp('stops/' + st.id, st, { stay, stayUrl: pay.url || null }, 'stay'))
      const key = lodgingKey(st)
      if (bookings[key]?.status !== 'booked') ops.push(fieldOp('bookings/' + key, bookings[key], { status: 'todo', ...(pay.price ? { cost: Math.round(Number(pay.price) * Math.max(1, nightsOf(st))) } : {}) }, 'booking'))
    }
    runOps(ops)
    return [...chain, ...ops]
  }, [decisions, trip, stops, stopMap, commitChain, persons, airport, lodgingKey, bookings, runOps]) // eslint-disable-line react-hooks/exhaustive-deps

  const LOCK_WORD: Record<string, string> = { when: 'When', dates: 'Dates', route: 'Route', airports: 'Airports', area: 'Area', stay: 'Stay' }
  /* Undo a lock: only the lock this card made; the dates' companion "when" goes with it; and what the lock wrote is put
     back, field by field, unless someone has changed it since. */
  const undoLock = useCallback(async (dec: string, propId: string) => {
    if (!guard() || !uid || !db) return
    let cur: any = null
    try { cur = (await db.doc('decisions/' + dec).get())?.data() } catch { return }
    if (cur?.lock?.prop !== propId) { notify('That changed in the meantime, so there was nothing to undo.'); return }
    /* Your mark comes off first, so no client sees the card all in and unlocked in between. */
    await write('props/' + propId, { in: { [uid]: null } }, { kind: 'in' })
    /* Someone may have locked another card in that moment. Then theirs is the plan, and there is nothing to put back. */
    try { if ((await db.doc('decisions/' + dec).get())?.data()?.lock?.prop !== propId) { notify('That changed in the meantime, so there was nothing to undo.'); return } } catch { return }
    /* A change that replaced a locked answer goes back to that answer, locked as it was. */
    const pv = cur.lock.prev && typeof cur.lock.prev.prop === 'string' ? cur.lock.prev : null
    const pvProp = pv ? props.find(x => x.id === pv.prop && !x.retired && x.payload) : null
    if (pv && pvProp) await write('decisions/' + dec, { lock: { prop: pv.prop, at: pv.at ?? null, by: pv.by ?? null, method: pv.method ?? null, snap: null, prev: null }, a: answerOf(dec, pvProp.payload) }, { kind: 'unlock' })
    else await write('decisions/' + dec, { lock: null, a: '' }, { kind: 'unlock' })
    if (dec === 'dates') {
      let w: any = null
      try { w = (await db.doc('decisions/when').get())?.data() } catch { /* fine */ }
      if (w?.lock?.prop === propId + '-w') void write('decisions/when', { lock: null, a: '' }, { kind: 'unlock' })
    }
    const book = undoBook.current.get(propId) || (Array.isArray(cur.lock.snap) ? { ops: cur.lock.snap as Op[], since: Number(cur.lock.at) || 0 } : null)
    /* Once more before the plan is touched: if another card was locked while this was going on, its plan stands. */
    let now: any = null
    try { now = (await db.doc('decisions/' + dec).get())?.data()?.lock ?? null } catch { return }
    if (now?.prop && now.prop !== (pv && pvProp ? pv.prop : '')) { undoBook.current.delete(propId); return }
    if (book?.ops.length) await undoOps(book.ops, book.since)
    undoBook.current.delete(propId)
  }, [guard, uid, db, write, decisions, props, undoOps, notify])
  /* Reopen a locked answer: the card stands again with nobody in on it, and the plan stays exactly as it is. */
  const reopen = useCallback((dec: string) => {
    if (!guard()) return
    const d = decisions.find(x => x.id === dec)
    const p = d?.lock?.prop ? props.find(x => x.id === d.lock!.prop) : null
    const unlock = () => { void write('decisions/' + dec, { lock: null, a: '' }, { kind: 'unlock' }) }
    if (p && Object.keys(p.in || {}).length) void write('props/' + p.id, { in: Object.fromEntries(Object.keys(p.in || {}).map(k => [k, null])), retired: null }, { kind: 'in' }).then(unlock)
    else unlock()
    notify('Reopened. The plan stays as it is until a new card is locked in.')
  }, [guard, decisions, props, write, notify])
  /* Lock a card. The decision row goes first and is read back; the plan changes only if that row still names this card.
     Every client that sees a card all-in writes the same row, so simultaneous taps settle on one lock. */
  const lockProp = useCallback(async (p: Prop, method: Lock['method'], o: { auto?: boolean } = {}) => {
    if (!guard() || !uid || !db || locking.current.has(p.id)) return
    locking.current.add(p.id)
    try {
      const k = kindOf(p.dec)
      const now = Date.now()
      const lock: Lock = method === 'all' ? lockFor(p, pids, 'all') : { prop: p.id, at: now, by: uid, method }
      /* What stood before, so Undo can go back to it. Left out when the row already names this card (another client
         got there first and wrote the same thing). */
      let was: any = undefined
      try { was = (await db.doc('decisions/' + p.dec).get())?.data()?.lock ?? null } catch { /* written without it */ }
      const extra = was === undefined || was?.prop === p.id ? {} : { snap: null, prev: was?.prop ? { prop: was.prop, at: was.at ?? null, by: was.by ?? null, method: was.method ?? null } : null }
      const ok = await write('decisions/' + p.dec, { q: QUESTION[k], a: answerOf(p.dec, p.payload), order: 900 + ORDER[k], by: lock.by, at: lock.at, lock: { ...lock, completedBy: lock.by, ...extra } }, { create: 'ifMissing', kind: 'lock' })
      if (!ok) return
      try { const snap = await db.doc('decisions/' + p.dec).get(); if (snap?.data()?.lock?.prop !== p.id) return } catch { return }
      /* An automatic lock is written by every client; the plan is changed by the person whose tap completed it. */
      if (o.auto && lock.by !== uid) return
      committed.current.set(p.id, (committed.current.get(p.id) || 0) + 1)
      const ops = commitProp(p)
      const since = Date.now() - 1
      undoBook.current.set(p.id, { ops, since })
      const small = JSON.stringify(ops)
      if (ops.length && small.length < 20000) void write('decisions/' + p.dec, { lock: { snap: JSON.parse(small) } }, { kind: 'lock', stamp: false })
      if (k === 'dates') {
        const s0 = parseYmd(p.payload.start)
        if (s0) {
          const wid = p.id + '-w', d = s0.getUTCDate()
          const wp = { month: s0.getUTCMonth() + 1, year: s0.getUTCFullYear(), nights: nightsBetween(p.payload), part: d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late' }
          if (!props.some(x => x.id === wid)) await write('props/' + wid, { dec: 'when', by: uid, at: lock.at, payload: wp, in: { [uid]: lock.at }, label: 'From your dates' }, { create: true, kind: 'propose' })
          void write('decisions/when', { q: QUESTION.when, a: answerOf('when', wp), order: 901, by: lock.by, at: lock.at, lock: { prop: wid, at: lock.at, by: lock.by, completedBy: lock.by, method } }, { create: 'ifMissing', kind: 'lock' })
        }
      }
      setJustLocked(p.id); setTimeout(() => setJustLocked(j => (j === p.id ? '' : j)), 1400)
      celebrate('lock')
      const word = LOCK_WORD[k] + (k === 'area' || k === 'stay' ? ' in ' + (stopMap[stopOfDec(p.dec)]?.city || 'this stop') : '')
      notify(method === 'solo' ? 'Saved as the plan.' : word + ' locked in', () => { void undoLock(p.dec, p.id) }, undefined, 8000)
    } finally { setTimeout(() => { locking.current.delete(p.id); setLockTick(t => t + 1) }, 1500) } // the tick has the "everyone is in" check look again, in case an Undo crossed this lock
  }, [guard, uid, db, pids, write, commitProp, props, celebrate, notify, stopMap, undoLock])

  /* The route locked at a different length than the trip. One tap makes the trip fit: with dates, the end date moves
     (and the rough "when" follows through the dates lock); without, the "when" lock takes the route's nights. */
  const fitTrip = useCallback(async (n: number) => {
    if (!guard() || !uid || !(n >= 1)) return
    const now = Date.now()
    const start = typeof trip.start === 'string' && parseYmd(trip.start) ? trip.start : ''
    const dec = start ? 'dates' : 'when'
    let payload: Record<string, any>
    if (start) payload = { start, end: new Date(Date.parse(start + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10) }
    else {
      const wl = decisions.find(d => d.id === 'when')?.lock
      const was = (wl?.prop && props.find(x => x.id === wl.prop)?.payload) || {}
      payload = { ...(was.month ? { month: was.month, year: was.year ?? null, part: was.part ?? null } : {}), season: was.season ?? trip.season ?? null, nights: n }
      for (const k of Object.keys(payload)) if (payload[k] == null) delete payload[k]
    }
    const id = newPropId()
    const doc = { dec, by: uid, at: now, payload, in: { [uid]: now }, label: 'To fit the route' }
    if (!(await write('props/' + id, doc, { create: true, kind: 'propose' }))) return
    await lockProp({ id, ...doc } as Prop, 'called')
  }, [guard, uid, trip.start, trip.season, decisions, props, write, lockProp])
  /* "Add your booking": a stay you booked is a fact, so it becomes the locked stay for the stop (one tap, with Undo)
     and the booking row carries what the confirmation said. */
  const bookStay = useCallback(async (st: Stop, b: { name: string; address?: string; from?: string; to?: string; checkin?: string; checkout?: string; door?: string; wifi?: string; arrival?: string; amount?: number | null; currency?: string; code?: string; url?: string; kind?: 'hotel' | 'airbnb' }) => {
    if (!guard() || !uid || !b.name.trim()) return false
    const dec = 'stay:' + st.id
    const lk = decisions.find(d => d.id === dec)?.lock
    const cur = lk?.prop ? props.find(p => p.id === lk.prop) : null
    if (!cur || String(cur.payload?.name || '').toLowerCase() !== b.name.trim().toLowerCase()) {
      const id = newPropId(), now = Date.now()
      const payload: Record<string, any> = { name: b.name.trim().slice(0, 120), kind: b.kind || 'hotel' }
      if (b.url && /^https:\/\//.test(b.url)) payload.url = b.url
      if (b.address) payload.address = b.address.slice(0, 200)
      const doc = { dec, by: uid, at: now, payload, in: { [uid]: now }, label: 'Booked' }
      if (await write('props/' + id, doc, { create: true, kind: 'propose' })) await lockProp({ id, ...doc } as Prop, 'called')
    }
    const usd = !b.currency || b.currency === 'USD'
    const row: Record<string, any> = { status: 'booked', owner: uid, kind: b.kind || 'hotel', name: b.name.trim().slice(0, 120) }
    for (const k of ['address', 'from', 'to', 'checkin', 'checkout', 'door', 'wifi', 'arrival', 'code', 'url', 'currency'] as const) row[k] = (b[k] || '').toString().slice(0, 200) || null
    row.amount = b.amount ?? null
    if (usd && b.amount != null) row.cost = b.amount
    const ok = await write('bookings/' + lodgingKey(st), row, { kind: 'booked' })
    if (ok && b.code) void write('stops/' + st.id, { stay: { confirmation: b.code } }, { kind: 'stay' })
    return ok
  }, [guard, uid, decisions, props, write, lockProp, lodgingKey])
  /* I'm in. One card per decision: getting in on one takes you off the other open ones, never off the locked one. */
  const imIn = useCallback((p: Prop) => {
    if (!guard() || !uid) return
    if (isIn(p, uid)) { void write('props/' + p.id, { in: { [uid]: null } }, { kind: 'in' }); return }
    const now = Date.now()
    const lockedId = decisions.find(d => d.id === p.dec)?.lock?.prop
    props.filter(x => x.dec === p.dec && x.id !== p.id && x.id !== lockedId && isIn(x, uid)).forEach(x => { void write('props/' + x.id, { in: { [uid]: null } }, { kind: 'in' }) })
    void write('props/' + p.id, { in: { [uid]: now } }, { kind: 'in' })
    haptic(10)
    const after = { ...p, in: { ...(p.in || {}), [uid]: now } }
    if (lockedId !== p.id && everyoneIn(after, pids)) void lockProp(after, pids.length === 1 ? 'solo' : 'all')
  }, [guard, uid, props, write, decisions, pids, lockProp])
  /* Suggest a card. Your older card for this decision steps aside. Alone, suggesting is deciding. */
  const propose = useCallback(async (dec: string, payload: Record<string, any>, o: { note?: string; parent?: string | null; label?: string } = {}) => {
    if (!guard() || !uid) return null
    const id = newPropId(), now = Date.now()
    const lockedId = decisions.find(d => d.id === dec)?.lock?.prop
    props.filter(x => x.dec === dec && x.by === uid && !x.retired && x.id !== lockedId).forEach(x => { void write('props/' + x.id, { retired: true }, { kind: 'retire' }) })
    props.filter(x => x.dec === dec && x.id !== lockedId && isIn(x, uid)).forEach(x => { void write('props/' + x.id, { in: { [uid]: null } }, { kind: 'in' }) })
    const doc: Record<string, any> = { dec, by: uid, at: now, payload, in: { [uid]: now }, ...(o.note ? { note: o.note.slice(0, 140) } : {}), ...(o.parent ? { parent: o.parent } : {}), ...(o.label ? { label: o.label } : {}) }
    const ok = await write('props/' + id, doc, { create: true, kind: 'propose' })
    if (!ok) return null
    if (pids.length === 1) void lockProp({ id, ...doc } as Prop, 'solo')
    else haptic(10)
    return id
  }, [guard, uid, decisions, props, write, pids, lockProp])
  const skipLater = useCallback((dec: string, on: boolean) => { if (!guard()) return; void setTrip({ later: { [dec]: on ? true : null } }, 'later'); if (on) notify('Skipped for now.' + (dec === 'when' ? ' We’ll assume ' + (avail || 10) + ' nights.' : '')) }, [guard, setTrip, notify, avail])
  /* A nudge is a small doc; the notifier turns it into a push for the people it names. */
  const nudge = useCallback((dec: string, to: string[]) => {
    if (!guard() || !uid || !to.length) return
    void write('nudges/' + safeId(dec).replace(/[.:]/g, '-') + '-' + Date.now().toString(36), { dec, to, by: uid, at: Date.now() }, { create: true, stamp: false })
    notify('Nudge sent to ' + to.map(nameOf).join(' and ') + '.')
  }, [guard, uid, write, notify, nameOf])

  /* Your picks: one doc per person, so two people never write the same doc. */
  const setPick = useCallback((key: string, pick: Pick | null) => {
    if (!guard() || !uid) return
    void write('picks/' + uid, { cities: { [key]: pick ? { ...pick, at: Date.now() } : null } }, { create: 'ifMissing', kind: 'pick' })
    if (pick && !picksOf(uid)[key]) {
      haptic(8)
      const others = pids.filter(x => x !== uid)
      if (others.length && others.every(x => !!picksOf(x)[key])) celebrate('match', pick.name)
    }
  }, [guard, uid, write, picksOf, pids, celebrate])

  /* Planner cards, written only by someone who can edit. A new card is created; an existing one only has its words
     refreshed (never its "in" marks), and only when nobody is in on it. */
  const plannerDone = useRef(new Set<string>())
  const ensurePlanner = useCallback((dec: string, list: NewProp[]) => {
    if (!canEdit || offline || !uid || loading || !trip.v6) return
    const t0 = Date.now()
    list.forEach((np, i) => {
      const cur = (propsRaw || []).find(p => p.id === np.id)
      const sig = np.id + ':' + np.basis
      if (plannerDone.current.has(sig) || !plannerNeedsWrite(cur, np)) return
      plannerDone.current.add(sig)
      const { in: _in, ...words } = np as any
      if (!cur) void write('props/' + np.id, { ...words, at: t0 - i, in: {}, by: PLANNER }, { create: true, stamp: false })
      else void write('props/' + np.id, { payload: np.payload, basis: np.basis, note: np.note ?? null, label: np.label ?? null }, { stamp: false })
    })
    for (const p of props) if (p.dec === dec && p.by === PLANNER && !list.some(n => n.id === p.id) && Object.keys(p.in || {}).length === 0 && decisions.find(d => d.id === dec)?.lock?.prop !== p.id && !plannerDone.current.has('gone:' + p.id)) {
      plannerDone.current.add('gone:' + p.id)
      void write('props/' + p.id, { retired: true }, { stamp: false })
    }
  }, [canEdit, offline, uid, loading, trip.v6, props, propsRaw, write, decisions])

  /* Moving a v5 trip over: once. One client claims it; the others wait for the v6 flag. Every doc is created only if
     it isn't there yet, so nothing anybody has written is overwritten. Flag last. */
  const migrating = useRef('')
  useEffect(() => {
    if (!db || !backend || !canEdit || offline || loading || !tripDoc?.exists || trip.v6 || setup || !uid || migrating.current === cloud.key) return
    migrating.current = cloud.key || 'x'
    void (async () => {
      try {
        /* The claim names this open page, not just the person: the same person on a phone and a laptop is two clients. */
        const c0 = (await db.doc('meta/migration').get())?.data()
        if (c0 && c0.c !== CLIENT && Date.now() - (Number(c0.at) || 0) < 120000) return
        await db.doc('meta/migration').set({ by: uid, c: CLIENT, at: Date.now() })
        await new Promise(r => setTimeout(r, 500))
        await backend.refresh(true)
        if ((await db.doc('meta/migration').get())?.data()?.c !== CLIENT) return
        const all = backend.all()
        if (all['trip/main']?.v6) return
        const plan = migratePlan(all, { suggestNights, pt: city => ptOf({ city }) })
        for (const w of plan) {
          const cur = all[w.path]
          if (w.mode === 'set' && cur) continue
          if (w.path.startsWith('decisions/') && (cur?.lock || (cur?.a && w.data.a))) continue
          let data = w.data
          if (w.path.startsWith('picks/') && cur?.cities) data = { cities: Object.fromEntries(Object.entries(w.data.cities).filter(([k]) => !cur.cities[k])) }
          await (w.mode === 'set' ? db.doc(w.path).set(data) : db.doc(w.path).merge(data))
        }
      } catch { migrating.current = '' }
    })()
  }, [db, backend, canEdit, offline, loading, tripDoc?.exists, trip.v6, setup, uid, cloud.key, suggestNights, ptOf])
  /* Drift: the plan older screens read no longer matches a lock. Reported, never fixed behind anyone's back. */
  const keptKey = cloud.key ? 'v6.keep.' + cloud.key : ''
  const [kept, setKept] = useState<string[]>([])
  useEffect(() => { try { setKept(JSON.parse(localStorage.getItem(keptKey) || '[]')) } catch { setKept([]) } }, [keptKey])
  const drift = useMemo(() => {
    if (!trip.v6 || loading) return [] as string[]
    const canon = { stops: stops.map(st => ({ id: st.id, city: st.city, order: st.order, nights: st.nights, area: st.area ?? null, stayName: stayName(st) })), trip }
    return drifted(decisions, props, canon).filter(dec => !kept.includes(dec + ':' + decisions.find(d => d.id === dec)?.lock?.prop))
  }, [trip, loading, stops, decisions, props, kept])
  /* Every client locks a card everyone is in on, so two taps at the same moment still end in one lock. */
  useEffect(() => {
    if (!canEdit || offline || loading || !trip.v6) return
    for (const p of readyToLock(props, decisions, pids)) {
      const n = autoTries.current.get(p.id) || 0
      if (n >= 4 || locking.current.has(p.id)) continue
      autoTries.current.set(p.id, n + 1)
      void lockProp(p, 'all', { auto: true })
    }
    /* The plan is written by the person whose tap completed the lock. If another client wrote the lock row before this
       one saw the card all in, or an Undo of the answer before crossed it, the plan is not what the card says: finish
       the job here. Only for your own tap, only in the first minute, a few times at most, and only while the plan
       really differs from the card. */
    for (const d of decisions) {
      const lk = d.lock
      if (!lk?.prop || lk.method !== 'all' || lk.by !== uid || locking.current.has(lk.prop) || Date.now() - (Number(lk.at) || 0) > 60000 || !drift.includes(d.id)) continue
      const n = committed.current.get(lk.prop) || 0
      const p = props.find(x => x.id === lk.prop)
      if (n >= 3 || !p || p.retired || !everyoneIn(p, pids)) continue
      void lockProp(p, 'all', { auto: true })
    }
  }, [canEdit, offline, loading, trip.v6, props, decisions, pids, lockProp, uid, drift, lockTick])
  const updatePlan = useCallback((dec: string) => {
    if (!guard()) return
    const d = decisions.find(x => x.id === dec), p = d?.lock?.prop ? props.find(x => x.id === d.lock!.prop) : null
    if (!p) return
    const ops = commitProp(p), since = Date.now() - 1
    notify('Plan updated to match.', () => { void undoOps(ops, since) })
  }, [guard, decisions, props, commitProp, notify, undoOps])
  const keepPlan = useCallback((dec: string) => {
    const d = decisions.find(x => x.id === dec)
    const next = [...kept, dec + ':' + d?.lock?.prop]
    setKept(next)
    try { if (keptKey) localStorage.setItem(keptKey, JSON.stringify(next)) } catch { /* fine */ }
  }, [decisions, kept, keptKey])

  /* ----- the rail: one chip per decision, each saying its answer ----- */
  const toVoteN = uid ? live.filter(p => !voteOf(p, uid) && p.status !== 'Booked' && p.status !== 'Done').length : 0
  const rail = useMemo(() => {
    const out: { id: StepId; answer: string; state: 'new' | 'open' | 'locked' | 'later'; dot: boolean; needs: boolean; color: string; sub?: string }[] = []
    const mk = (id: StepId, answer: string, state: 'new' | 'open' | 'locked' | 'later', dot = false, needs = false, by: string | null = null, sub?: string) => out.push({ id, answer, state, dot, needs, color: colorOf(by), sub })
    const mine = (st: ReturnType<typeof decOf>) => !!st.mine || [...st.open, ...(st.locked ? [st.locked] : [])].some(p => isIn(p, uid))
    if (todayOn) mk('today', inTrip ? 'Day ' + todayN : todayCount, 'locked')
    const w = decOf('when'), dd = decOf('dates')
    const whenLocked = dd.locked || w.locked
    mk('when', dd.locked ? answerOf('dates', dd.locked.payload) : w.locked ? (w.locked.payload.month ? (answerOf('when', w.locked.payload).split(' · ')[0].replace(/^(Early|Mid|Late) /, '').slice(0, 3) + ' · ~' + w.locked.payload.nights + 'n') : answerOf('when', w.locked.payload).replace(' nights', 'n')) : laterOf('when') ? 'Later' : 'When?',
      whenLocked ? 'locked' : laterOf('when') ? 'later' : w.open.some(p => p.by !== PLANNER) ? 'open' : 'new', w.dot || dd.dot, !whenLocked && !laterOf('when') && !mine(w), w.latestBy)
    const r = decOf('route')
    const nCities = pickMap.size
    const latestPick = [...picks].map(p => ({ id: p.id, at: Math.max(0, ...Object.values(p.cities || {}).map(c => Number(c?.at) || 0)) })).sort((a, b) => b.at - a.at)[0]
    /* A locked route answers Where too; after the move from v5 it says so. */
    const rlegs = r.locked ? legsOf(r.locked) : []
    if (r.locked) mk('where', rlegs.length + (rlegs.length === 1 ? ' place' : ' places') + (r.lock?.method === 'migrated' ? ', carried over' : ''), 'locked', false, false, null)
    else mk('where', nCities ? nCities + (nCities === 1 ? ' place' : ' places') : 'Where?', nCities ? 'open' : 'new', false, !Object.keys(picksOf(uid)).length, latestPick?.id || null)
    const rl = r.locked ? legsOf(r.locked) : []
    mk('route', r.locked ? rl.length + (rl.length === 1 ? ' stop' : ' stops') + ' · ' + rl.reduce((a, l) => a + l.nights, 0) + 'n' : laterOf('route') ? 'Later' : r.open.length ? r.open.length + (r.open.length === 1 ? ' route' : ' routes') : 'Route?',
      r.locked ? 'locked' : laterOf('route') ? 'later' : r.open.some(p => p.by !== PLANNER) ? 'open' : 'new', r.dot, !r.locked && !laterOf('route') && !mine(r) && nCities > 0, r.latestBy, drift.includes('route') ? 'plan differs' : r.locked && r.changes.length ? r.changes.length + (r.changes.length === 1 ? ' change suggested' : ' changes suggested') : undefined)
    const a = decOf('airports')
    mk('flights', a.locked ? answerOf('airports', a.locked.payload) : laterOf('airports') ? 'Later' : 'Flights?', a.locked ? 'locked' : laterOf('airports') ? 'later' : a.open.some(p => p.by !== PLANNER) ? 'open' : 'new', a.dot, false, a.latestBy)
    const sts = stops.map(st => ({ st, area: decOf('area:' + st.id), stay: decOf('stay:' + st.id) }))
    const stayN = sts.filter(x => x.stay.locked).length
    mk('stays', stops.length ? stayN + ' of ' + stops.length : 'Stays', stops.length && stayN === stops.length ? 'locked' : sts.some(x => x.area.locked || x.stay.open.length || x.area.open.some(p => p.by !== PLANNER)) ? 'open' : 'new', sts.some(x => x.area.dot || x.stay.dot), false, null)
    const both = live.filter(p => consensus(p) === 'both').length
    mk('spots', both ? both + (both === 1 ? ' match' : ' matches') + (toVoteN ? ' · ' + toVoteN + ' to vote' : '') : toVoteN ? toVoteN + ' to vote' : 'Spots', both ? 'open' : 'new', false, false, null)
    /* Days and Book are tabs, not decisions: the rail holds decisions only. */
    return out
  }, [decOf, laterOf, pickMap, picks, picksOf, uid, stops, live, toVoteN, placed, nodesOf, bookRows, colorOf, todayOn, inTrip, todayN, todayCount, drift])
  /* The step that needs you: a card someone put to you first, then a core call you haven't weighed in on. */
  const yourTurn = useMemo(() => (rail.find(r => r.dot) || rail.find(r => r.needs && (CORE as readonly string[]).concat('where').includes(r.id)) || null)?.id || null, [rail])
  const stepChosen = useRef('')
  useEffect(() => {
    if (loading || !uid || !cloud.key || stepChosen.current === cloud.key + uid) return
    stepChosen.current = cloud.key + uid
    if (parseHash().step) return
    let saved: StepId | null = null
    try { const v = localStorage.getItem('v6.step.' + cloud.key); if (v && (STEPS as string[]).includes(v)) saved = v as StepId } catch { /* fine */ }
    const pick = todayOn ? 'today' : yourTurn || saved || 'when'
    if (pick !== 'days' && pick !== 'book') { stepRef.current = pick; setStepRaw(pick) }
  }, [loading, uid, cloud.key, yourTurn, todayOn])
  const curStep: StepId = step && step !== 'days' && step !== 'book' ? step : 'when'

  /* ----- small bits of screen state the guide and the canvas share ----- */
  const [later, setLater] = useState<string[]>([])
  const [capture, setCapture] = useState<{ city?: string; spot?: Spot; name?: string } | null>(null)
  const [spotSheet, setSpotSheet] = useState<string | null>(null)
  /* When the trip was last loaded from the network, for "Offline · saved 2h ago". */
  const savedKey = 'v6.saved.' + (cloud.key || '')
  useEffect(() => { if (!offline && !loading && cloud.key) try { localStorage.setItem(savedKey, String(Date.now())) } catch { /* fine */ } }, [offline, loading, savedKey, bookingsRaw, stopsRaw, flightsRaw])
  const savedAt = (() => { try { return Number(localStorage.getItem(savedKey)) || 0 } catch { return 0 } })()
  /* Shared into the app (Android share sheet): open (+) with the link or text, once the trip is loaded. */
  const shared = useRef<string | null>((() => { try { const q = new URLSearchParams(location.search); const v = q.get('share_url') || q.get('share_text') || q.get('share_title'); if (v) history.replaceState(null, '', location.pathname + location.hash); return v } catch { return null } })())
  useEffect(() => { if (shared.current && !loading && canEdit) { const v = shared.current; shared.current = null; setCapture({ name: (/https:\/\/\S+/.exec(v)?.[0] || v).slice(0, 300) }) } }, [loading, canEdit])
  const [draft, setDraft] = useState<{ stopId: string; items: DraftItem[]; by: 'rules' } | null>(null)
  const [flightForm, setFlightForm] = useState<{ leg?: Leg; flight?: Flight } | null>(null)
  const [ideasFor, setIdeasFor] = useState<string | null>(null)
  const [barAsk, setBarAsk] = useState<'' | 'dates' | 'from'>('')   // the guide can ask the flight bar to open a field

  /* Open the catch-up on arrival when there is something to see, once. A notification asks for it by name. */
  const autoOpened = useRef('')
  useEffect(() => {
    if (!actLoaded || !uid || welcomeOn || wizardOpen || needWho) return
    if (wantCatchup) { setWantCatchup(false); setViewer({}); autoOpened.current = cloud.key + uid; try { if (location.hash === '#catchup') history.replaceState(null, '', location.pathname + location.search + '#home') } catch { /* fine */ } return }
    /* v6: news shows as the "Since you left" strip on the Trip tab. The story viewer opens when asked for. */
    autoOpened.current = cloud.key + uid
  }, [actLoaded, uid, welcomeOn, wizardOpen, needWho, wantCatchup, cards.length, prevSeen, cloud.key])

  return {
    /* v6 */
    props, decisions, picks, picksOf, pickMap, pids, colorOf, decOf, laterOf, skipLater, imIn, propose, lockProp, undoLock, reopen, fitTrip, bookStay, justLocked, drift, updatePlan, keepPlan,
    setPick, ensurePlanner, nudge, orderLegs, fitLegs, rail, yourTurn, todayOn, savedAt, step: curStep, setStep, focusStop, setFocusStop, citiesCache: citiesDoc?.data?.list || null, toVoteN,
    reactions, react, commentsOf, addComment, targetLabel, polls, openPolls, askPoll, votePoll, lockPoll, chat, sendChat, chatAt, setChatAt, openChatAt,
    cards, unseen, stories, gotChange, viewer, setViewer, closeViewer, actMore, tab, tabDots, follow, followTarget,
    entry, trips: cloud.trips, welcomeOn, finishWelcome, inviter, refreshTrips, goLanding: cloud.home, forgetTrip: cloud.forget,
    wizardOpen, setWizardOpen, wizStep, wizardPending, setWizard, createTrip, creating, duplicateTrip, switchTrip, exportText,
    setup, role,
    est, rings, deck, setDeck, toVote, push, enablePush, disablePush, pushConfigured: pushLib.pushConfigured(), celebration, celebrate, chan: cloud.chan, actLoaded,
    state, loading, ro, canEdit, sync, uid, me, friend, friendName, people, persons, who, nameOf, peers, needWho, joinAs, joinNew,
    tripKey: cloud.key, invite: cloud.key ? inviteLink(cloud.key) : '', leave: cloud.leave, retry: () => backend?.retry(), offline,
    toasts, notify, dismiss, guard, copy,
    places, live, placeMap, stops, stopMap, days, dayMap, items, qs, trip, tripExists: !!tripDoc?.exists, bookings, bookRows, expenses, comments, flights,
    start, end, nights, avail, placed, datesOk, datesSure, exactDates: exact != null, nDays, dateOf, weekdayOf, inTrip, todayN, daysToGo, dayStop, daysOfStop, stopDates,
    view, sheet, go, openSheet, closeSheet,
    myMust, splits, scheduled, nodesOf, placeBooked, budget, travelers, markBooked, stopOf, placesOfStop, offRoute,
    write, removeDoc, setTrip, setDay, setPlace, setBooking, setStop, setPerson, mark, vote, clearVote, toggleMust, setStatus, schedule, addPlace,
    commitChain, buildRoute, addStop, removeCity, setNights, moveStop, reorderBest, orderIsBest, fitAll, suggestNights, lodgingKey, lodgingBooked, acceptDraft, legInfo, ptOf,
    japan, legs, okLegs, airports, airport, arrive, depart, startPt, endPt, setFlightPlan, saveFlight, removeFlight,
    saveStay, toggleShort, voteShort, addCand, voteCand, pickCand, dropCand,
    maps, apiKey, mapId, mapsReady: !!mapsDoc,
    isNew, prevSeen, ago, wrote, undoOps, erase,
    focus, setFocus, guideOpen, setGuideOpen, later, setLater, capture, setCapture, spotSheet, setSpotSheet, draft, setDraft,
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
