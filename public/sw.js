// Offline support: static files cache-first, pages network-first with a saved copy as fallback.
const V = "genmeet-v5";
const STATIC = V + "-static";
const PAGES = V + "-pages";
const SHELL = ["/", "/login", "/signup", "/chat", "/me", "/courses", "/offline.html", "/icon.svg", "/icon-192.png", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => !x.startsWith(V)).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}
const timeout = (p, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error("timeout")), ms);
  p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
});

self.addEventListener("fetch", (e) => {
  const r = e.request;
  const u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;

  if (u.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|woff2?|webmanifest|jpg|jpeg|webp)$/.test(u.pathname)) {
    e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => {
      if (res.ok) { const cp = res.clone(); caches.open(STATIC).then((c) => c.put(r, cp)); }
      return res;
    })));
    return;
  }
  if (r.mode === "navigate") {
    e.respondWith(
      timeout(fetch(r), 4000)
        .then((res) => { if (res.ok) { const cp = res.clone(); caches.open(PAGES).then((c) => c.put(r, cp).then(() => trim(PAGES, 40))); } return res; })
        .catch(async () => (await caches.match(r)) || (await caches.match("/offline.html")) || new Response("Offline", { status: 503 }))
    );
  }
});

self.addEventListener("push", (e) => {
  let j = {};
  try { j = e.data ? e.data.json() : {}; } catch {}
  const d = j.data || j.notification || j;
  e.waitUntil(self.registration.showNotification(d.title || "GenMeet", {
    body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", tag: d.tag || "genmeet", data: { url: d.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => "focus" in x);
    if (c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return clients.openWindow(url);
  }));
});
