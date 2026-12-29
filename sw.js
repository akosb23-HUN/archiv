// Hält die App am Handy verfügbar, auch ohne Internet.
const APP = 'archiv-app-5985014afd95';
const VENDOR = 'archiv-vendor-2'; // große Dateien der Texterkennung, bleiben bei App-Updates erhalten
const DATEIEN = [
  './', 'style.css', 'app.js', 'bild.js', 'vorschlag.js', 'merkmale.js', 'urkunden.js', 'speicher.js', 'stapel.js', 'pdflesen.js', 'ordnen.js', 'texterkennung.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP)
    .then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('archiv-') && k !== APP && k !== VENDOR) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const basis = new URL('./', self.location).pathname;
  // Alles Fremde (Google) geht unberührt direkt ins Netz.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(basis)) return;
  e.respondWith((async () => {
    const cache = await caches.open(url.pathname.startsWith(`${basis}vendor/`) ? VENDOR : APP);
    const schluessel = e.request.mode === 'navigate' ? basis : url.pathname;
    const da = await cache.match(schluessel);
    if (da) return da;
    const r = await fetch(e.request);
    if (r.ok) await cache.put(schluessel, r.clone());
    return r;
  })());
});
