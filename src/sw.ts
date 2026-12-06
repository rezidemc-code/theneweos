/// <reference lib="webworker" />
// EOS service worker: the app shell works with no signal, push notices open the right screen.
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] }

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))

// Fonts and the QR scanner's decoder come from CDNs: keep a copy for offline use
registerRoute(({ url }) => url.origin === 'https://fonts.googleapis.com', new StaleWhileRevalidate({ cacheName: 'fonts-css' }))
registerRoute(({ url }) => url.origin === 'https://fonts.gstatic.com', new CacheFirst({ cacheName: 'fonts', plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 31536000 })] }))
registerRoute(({ url }) => url.origin === 'https://cdn.jsdelivr.net' || url.origin === 'https://fastly.jsdelivr.net', new CacheFirst({ cacheName: 'cdn', plugins: [new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 2592000 })] }))

self.addEventListener('message', e => { if (e.data?.type === 'SKIP_WAITING') self.skipWaiting() })

self.addEventListener('push', e => {
  let d: { title?: string; body?: string; href?: string; tag?: string } = {}
  try { d = e.data?.json() ?? {} } catch { d = { title: e.data?.text() } }
  e.waitUntil(self.registration.showNotification(d.title ?? 'EOS', {
    body: d.body ?? '', tag: d.tag, icon: '/pwa-192.png', badge: '/pwa-192.png', data: { href: d.href ?? 'home' },
  }))
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = `/#/${e.notification.data?.href ?? 'home'}`
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) { await (c as WindowClient).focus(); (c as WindowClient).navigate(url).catch(() => c.postMessage({ type: 'open', href: url })); return } }
    await self.clients.openWindow(url)
  })())
})
