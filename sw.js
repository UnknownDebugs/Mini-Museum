// Offline: i-save ang app, mga larawan, at engine sa unang bukas
const CACHE = "scanner-v64";
const MINDAR = "https://cdn.jsdelivr.net/npm/mind-ar@1.2.1/dist/";
const ENGINE = "engine-mindar-1.2.1";
const LIB = ["mindar-image.prod.js", "controller-939e6d85.js", "ui-56ede774.js"].map(f => MINDAR + f);
const FILES = ["./", "index.html", "style.css", "story.css", "story.js", "script.js", "data.json"];
self.addEventListener("install", e => e.waitUntil((async () => {
    const engine = await caches.open(ENGINE);
    await Promise.all(LIB.map(async (u) => (await engine.match(u)) || engine.add(u)));
    const c = await caches.open(CACHE);
    const items = await (await fetch("data.json", { cache: "no-store" })).json();
    await Promise.allSettled([...FILES, ...new Set(items.flatMap(i => [i.image, i.frame].filter(Boolean)))].map(u => c.add(u)));
    await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
    for (const k of await caches.keys())
        if (k.startsWith("scanner-") && k !== CACHE)
            await caches.delete(k);
    await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
    if (e.request.method !== "GET" || e.request.headers.has("range"))
        return; // audio streaming: hayaan ang browser
    const local = new URL(e.request.url).origin === location.origin;
    e.respondWith((async () => {
        const c = await caches.open(e.request.url.startsWith(MINDAR) ? ENGINE : CACHE);
        const hit = await c.match(e.request, { ignoreVary: true });
        if (hit && !local)
            return hit; // library: galing cache agad
        try {
            const res = await fetch(e.request, local ? { cache: "no-cache" } : {}); // sariling files: bago muna kung may internet
            if (res.ok)
                c.put(e.request, res.clone());
            return res;
        }
        catch (err) {
            if (hit)
                return hit;
            throw err;
        }
    })());
});
