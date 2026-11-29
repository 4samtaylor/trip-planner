// notify: the push digest for the trip planner. Deno, runs as a Supabase Edge Function.
//
// pg_cron calls it every 2 minutes (see ../../notify-cron.sql). Each run:
//   1. reads the activity log for the last WINDOW_MIN minutes, with the service role
//   2. for every trip that has activity, loads its push subscriptions
//   3. for each subscription, keeps the changes made by someone else since that subscription's last_sent
//   4. sends ONE notification summing them up ("Alex made 5 changes to Japan 2027: added 3 spots in Kyoto, booked a hotel")
//   5. stamps last_sent, and deletes subscriptions the push service says are gone (404 / 410)
// So nobody gets more than one push per run, and nobody is told about their own changes.
//
// Secrets (supabase secrets set ...): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: URL).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
//
// SCHEMA: the names below are this file's only assumptions about the database. Check them against the real
// tables before deploying and change them here if they differ.
const T = {
  activity: 'activity',     // one row per write: id, <trip>, path, op, by, at, before, after
  subs: 'push_subs',        // one row per device per trip: <trip>, person, endpoint, sub (jsonb), last_sent
  docs: 'docs',             // <trip>, path, data
  trips: 'trips',           // id, name
  trip: 'trip_id',          // the column that says which trip a row belongs to, in activity, push_subs and docs
  tripsId: 'id',            // the column in `trips` that the one above points at
}
const WINDOW_MIN = Number(Deno.env.get('NOTIFY_WINDOW_MIN') || 180)
const QUIET_MIN = 5
const GAP_MIN = 15

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

type Row = { id: number | string; path: string; op: 'create' | 'update' | 'delete'; by: string | null; at: string; before: any; after: any; [k: string]: any }
type Sub = { person: string; endpoint: string; sub: { endpoint: string; keys: { p256dh: string; auth: string }; open?: string }; last_sent: string | null; [k: string]: any }

const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error('missing secret ' + k); return v }
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const NOISE = /^(seen|config|people|reactions|meta|cache)\//

