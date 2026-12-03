/* PowerOS ERP service worker.
   Caches ONLY public static assets (build files, icons) so the app shell loads faster and survives a dropped connection.
   Authenticated pages and API/server-action responses are never cached (they hold customer and financial data).
   When a page navigation fails offline, a small fallback page explains that queued sales will sync later. */
const STATIC = "poweros-static-v1";
const FALLBACK = new Response(
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font-family:system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem;text-align:center"><h1>You are offline</h1><p>PowerOS needs a connection to load this page. Sales already saved on this device will sync automatically when you are back online.</p><p><a href="/offline-sync">Check the offline queue</a></p></body>',
  { headers: { "Content-Type": "text/html; charset=utf-8" } },
);
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== STATIC).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || /^\/(icon-\d+\.png|favicon[^/]*|manifest\.json)$/.test(url.pathname)) {
    event.respondWith(caches.open(STATIC).then(async (c) => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res;
    }));
    return;
  }
  if (req.mode === "navigate") event.respondWith(fetch(req).catch(() => FALLBACK.clone()));
});

// Push notifications (title/body/url only; no customer or financial data is ever put in a push).
self.addEventListener("push", (event) => {
  let d = {}; try { d = event.data ? event.data.json() : {}; } catch (e) { /* ignore malformed */ }
  event.waitUntil(self.registration.showNotification(d.title || "PowerOS", { body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", data: { url: typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/" } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
