/* Power Eyes Opticals PWA Service Worker
   - Caches static assets (build files, icons, manifest) for fast repeat loads.
   - Provides a branded offline fallback page for navigation requests.
   - Handles Web Push notifications and notification click navigation. */

const STATIC_CACHE = "powereyes-static-v1";
const OFFLINE_FALLBACK = new Response(
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — Power Eyes Opticals</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0A2240;display:grid;place-items:center;min-height:100vh;margin:0;padding:1.5rem;text-align:center}.card{max-width:26rem;background:#fff;border-radius:1.25rem;padding:2rem;box-shadow:0 10px 25px rgba(10,34,64,.08)}h1{font-size:1.35rem;margin:.5rem 0}p{font-size:.92rem;color:#475569;line-height:1.5}button{margin-top:1rem;background:#0A2240;color:#fff;border:0;border-radius:9999px;padding:.65rem 1.4rem;font-weight:600;cursor:pointer}</style></head><body><div class="card"><div style="font-size:2.2rem">👓</div><h1>You are offline</h1><p>Please check your internet connection and try again to browse frames, track orders, or book an eye test.</p><button onclick="location.reload()">Try Again</button></div></body></html>',
  { headers: { "Content-Type": "text/html; charset=utf-8" } },
);

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (
    url.pathname.startsWith("/_next/static/") ||
    /^\/(icon-\d+\.png|apple-touch-icon\.png|favicon[^/]*|manifest\.json)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => OFFLINE_FALLBACK.clone()));
  }
});

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  const title = d.title || "Power Eyes Opticals";
  const targetUrl = typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: d.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: d.tag || "powereyes-notification",
      data: { url: targetUrl },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          if ("navigate" in client) client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
