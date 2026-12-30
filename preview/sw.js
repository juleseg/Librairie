// Service worker (D-031) : rend l'appli installable et permet d'ouvrir l'écran de l'appli sans réseau.
// Stratégie « réseau d'abord » : une mise à jour poussée sur GitHub est vue tout de suite ;
// le cache ne sert qu'en secours, hors ligne. Les appels aux comptes, aux données (Neon ou /auth et
// /rest du serveur) et aux catalogues ne passent jamais par le cache.
const CACHE = 'librairie-v30';
// Réseau trop lent (« lie-fi ») : au-delà de ce délai, on sert la copie en cache si elle existe (D-035).
const NETWORK_TIMEOUT_MS = 4000;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/i18n.js', 'js/config.js', 'js/pwa.js', 'js/push.js', 'js/sso.js',
  'js/data/repo.js', 'js/data/neon-repo.js', 'js/data/library.js',
  'js/domain/books.js', 'js/domain/bookedit.js', 'js/domain/install.js', 'js/domain/sharing.js', 'js/domain/shelves.js',
  'js/books/isbn.js', 'js/books/lookup.js', 'js/books/http.js', 'js/books/openlibrary.js', 'js/books/googlebooks.js', 'js/books/bnf.js', 'js/books/sources.js', 'js/books/details.js', 'js/books/gkey.js', 'js/books/importfile.js',
  'js/scan/scanner.js',
  'js/ui/auth.js', 'js/ui/cover.js', 'js/ui/dom.js', 'js/ui/lib.js', 'js/ui/invite.js', 'js/ui/sharing.js', 'js/ui/scan.js', 'js/ui/friends.js', 'js/ui/import.js', 'js/ui/install.js', 'js/ui/qrcode.js', 'about.html',
  'locales/fr.json', 'locales/en.json',
  'vendor/neon.js', 'vendor/barcode-detector.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/nuagepean.svg',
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
  // Sur le serveur, comptes et données sont à la même adresse que l'appli : jamais par le cache.
  if (url.pathname.startsWith('/auth/') || url.pathname.startsWith('/rest/')) return;
  event.respondWith(networkFirst(req));
});

const fromCache = (req) => caches.match(req, { ignoreSearch: true })
  .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined));

async function networkFirst(req) {
  const network = fetch(req, { cache: 'no-cache' }).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  network.catch(() => { /* géré ci-dessous */ });
  // Course : le réseau gagne s'il répond à temps ; sinon la copie en cache, puis le réseau quand même.
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  try {
    const first = await Promise.race([network, timeout.then(() => fromCache(req))]);
    if (first) return first;
    return await network;
  } catch {
    return (await fromCache(req)) || Response.error();
  }
}

// Notifications sur le téléphone (0.13.0) : le serveur envoie { title, body, tag, url }.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Librairie', {
    body: d.body || '',
    tag: d.tag,
    icon: 'icons/icon-192.png',
    badge: 'icons/favicon-32.png',
    data: { url: new URL(d.url || './?tab=friends', self.registration.scope).href },
  }));
});

// Toucher la notification : ouvre l'onglet Amis (dans la fenêtre déjà ouverte s'il y en a une).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || self.registration.scope;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => w.url.startsWith(self.registration.scope));
    if (win) { await win.focus(); win.postMessage({ type: 'open-friends' }); return; }
    await self.clients.openWindow(url);
  })());
});
