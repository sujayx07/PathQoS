// Minimal service worker: makes PathQoS installable. It caches nothing, so the live console always shows fresh data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
