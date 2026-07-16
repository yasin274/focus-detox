/* ============================================================
   sw.js — service worker
   Кеширует оболочку приложения (app shell), чтобы «Фокус»
   работал офлайн и корректно устанавливался как PWA.
   ============================================================ */

// Версионируемое имя кеша: меняй суффикс при каждом релизе,
// чтобы activate подчистил старые ресурсы
const CACHE_NAME = 'focus-detox-v1';

// FIX 8 (SW): состав оболочки — те же файлы, что подключены в index.html/manifest.json
const APP_SHELL = [
  './',
  './index.html',
  './styles/main.css',
  './js/storage.js',
  './js/timer.js',
  './js/app.js',
  './manifest.json',
  './icons/favicon-32.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

/* --- install: прекешируем оболочку приложения --- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      // Не ждём закрытия старых вкладок — новая версия активируется сразу
      .then(() => self.skipWaiting())
  );
});

/* --- activate: удаляем кеши прошлых версий --- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      // Забираем контроль над уже открытыми вкладками без перезагрузки
      .then(() => self.clients.claim())
  );
});

/* --- fetch: cache-first с фолбэком в сеть, без падений при офлайне --- */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Не трогаем не-GET запросы (POST и т.д. кешировать нельзя)
  if (request.method !== 'GET') return;

  // Навигационные запросы (открытие/обновление страницы) — тоже отдаём
  // из кеша оболочки, если сети нет
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => {
        return (
          cached ||
          fetch(request).catch(() => caches.match('./index.html'))
        );
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request)
        .then((response) => {
          // Кешируем только валидные ответы одного источника
          if (
            !response ||
            response.status !== 200 ||
            response.type !== 'basic'
          ) {
            return response;
          }

          const responseClone = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, responseClone));

          return response;
        })
        .catch(() => {
          // Ресурса нет в кеше и сети нет — отдаём пусто вместо необработанной ошибки
          return new Response('', { status: 504, statusText: 'Офлайн' });
        });
    })
  );
});
