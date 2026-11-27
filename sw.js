'use strict';
const root = self.registration.scope;
const prefix = 'poker-log:' + root + ':';
const version = prefix + 'v12';
const files = ['index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-180.png']
  .map(path => new URL(path, root).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(files.map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate') url.search = '';
  const target = url.href === root && event.request.mode === 'navigate' ? files[0] : url.href;
  if (!files.includes(target)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    return await cache.match(target) || fetch(event.request);
  })());
});
