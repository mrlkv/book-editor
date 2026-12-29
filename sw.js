/* Копия программы на устройстве, чтобы она открывалась без интернета.
   Книги сюда не попадают: они лежат в базе браузера, см. js/app.js.
   Новый файл программы нужно дописать в FILES. */
const CACHE = 'shimo-app';
const FILES = [
  './', 'manifest.webmanifest', 'css/fonts.css', 'css/style.css', 'js/text.js', 'js/formats.js', 'js/epub.js', 'js/docx.js', 'js/books.js', 'js/pdf.js', 'js/app.js',
  'vendor/markdown-it.min.js', 'vendor/markdown-it-footnote.min.js', 'vendor/jszip.min.js', 'vendor/mobi.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
  'fonts/literata-cyrillic-ext-italic.woff2',
  'fonts/literata-cyrillic-ext-normal.woff2',
  'fonts/literata-cyrillic-italic.woff2',
  'fonts/literata-cyrillic-normal.woff2',
  'fonts/literata-latin-ext-italic.woff2',
  'fonts/literata-latin-ext-normal.woff2',
  'fonts/literata-latin-italic.woff2',
  'fonts/literata-latin-normal.woff2',
  'fonts/neucha-cyrillic.woff2',
  'fonts/neucha-latin.woff2',
  'fonts/ptserif-cyrillic-400-italic.woff2',
  'fonts/ptserif-cyrillic-400-normal.woff2',
  'fonts/ptserif-cyrillic-700-italic.woff2',
  'fonts/ptserif-cyrillic-700-normal.woff2',
  'fonts/ptserif-cyrillic-ext-400-italic.woff2',
  'fonts/ptserif-cyrillic-ext-400-normal.woff2',
  'fonts/ptserif-cyrillic-ext-700-italic.woff2',
  'fonts/ptserif-cyrillic-ext-700-normal.woff2',
  'fonts/ptserif-latin-400-italic.woff2',
  'fonts/ptserif-latin-400-normal.woff2',
  'fonts/ptserif-latin-700-italic.woff2',
  'fonts/ptserif-latin-700-normal.woff2',
  'fonts/ptserif-latin-ext-400-italic.woff2',
  'fonts/ptserif-latin-ext-400-normal.woff2',
  'fonts/ptserif-latin-ext-700-italic.woff2',
  'fonts/ptserif-latin-ext-700-normal.woff2',
  'img/chrys.png',
  'img/grain.png',
  'img/icon.png',
  'img/rice.jpg',
  'img/seal-bamboo.png',
  'img/seal.png',
];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil(clients.claim()));
/* Есть сеть: берём свежее и обновляем копию. Нет сети: отдаём копию. */
addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = url.origin + url.pathname.replace(/index\.html$/, '');
    try {
      const r = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    } catch (err) {
      const saved = await cache.match(key);
      if (saved) return saved;
      throw err;
    }
  })());
});
