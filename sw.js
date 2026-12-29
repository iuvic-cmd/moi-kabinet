const CACHE_NAME = 'cabinet-v35';
const ASSETS = [
  './',
  './index.html',
  './today.html',
  './app.html',
  './css/app.css',
  './js/domain/cabinet.js',
  './js/lib/docs.js',
  './js/lib/xlsx.js',
  './js/pages/core.js',
  './js/pages/money.js',
  './js/pages/life.js',
  './js/pages/data.js',
  './js/pages/utility.js',
  './js/domain/utility.js',
  './fin.html',
  './budget-own.html',
  './budget-year.html',
  './cash.html',
  './stats.html',
  './plan.html',
  './debts.html',
  './settings.html',
  './css/theme.css',
  './css/components.css',
  './js/lib/storage.js',
  './js/lib/ui.js',
  './js/lib/notify.js',
  './js/lib/catpick.js',
  './sounds/tap.mp3',
  './sounds/page.mp3',
  './sounds/flip.mp3',
  './sounds/done.mp3',
  './sounds/undo.mp3',
  './sounds/err.mp3',
  './sounds/spend.mp3',
  './sounds/income.mp3',
  './sounds/transfer.mp3',
  './sounds/pay.mp3',
  './js/lib/guard.js',
  './js/lib/theme.js',
  './js/lib/pin.js',
  './js/lib/backup.js',
  './js/domain/state.js',
  './js/domain/tariff.js',
  './js/domain/migrate.js',
  './js/domain/selectors.js',
  './js/domain/finance-api.js',
  './js/domain/integrity.js',
  './js/domain/yearbudget.js',
  './js/domain/schedule.js',
  './js/domain/report.js',
  './js/domain/scooter.js',
  './js/domain/plan.js',
  './js/domain/dict.js',
  './js/domain/debtsim.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png' // регистр важен: на GitHub Pages имена файлов чувствительны к регистру
];

// Установка: кэшируем файлы по одному, чтобы один недоступный файл не ломал установку
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        ASSETS.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(err => console.warn('SW: не закэшировано', url, err)))
      ))
      .then(() => self.skipWaiting())
  );
});

// Активация: удаляем старые кэши
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith('cabinet-') && k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Сначала кэш: страницы открываются сразу и без ожидания сети.
// Обновление приходит со сменой CACHE_NAME (при публикации через pages.yml подставляется автоматически).
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE_NAME).then(cache => cache.match(req, { ignoreSearch: true }).then(hit => hit ||
      fetch(req, { cache: 'no-cache' }).then(response => {
        if (response.ok) cache.put(req, response.clone());
        return response;
      })))
  );
});
