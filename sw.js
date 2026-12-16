/* Offline support: the page works without a network once visited. */
const CACHE = 'wordtoanki-v10'; // keep in sync with ?v= in index.html
const ASSETS = [
    './',
    'index.html',
    'style.css?v=10',
    'cleaner.js?v=10',
    'cardtype.js?v=10',
    'app.js?v=10',
    'manifest.webmanifest',
    'icons/favicon.svg',
    'icons/favicon-32.png',
    'icons/apple-touch-icon.png',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/maskable-512.png',
    ...['keepFonts', 'keepFontSizes', 'keepColors', 'keepHighlights', 'keepBold', 'keepItalic',
        'keepUnderline', 'keepParagraphSpacing', 'keepTableStyle'].map(option => `img/options/${option}.png`)
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

// Network first (so updates show up right away), cache as the offline fallback.
// `no-cache` makes the browser check with the server instead of reusing a
// stale copy from its HTTP cache (GitHub Pages/Cloudflare allow 4 h for JS).
self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
    event.respondWith(
        fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
            .then(response => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE).then(cache => cache.put(request, copy));
                }
                return response;
            })
            .catch(() => caches.match(request, { ignoreSearch: true })
                .then(hit => hit || (request.mode === 'navigate' ? caches.match('index.html') : undefined))
                .then(hit => hit || Response.error()))
    );
});