/* What one row is, in a couple of words. Mirrors src/lib/activity.ts, kept short on purpose. */
function kindOf(r: Row): { kind: string; city?: string; name?: string } | null {
  const [col] = r.path.split('/')
  const a = isObj(r.after) ? r.after : null, b = isObj(r.before) ? r.before : null
  const by = r.by || ''
  if (col === 'places') {
    if (r.op === 'create') return { kind: 'spot', city: String(a?.city || ''), name: String(a?.name || '') }
    if (r.op === 'delete') return { kind: 'removed' }
    if (a && b && (a.votes?.[by] ?? null) !== (b.votes?.[by] ?? null)) return { kind: 'vote' }
    if (a && b && (!same(a.day, b.day) || !same(a.slot, b.slot))) return { kind: 'plan' }
    return a && b ? null : { kind: 'edit' }
  }
  if (col === 'stops') {
    if (r.op === 'create') return { kind: 'stop', name: String(a?.city || '') }
    if (r.op === 'delete') return { kind: 'removed' }
    if (a && b && !same(a.stay, b.stay)) return { kind: 'stay', name: typeof a.stay === 'string' ? a.stay : String(a.stay?.name || '') }
    if (a && b && !same(a.nights, b.nights)) return { kind: 'nights' }
    if (a && b && !same(a.order, b.order)) return { kind: 'route' }
    if (a && b && !same(a.shortlist, b.shortlist)) return { kind: 'shortlist' }
    return a && b ? null : { kind: 'edit' }
  }
  if (col === 'days') return { kind: 'day' }
  if (col === 'flights') return r.op === 'create' ? { kind: 'flight' } : null
  if (col === 'bookings') return a?.status === 'booked' && b?.status !== 'booked' ? (r.path.startsWith('bookings/lodging-') ? { kind: 'hotel' } : { kind: 'booked' }) : null
  if (col === 'trip') return a && b && (!same(a.start, b.start) || !same(a.end, b.end)) ? { kind: 'dates' } : null
  if (col === 'decisions' && a && isObj(a.lock) && a.lock.prop) {
    if (a.lock.method === 'migrated' || (isObj(b?.lock) && b!.lock.prop === a.lock.prop)) return null
    return { kind: 'lock', name: thingOf(r.path.slice(10), null, a.a), a: String(a.a || '') } as any
  }
  if (col === 'decisions' && a && ('lock' in a || (b && 'lock' in b))) return null
  if (col === 'decisions') return r.op === 'create' ? { kind: 'question', name: String(a?.q || '') } : a?.a && a.a !== b?.a ? { kind: 'decided' } : { kind: 'answer' }
  if (col === 'comments') return r.op === 'create' ? { kind: 'comment', name: String(a?.text || '') } : null
  /* Chat: a message is a change. A poll posted in chat is a question doc plus a message pointing at it. */
  if (col === 'chat') return r.op === 'create' && a && (a.text || a.poll) ? { kind: 'chat', name: String(a.text || '') } : null
  if (col === 'checklist') return r.op === 'create' ? { kind: 'todo' } : a?.done && !b?.done ? { kind: 'ticked' } : null
  if (col === 'expenses') return r.op === 'create' ? { kind: 'cost' } : null
  /* v6: proposals, I'm in, locks, picks and nudges. */
  if (col === 'props') {
    if (!a || typeof a.dec !== 'string') return null
    const tapped = !!(b && !b.in?.[by] && a.in?.[by])
    if (r.op === 'create' && a.by === by && !r.path.startsWith('props/m-')) return { kind: 'prop', name: a.dec }
    return tapped ? { kind: 'in', name: a.dec, thing: thingOf(a.dec, a.payload) } as any : null
  }
  if (col === 'picks') {
    if (r.path.slice(6) !== by) return null
    const bc = isObj(b?.cities) ? b!.cities : {}, ac = isObj(a?.cities) ? a!.cities : {}
    const added = Object.keys(ac).filter(k => isObj(ac[k]) && !ac[k].mig && !isObj(bc[k])).map(k => String(ac[k].name || '')).filter(Boolean)
    return added.length ? { kind: 'picks', names: added } as any : null
  }
  if (col === 'nudges') return { kind: 'nudge', name: String(a?.dec || ''), to: Array.isArray(a?.to) ? a.to : [] } as any
  return null
}
/* What a card or a lock is about, in a few words: "the route", "Apr 6–16", "Hotel Gracery". */
function thingOf(dec: string, pay: any, answer?: string): string {
  if (dec === 'route') return 'the route'
  if (dec === 'airports') return 'the airports'
  if (dec === 'dates') return answer || (pay?.start && pay?.end ? 'the dates' : 'the dates')
  if (dec === 'when') return answer || 'when to go'
  if (dec.startsWith('area:') || dec.startsWith('stay:')) return answer || String(pay?.name || (dec.startsWith('area:') ? 'an area' : 'a place to stay'))
  return answer || 'a plan'
}
/* Who a row is from. A lock row may be written by any client; it belongs to the person whose tap completed it. */
const whoOf = (r: Row): string => { const l = isObj(r.after) && isObj(r.after.lock) ? r.after.lock : null; return r.path.startsWith('decisions/') && l && (l.completedBy || l.by) ? String(l.completedBy || l.by) : r.by || '' }
/* A lock changes the plan in a few more writes (stops, trip, bookings) by the same person. Those are the lock. */
function foldLocks(rows: Row[]): Row[] {
  const locks = rows.filter(r => (kindOf(r) as any)?.kind === 'lock').map(r => ({ by: whoOf(r), at: new Date(r.at).getTime() }))
  if (!locks.length) return rows
  return rows.filter(r => !/^(stops|trip|bookings)\//.test(r.path) || !locks.some(l => l.by === r.by && Math.abs(new Date(r.at).getTime() - l.at) <= 90_000))
}
const DEC_WORD = (dec: string) => (dec === 'when' ? 'when to go' : dec === 'dates' ? 'dates' : dec === 'route' ? 'a route' : dec === 'airports' ? 'airports' : dec.startsWith('area:') ? 'where to stay' : dec.startsWith('stay:') ? 'a place to stay' : 'something')
const STEP_OF = (dec: string) => (dec === 'when' || dec === 'dates' ? 'when' : dec === 'route' ? 'route' : dec === 'airports' ? 'flights' : 'stays')
/* Push copy is always one decision when there is one: "Alex suggested a route. In, or change it?" */
function oneDecision(rows: Row[], person: string, names: Map<string, string>): { body: string; hash: string } | null {
  for (const r of rows.slice().reverse()) {
    const k = kindOf(r) as any
    if (!k) continue
    const who = names.get(whoOf(r)) || 'Your friend'
    if (k.kind === 'nudge' && k.to.includes(person)) return { body: who + ' is waiting on you for ' + DEC_WORD(k.name) + '. In, or change it?', hash: 'd/' + STEP_OF(k.name) }
    if (k.kind === 'prop') return { body: who + ' suggested ' + DEC_WORD(k.name) + '. In, or change it?', hash: 'd/' + STEP_OF(k.name) }
    if (k.kind === 'lock') return { body: who + ' locked in ' + k.name + '.', hash: 'd/' + STEP_OF(r.path.slice(10)) }
  }
  return null
}

function phrases(rows: Row[]): { n: number; parts: string[] } {
  const c: Record<string, number> = {}
  const cities: Record<string, number> = {}
  let stay = '', spot = ''
  let n = 0
  const props: string[] = [], ins: [string, string][] = [], locks: string[] = [], lockedDecs: string[] = [], picked: string[] = []
  for (const r of rows) {
    const k = kindOf(r)
    if (!k) continue
    n++
    c[k.kind] = (c[k.kind] || 0) + 1
    if (k.kind === 'spot') { if (k.city) cities[k.city] = (cities[k.city] || 0) + 1; spot = k.name || spot }
    if (k.kind === 'stay' && k.name) stay = k.name
    const kk = k as any
    if (k.kind === 'prop') props.push(DEC_WORD(k.name || ''))
    if (k.kind === 'in' && !ins.some(x => x[1] === kk.thing)) ins.push([k.name || '', kk.thing])
    if (k.kind === 'lock') { lockedDecs.push(r.path.slice(10)); if (!locks.includes(k.name || '')) locks.push(k.name || '') }
    if (k.kind === 'picks') for (const x of kk.names) if (!picked.includes(x)) picked.push(x)
  }
  const list = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : xs.slice(0, 2).join(', ') + ' and ' + plural(xs.length - 2, 'more', 'more'))
  const parts: string[] = []
  if (locks.length) parts.push('locked in ' + list(locks))
  if (props.length) parts.push('suggested ' + list([...new Set(props)]))
  /* Getting in on something that then locked is the lock. */
  const inOn = ins.filter(x => !lockedDecs.includes(x[0])).map(x => x[1])
  if (inOn.length) parts.push('is in on ' + list(inOn))
  if (picked.length) parts.push('picked ' + list(picked))
  const topCity = Object.entries(cities).sort((x, y) => y[1] - x[1])[0]
  if (c.hotel || (c.stay && stay)) parts.push(c.hotel ? 'booked a hotel' : 'picked ' + stay)
  if (c.flight) parts.push('booked ' + (c.flight === 1 ? 'a flight' : plural(c.flight, 'flight')))
  if (c.booked) parts.push('booked ' + plural(c.booked, 'thing'))
  if (c.spot) parts.push(c.spot === 1 && spot ? 'added ' + spot : 'added ' + plural(c.spot, 'spot') + (topCity && topCity[1] === c.spot ? ' in ' + topCity[0] : ''))
  if (c.stop) parts.push('added ' + plural(c.stop, 'stop'))
  if (c.nights || c.route) parts.push('changed the route')
  if (c.dates) parts.push('changed the dates')
  if (c.day || c.plan) parts.push('planned ' + plural((c.day || 0) + (c.plan || 0), 'thing') + ' for your days')
  if (c.vote) parts.push('voted on ' + plural(c.vote, 'spot'))
  if (c.question) parts.push('asked a question')
  if (c.decided || c.answer) parts.push('answered a question')
  if (c.chat) parts.push(c.chat === 1 ? 'sent a message' : 'sent ' + plural(c.chat, 'message'))
  if (c.comment) parts.push('left ' + (c.comment === 1 ? 'a comment' : plural(c.comment, 'comment')))
  if (c.todo || c.ticked) parts.push('updated the to-do list')
  if (c.cost) parts.push('logged a shared cost')
  if (!parts.length && n) parts.push('made some changes')
  return { n, parts }
}

