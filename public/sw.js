/* The trip planner's service worker. It makes the site installable and shows notifications.
   It does not cache or intercept anything: the page always loads fresh from the network. */
/* Bump this on every release: a changed worker file is what makes installed copies pick up the new build. */
const VERSION = 'v6.2.0-review'
self.addEventListener('install', () => { self.skipWaiting() })
/* Nothing is cached on purpose. If an older worker ever left a cache behind, clear it so no stale page can be served. */
self.addEventListener('activate', e => { e.waitUntil((async () => { try { for (const k of await caches.keys()) await caches.delete(k) } catch { /* no caches here */ } await self.clients.claim(); return VERSION })()) })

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
