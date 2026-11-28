/* The big picture. One live Google map at the top of every view; each view says what should be on it.
   With no Maps key it steps aside for a simple picture and a gentle nudge. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MapPinned } from 'lucide-react'
import { useStore } from '../store'
import { MAP_STYLE, MAP_STYLE_DARK } from '../lib/gmaps'
import type { Pt } from '../lib/geo'

export type PinKind = 'stop' | 'airport' | 'hotel' | 'result' | 'spot' | 'idea' | 'found' | 'side'
export type Pin = { id: string; lat: number; lng: number; kind: PinKind; title: string; label?: string; active?: boolean; dim?: boolean; focusZoom?: number; onClick?: () => void }
export type Scene = {
  key: string                      // the map re-fits when this changes
  pins: Pin[]
  line?: Pt[]                      // the route, solid
  air?: Pt[][]                     // flights in and out, dashed
  center?: Pt; zoom?: number       // used when there is nothing to fit
  onPoi?: (placeId: string, at: Pt) => void
  onClick?: (at: Pt) => void
  picking?: boolean                // "tap the map to drop a pin"
  fallback?: ReactNode             // what to show in place of the map when there is no key
}
type Ctx = { over: HTMLElement | null; setOver: (el: HTMLElement | null) => void; scene: Scene | null; set: (owner: object, s: Scene | null) => void; focus: { id: string; n: number } | null; focusPin: (id: string) => void }
const SceneCtx = createContext<Ctx>({ over: null, setOver: () => {}, scene: null, set: () => {}, focus: null, focusPin: () => {} })

export function SceneProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ owner: object | null; scene: Scene | null }>({ owner: null, scene: null })
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null)
  const [over, setOver] = useState<HTMLElement | null>(null)
  const set = useCallback((owner: object, s: Scene | null) => setState(cur => (s ? { owner, scene: s } : cur.owner === owner ? { owner: null, scene: null } : cur)), [])
  const focusPin = useCallback((id: string) => setFocus(f => ({ id, n: (f?.n || 0) + 1 })), [])
  const v = useMemo(() => ({ over, setOver, scene: state.scene, set, focus, focusPin }), [over, state.scene, set, focus, focusPin])
  return <SceneCtx.Provider value={v}>{children}</SceneCtx.Provider>
}
const sig = (s: Scene | null) => (!s ? '' : s.key + '|' + s.pins.map(p => p.id + p.kind + p.lat.toFixed(4) + p.lng.toFixed(4) + (p.label || '') + (p.active ? 'a' : '') + (p.dim ? 'd' : '')).join(',') + '|' + (s.line || []).length + '|' + (s.air || []).length + '|' + (s.picking ? 'p' : '') + (s.center ? s.center.lat.toFixed(3) + s.center.lng.toFixed(3) : '') + (s.fallback ? 'f' : ''))

/* A view calls this with what it wants on the map. The newest caller wins; leaving the view clears it. */
export function useScene(scene: Scene | null) {
  const { set } = useContext(SceneCtx)
  const owner = useRef({}).current
  const latest = useRef(scene)
  latest.current = scene
  const s = sig(scene)
  useEffect(() => {
    const cur = latest.current
    if (!cur) { set(owner, null); return }
    /* Handlers are read through a ref so a re-render never rebuilds the map's pins. */
    set(owner, {
      ...cur,
      pins: cur.pins.map(p => ({ ...p, onClick: p.onClick ? () => latest.current?.pins.find(x => x.id === p.id)?.onClick?.() : undefined })),
      onPoi: cur.onPoi ? (id, at) => latest.current?.onPoi?.(id, at) : undefined,
      onClick: cur.onClick ? at => latest.current?.onClick?.(at) : undefined,
    })
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => set(owner, null), []) // eslint-disable-line react-hooks/exhaustive-deps
}
/* Pan to a pin, e.g. when its row in a list is tapped. */
export const useFocusPin = () => useContext(SceneCtx).focusPin

const INK = '#1d2b57', VERM = '#d4442a', GREEN = '#2a7a47'
function icon(g: typeof google, p: Pin): google.maps.Icon {
  const svg = (w: number, h: number, body: string) => 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)
  const mk = (url: string, w: number, h: number, ay = h / 2, ly = h / 2): google.maps.Icon => ({ url, scaledSize: new g.maps.Size(w, h), anchor: new g.maps.Point(w / 2, ay), labelOrigin: new g.maps.Point(w / 2, ly) })
  const o = p.dim ? ' opacity=".55"' : ''
  switch (p.kind) {
    case 'stop': return mk(svg(34, 34, `<circle cx="17" cy="17" r="14" fill="${p.active ? VERM : INK}" stroke="#fff" stroke-width="3"${o}/>`), 34, 34)
    case 'side': return mk(svg(18, 18, `<rect x="4" y="4" width="10" height="10" rx="2" transform="rotate(45 9 9)" fill="#fff" stroke="${INK}" stroke-width="2.5"/>`), 18, 18)
    case 'airport': return mk(svg(28, 28, `<circle cx="14" cy="14" r="12" fill="#fff" stroke="${INK}" stroke-width="2"/>`), 28, 28)
    case 'hotel': return mk(svg(34, 40, `<path d="M17 39c7-8.500 13-13.500 13-21a13 13 0 1 0-26 0c0 7.500 6 12.500 13 21z" fill="${VERM}" stroke="#fff" stroke-width="2.500"/><path d="M10 21v-7m0 5h14v2m0-2v-2.500a2.500 2.500 0 0 0-2.500-2.500H15v5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.600" cy="16" r="1.400" fill="#fff"/>`), 34, 40, 39, 16)
    case 'spot': return mk(svg(30, 30, `<circle cx="15" cy="15" r="12" fill="${GREEN}" stroke="#fff" stroke-width="3"/>`), 30, 30)
    case 'idea': return mk(svg(22, 22, `<circle cx="11" cy="11" r="8" fill="#fff" stroke="${GREEN}" stroke-width="3"/>`), 22, 22)
    case 'found': return mk(svg(30, 38, `<path d="M15 37c6-8 11-12.500 11-19.500a11 11 0 1 0-22 0c0 7 5 11.500 11 19.500z" fill="${INK}" stroke="#fff" stroke-width="2.500"/><circle cx="15" cy="17" r="4" fill="#fff"/>`), 30, 38, 37, 17)
    default: return p.active
      ? mk(svg(34, 34, `<circle cx="17" cy="17" r="14" fill="${INK}" stroke="#fff" stroke-width="3"/>`), 34, 34)
      : mk(svg(26, 26, `<circle cx="13" cy="13" r="10.500" fill="#fff" stroke="${INK}" stroke-width="2"${o}/>`), 26, 26)
  }
}
const Z: Record<PinKind, number> = { side: 1, idea: 2, airport: 3, result: 4, stop: 6, spot: 7, hotel: 8, found: 9 }