Deno.serve(async req => {
  try {
    const url = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY')
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
    /* Settings live in a private table only the service role can read (no client access). */
    const { data: cfgRows, error: cfgErr } = await db.from('private_config').select('name,value')
    if (cfgErr) throw cfgErr
    const cfg = Object.fromEntries((cfgRows || []).map((r: any) => [r.name, r.value]))
    /* Only the scheduler may call this: it sends a shared secret that nothing else has. */
    const given = req.headers.get('x-notify-secret') || ''
    if (!cfg.notify_secret || given !== cfg.notify_secret) return new Response('forbidden', { status: 403 })
    webpush.setVapidDetails(cfg.vapid_subject || Deno.env.get('VAPID_SUBJECT') || '', cfg.vapid_public || Deno.env.get('VAPID_PUBLIC_KEY') || '', cfg.vapid_private || Deno.env.get('VAPID_PRIVATE_KEY') || '')

    const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString()
    const { data: actsDesc, error } = await db.from(T.activity).select('*').gt('at', since).order('at', { ascending: false }).limit(5000)
    if (error) throw error
    const acts = (actsDesc || []).slice().reverse()
    const byTrip = new Map<string, Row[]>()
    for (const r of (acts || []) as Row[]) {
      if (!r.by || NOISE.test(r.path)) continue
      const k = String(r[T.trip])
      if (!byTrip.has(k)) byTrip.set(k, [])
      byTrip.get(k)!.push(r)
    }
    let sent = 0, gone = 0, failed = 0
    for (const [trip, rows] of byTrip) {
      const { data: subs } = await db.from(T.subs).select('*').eq(T.trip, trip)
      if (!subs?.length) continue
      /* Names for the people, and for the trip (the editable name in the trip doc wins over the one set at creation). */
      const { data: docs } = await db.from(T.docs).select('path,data').eq(T.trip, trip).or('path.like.people/%,path.eq.trip/main')
      const names = new Map<string, string>()
      let tripName = ''
      for (const d of docs || []) {
        if (d.path === 'trip/main') tripName = String(d.data?.name || '')
        else if (typeof d.data?.name === 'string') names.set(d.path.slice(7), d.data.name.trim().split(' ')[0])
      }
      if (!tripName) { const { data: t } = await db.from(T.trips).select('name').eq(T.tripsId, trip).maybeSingle(); tripName = String(t?.name || 'your trip') }

      for (const s of subs as Sub[]) {
        const from = s.last_sent && new Date(s.last_sent) > new Date(since) ? new Date(s.last_sent) : new Date(since)
        const mine = foldLocks(rows).filter(r => whoOf(r) !== s.person && new Date(r.at) > from && !(r.path.startsWith('nudges/') && !(Array.isArray(r.after?.to) && r.after.to.includes(s.person))))
        if (!mine.length) continue
        const newest = mine[mine.length - 1].at
        const { n, parts } = phrases(mine)
        const mentionNow = mine.some(r => (r.path.startsWith('comments/') || r.path.startsWith('chat/')) && r.op === 'create' && Array.isArray(r.after?.mentions) && r.after.mentions.includes(s.person))
        /* Quiet rules: wait until the other person has paused for QUIET_MIN, and at most one digest per GAP_MIN, unless someone @mentioned you. */
        const nowMs = Date.now()
        if (n && !mentionNow) {
          if (nowMs - new Date(newest).getTime() < QUIET_MIN * 60_000) continue
          if (s.last_sent && nowMs - new Date(s.last_sent).getTime() < GAP_MIN * 60_000) continue
        }
        if (!n) { await db.from(T.subs).update({ last_sent: newest }).eq(T.trip, trip).eq('endpoint', s.endpoint); continue }
        const who = [...new Set(mine.filter(r => kindOf(r)).map(whoOf))]
        const name = who.length === 1 ? names.get(who[0]) || 'Your friend' : plural(who.length, 'person', 'people')
        /* An @mention is the one thing worth saying first. */
        const mention = mine.find(r => (r.path.startsWith('comments/') || r.path.startsWith('chat/')) && r.op === 'create' && Array.isArray(r.after?.mentions) && r.after.mentions.includes(s.person))
        const title = mention ? (names.get(mention.by!) || 'Your friend') + ' mentioned you' : tripName
        const one = mention ? null : oneDecision(mine, s.person, names)
        /* Only chat from one person: show the message itself. */
        const kinds = mine.filter(r => kindOf(r)), chats = kinds.filter(r => r.path.startsWith('chat/'))
        const body = mention ? String(mention.after?.text || '').slice(0, 160)
          : one ? one.body
          : chats.length && chats.length === kinds.length && who.length === 1 ? name + ': ' + String(chats[chats.length - 1].after?.text || 'posted a poll').slice(0, 140) + (chats.length > 1 ? ' (+' + (chats.length - 1) + ' more)' : '')
          : n === 1 ? name + ' ' + parts[0] + '.'
          : name + ' made ' + plural(n, 'change') + ' to ' + tripName + ': ' + parts.slice(0, 3).join(', ') + '.'
        const open = typeof s.sub?.open === 'string' ? s.sub.open : ''
        try {
          await webpush.sendNotification({ endpoint: s.sub.endpoint, keys: s.sub.keys }, JSON.stringify({ title, body, open, tag: open || 'trip', mention: !!mention, ...(one ? { hash: one.hash } : {}) }), { TTL: 3600, urgency: mention ? 'high' : 'normal' })
          await db.from(T.subs).update({ last_sent: new Date().toISOString() }).eq(T.trip, trip).eq('endpoint', s.endpoint)
          sent++
        } catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) { await db.from(T.subs).delete().eq(T.trip, trip).eq('endpoint', s.endpoint); gone++ }
          else { failed++; console.error('push failed', e?.statusCode, String(e?.body || e?.message || e).slice(0, 200)) }
        }
      }
    }
    return Response.json({ ok: true, trips: byTrip.size, sent, gone, failed })
  } catch (e) {
    console.error(e)
    return Response.json({ ok: false, error: String((e as Error)?.message || e) }, { status: 500 })
  }
})
