/* Starfall service worker — offline shell only.
   Never caches API/model responses or anything carrying the user's key. */
const VERSION = "starfall-v18";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/boot-theme.js",
  "/mic-worklet.js",
  "/loader.webp?v=ba76f841",
  "/loader-static.webp?v=4b5543b5",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await cache.addAll(SHELL);
      // Precache the hashed JS/CSS the shell points at, so first offline open works.
      try {
        const html = await (await fetch("/index.html")).text();
        const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
        await cache.addAll([...new Set(assets)]);
      } catch { /* shell still cached; assets runtime-cache on next online load */ }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Only same-origin GETs. Model/MCP calls (cross-origin, POST, key-bearing) pass through untouched.
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (event.request.mode === "navigate") {
    // Network-first shell: a stale cached index kept serving old bundles
    // (and old bugs) for a full reload after every deploy. Cache is only
    // the offline fallback now.
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put("/index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  // Hashed build assets are immutable: cache-first, never revalidate.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })),
    );
    return;
  }

  // Icons/manifest/favicon: stale-while-revalidate.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});

self.addEventListener("push", (event) => {
  let data = { title: "Starfall", body: "Something needs you.", url: "/" };
  try { data = { ...data, ...event.data.json() }; } catch { /* plain push */ }
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body, icon: "/icons/icon-192.png", data: { url: data.url },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data?.url || "/"));
});

/* Auto sync wakeups: Background Sync (reconnect) + Periodic Background
   Sync (installed PWA). The worker cannot read the encrypted store, so
   it wakes open clients; if none are open, the queued jobs drain on
   next open — nothing is lost, sync is never manual. */
async function wakeClientsForSync() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: "starfall-auto-sync" });
}
self.addEventListener("sync", (event) => {
  if (event.tag === "starfall-auto-sync") event.waitUntil(wakeClientsForSync());
});
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "starfall-auto-sync-periodic") event.waitUntil(wakeClientsForSync());
});
