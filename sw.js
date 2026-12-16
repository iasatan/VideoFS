const prefix = `videofs:${self.registration.scope}:`;
const version = `${prefix}7`;
const shell = [
  "./index.html", "./styles.css", "./app.js", "./movie.js", "./extractor.js", "./manifest.webmanifest",
  "./icon-192.png", "./icon-512.png", "./vendor/exifr.js",
];
const assets = new Set(shell.map((path) => new URL(path, self.registration.scope).href));
const entry = new URL("./index.html", self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) =>
    cache.addAll(shell.map((path) => new Request(path, { cache: "reload" })))
  ));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== version)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  const isEntry = event.request.mode === "navigate" &&
    (url.href === self.registration.scope || url.href === entry);
  if (!isEntry && !assets.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    return (await cache.match(isEntry ? entry : url.href)) ?? fetch(event.request);
  })());
});
