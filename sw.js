const CACHE_PREFIX = 'sayr-tape-';
const CACHE_NAME = 'sayr-tape-v6';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/samples/oud-phrase-d.wav',
  './assets/samples/harmonic-chime.wav',
  './assets/samples/perc-pulse-78.wav',
  './src/main.js',
  './src/styles.css',
  './src/core/wav-encoder.js',
  './src/core/ring-buffer-hermite.js',
  './src/dsp/sayr-tape-processor.js',
  './src/dsp/tape-demo-presets.js',
  './src/ui/tape-canvas.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
