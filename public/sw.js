/* The trip planner's service worker: installable, notifications, and (v6.4) the app shell offline.
   Pages and built assets are fetched from the network first, so a fresh build always wins; a copy is kept so the app
   still opens with no connection. Trip data is not cached here: the page keeps its own saved copy of the trip's docs.
   Only same-origin GETs for the page and its static files are touched; everything else goes straight to the network. */
/* Bump this on every release: a changed worker file is what makes installed copies pick up the new build. */
const VERSION = 'v6.4.0'
const SHELL = 'trip-planner-shell-' + VERSION
/* The page that installs this worker loaded its script and styles before the worker could see them, so install fetches
   them too (their names are read from the page). Without this the app would not open offline until the visit after. */
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(SHELL)
      await c.addAll(['./', 'manifest.webmanifest', 'icon-192.png'])
      const page = await c.match('./')
      const html = page ? await page.text() : ''
      const base = new URL('./', self.location.href)
      const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => new URL(m[1], base)).filter(u => u.origin === base.origin && u.pathname.startsWith(base.pathname + 'assets/')).map(u => u.href)
      if (files.length) await c.addAll([...new Set(files)])
    } catch { /* offline install, or one file missing: the fetch handler fills the cache as files are used */ }
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', e => { e.waitUntil((async () => { try { /* Only our own old shells: other sites on this github.io origin keep their caches. */ for (const k of await caches.keys()) if (k.startsWith('trip-planner-shell-') && k !== SHELL) await caches.delete(k) } catch { /* no caches here */ } await self.clients.claim(); return VERSION })()) })
const scope = () => new URL(self.registration.scope)
const isShell = req => {
  if (req.method !== 'GET') return false
  const u = new URL(req.url), sc = scope()
  if (u.origin !== sc.origin || !u.pathname.startsWith(sc.pathname)) return false
  if (req.mode === 'navigate') return true
  const rest = u.pathname.slice(sc.pathname.length)
  return /^assets\//.test(rest) || /^(manifest\.webmanifest|icon-\d+\.png|icon\.svg)$/.test(rest)
}
self.addEventListener('fetch', e => {
  if (!isShell(e.request)) return
  e.respondWith((async () => {
    const c = await caches.open(SHELL)
    try {
      const res = await fetch(e.request)
      if (res.ok && res.type === 'basic') c.put(e.request.mode === 'navigate' ? './' : e.request, res.clone()).catch(() => { })
      /* A build file that is gone from the server (a newer deploy replaced it) but that this copy of the page still needs. */
      else if (!res.ok && e.request.mode !== 'navigate') { const kept = await c.match(e.request); if (kept) return kept }
      return res
    } catch (err) {
      const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request)
      if (hit) return hit
      throw err
    }
  })())
})

/* A push is one short digest: { title, body, open, tag }. `open` names the trip by its public channel, never by its key. */
self.addEventListener('push', e => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { try { d = { body: e.data ? e.data.text() : '' } } catch { d = {} } }
  const title = typeof d.title === 'string' && d.title ? d.title.slice(0, 80) : 'Trip planner'
  const open = typeof d.open === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(d.open) ? d.open : ''
  /* v6: a push about one decision opens that decision, e.g. #d/route. */
  const hash = typeof d.hash === 'string' && /^d\/[a-z]{3,10}$/.test(d.hash) ? d.hash : ''
  e.waitUntil(self.registration.showNotification(title, {
    body: typeof d.body === 'string' ? d.body.slice(0, 240) : 'Something changed on your trip.',
    tag: typeof d.tag === 'string' && d.tag ? d.tag.slice(0, 80) : open || 'trip',
    /* A digest replaces the last one quietly. Only an @mention buzzes again. */
    renotify: d.mention === true,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    data: { open, hash },
  }))
})

/* Tapping it opens the catch-up for that trip. An open tab is reused; otherwise a new one opens. */
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const open = (e.notification.data && e.notification.data.open) || ''
  const hash = (e.notification.data && e.notification.data.hash) || 'catchup'
  const url = new URL((open ? '?open=' + encodeURIComponent(open) : '') + '#' + hash, self.registration.scope).href
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const tab = tabs.find(c => c.url.startsWith(self.registration.scope))
    if (tab) { try { await tab.navigate(url) } catch { /* cross-origin or gone: fall through to focus */ } return tab.focus() }
    return self.clients.openWindow(url)
  })())
})
