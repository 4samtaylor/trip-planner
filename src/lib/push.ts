/* Notifications. The site installs as an app, a small service worker shows the pushes, and the subscription is
   saved against the trip so the digest function knows where to send. All of it is optional and off until asked for. */

export const VAPID_PUBLIC: string = (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim()
export type PushState = 'off' | 'unsupported' | 'needs-install' | 'ask' | 'on' | 'blocked'

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = () => { try { return matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true } catch { return false } }
export const pushConfigured = () => !!VAPID_PUBLIC
export const swSupported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator

let reg: Promise<ServiceWorkerRegistration | null> | null = null
/* The worker lives beside index.html so its scope is the whole site. */
export function registerSW(): Promise<ServiceWorkerRegistration | null> {
  if (!swSupported()) return Promise.resolve(null)
  reg ||= navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL }).catch(() => null)
  return reg
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function pushState(): Promise<PushState> {
  if (!pushConfigured()) return 'off'
  /* On an iPhone, web push only exists once the site is on the Home Screen (iOS 16.4 and later). */
  if (isIOS() && !standalone()) return 'needs-install'
  if (!swSupported() || !('PushManager' in window) || typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  try {
    const r = await registerSW()
    const sub = await r?.pushManager.getSubscription()
    return sub && Notification.permission === 'granted' ? 'on' : 'ask'
  } catch { return 'ask' }
}

/* Ask, subscribe, and hand back what the server needs. `open` names the trip to the notification without giving away its key. */
export async function subscribe(open: string): Promise<{ sub: Record<string, any> } | { error: 'blocked' | 'failed' }> {
  try {
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm !== 'granted') return { error: 'blocked' }
    const r = await registerSW()
    if (!r) return { error: 'failed' }
    await navigator.serviceWorker.ready
    const s = (await r.pushManager.getSubscription()) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) }))
    const j = typeof s.toJSON === 'function' ? s.toJSON() : (s as any)
    return { sub: { endpoint: j.endpoint, expirationTime: j.expirationTime ?? null, keys: j.keys || {}, open } }
  } catch { return { error: 'failed' } }
}
export async function currentEndpoint(): Promise<string | null> {
  try { const r = await registerSW(); return (await r?.pushManager.getSubscription())?.endpoint || null } catch { return null }
}
export async function unsubscribe(): Promise<string | null> {
  try {
    const r = await registerSW()
    const s = await r?.pushManager.getSubscription()
    if (!s) return null
    const ep = s.endpoint
    await s.unsubscribe()
    return ep
  } catch { return null }
}
