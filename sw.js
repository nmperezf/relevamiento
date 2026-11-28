// Service worker: guarda la app en el dispositivo para que funcione sin conexión.
// Al publicar una versión nueva, cambiar VERSION (y APP_VERSION en motor.js).
const VERSION = 'relevamiento-1.0.2';
const ARCHIVOS = ['./', './index.html', './app.js', './motor.js', './db.js', './estilos.css',
  './manifest.webmanifest', './icono-192.png', './icono-512.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' = pedir al servidor, sin usar la caché HTTP del navegador (si no, se guardan archivos viejos).
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// La versión nueva espera a que el usuario toque "Actualizar" (nunca en medio de una visita).
self.addEventListener('message', (e) => { if (e.data === 'activar') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
