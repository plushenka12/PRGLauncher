// Lets the guest site be installed and opened without a network. The site's
// own files come from the network when it answers, so a deploy shows at once;
// the versioned Firebase modules come from the cache. Firestore and cover
// requests are never touched.
const CACHE = 'prg-guest-v4';
const SHELL = ['./', './fonts.css', './stats-view.css', './library.css', './stats-view.js', './library.js', './recap.js', './review-markdown.js', './qr.js', './recap-image.js', './clover.svg', './manifest.json', './icon-192.png', './fonts/manrope-400-800-cyrillic.woff2', './fonts/manrope-400-800-latin.woff2'];
const FIREBASE = ['app', 'firestore'].map(name => `https://www.gstatic.com/firebasejs/13.0.0/firebase-${name}.js`);

self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...SHELL.map(file => new Request(file, { cache: 'reload' })), ...FIREBASE])).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('prg-guest-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));

async function fresh(request) {
  const cache = await caches.open(CACHE);
  const page = request.mode === 'navigate';
  // One saved copy per file, whatever ?v= the page asks for.
  const key = page ? './' : request.url.split('?')[0];
  try {
    const response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
    if (response.ok && response.type === 'basic') await cache.put(key, response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
}
async function pinned(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request.url, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    const scope = new URL(self.registration.scope).pathname;
    const known = SHELL.some(file => new URL(file, self.registration.scope).pathname === url.pathname);
    if (known && (request.mode !== 'navigate' || url.pathname === scope)) event.respondWith(fresh(request));
  } else if (FIREBASE.includes(url.href)) event.respondWith(pinned(request));
});
