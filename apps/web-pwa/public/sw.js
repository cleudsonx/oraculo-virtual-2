// Service Worker PWA — NetworkOnly obrigatório para /v1/* e URLs assinadas do Cloudflare R2
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.pathname.startsWith("/v1/") ||
    url.hostname.endsWith(".r2.cloudflarestorage.com")
  ) {
    event.respondWith(fetch(event.request));
  }
});
