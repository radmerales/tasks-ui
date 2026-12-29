// Offline-first service worker for the local-first task manager.
// It precaches the app shell and every asset referenced by index.html so the
// installed PWA can open and run without a network connection.

const CACHE_PREFIX = 'tasks-ui-';
const CACHE_VERSION = 'v2';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const STATIC_PATHS = [
  '',
  'index.html',
  'manifest.webmanifest',
  'apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

function scopeUrl(path = '') {
  return new URL(path, self.registration.scope);
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const indexUrl = scopeUrl('index.html');
  const response = await fetch(indexUrl, { cache: 'reload' });

  if (!response.ok) {
    throw new Error(`Failed to precache app shell: ${response.status}`);
  }

  // Serve both /tasks-ui/ and /tasks-ui/index.html from the cached document.
  await cache.put(indexUrl, response.clone());
  await cache.put(scopeUrl(''), response.clone());

  const html = await response.text();
  const urls = new Set(STATIC_PATHS.map((path) => scopeUrl(path).href));
  const scope = scopeUrl('');

  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    try {
      const url = new URL(match[1], indexUrl);
      if (url.origin === self.location.origin && url.pathname.startsWith(scope.pathname)) {
        urls.add(url.href);
      }
    } catch {
      // Ignore non-URL attributes such as data: URIs.
    }
  }

  // The root and index document are already in the cache.
  urls.delete(scope.href);
  urls.delete(indexUrl.href);

  await cache.addAll([...urls]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheAppShell()
      .then(() => self.skipWaiting())
      .catch((error) => {
        console.error(error);
        throw error;
      }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function handleNavigation(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      return response;
    }
  } catch {
    // Offline: fall through to the precached app shell.
  }

  return (
    (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ||
    (await cache.match(scopeUrl('index.html'), { ignoreVary: true })) ||
    (await cache.match(scopeUrl(''), { ignoreVary: true })) ||
    Response.error()
  );
}

async function handleAsset(request) {
  const cached = await caches.match(request, { ignoreVary: true });
  if (cached) {
    return cached;
  }

  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  const scope = scopeUrl('');
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scope.pathname)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleAsset(request));
});