function GoogleMap({ g, scene, mapId, focus }: { g: typeof google; scene: Scene | null; mapId: string; focus: { id: string; n: number } | null }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<google.maps.Map | null>(null)
  const drawn = useRef<{ setMap: (m: null) => void }[]>([])
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const lastKey = useRef('')
  const dark = useMemo(() => { try { return matchMedia('(prefers-color-scheme: dark)').matches } catch { return false } }, [])

  useEffect(() => {
    if (!el.current || map.current) return
    const coarse = (() => { try { return matchMedia('(pointer: coarse)').matches } catch { return false } })()
    /* With a Map ID the look comes from Google Cloud, so we only say light or dark. Without one, our own style applies. */
    const m = new g.maps.Map(el.current, {
      center: { lat: 35.2, lng: 137.2 }, zoom: 5, disableDefaultUI: true, zoomControl: !coarse, gestureHandling: 'greedy', clickableIcons: true,
      ...(mapId ? { mapId, colorScheme: dark ? 'DARK' : 'LIGHT' } as google.maps.MapOptions : { styles: dark ? MAP_STYLE_DARK : MAP_STYLE }), backgroundColor: dark ? '#0f1730' : '#edf1f8', maxZoom: 19, minZoom: 2,
    })
    map.current = m
    m.addListener('click', (e: any) => {
      const at = e.latLng ? { lat: e.latLng.lat(), lng: e.latLng.lng() } : null
      if (!at) return
      const sc = sceneRef.current
      if (e.placeId && !sc?.picking) { e.stop?.(); sc?.onPoi?.(e.placeId, at) }
      else sc?.onClick?.(at)
    })
  }, [g, mapId, dark])

  const s = sig(scene)
  useEffect(() => {
    const m = map.current
    if (!m) return
    drawn.current.forEach(x => x.setMap(null)); drawn.current = []
    if (!scene) return
    if (scene.line && scene.line.length > 1) {
      drawn.current.push(new g.maps.Polyline({ map: m, path: scene.line, strokeColor: '#ffffff', strokeOpacity: 0.9, strokeWeight: 7, clickable: false, zIndex: 1 }))
      drawn.current.push(new g.maps.Polyline({ map: m, path: scene.line, strokeColor: dark ? '#aab8ff' : INK, strokeOpacity: 1, strokeWeight: 3.5, clickable: false, zIndex: 2 }))
    }
    for (const a of scene.air || []) {
      drawn.current.push(new g.maps.Polyline({ map: m, path: a, geodesic: true, strokeOpacity: 0, clickable: false, zIndex: 1,
        icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.7, strokeColor: dark ? '#aab8ff' : INK, scale: 2.5 }, offset: '0', repeat: '12px' }] }))
    }
    const Adv = mapId ? (g.maps as any).marker?.AdvancedMarkerElement : null
    for (const p of scene.pins) {
      const light = p.kind === 'result' && !p.active || p.kind === 'idea' || p.kind === 'airport'
      if (Adv) {
        /* Advanced markers need a Map ID. They sit on their bottom edge, so round pins are nudged down to centre on the spot. */
        const ic = icon(g, p), w = ic.scaledSize!.width, h = ic.scaledSize!.height, ay = ic.anchor!.y
        const box = document.createElement('div')
        box.className = 'tp-pin'; box.dataset.kind = p.kind
        box.style.cssText = `width:${w}px;height:${h}px;transform:translateY(${h - ay}px)`
        const img = document.createElement('img')
        img.src = ic.url; img.width = w; img.height = h; img.alt = ''
        box.appendChild(img)
        if (p.label) { const t = document.createElement('span'); t.textContent = p.label; t.style.cssText = `left:${ic.labelOrigin!.x}px;top:${ic.labelOrigin!.y}px;color:${light ? INK : '#fff'};font-size:${p.kind === 'stop' ? 14 : 12}px`; box.appendChild(t) }
        const mk = new Adv({ map: m, position: { lat: p.lat, lng: p.lng }, title: p.title, content: box, zIndex: Z[p.kind] + (p.active ? 10 : 0), gmpClickable: !!p.onClick })
        if (p.onClick) mk.addListener('click', () => p.onClick?.())
        drawn.current.push({ setMap: () => { mk.map = null } })
        continue
      }
      const mk = new g.maps.Marker({ map: m, position: { lat: p.lat, lng: p.lng }, title: p.title, icon: icon(g, p), zIndex: Z[p.kind] + (p.active ? 10 : 0),
        ...(p.label ? { label: { text: p.label, color: light ? INK : '#ffffff', fontSize: p.kind === 'stop' ? '14px' : '12px', fontWeight: '700', fontFamily: '"Noto Sans", system-ui, sans-serif' } } : {}) })
      if (p.onClick) mk.addListener('click', () => p.onClick?.())
      drawn.current.push(mk)
    }
    m.setOptions({ draggableCursor: scene.picking ? 'crosshair' : undefined })
    if (lastKey.current !== scene.key) {
      lastKey.current = scene.key
      const pts: Pt[] = [...scene.pins.filter(p => p.kind !== 'airport' || !scene.pins.some(x => x.kind === 'stop')).map(p => ({ lat: p.lat, lng: p.lng }))]
      if (pts.length > 1) {
        const b = new g.maps.LatLngBounds()
        pts.forEach(p => b.extend(p))
        m.fitBounds(b, { top: 72, right: 48, bottom: 48, left: 48 })
      } else if (pts.length === 1) { m.setCenter(pts[0]); m.setZoom(scene.zoom || 12) }
      else if (scene.center) { m.setCenter(scene.center); m.setZoom(scene.zoom || 11) }
    }
  }, [s, g, dark, mapId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const p = focus && sceneRef.current?.pins.find(x => x.id === focus.id)
    if (p && map.current) { map.current.panTo({ lat: p.lat, lng: p.lng }); const cur = map.current.getZoom() || 0; if (p.focusZoom ? Math.abs(cur - p.focusZoom) > 2 : cur < 12 && p.kind !== 'stop') map.current.setZoom(p.focusZoom ?? 14) }
  }, [focus])

  return <div className="gmap" ref={el} role="application" aria-label="Map" />
}

