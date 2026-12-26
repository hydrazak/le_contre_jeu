/* Service worker : garde l'app entière en cache pour qu'elle marche sans réseau. Complété au build (vite.config.ts). */
const VERSION = '__VERSION__';
const CACHE = `contre-jeu-${VERSION}`;
const FILES = ['./', '__FILES__'];
/** Fichiers fixes : ni les paramètres d'adresse ni l'en-tête Vary du serveur ne changent leur contenu. */
const MATCH = { cacheName: CACHE, ignoreSearch: true, ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('contre-jeu-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // chess.com et Claude passent toujours par le réseau : seuls les fichiers de l'app sont en cache.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    // En ligne, on prend la dernière version ; sinon, celle du cache.
    event.respondWith(fetch(event.request).catch(() => caches.match('./', MATCH)));
    return;
  }
  event.respondWith(caches.match(event.request, MATCH).then((hit) => hit ?? fetch(event.request)));
});
