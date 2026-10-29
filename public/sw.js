const CACHE_PREFIX = 'roomtone-shell-'
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_HASH__`
const PRECACHE_ASSETS = __PRECACHE_ASSETS__
const OPTIONAL_PRECACHE = new Set([
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
])

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      const failures = []
      await Promise.all(
        PRECACHE_ASSETS.map(async (asset) => {
          try {
            const response = await fetch(
              new Request(asset, { cache: 'reload' })
            )
            if (!response || response.status !== 200) {
              throw new Error(`HTTP ${response ? response.status : 'network error'}`)
            }
            await cache.put(asset, response)
          } catch (error) {
            failures.push({ asset, error })
          }
        })
      )
      const requiredFailures = failures.filter(
        (failure) => !OPTIONAL_PRECACHE.has(failure.asset)
      )
      if (requiredFailures.length > 0) {
        throw new Error(
          `Essential offline assets failed to cache: ${requiredFailures
            .map((failure) => failure.asset)
            .join(', ')}`
        )
      }
      if (failures.length > 0) {
        console.warn(
          'RoomTone optional assets were not cached:',
          failures.map((failure) => failure.asset)
        )
      }
      if (!self.registration.active) return self.skipWaiting()
      return undefined
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

async function getCacheStatus() {
  if (!(await caches.has(CACHE_NAME))) {
    return {
      type: 'CACHE_STATUS',
      cacheName: CACHE_NAME,
      ready: false,
      missing: [...PRECACHE_ASSETS],
    }
  }
  const cache = await caches.open(CACHE_NAME)
  const keys = await cache.keys()
  const cachedPaths = new Set(
    keys.map((request) => new URL(request.url).pathname)
  )
  const missing = PRECACHE_ASSETS.filter(
    (asset) => !cachedPaths.has(new URL(asset, self.location.origin).pathname)
  )
  return {
    type: 'CACHE_STATUS',
    cacheName: CACHE_NAME,
    ready: missing.length === 0,
    missing,
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting()
    return
  }
  if (event.data?.type === 'GET_CACHE_STATUS' && event.ports[0]) {
    const port = event.ports[0]
    event.waitUntil(
      getCacheStatus()
        .then((status) => port.postMessage(status))
        .catch(() =>
          port.postMessage({
            type: 'CACHE_STATUS',
            cacheName: CACHE_NAME,
            ready: false,
            missing: [...PRECACHE_ASSETS],
          })
        )
    )
  }
})

async function cacheResponse(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return response
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return response
  try {
    const cache = await caches.open(CACHE_NAME)
    await cache.put(request, response.clone())
  } catch {
    // A full or unavailable cache must not break online operation.
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/sw.js') return
  if (request.headers.has('range')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request)
          await cacheResponse(request, response)
          try {
            const cache = await caches.open(CACHE_NAME)
            await cache.put('/index.html', response.clone())
          } catch {
            // Keep serving the fresh navigation response even if caching fails.
          }
          return response
        } catch {
          const cache = await caches.open(CACHE_NAME)
          return (
            (await cache.match(request, { ignoreVary: true })) ||
            (await cache.match('/index.html', { ignoreVary: true })) ||
            (await cache.match('/', { ignoreVary: true })) ||
            new Response(
              '<!doctype html><title>RoomTone offline</title><body style="background:#070709;color:#e7dcc0;font-family:monospace;padding:2rem"><h1>RoomTone is offline</h1><p>The application shell has not finished caching. Reconnect once, reload, then relaunch offline.</p></body>',
              { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
            )
          )
        }
      })()
    )
    return
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      const cached = await cache.match(request, { ignoreVary: true })
      if (cached) {
        void fetch(request)
          .then((response) => cacheResponse(request, response))
          .catch(() => {})
        return cached
      }
      try {
        const response = await fetch(request)
        return await cacheResponse(request, response)
      } catch {
        return new Response('', { status: 503, statusText: 'Offline' })
      }
    })()
  )
})
