// Cache the app shell so the page reloads without a network.
const SHELL = ["/", "/app.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("shell-v1").then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith("/api/")) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true })
      .then((cached) => cached ?? fetch(event.request)),
  );
});
