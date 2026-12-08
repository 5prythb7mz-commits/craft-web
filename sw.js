// Craft - service worker: usa i file scaricati quando non c'e' internet.
// Le pagine si chiedono prima alla rete (cosi' gli aggiornamenti arrivano),
// i file pesanti (.wasm, .js, immagini) prima alla copia salvata.
const CACHE = "craft-offline-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const rel = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  const pagina = req.mode === "navigate" || rel === "" || rel.endsWith("/") || rel.endsWith(".html") || rel === "files.json";

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const chiave = rel === "" || rel.endsWith("/") ? rel + "index.html" : rel;
    if (pagina) {
      try {
        const r = await fetch(req);
        if (r.ok && (await cache.match(chiave))) cache.put(chiave, r.clone());
        return r;
      } catch {
        return (await cache.match(chiave)) || Response.error();
      }
    }
    return (await cache.match(chiave)) || fetch(req);
  })());
});
