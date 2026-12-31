const CACHE_NAME = 'lumina-cache-v69';
// index.html'deki ?v= sürümü değiştiğinde CACHE_NAME'i de artırın
const STATIC_ASSETS = [
  './',
  './index.html',
  './404.html',
  './css/style.css',
  './css/designs.css',
  './css/anim.css',
  './css/phone.css',
  './css/my-lists.css',
  './css/home.css',
  './img/logo.png',
  './img/favicon.png',
  './img/icon-192.png',
  './manifest.webmanifest',
  './js/firebase-config.js',
  './js/utils.js',
  './js/auth.js',
  './js/app/dialog.js',
  './js/app/install.js',
  './js/app/nav.js',
  './js/app/state.js',
  './js/app/data.js',
  './js/app/progress.js',
  './js/app/dashboard.js',
  './js/app/study.js',
  './js/app/lab.js',
  './js/app/match.js',
  './js/app/ui.js',
  './js/app/theme.js',
  './js/app/tomer-exam.js',
  './js/app/tomer-order.js',
  './js/app/tomer.js',
  './js/app/dersler.js',
  './js/app/router.js',
  './js/app/list-import.js',
  './js/app/my-lists.js',
  './js/app/main.js',
  './js/app/test-write.js',
  './js/app/race.js',
  './js/app/account.js',
  // Kurulu uygulama ilk günden internetsiz de açılsın (sürüm index.html ile aynı olmalı)
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js'
];

// Install: tek bir dosya hata verse bile kurulum bozulmasın
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(STATIC_ASSETS.map((url) =>
        cache.add(url).catch((err) => console.warn('[SW] önbelleğe alınamadı:', url, err))
      ))
    )
  );
});

// Activate: Lumina'nın eski önbelleklerini sil. Aynı adresteki (github.io) başka uygulamalarınkine dokunma
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n.startsWith('lumina-cache-') && n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

function putInCache(request, response) {
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
}

function networkFirst(request) {
  return fetch(request)
    .then((response) => { putInCache(request, response); return response; })
    .catch(() => caches.match(request, { ignoreSearch: true }).then((cached) =>
      cached || new Response('Offline - cached version not available', { status: 503 })
    ));
}

function cacheFirst(request) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => { putInCache(request, response); return response; })
      .catch(() => new Response(JSON.stringify({ error: 'Offline' }), {
        status: 503, headers: { 'Content-Type': 'application/json' }
      }));
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Firebase SDK dosyaları sürümlü olduğundan önbellekten servis edilir (çevrimdışı giriş için)
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (url.origin !== location.origin) return;

  // Temiz adresler (/football/groups/3): uzantısız sayfa istekleri uygulamayı (index.html) açar.
  // Gerçek klasörler (dinleme modülü) ve dosyalar olduğu gibi servis edilir.
  if (request.mode === 'navigate') {
    const rel = url.pathname.slice(new URL(self.registration.scope).pathname.length);
    const isApp = rel !== '' && !/\.[a-z0-9]+$/i.test(rel) && !rel.startsWith('tomer-listening/');
    if (isApp) {
      event.respondWith(networkFirst(new Request(new URL('./index.html', self.registration.scope).href)));
      return;
    }
  }

  // Kod ve veri dosyaları: önce ağ (güncel kalsın), ağ yoksa önbellek
  const isFresh = /\.(html|js|css|csv|json|webmanifest)$/i.test(decodeURIComponent(url.pathname)) || url.pathname.endsWith('/');
  event.respondWith(isFresh ? networkFirst(request) : cacheFirst(request));
});
