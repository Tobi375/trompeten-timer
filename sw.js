// Trompeten-Timer offline: sofort aus dem Cache, Updates im Hintergrund.
// Bei einer neuen Version die Zahl erhöhen, damit der alte Cache aufgeräumt wird.
const PREFIX = "trompeten-timer-";
const CACHE = PREFIX + "v2";
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]); // schwaches Netz blockiert nichts
const CORE = ["./", "index.html", "manifest.json", "apple-touch-icon.png", "icon-192.png", "icon-512.png"];
const FONT_CSS = "https://fonts.googleapis.com/css2?family=Outfit:wght@500;700&display=swap";

// Schriften sind ein Extra: Schlägt das Laden fehl, läuft die App mit der Systemschrift.
async function loadFonts(cache) {
  try {
    const res = await fetch(FONT_CSS);
    if (!res.ok) return;
    const css = await res.clone().text();
    const files = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]);
    await cache.addAll([...new Set(files)]);
    await cache.put(FONT_CSS, res);
  } catch {}
}

// Ergänzt fehlende Dateien, falls eine andere App auf derselben Domain den Cache gelöscht hat.
async function repair(cache) {
  for (const f of CORE) if (!(await cache.match(f, { ignoreVary: true }))) await cache.add(f).catch(() => {});
  if (!(await cache.match(FONT_CSS, { ignoreVary: true }))) await loadFonts(cache);
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE.map((f) => new Request(f, { cache: "reload" })));
    await loadFonts(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // Nur eigene alte Caches löschen, nicht die der anderen Apps auf tobi375.github.io.
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isFont = url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (url.origin !== location.origin && !isFont) return;
  const nav = req.mode === "navigate";
  const key = nav ? "index.html" : req;

  const work = (async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreVary: true });
    const update = async () => {
      const res = await fetch(req);
      if (res.ok) await cache.put(key, res.clone());
      return res;
    };
    if (!cached && isFont) return { res: (await withTimeout(update().catch(() => null), 2500)) || Response.error() };
    if (!cached) return { res: await update(), later: nav ? repair(cache) : null };
    if (isFont) return { res: cached };
    return { res: cached, later: update().then(() => nav && repair(cache)).catch(() => {}) };
  })();
  e.respondWith(work.then((w) => w.res));
  e.waitUntil(work.then((w) => w.later).catch(() => {}));
});
