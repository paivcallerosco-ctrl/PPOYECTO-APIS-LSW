// FIC: Service worker de la PWA. Guarda la "cáscara" (HTML, JS, CSS, íconos) para que abra rápido y sin red.
// NUNCA guarda /api: precios, órdenes y posiciones siempre se piden al backend en vivo.
// Al cambiar VERSION se borra el caché viejo.
const VERSION = 'balines-v1';
const CASCARA = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CASCARA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return; // API: siempre en vivo

  // Páginas: primero la red (versión nueva); sin red, la copia guardada
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(VERSION).then((c) => c.put('/index.html', copia));
      return r;
    }).catch(() => caches.match('/index.html')));
    return;
  }

  // JS, CSS e íconos (llevan hash en el nombre): primero el caché
  e.respondWith(caches.match(e.request).then((g) => g || fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); }
    return r;
  })));
});
