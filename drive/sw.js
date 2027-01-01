// NOVA HyperDrive: makes the app installable. Everything still comes from the network, so updates arrive at once;
// only when there's no signal at all does it fall back to the last copy of the page itself.
const PAGE = "nova-page";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.mode !== "navigate") return;                      // scripts, models, tiles, APIs: untouched
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(PAGE).then(k => k.put("page", c)); return r; })
    .catch(() => caches.open(PAGE).then(k => k.match("page")).then(r => r || Response.error())));
});
