const CACHE_NAME = "pathpulse-shell-v2";
const CACHED_NAVIGATION_PATHS = new Set(["/", "/methodology"]);
const PRECACHE_URLS = [
  "/",
  "/methodology",
  "/manifest.json",
  "/icons/icon.svg",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/icon-maskable-512x512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
      } catch {
        // Ignore precache errors so installation never blocks.
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key.startsWith("pathpulse-shell-"))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

function isStaticAssetPath(pathname) {
  return (
    pathname === "/manifest.json" ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/_next/static/")
  );
}

function isRscRequest(request, url) {
  return (
    request.headers.get("RSC") !== null ||
    url.searchParams.has("_rsc")
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (
    url.pathname === "/health" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/webpack-hmr") ||
    isRscRequest(request, url)
  ) {
    return;
  }

  if (request.mode === "navigate") {
    const cacheKey = CACHED_NAVIGATION_PATHS.has(url.pathname)
      ? url.pathname
      : null;

    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (cacheKey && networkResponse.ok && networkResponse.type === "basic") {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(cacheKey, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          if (cacheKey) {
            const cachedRoute = await caches.match(cacheKey);
            if (cachedRoute) {
              return cachedRoute;
            }
          }
          const cachedShell = await caches.match("/");
          if (cachedShell) {
            return cachedShell;
          }
          return Response.error();
        }
      })()
    );
    return;
  }

  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkResponse = await fetch(request);
          if (networkResponse.ok && networkResponse.type === "basic") {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return Response.error();
        }
      })()
    );
  }
});
