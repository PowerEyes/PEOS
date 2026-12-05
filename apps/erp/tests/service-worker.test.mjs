// Value: protects=service-worker push payload sanitization, notification-click navigation, static-cache and offline-fallback rules;
//   fails_when=an absolute URL in a push payload opens an external origin on notification click, or fetch starts caching cross-origin/non-GET responses;
//   why_new=sw.js only ever runs inside a browser; no existing test loads it (grep of apps/erp/tests = 0 hits);
//   seam=none; no_claim=real browser install/activate lifecycle and OS notification delivery stay behind PWA E2E.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const swPath = fileURLToPath(new URL("../../web/public/sw.js", import.meta.url));
const source = readFileSync(swPath, "utf8");
const ORIGIN = "https://shop.test";

function loadSw(fetchImpl) {
  const handlers = {};
  const cacheStore = new Map(); // cacheName -> Map(url -> Response)
  const state = { notifications: [], navigations: [], opened: [], claimed: 0, fetchCalls: 0 };
  const key = (req) => (typeof req === "string" ? req : req.url);
  const caches = {
    async keys() { return [...cacheStore.keys()]; },
    async delete(name) { return cacheStore.delete(name); },
    async open(name) {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      const m = cacheStore.get(name);
      return {
        async match(req) { return m.get(key(req)); },
        async put(req, res) { m.set(key(req), res); },
      };
    },
  };
  const openWindows = [];
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting() {},
    registration: {
      showNotification: async (title, opts) => { state.notifications.push({ title, opts }); },
    },
    clients: {
      claim: async () => { state.claimed++; },
      matchAll: async () => openWindows,
      openWindow: async (url) => { state.opened.push(url); return {}; },
    },
  };
  const fetch = async (req) => {
    state.fetchCalls++;
    return fetchImpl(req);
  };
  vm.runInNewContext(source, { self, caches, URL, Response, fetch, console }, { filename: swPath });
  return { handlers, state, cacheStore, openWindows };
}

function pushEvent(data) {
  const waited = [];
  const event = {
    data,
    waitUntil(p) { waited.push(p); },
  };
  return { event, waited };
}

test("push payloads sanitize the target URL and fall back when the payload is not JSON", async () => {
  const { handlers, state } = loadSw(() => { throw new Error("unused"); });

  // Valid JSON but an absolute URL: notification must deep-link inside the origin only.
  let { event, waited } = pushEvent({ json: () => ({ title: "Order shipped", body: "Order #42", url: "https://evil.test/phish" }) });
  handlers.push(event);
  await Promise.all(waited);
  assert.equal(state.notifications[0].title, "Order shipped");
  assert.equal(state.notifications[0].opts.data.url, "/");

  // Relative deep link is preserved.
  ({ event, waited } = pushEvent({ json: () => ({ title: "Hi", body: "b", url: "/orders/42" }) }));
  handlers.push(event);
  await Promise.all(waited);
  assert.equal(state.notifications[1].opts.data.url, "/orders/42");

  // Non-JSON payload: use the raw text as body under the default title.
  ({ event, waited } = pushEvent({ json: () => { throw new Error("bad json"); }, text: () => "plain text" }));
  handlers.push(event);
  await Promise.all(waited);
  assert.equal(state.notifications[2].title, "Power Eyes Opticals");
  assert.equal(state.notifications[2].opts.body, "plain text");
  assert.equal(state.notifications[2].opts.data.url, "/");

  // Missing payload entirely.
  ({ event, waited } = pushEvent(undefined));
  handlers.push(event);
  await Promise.all(waited);
  assert.equal(state.notifications[3].title, "Power Eyes Opticals");
  assert.equal(state.notifications[3].opts.body, "");
});

test("notificationclick focuses an open window and navigates it, or opens a new one", async () => {
  const { handlers, state, openWindows } = loadSw(() => { throw new Error("unused"); });

  // Existing window: close + navigate + focus.
  const client = {
    focused: false,
    focusedUrl: null,
    focus() { this.focused = true; return Promise.resolve(this); },
    navigate(url) { this.focusedUrl = url; return Promise.resolve(this); },
  };
  openWindows.push(client);
  let waited = [];
  handlers.notificationclick({
    notification: { close() {}, data: { url: "/orders/42" } },
    waitUntil(p) { waited.push(p); },
  });
  await Promise.all(waited);
  assert.equal(client.focusedUrl, "/orders/42");
  assert.equal(client.focused, true);
  assert.deepEqual(state.opened, []);

  // No open window: open one, defaulting to "/" when data is missing.
  openWindows.length = 0;
  waited = [];
  handlers.notificationclick({
    notification: { close() {}, data: null },
    waitUntil(p) { waited.push(p); },
  });
  await Promise.all(waited);
  assert.deepEqual(state.opened, ["/"]);
});