/* Controls a view lays over the map: a search box, a card for the place you tapped. */
export function HeroOver({ children }: { children: ReactNode }) {
  const { over } = useContext(SceneCtx)
  return over ? createPortal(children, over) : null
}

export function MapNudge({ compact }: { compact?: boolean }) {
  const s = useStore()
  const err = s.maps.status === 'error'
  return <p className={'map-nudge' + (compact ? ' compact' : '')}>
    <MapPinned size={16} aria-hidden />
    <span>{err ? 'Google Maps didn’t load. Check the key in Settings.' : 'Add a Google Maps key to see the live map and search.'}</span>
    <a href="#settings" onClick={e => { e.preventDefault(); s.openSheet('settings') }}>Settings</a>
  </p>
}

export default function LiveMap() {
  const s = useStore()
  const { scene, focus, setOver } = useContext(SceneCtx)
  const on = s.maps.status === 'ready' && !!s.maps.g
  return <div className={'hero' + (on ? ' live' : ' off') + (scene?.picking ? ' picking' : '')} data-map={on ? 'live' : s.maps.status}>
    {on ? <GoogleMap key={'map:' + s.mapId} g={s.maps.g!} scene={scene} mapId={s.mapId} focus={focus} />
      : <div className="map-off">
        {s.maps.status === 'loading' ? <p className="map-wait">Loading the map…</p> : scene?.fallback || <div className="map-list">
          {(scene?.pins || []).filter(p => p.kind === 'stop' || p.kind === 'hotel' || p.kind === 'spot').slice(0, 8).map(p => <span key={p.id}>{p.label ? <b>{p.label}</b> : null}{p.title}</span>)}
        </div>}
        {s.maps.status !== 'loading' && s.mapsReady && <MapNudge />}
      </div>}
    <div className="hero-over" ref={setOver} />
    {scene?.picking && on && <p className="map-pick">Tap the map where you’re staying</p>}
  </div>
}
