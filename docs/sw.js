// Egyszerű app-shell cache: statikus fájlok offline is elérhetők, az API és a térképcsempék nem.
const V = "mb-v2";
const SHELL = ["./","index.html","css/style.css","js/config.js","js/totp.js","js/api.js","js/app.js",
  "vendor/leaflet/leaflet.js","vendor/leaflet/leaflet.css","vendor/qrcode.js","assets/cimer.png","assets/icon-192.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) caches.open(V).then(c => c.put(e.request, r.clone())); return r; }).catch(() => hit);
    return hit || net;
  }));
});
