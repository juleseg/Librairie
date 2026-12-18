// Service worker (D-031) : rend l'appli installable et permet d'ouvrir l'écran de l'appli sans réseau.
// Stratégie « réseau d'abord » : une mise à jour poussée sur GitHub est vue tout de suite ;
// le cache ne sert qu'en secours, hors ligne. Les appels à Neon et aux catalogues (autres domaines)
// ne passent jamais par le cache.
const CACHE = 'librairie-v2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/i18n.js', 'js/config.js', 'js/pwa.js',
  'js/data/repo.js', 'js/data/neon-repo.js',
  'js/domain/books.js', 'js/domain/sharing.js', 'js/domain/placement.js', 'js/domain/shelves.js', 'js/domain/thickness.js',
  'js/books/isbn.js', 'js/books/lookup.js', 'js/books/http.js', 'js/books/openlibrary.js', 'js/books/googlebooks.js',
  'js/scan/scanner.js',
  'js/ui/auth.js', 'js/ui/books.js', 'js/ui/cover.js', 'js/ui/dom.js', 'js/ui/home.js', 'js/ui/invite.js', 'js/ui/share.js', 'js/ui/scan.js', 'js/ui/structure.js',
  'locales/fr.json', 'locales/en.json',
  'vendor/neon.js', 'vendor/barcode-detector.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('librairie-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});
