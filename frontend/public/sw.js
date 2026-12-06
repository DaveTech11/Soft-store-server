// Soft Store service worker.
//
// Strategy (deliberately boring and safe):
//  - Navigations: network first, fall back to the cached app shell offline.
//  - API reads (/api/store, /api/app-config, /health): network first, cached
//    copy as offline fallback. Writes and admin calls are never cached.
//  - Hashed Vite assets (/assets/*): cache first (filenames change per build).
//  - File downloads (APK streaming, Range requests): never intercepted.
//  - Everything else same-origin GET: cache first, network fallback.
//
// Updates: a new worker waits until the user taps "Reload" (Settings >
// About, or the update banner), which posts SKIP_WAITING. Bump the cache
// names below when this file's logic changes.
const SHELL_CACHE = "softstore-shell-v1";
const API_CACHE = "softstore-api-v1";
const ASSET_CACHE = "softstore-assets-v1";

self.addEventListener("install", () => {
  // No skipWaiting here: the page asks before activating an update.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => ![SHELL_CACHE, API_CACHE, ASSET_CACHE].includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

const isCacheableApi = (url) =>
  url.pathname.startsWith("/api/store/") ||
  url.pathname.startsWith("/api/app-config/") ||
  url.pathname === "/health";

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/download")) return; // APK streaming + Range: leave alone
  if (url.pathname.startsWith("/api/admin")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put("/index.html", copy));
          return res;
        })
        .catch(async () => (await caches.match("/index.html")) || (await caches.match("/")))
    );
    return;
  }

  if (isCacheableApi(url)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(ASSET_CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request))
  );
});
