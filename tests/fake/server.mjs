/* A local stand-in for Supabase, for the browser tests. One process serves:
     /trip-planner/*          the built site (dist/)
     /rest/v1/rpc/:fn         the SQL functions, with PostgREST-style errors
     /realtime/v1/websocket   the realtime protocol (vsn 2.0.0): joins, heartbeats, broadcast, presence
     /__test/*                controls for the tests (reset, read docs, write as someone else, go offline)
   The real supabase-js client talks to it unchanged. Nothing here reaches the internet. */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { FakeDb, channelFor } from './core.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist')
const port = Number(process.argv[2] || 4174)
const db = new FakeDb()
let offline = false
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const body = req => new Promise(res => { let s = ''; req.on('data', c => { s += c }); req.on('end', () => { try { res(s ? JSON.parse(s) : {}) } catch { res({}) } }) })
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', ...CORS }); res.end(JSON.stringify(obj)) }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return }
  if (url.pathname.startsWith('/__test/')) {
    const b = await body(req)
    const what = url.pathname.slice(8)
    if (what === 'reset') { db.trips.clear(); db.meta.clear(); db.activity.clear(); db.subs.clear(); db.created = 0; db.createLimit = b.createLimit ?? 20; db.noBefore = !!b.noBefore; db.log.length = 0; offline = false; db.failWith = null; for (const [k, docs] of Object.entries(b.trips || {})) db.grant(k, docs, b.by || null); return json(res, 200, { ok: true }) }
    if (what === 'docs') return json(res, 200, db.docs(url.searchParams.get('key')))
    if (what === 'log') return json(res, 200, db.log)
    if (what === 'offline') { offline = !!b.on; if (offline) for (const s of sockets) s.terminate(); return json(res, 200, { offline }) }
    if (what === 'rpc') { try { return json(res, 200, { data: db.rpc(b.fn, b.args, b.at ? { at: new Date(b.at).toISOString().replace('Z', '000+00:00') } : {}) }) } catch (e) { return json(res, 200, { error: e.message }) } }
    if (what === 'subs') return json(res, 200, [...(db.subs.get(url.searchParams.get('key')) || new Map()).values()])
    if (what === 'trips') return json(res, 200, [...db.trips.keys()].map(k => ({ key: k, ...db.meta.get(k) })))
    return json(res, 404, {})
  }
  const m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)
  if (m) {
    if (offline) { req.socket.destroy(); return }
    const args = await body(req)
    try { const data = db.rpc(m[1], args); return json(res, 200, data) }
    catch (e) { return json(res, 400, { code: 'P0001', message: e.message, details: null, hint: null }) }
  }
  if (url.pathname.startsWith('/trip-planner')) {
    let rel = decodeURIComponent(url.pathname.slice('/trip-planner'.length)) || '/'
    if (rel.endsWith('/')) rel += 'index.html'
    const file = path.join(root, rel)
    if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
    return
  }
  res.writeHead(404); res.end('not found')
})

/* ---- realtime ---- */
const sockets = new Set()
const topics = new Map() // topic -> Map(ws -> { joinRef, presenceKey, meta })
const wss = new WebSocketServer({ noServer: true })
server.on('upgrade', (req, sock, head) => {
  if (offline || !req.url.startsWith('/realtime/v1/websocket')) { sock.destroy(); return }
  wss.handleUpgrade(req, sock, head, ws => wss.emit('connection', ws))
})
const send = (ws, joinRef, ref, topic, event, payload) => { try { ws.send(JSON.stringify([joinRef, ref, topic, event, payload])) } catch { /* closed */ } }
const state = topic => { const out = {}; for (const m of (topics.get(topic) || new Map()).values()) if (m.meta) (out[m.presenceKey] ||= { metas: [] }).metas.push(m.meta); return out }
function leave(ws, topic) {
  const t = topics.get(topic), m = t?.get(ws)
  if (!m) return
  t.delete(ws)
  if (m.meta) for (const [o, om] of t) send(o, om.joinRef, null, topic, 'presence_diff', { joins: {}, leaves: { [m.presenceKey]: { metas: [m.meta] } } })
}
let refN = 0
wss.on('connection', ws => {
  sockets.add(ws)
  ws.on('close', () => { sockets.delete(ws); for (const topic of topics.keys()) leave(ws, topic) })
  ws.on('message', (raw, isBinary) => {
    if (isBinary) return // client-side broadcasts: the app never sends any
    let msg
    try { msg = JSON.parse(raw.toString()) } catch { return }
    const [joinRef, ref, topic, event, payload] = msg
    const ok = (response = {}) => send(ws, joinRef, ref, topic, 'phx_reply', { status: 'ok', response })
    if (event === 'heartbeat') return ok()
    if (event === 'phx_join') {
      if (!topics.has(topic)) topics.set(topic, new Map())
      topics.get(topic).set(ws, { joinRef, presenceKey: payload?.config?.presence?.key || 'k' + ++refN, meta: null })
      ok({ postgres_changes: [] })
      send(ws, joinRef, null, topic, 'presence_state', state(topic))
      return
    }
    if (event === 'phx_leave') { leave(ws, topic); return ok() }
    if (event === 'presence') {
      const t = topics.get(topic), m = t?.get(ws)
      if (!m) return
      const old = m.meta
      m.meta = payload?.event === 'untrack' ? null : { phx_ref: 'p' + ++refN, ...(payload?.payload || {}) }
      const diff = { joins: m.meta ? { [m.presenceKey]: { metas: [m.meta] } } : {}, leaves: old ? { [m.presenceKey]: { metas: [old] } } : {} }
      for (const [o, om] of t) send(o, om.joinRef, null, topic, 'presence_diff', diff)
      return ok()
    }
    if (event === 'access_token') return
    ok()
  })
})
db.on(async (key, payload) => {
  const topic = 'realtime:' + (await channelFor(key))
  for (const [ws, m] of topics.get(topic) || []) send(ws, m.joinRef, null, topic, 'broadcast', { type: 'broadcast', event: 'doc', payload })
})

server.listen(port, '127.0.0.1', () => console.log('fake backend on http://127.0.0.1:' + port))