test("fetch caches same-origin static assets once and bypasses non-GET and cross-origin", async () => {
  const { handlers, state, cacheStore } = loadSw(async () => new Response("asset-v1"));
  const staticReq = { url: `${ORIGIN}/_next/static/chunk.js`, method: "GET", mode: "no-cors" };

  let ev = { request: staticReq, respondWith(p) { this.responded = p; } };
  handlers.fetch(ev);
  assert.ok(ev.responded, "static request must be handled");
  assert.equal((await ev.responded).status, 200);
  assert.equal(state.fetchCalls, 1);
  assert.ok(cacheStore.get("powereyes-static-v1").has(staticReq.url), "asset cached under the static cache");

  // Second request is served from cache without hitting the network.
  ev = { request: staticReq, respondWith(p) { this.responded = p; } };
  handlers.fetch(ev);
  assert.equal((await ev.responded).status, 200);
  assert.equal(state.fetchCalls, 1, "cache hit must not refetch");

  // Non-GET and cross-origin requests pass through untouched.
  ev = { request: { url: `${ORIGIN}/api/x`, method: "POST", mode: "cors" }, respondWith(p) { this.responded = p; } };
  handlers.fetch(ev);
  assert.equal(ev.responded, undefined);
  ev = { request: { url: "https://cdn.other/x.js", method: "GET", mode: "cors" }, respondWith(p) { this.responded = p; } };
  handlers.fetch(ev);
  assert.equal(ev.responded, undefined);
});

test("failed navigations fall back to the branded offline page", async () => {
  const { handlers } = loadSw(async (req) => {
    if (req.mode === "navigate") throw new Error("offline");
    return new Response("ok");
  });
  const ev = { request: { url: `${ORIGIN}/products/rb2140`, method: "GET", mode: "navigate" }, respondWith(p) { this.responded = p; } };
  handlers.fetch(ev);
  assert.ok(ev.responded, "navigation must be handled");
  const res = await ev.responded;
  const html = await res.text();
  assert.match(html, /You are offline/);
  assert.equal(res.headers.get("Content-Type"), "text/html; charset=utf-8");
});

test("activate drops stale caches and claims clients", async () => {
  const { handlers, state, cacheStore } = loadSw(() => { throw new Error("unused"); });
  cacheStore.set("powereyes-static-v0", new Map([["old", "stale"]]));
  cacheStore.set("powereyes-static-v1", new Map());
  const waited = [];
  handlers.activate({ waitUntil(p) { waited.push(p); } });
  await Promise.all(waited);
  assert.deepEqual([...cacheStore.keys()], ["powereyes-static-v1"]);
  assert.equal(state.claimed, 1);
});

// Value: protects=PWA install contract of apps/web/public/manifest.json (changed in this branch):
//   same-origin start/scope, installable icon set with files that actually exist, same-origin shortcuts;
//   fails_when=an icon/shortcut target is renamed or deleted so install or a shortcut silently 404s,
//   or start_url/scope drift off-origin;
//   why_new=no test reads manifest.json (0 hits in apps/erp/tests) and sw.js only caches it, never validates it;
//   seam=none; no_claim=browser beforeinstallprompt UX and OS install flow stay behind PWA E2E.
test("manifest.json keeps the PWA install contract and its icon files exist", () => {
  const webPublic = fileURLToPath(new URL("../../web/public/", import.meta.url));
  const manifest = JSON.parse(readFileSync(join(webPublic, "manifest.json"), "utf8"));

  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);

  // Chrome requires 192px + 512px icons (any + maskable) for installability.
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes("192x192"), "192x192 icon required");
  assert.ok(sizes.includes("512x512"), "512x512 icon required");
  assert.ok(manifest.icons.some((i) => String(i.purpose ?? "").includes("maskable")), "maskable icon required");
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\//, "icon src must be same-origin");
    assert.ok(existsSync(join(webPublic, icon.src)), `icon file missing: ${icon.src}`);
  }
  // sw.js caches icon-\d+.png by regex — the files it will try to cache must exist.
  assert.ok(existsSync(join(webPublic, "icon-192.png")));

  for (const s of manifest.shortcuts) {
    assert.ok(s.name && typeof s.name === "string", "shortcut needs a name");
    assert.match(s.url, /^\//, `shortcut must be same-origin: ${s.url}`);
  }
});
