const LIB_URL = "https://cdn.jsdelivr.net/npm/mind-ar@1.2.1/dist/mindar-image.prod.js";
const $ = id => document.getElementById(id);
const video = $("video"), popupBtn = $("popupBtn"), guide = $("guide"), hintEl = $("hint"), sv = $("scanView"), intro = $("intro");
let items = [], controller = null, stream = null, running = false, currentIndex = -1, lostTimer = null, cachedBuffer = null;
let introOpen = true;
let ratioKey = "1:1", ratio = 1; // lapad / taas ng kahon
const DEFAULT_HINT = "<strong>Itapat ang larawan sa loob ng kahon</strong><span>Dapat buo itong kita.</span>";
const setHint = (html = DEFAULT_HINT) => { hintEl.innerHTML = html; };
/* ---------- library: i-preload sa background pagbukas ng page ---------- */
let libPromise = null;
function getLib() {
    if (!libPromise)
        libPromise = import(LIB_URL).catch(e => { libPromise = null; throw e; });
    return libPromise;
}
getLib().catch(() => { });
/* ---------- cache ng na-compile na targets (IndexedDB) ---------- */
const openDB = () => new Promise((res, rej) => {
    setTimeout(rej, 3000); // huwag maghintay sa naka-lock na cache
    const r = indexedDB.open("scanner-cache", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
});
async function idbGet(k) {
    try {
        const db = await openDB();
        return await new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    }
    catch {
        return undefined;
    }
}
async function idbSet(k, v) {
    try {
        const db = await openDB();
        await new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
    }
    catch { }
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
let beat = 0, targetsPromise = null, analyzePct = 0, engineReady = false, stage = "scanner library";
function watched(job) {
    return new Promise((res, rej) => {
        beat = Date.now();
        const iv = setInterval(() => {
            if (document.hidden)
                beat = Date.now();
            else if (Date.now() - beat > 40000) {
                clearInterval(iv);
                rej(new Error("stuck"));
            }
        }, 1000);
        job.then(res, rej).finally(() => clearInterval(iv));
    });
}
function prepareTargets(Compiler) {
    const once = () => watched(buildTargets(Compiler).then(async (buffer) => {
        items.forEach((_, i) => formOf(i)); // basahin ang hugis (oblong, puso, atbp.)
        await Promise.all(items.map(it => { var _a; return it.frame && ((_a = window.readFrame) === null || _a === void 0 ? void 0 : _a.call(window, it.frame)); }));
        return buffer;
    }));
    targetsPromise !== null && targetsPromise !== void 0 ? targetsPromise : (targetsPromise = once().catch(once).catch(once).catch(e => { targetsPromise = null; throw e; }));
    return targetsPromise;
}
let preloading = false;
async function preload() {
    if (preloading || engineReady)
        return;
    preloading = true;
    const status = { set textContent(t) { $("libStatus").textContent = t; const s = $("engineStatus"); if (s)
            s.textContent = t; } };
    try {
        status.textContent = "Ina-analyze ang mga larawan…";
        const lib = await watched(getLib()).catch(e => {
            // ang na-stuck na download ng engine ay naaayos lang ng reload (isang beses lang)
            if (navigator.onLine && !sessionStorage.getItem("retried")) {
                sessionStorage.setItem("retried", "1");
                location.reload();
            }
            throw e;
        });
        stage = "mga larawan";
        await prepareTargets(lib.Compiler);
        engineReady = true;
        status.textContent = "Handa na ang scanner";
        if (!running)
            setHint();
    }
    catch (e) {
        console.error(e);
        status.textContent = "Hindi natapos. I-tap dito para ulitin.";
        $("libStatus").onclick = preload;
    }
    finally {
        preloading = false;
    }
}
addEventListener("online", () => preload());
const RECT = [[0, 0], [1, 0], [1, 1], [0, 1]]; // buong larawan = eksaktong ratio nito
async function buildTargets(Compiler) {
    if (cachedBuffer)
        return cachedBuffer;
    items = await (await fetch("data.json", { cache: "no-store" })).json();
    setHint("Kinukuha ang mga larawan...");
    const blobs = await Promise.all(items.map(it => {
        var _a;
        return fetch(it.image, { signal: (_a = AbortSignal.timeout) === null || _a === void 0 ? void 0 : _a.call(AbortSignal, 30000) }).then(r => {
            if (!r.ok)
                throw new Error("Hindi mahanap ang file: " + it.image);
            return r.blob();
        });
    }));
    items.forEach((it, i) => { it.url = URL.createObjectURL(blobs[i]); });
    const scans = await Promise.all(items.map(it => {
        var _a;
        return fetch("scans/" + it.image.split("/").pop(), { signal: (_a = AbortSignal.timeout) === null || _a === void 0 ? void 0 : _a.call(AbortSignal, 4000) })
            .then(r => r.ok && /^image/.test(r.headers.get("content-type")) ? r.blob() : null).catch(() => null);
    }));
    items.forEach((it, i) => { it.scanned = !!scans[i]; });
    await Promise.all(items.map(async (it) => { it.img = await loadImg(it.url); }));
    const sig = "v10|" + items.map(i => i.image).join(",") + "|" + blobs.map((b, i) => { var _a; return ((_a = scans[i]) === null || _a === void 0 ? void 0 : _a.size) || b.size; }).join(",");
    const cached = /[?&]export/.test(location.search) ? null : await Promise.race([idbGet("targets"), new Promise(r => setTimeout(r, 4000))]);
    beat = Date.now();
    if (cached && cached.sig === sig) {
        cachedBuffer = cached.buffer;
        analyzePct = 100;
        return cachedBuffer;
    }
    const ready = /[?&]export/.test(location.search) ? null : await readyTargets(sig);
    if (ready) {
        cachedBuffer = ready;
        analyzePct = 100;
        await idbSet("targets", { sig, buffer: ready });
        return ready;
    }
    const imgs = await Promise.all(blobs.map(async (b, n) => {
        const img = await loadImg(URL.createObjectURL(scans[n] || b));
        const scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight)); // magaan para hindi ma-stuck sa phone
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        const g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height); // puti ang transparent
        g.drawImage(img, 0, 0, c.width, c.height);
        return loadImg(c.toDataURL("image/jpeg", 0.95));
    }));
    stage = "pag-analyze";
    const compiler = new Compiler();
    await compiler.compileImageTargets(imgs, p => {
        analyzePct = p;
        beat = Date.now();
        const s = $("engineStatus");
        if (s)
            s.textContent = `Ina-analyze… ${Math.round(p)}%`;
        $("libStatus").textContent = `Ina-analyze… ${Math.round(p)}%`;
        setHint(`Ina-analyze ang mga larawan... ${Math.round(p)}%`);
    });
    cachedBuffer = await compiler.exportData();
    await idbSet("targets", { sig, buffer: cachedBuffer });
    offerExport(sig, cachedBuffer);
    return cachedBuffer;
}
/* ================= GRID: pinch = laki ng grid lang, HINDI zoom ng camera =================
   Lahat ng galaw ay transform lang (walang layout/repaint kada frame) + smoothing sa rAF. */
const MM_PER_PX = 25.4 / 96; // CSS mm (approx. sukat sa screen)
const MIN_GRID = 120;
let W = 0, H = 0, cx = 0, cy = 0, BASE = 1, availH = 0; // viewport at pinakamalaking size ng grid
let cur = 0, target = 0, rafId = 0, lastT = 0;
const maxGrid = () => Math.min(W * 0.96, availH * ratio); // cur = lapad ng kahon
const defaultGrid = () => Math.min(W * 0.88, availH * 0.94 * ratio, 520);
const clamp = v => Math.min(BASE, Math.max(MIN_GRID, v));
const dimCv = $("dim"), dimCtx = dimCv.getContext("2d"), mmEl = $("mm");
function measure() {
    W = sv.clientWidth || innerWidth;
    H = sv.clientHeight || innerHeight;
    cx = W / 2;
    const top = hintEl.offsetTop + hintEl.offsetHeight + 46; // ilalim ng guide text + label ng mm
    availH = Math.max(120, H - top - 180); // 180 = toolbar + button
    cy = top + availH / 2;
    BASE = Math.max(MIN_GRID, Math.round(maxGrid()));
    guide.style.width = BASE + "px";
    guide.style.height = BASE / ratio + "px";
    if (dimCv.width !== W || dimCv.height !== H) {
        dimCv.width = W;
        dimCv.height = H;
    } // 1:1, mura at sapat (nasa ilalim ng puting guhit ang gilid)
}
// dim sa labas ng kahon, may rounded na butas na kapareho ng puting frame
function drawDim(L, T, S, V) {
    const r = Math.min(S, V) * 0.07;
    dimCtx.clearRect(0, 0, W, H);
    dimCtx.fillStyle = "rgba(0,0,0,.5)";
    dimCtx.beginPath();
    dimCtx.rect(0, 0, W, H);
    dimCtx.moveTo(L + r, T);
    dimCtx.arcTo(L + S, T, L + S, T + V, r);
    dimCtx.arcTo(L + S, T + V, L, T + V, r);
    dimCtx.arcTo(L, T + V, L, T, r);
    dimCtx.arcTo(L, T, L + S, T, r);
    dimCtx.closePath();
    dimCtx.fill("evenodd");
}
function render() {
    const half = cur / 2, h = cur / ratio, T = cy - h / 2;
    guide.style.transform = `translate3d(${cx - BASE / 2}px,${cy - BASE / ratio / 2}px,0) scale(${cur / BASE})`;
    drawDim(cx - half, T, cur, h);
    mmEl.style.transform = `translate3d(-50%,${Math.round(T) - 38}px,0)`;
    const mm = Math.round(cur * MM_PER_PX) + " mm";
    if (mmEl.textContent !== mm)
        mmEl.textContent = mm;
}
function tick(t) {
    const dt = Math.min(50, t - (lastT || t));
    lastT = t;
    cur += (target - cur) * (1 - Math.exp(-dt / 95)); // frame-rate independent na smoothing
    if (Math.abs(target - cur) < 0.15)
        cur = target;
    render();
    if (cur !== target)
        rafId = requestAnimationFrame(tick);
    else {
        rafId = 0;
        lastT = 0;
    }
}
const kick = () => { if (!rafId)
    rafId = requestAnimationFrame(tick); };
/* Habang nag-a-adjust ng grid, naka-pause ang scanning (para hindi mag-agawan sa main thread at maging smooth ang pinch).
   Awtomatikong tumutuloy ito ilang saglit pagkatapos bitawan ang daliri. */
let scanCanvas = null, pausedForAdjust = false, resumeTimer = 0;
function pauseScan() {
    clearTimeout(resumeTimer);
    if (pausedForAdjust || !controller)
        return;
    pausedForAdjust = true;
    clearDetection();
    try {
        controller.stopProcessVideo();
    }
    catch { }
}
function resumeScanSoon() {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
        if (!pausedForAdjust)
            return;
        pausedForAdjust = false;
        if (controller && scanCanvas && running)
            controller.processVideo(scanCanvas);
    }, 80);
}
let pinch = null, grip = null;
const fromCenter = t => { const b = sv.getBoundingClientRect(); return [Math.abs(t.clientX - b.left - cx), Math.abs(t.clientY - b.top - cy)]; };
const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
sv.addEventListener("touchstart", e => {
    if (introOpen)
        return;
    if (e.touches.length === 1 && !e.target.closest("button")) {
        const [x, y] = fromCenter(e.touches[0]);
        if (Math.hypot(x - cur / 2, y - cur / ratio / 2) < 40) {
            e.preventDefault();
            endMorph();
            target = cur;
            grip = { x, y, size: cur };
            pauseScan();
        }
    }
    if (e.touches.length === 2) {
        grip = null;
        e.preventDefault();
        endMorph();
        pinch = { d: dist(e.touches), size: target };
        pauseScan();
    }
}, { passive: false });
sv.addEventListener("touchmove", e => {
    if (introOpen)
        return;
    e.preventDefault(); // hindi gagalaw / magzo-zoom ang page
    if (e.touches.length === 1 && grip) {
        const [x, y] = fromCenter(e.touches[0]);
        target = clamp(grip.size + (x - grip.x) + (y - grip.y) * ratio);
        kick();
    }
    if (e.touches.length >= 2 && pinch) {
        pauseScan();
        target = clamp(pinch.size * dist(e.touches) / pinch.d);
        kick();
    }
}, { passive: false });
sv.addEventListener("touchend", e => { if (!e.touches.length)
    grip = null; if (e.touches.length < 2) {
    pinch = null;
    if (pausedForAdjust)
        resumeScanSoon();
} });
sv.addEventListener("touchcancel", () => { pinch = grip = null; if (pausedForAdjust)
    resumeScanSoon(); });
sv.addEventListener("wheel", e => { e.preventDefault(); endMorph(); pauseScan(); resumeScanSoon(); target = clamp(target * (e.deltaY < 0 ? 1.05 : 0.95)); kick(); }, { passive: false }); // laptop
["gesturestart", "gesturechange", "gestureend"].forEach(t => document.addEventListener(t, e => e.preventDefault())); // iOS Safari
function relayout() { measure(); target = clamp(target || defaultGrid()); cur = clamp(cur || target); render(); }
window.addEventListener("resize", relayout);
window.addEventListener("load", relayout);
measure();
cur = target = clamp(defaultGrid());
render();
/* ---------- kunin ang bahagi ng video na nasa loob ng guide box ---------- */
function cropRect() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const sc = Math.max(W / vw, H / vh); // object-fit: cover
    const ox = (W - vw * sc) / 2, oy = (H - vh * sc) / 2;
    let sx = (cx - cur / 2 - ox) / sc, sy = (cy - cur / ratio / 2 - oy) / sc;
    let sw = cur / sc, sh = cur / ratio / sc;
    sx = Math.max(0, sx);
    sy = Math.max(0, sy);
    sw = Math.min(sw, vw - sx);
    sh = Math.min(sh, vh - sy);
    return { sx, sy, sw, sh };
}
/* ================= SCANNER (hindi nagbago ang logic) ================= */
async function openCamera() {
    var _a;
    if (!((_a = navigator.mediaDevices) === null || _a === void 0 ? void 0 : _a.getUserMedia))
        throw Object.assign(new Error(), { name: "NoCameraAPI" });
    const tries = [{ facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }, { facingMode: "environment" }, true];
    let last;
    for (const video of tries) {
        try {
            return await navigator.mediaDevices.getUserMedia({ video, audio: false });
        }
        catch (e) {
            last = e;
            if (e.name === "NotAllowedError" || e.name === "SecurityError")
                break;
        }
    }
    throw last;
}
function cameraMessage(e) {
    if (!window.isSecureContext)
        return "Kailangan ng https:// na link para gumana ang camera.";
    if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|TikTok|Line\/|; wv\)/i.test(navigator.userAgent))
        return "Hinaharang ng browser sa loob ng app ang camera. Pindutin ang menu at piliin ang Open in Safari o Chrome.";
    if ((e === null || e === void 0 ? void 0 : e.name) === "NoCameraAPI")
        return "Hindi kaya ng browser na ito ang camera. Buksan sa Safari o Chrome, o i-update ang phone.";
    if ((e === null || e === void 0 ? void 0 : e.name) === "NotAllowedError")
        return "Hindi pinayagan ang camera. Payagan ito sa settings ng browser, tapos subukan ulit.";
    if ((e === null || e === void 0 ? void 0 : e.name) === "NotReadableError")
        return "Ginagamit ng ibang app ang camera. Isara iyon, tapos subukan ulit.";
    return (e === null || e === void 0 ? void 0 : e.message) || String(e);
}
async function startScanner() {
    const mine = visit;
    hideError();
    guide.classList.add("loading");
    setHint("Binubuksan ang camera...");
    try {
        const opened = await openCamera();
        if (mine !== visit) return opened.getTracks().forEach(t => t.stop());
        stream = opened;
        video.muted = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("webkit-playsinline", "");
        video.srcObject = stream;
        if (video.readyState < 1)
            await new Promise(r => video.onloadedmetadata = r);
        // may mga phone na humihingi muna ng tap bago gumalaw ang video (hal. low power mode)
        await video.play().catch(() => document.addEventListener("pointerdown", () => video.play(), { once: true }));
        checkFlash();
        setHint("Dina-download ang scanner engine...");
        const slow = setTimeout(() => setHint("Mabagal ang internet, hintay lang po.<br>Isang beses lang ito, pagkatapos ay naka-save na."), 6000);
        const lib = await getLib();
        clearTimeout(slow);
        const buffer = await prepareTargets(lib.Compiler);
        if (mine !== visit) return;
        // Cropped processing canvas: ang loob lang ng guide box ang ina-analyze
        const rect = cropRect();
        const cw = 512, ch = cw; // mas magaan iproseso kada frame
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        const probe = document.createElement("canvas");
        probe.width = 16;
        probe.height = 16;
        const pctx = probe.getContext("2d", { willReadFrequently: true });
        let boost = 1, frame = 0, lastDraw = 0;
        function draw(t = 0) {
            if (!running)
                return;
            if (t - lastDraw < 33 || !$("fullView").classList.contains("hidden")) {
                requestAnimationFrame(draw);
                return;
            }
            lastDraw = t;
            if (pausedForAdjust || !$("fullView").classList.contains("hidden")) {
                requestAnimationFrame(draw);
                return;
            }
            const r = cropRect();
            if (frame++ % 20 === 0) {
                pctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, 0, 0, 16, 16);
                const d = pctx.getImageData(0, 0, 16, 16).data;
                let sum = 0;
                for (let i = 0; i < d.length; i += 4)
                    sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
                let white = 0;
                for (let i = 0; i < d.length; i += 4)
                    if (d[i] > 244 && d[i + 1] > 244 && d[i + 2] > 244)
                        white++;
                screenGuide(sum / (d.length / 4), white / (d.length / 4));
                boost = Math.max(1, Math.min(2.5, 120 / ((sum / (d.length / 4)) || 1)));
            }
            const k = Math.min(cw / r.sw, ch / r.sh), dw = r.sw * k, dh = r.sh * k;
            ctx.filter = "none";
            ctx.fillStyle = "#000";
            ctx.fillRect(0, 0, cw, ch);
            if (boost > 1.15)
                ctx.filter = `brightness(${boost.toFixed(2)}) contrast(1.15)`; // madilim lang pinapaliwanag
            ctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
            requestAnimationFrame(draw);
        }
        scanCanvas = canvas;
        running = true;
        draw();
        controller = new lib.Controller({
            inputWidth: cw, inputHeight: ch,
            maxTrack: 1, warmupTolerance: 2, missTolerance: 5, filterMinCF: 0.001, filterBeta: 1000,
            onUpdate: onUpdate
        });
        ({ dimensions: dims } = await controller.addImageTargetsFromBuffer(buffer));
        if (mine !== visit) return;
        await controller.dummyRun(canvas);
        if (mine !== visit) return;
        controller.processVideo(canvas);
        guide.classList.remove("loading");
        setHint();
    }
    catch (e) {
        if (mine !== visit) return;
        console.error(e);
        teardown();
        showError(cameraMessage(e));
    }
}
const trace = $("trace"), shapes = [...trace.querySelectorAll("polygon")];
let dims = [], shown = null, goal = null, traceRaf = 0, traceT = 0, lastFx = 0, audio = null;
function beep() {
    if (!audio)
        return;
    [880, 1320].forEach((f, i) => {
        const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + i * 0.09;
        o.frequency.value = f;
        o.connect(v);
        v.connect(audio.destination);
        v.gain.setValueAtTime(0.0001, t);
        v.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
        v.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.start(t);
        o.stop(t + 0.18);
    });
}
function unlockAudio() {
    audio !== null && audio !== void 0 ? audio : (audio = new (window.AudioContext || window.webkitAudioContext)());
    audio.resume();
}
// apat na kanto ng larawan: larawan -> processing canvas -> camera -> screen
function corners(data) {
    const dim = dims[data.targetIndex];
    if (!dim || !scanCanvas)
        return null;
    const P = controller.getProjectionMatrix(), M = data.worldMatrix, [w, h] = dim;
    const r = cropRect(), cw = scanCanvas.width, ch = scanCanvas.height;
    const k = Math.min(cw / r.sw, ch / r.sh), padX = (cw - r.sw * k) / 2, padY = (ch - r.sh * k) / 2, z = cur / r.sw;
    const project = (u, v) => {
        const x = u * w, y = (1 - v) * h; // pataas ang y sa MindAR
        const e = [0, 1, 2, 3].map(i => M[i] * x + M[4 + i] * y + M[12 + i]);
        const c = [0, 1, 3].map(i => P[i] * e[0] + P[4 + i] * e[1] + P[8 + i] * e[2] + P[12 + i] * e[3]);
        const px = (c[0] / c[2] + 1) / 2 * cw, py = (1 - c[1] / c[2]) / 2 * ch;
        return [cx - cur / 2 + (px - padX) / k * z, cy - cur / ratio / 2 + (py - padY) / k * z];
    };
    // outline = hugis ng frame + tracking ng larawan; hindi na kumakapit sa tao o bagay sa loob nito
    fitIndex = data.targetIndex;
    fitBtn.style.display = "block";
    const shape = defaultOutline(fitIndex);
    window.quad = { at: performance.now(), shape, pts: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => project(u, v)) };
    return shape.map(([u, v]) => project(u, v));
}
/* ---------- LIVE na hugis: alin sa buong larawan ang talagang nakikita ng camera? ---------- */
const MARGIN = 0.1;
let live = { index: -1 }, lastScan = 0;
const lives = new Map();
const snap = document.createElement("canvas"), snapCtx = snap.getContext("2d", { willReadFrequently: true });
function analyze(project, index) {
    var _a, _b;
    if (!video.videoWidth)
        return;
    if (live.index !== index)
        live = { index, outline: null, t: 0, tries: 0 };
    const now = performance.now();
    if (live.done || now - live.t < 120 || (!live.hit && live.tries > 8))
        return; // isa-isa, para walang lag
    lastScan = now;
    const img = (_a = items[index]) === null || _a === void 0 ? void 0 : _a.img;
    if (!img)
        return;
    const M = MARGIN, S = 1 + 2 * M; // kasama ang paligid sa labas ng buong larawan
    const k = 144 / Math.max(img.naturalWidth, img.naturalHeight);
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const vw = video.videoWidth, vh = video.videoHeight, sw = 480, sh = Math.round(480 * vh / vw);
    snap.width = sw;
    snap.height = sh;
    if (guideState === "dark")
        snapCtx.filter = "brightness(1.8) contrast(1.2)";
    snapCtx.drawImage(video, 0, 0, sw, sh);
    const d = snapCtx.getImageData(0, 0, sw, sh).data;
    const sc = Math.max(W / vw, H / vh), ox = (W - vw * sc) / 2, oy = (H - vh * sc) / 2;
    const cam = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
            const [X, Y] = project((i + 0.5) / w * S - M, (j + 0.5) / h * S - M);
            const x = Math.floor((X - ox) / sc * sw / vw), y = Math.floor((Y - oy) / sc * sh / vh);
            if (x < 0 || y < 0 || x >= sw || y >= sh)
                continue;
            const a = (j * w + i) * 4, b = (y * sw + x) * 4;
            cam[a] = d[b];
            cam[a + 1] = d[b + 1];
            cam[a + 2] = d[b + 2];
            cam[a + 3] = 255;
        }
    const form = formOf(index);
    if (!form)
        return;
    const hit = findShape(cam, w, h, live.hit, form);
    if (hit) {
        live.hit = hit;
        const seen = (_b = live.all) !== null && _b !== void 0 ? _b : (live.all = []);
        seen.push(hit.p);
        if (seen.length > 5)
            seen.shift();
        const mid = [0, 1, 2, 3].map(k => seen.map(p => p[k]).sort((a, b) => a - b)[seen.length >> 1]); // hindi nadadala ng isang maling basa
        live.done = seen.length >= 5;
        const next = outlineOf({ p: mid }, form, w, h).map(([u, v]) => [u * S - M, v * S - M]);
        live.outline = live.outline ? next.map((p, i) => [(p[0] + live.outline[i][0]) / 2, (p[1] + live.outline[i][1]) / 2]) : next;
    }
    else if (!live.outline && ++live.tries > 4)
        live.outline = defaultOutline(index);
    live.t = performance.now();
}
// HUGIS: kilalang mga porma ang itinatapat sa mga gilid, kaya hindi sumusunod sa subject
function resample(v, N) {
    const L = v.map((p, i) => Math.hypot(v[(i + 1) % v.length][0] - p[0], v[(i + 1) % v.length][1] - p[1]));
    const total = L.reduce((a, b) => a + b, 0);
    let i = 0, acc = 0;
    return Array.from({ length: N }, (_, k) => {
        const d = (k + 0.5) / N * total;
        while (acc + L[i] < d)
            acc += L[i++];
        const p = v[i], q = v[(i + 1) % v.length], t = (d - acc) / L[i], len = L[i] || 1;
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, (q[1] - p[1]) / len, (p[0] - q[0]) / len];
    });
}
// hugis ng butas ng frame (oblong, fatsquare, fitsquare, heart) ng bawat larawan
var HEART; // reserbang hugis-puso
function makeHeart() {
    const v = Array.from({ length: 96 }, (_, k) => {
        const t = k / 96 * Math.PI * 2;
        return [Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) / 14.5];
    });
    return { fit: v, draw: v, asp: 1.1 };
}
function formOf(i) {
    HEART !== null && HEART !== void 0 ? HEART : (HEART = makeHeart());
    const it = items[i];
    if (it && it.form === undefined && it.frame && window.readFrame) {
        it.form = null;
        window.readFrame(it.frame).then(f => {
            if (!f) {
                it.tries = (it.tries || 0) + 1;
                if (it.tries < 3)
                    it.form = undefined;
                return;
            }
            const v = f.p.map(([u, w]) => [u * 2 - 1, w * 2 - 1]);
            it.form = { fit: resample(v, 72), draw: resample(v, 96), asp: f.ratio * f.w / f.h };
        }).catch(() => { });
    }
    return (it === null || it === void 0 ? void 0 : it.form) || (/heart/i.test((it === null || it === void 0 ? void 0 : it.frame) || "") ? HEART : it === null || it === void 0 ? void 0 : it.form);
}
function defaultOutline(i) {
    var _a, _b, _c;
    const f = formOf(i), img = (_a = items[i]) === null || _a === void 0 ? void 0 : _a.img, box = savedBox(i) || (((_b = items[i]) === null || _b === void 0 ? void 0 : _b.scanned) ? [0, 0, 1, 1] : (_c = items[i]) === null || _c === void 0 ? void 0 : _c.box);
    if (f && box)
        return f.draw.map(([x, y]) => [box[0] + (x + 1) / 2 * box[2], box[1] + (y + 1) / 2 * box[3]]);
    if (!f || !img)
        return RECT96;
    const r = f.asp / (img.naturalWidth / img.naturalHeight), du = Math.min(1, r), dv = Math.min(1, 1 / r);
    return f.draw.map(([x, y]) => [0.5 + x * du / 2, 0.5 + y * dv / 2]);
}
const LO = (MARGIN - 0.025) / (1 + 2 * MARGIN); // 2.5% lang na palugit lampas sa larawan
function findShape(cam, w, h, prev, form) {
    const n = w * h, rim = [];
    for (let p = 0; p < n; p++)
        if ((p < w || p >= n - w || p % w < 1 || p % w === w - 1) && cam[p * 4 + 3])
            rim.push(p);
    if (rim.length < w + h)
        return null;
    const bg = [0, 1, 2].map(c => rim.map(p => cam[p * 4 + c]).sort((a, b) => a - b)[rim.length >> 1]);
    const mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n), isBg = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
            const p = y * w + x, i = p * 4;
            isBg[p] = Math.hypot(cam[i] - bg[0], cam[i + 1] - bg[1], cam[i + 2] - bg[2]) < 40 ? 1 : 0;
            for (let c = 0; c < 3; c++) {
                const a = cam[i + 4 + c] - cam[i - 4 + c], b = cam[i + w * 4 + c] - cam[i - w * 4 + c];
                const m = Math.sqrt(a * a + b * b);
                if (m > mag[p]) {
                    mag[p] = m;
                    gx[p] = a;
                    gy[p] = b;
                }
            }
        }
    const at = (x, y) => x >= 1 && y >= 1 && x < w - 1 && y < h - 1 ? (y | 0) * w + (x | 0) : -1;
    const score = ([cx, cy, a, b], skip = 1) => {
        if (Math.abs(a / b / form.asp - 1) > 0.12)
            return 0; // hindi puwedeng mabago ang proporsiyon
        if (a < w * 0.1 || b < h * 0.1 || cx - a < w * LO || cx + a > w * (1 - LO) || cy - b < h * LO || cy + b > h * (1 - LO))
            return 0;
        let edge = 0, out = 0;
        const fit = form.fit;
        for (let k = 0; k < 72; k += skip) {
            const f = fit[k], nx = f[2] / a, ny = f[3] / b, x = cx + f[0] * a, y = cy + f[1] * b, l = Math.sqrt(nx * nx + ny * ny), ex = nx / l, ey = ny / l;
            let best = 0;
            for (let o = -1; o <= 1; o++) {
                const p = at(x + ex * o, y + ey * o);
                if (p < 0)
                    continue;
                const along = Math.abs(gx[p] * ex + gy[p] * ey);
                if (along > 0.7 * mag[p])
                    best = Math.max(best, Math.min(1, along / 30));
            }
            edge += best;
            const q = at(x + ex * 3, y + ey * 3);
            out += q < 0 ? 0 : isBg[q]; // labas ng tunay na gilid = paligid
        }
        return (edge * 0.6 + out * 0.4) / Math.ceil(72 / skip) + 0.03 * (a * b) / (w * h);
    };
    const climb = (p, v, step) => {
        for (; step >= 0.5; step /= 2)
            for (let moved = true, n = 0; moved && n < 12; n++) {
                moved = false;
                for (let k = 0; k < 4; k++)
                    for (const d of [-step, step]) {
                        const q = p.slice();
                        q[k] += d;
                        const t = score(q);
                        if (t > v) {
                            v = t;
                            p = q;
                            moved = true;
                        }
                    }
            }
        return { p, v };
    };
    if (prev) {
        const r = climb(prev.p, score(prev.p), 2);
        if (r.v > 0.72)
            return r;
    }
    const top = [];
    for (let fa = 0.18; fa <= 0.45; fa += 0.03)
        for (let dx = -0.135; dx <= 0.136; dx += 0.045)
            for (let dy = -0.135; dy <= 0.136; dy += 0.045) {
                const p = [w * (0.5 + dx), h * (0.5 + dy), w * fa, w * fa / form.asp], v = score(p, 3);
                if (top.length < 3 || v > top[2].v) {
                    top.push({ p, v });
                    top.sort((m, n) => n.v - m.v);
                    top.length = Math.min(top.length, 3);
                }
            }
    let best = { v: 0 };
    for (const c of top) {
        const r = climb(c.p, score(c.p), 2);
        if (r.v > best.v)
            best = r;
    }
    return best.v > 0.6 ? best : null;
}
const outlineOf = ({ p: [cx, cy, a, b] }, form, w, h) => form.draw.map(([x, y]) => [(cx + x * a) / w, (cy + y * b) / h]);
// buong larawan, 96 puntos din para makinis ang paglipat
const RECT96 = Array.from({ length: 96 }, (_, i) => {
    const t = i / 96 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), r = 0.5 / Math.max(Math.abs(c), Math.abs(s));
    return [0.5 + c * r, 0.5 + s * r];
});
// tanggihan ang maling tama: sobrang liit, baluktot, o nasa labas ng kahon
function validQuad(p) {
    if (!p || p.some(q => !q.every(Number.isFinite)))
        return false;
    let area = 0, pos = 0, neg = 0;
    p.forEach((a, i) => {
        const b = p[(i + 1) % 4], c = p[(i + 2) % 4];
        area += a[0] * b[1] - b[0] * a[1];
        (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0 ? pos++ : neg++;
    });
    const mx = p.reduce((s, q) => s + q[0], 0) / 4, my = p.reduce((s, q) => s + q[1], 0) / 4;
    return (!pos || !neg) && Math.abs(area) / 2 > cur * (cur / ratio) * 0.04
        && Math.abs(mx - cx) < cur / 2 && Math.abs(my - cy) < cur / ratio / 2;
}
function follow(t) {
    const k = 1 - Math.exp(-Math.min(50, t - (traceT || t - 16)) / 16);
    traceT = t;
    if (shown.length !== goal.length)
        shown = goal;
    shown = shown.map((p, i) => [p[0] + (goal[i][0] - p[0]) * k, p[1] + (goal[i][1] - p[1]) * k]);
    const str = shown.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ");
    shapes.forEach(el => el.setAttribute("points", str));
    trace.querySelector(".lock").setAttribute("d", (shown.length !== 4 ? [] : shown).map((p, i) => {
        const at = q => (p[0] + (q[0] - p[0]) * 0.14) + " " + (p[1] + (q[1] - p[1]) * 0.14);
        return `M${at(shown[(i + 3) % 4])}L${p[0]} ${p[1]}L${at(shown[(i + 1) % 4])}`;
    }).join(""));
    traceRaf = trace.classList.contains("on") ? requestAnimationFrame(follow) : 0;
}
function showTrace(pts) {
    var _a;
    if (!pts)
        return;
    goal = pts;
    if (trace.classList.contains("on"))
        return;
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    shown = pts.map(([x, y]) => [mx + (x - mx) * 1.05, my + (y - my) * 1.05]); // kumakapit papasok sa hugis
    trace.classList.add("on");
    cancelAnimationFrame(traceRaf);
    traceT = 0;
    traceRaf = requestAnimationFrame(follow);
    if (performance.now() - lastFx > 900) {
        lastFx = performance.now();
        beep();
        (_a = navigator.vibrate) === null || _a === void 0 ? void 0 : _a.call(navigator, 30);
    }
}
const hideTrace = () => trace.classList.remove("on");
const found = new Map(), seen = new Map(); // targetIndex -> { t: huling nakita, pts: kanto sa screen }
const NS = "http://www.w3.org/2000/svg", multi = document.createElementNS(NS, "svg");
multi.id = "multi";
trace.after(multi);
// isang kulay orange na outline kada larawan; pindutin ang mismong larawan para buksan
let btnTimer = 0;
function renderTray() {
    const many = found.size > 1;
    if (found.size) {
        clearTimeout(btnTimer);
        btnTimer = 0;
        popupBtn.classList.toggle("hidden", found.size > 1);
    }
    else if (!btnTimer)
        btnTimer = setTimeout(() => { btnTimer = 0; currentIndex = -1; popupBtn.classList.add("hidden"); }, 300);
    trace.style.display = many ? "none" : "";
    const key = many ? found.size : 0;
    if (many && key !== +multi.dataset.n)
        setHint("<strong>Pindutin ang larawang gusto mo</strong><span>" + found.size + " ang na-detect.</span>");
    multi.dataset.n = key;
    [...multi.children].forEach(p => { if (!many || !found.has(+p.dataset.i))
        p.remove(); });
    if (!many)
        return;
    found.forEach(({ pts }, i) => {
        let p = multi.querySelector(`[data-i="${i}"]`);
        if (!p) {
            p = document.createElementNS(NS, "polygon");
            p.dataset.i = i;
            p.onclick = () => { currentIndex = i; popupBtn.onclick(); };
            multi.append(p);
        }
        if (pts)
            p.setAttribute("points", pts.join(" "));
    });
}
function clearDetection() {
    found.clear();
    renderTray();
    window.quad = null;
    hideTrace();
    guide.classList.remove("found");
}
// bantay: alisin ang mga hindi na nakikita
function overlap(a, b) {
    const box = p => { const x = p.map(q => q[0]), y = p.map(q => q[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
    const [p, q] = [box(a), box(b)], area = r => (r[2] - r[0]) * (r[3] - r[1]);
    const w = Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])), h = Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
    return w * h / (Math.min(area(p), area(q)) || 1);
}
function drop(i) {
    if (!found.delete(i))
        return;
    if (!found.size)
        return clearDetection();
    if (found.size === 1)
        setHint();
    if (!found.has(currentIndex)) {
        currentIndex = found.keys().next().value;
        hideTrace();
    }
    renderTray();
}
setInterval(() => found.forEach((f, i) => { if (performance.now() - f.t > 220)
    drop(i); }), 60);
function onUpdate(data) {
    var _a;
    if (data.type !== "updateMatrix")
        return;
    if (pausedForAdjust || !$("fullView").classList.contains("hidden"))
        return;
    const i = data.targetIndex;
    if (!data.worldMatrix)
        return drop(i);
    const isNew = !found.has(i), pts = corners(data);
    if (!pts || !validQuad(window.quad.pts))
        return drop(i);
    if (isNew && pts && [...found.values()].some(f => f.pts && overlap(f.pts, pts) > 0.4))
        return; // iisang larawan, huwag bilangin nang doble
    found.set(i, { t: performance.now(), pts, quad: window.quad.pts, shape: window.quad.shape });
    seen.set(i, found.get(i));
    if (!found.has(currentIndex))
        currentIndex = i;
    if (found.size === 1)
        showTrace(pts);
    if (isNew) {
        guide.classList.add("found");
        if (found.size > 1)
            (_a = navigator.vibrate) === null || _a === void 0 ? void 0 : _a.call(navigator, 30);
    }
    renderTray();
}
function teardown() {
    running = false;
    clearTimeout(resumeTimer);
    pausedForAdjust = false;
    scanCanvas = null;
    clearTimeout(lostTimer);
    if (controller) {
        try {
            controller.stopProcessVideo();
        }
        catch { }
        controller = null;
    }
    if (stream) {
        stream.getTracks().forEach(t => t.stop());
        stream = null;
    }
    video.srcObject = null;
    setFlashUI(false);
    flashBtn.disabled = false;
    currentIndex = -1;
    found.clear();
    lives.clear();
    renderTray();
    hideTrace();
    guide.classList.remove("found", "loading");
    showCoach(guideState = "");
    missSince = 0;
    popupBtn.classList.add("hidden");
}
/* ================= OPTIONS: flash, ratio, grid ================= */
const flashBtn = $("flashBtn"), ratioBtn = $("ratioBtn"), gridBtn = $("gridBtn"), ratioMenu = $("ratioMenu");
const ratioOptions = [...ratioMenu.querySelectorAll("[data-ratio]")];
const save = (k, v) => { try {
    localStorage.setItem(k, v);
}
catch { } };
const load = k => { try {
    return localStorage.getItem(k);
}
catch {
    return null;
} };
let flashOn = false;
function setFlashUI(on) {
    flashOn = on;
    flashBtn.setAttribute("aria-pressed", on);
    flashBtn.querySelector("span").textContent = on ? "Flash on" : "Flash off";
}
const videoTrack = () => stream && stream.getVideoTracks()[0];
function checkFlash() {
    const t = videoTrack(), ok = !!(t && t.getCapabilities && t.getCapabilities().torch);
    flashBtn.disabled = !ok;
    if (!ok)
        flashBtn.querySelector("span").textContent = "Walang flash";
}
flashBtn.onclick = async () => {
    const t = videoTrack();
    if (!t)
        return; // bukas dapat ang camera
    try {
        await t.applyConstraints({ advanced: [{ torch: !flashOn }] });
        setFlashUI(!flashOn);
    }
    catch {
        flashBtn.disabled = true;
        flashBtn.querySelector("span").textContent = "Walang flash";
    }
};
function applyShape() {
    const hv = 100 / ratio, svg = guide.querySelector("svg");
    svg.setAttribute("viewBox", `0 0 100 ${hv}`);
    svg.querySelectorAll(".frame").forEach(f => { f.setAttribute("height", hv); f.setAttribute("rx", 7 * Math.min(1, 1 / ratio)); });
    svg.querySelectorAll(".lines line").forEach((l, i) => {
        if (i < 2)
            l.setAttribute("y2", hv);
        else {
            const y = hv * (i - 1) / 3;
            l.setAttribute("y1", y);
            l.setAttribute("y2", y);
        }
    });
}
/* morph: unti-unting binabago ang hugis at laki. Hiwalay ito sa smoothing ng pinch. */
const MORPH_MS = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420;
let morphId = 0, morphTo = 1;
function morphFrame(r, size) {
    ratio = r;
    applyShape();
    measure();
    cur = target = size !== null && size !== void 0 ? size : clamp(defaultGrid());
    render();
}
function endMorph() {
    if (!morphId)
        return;
    cancelAnimationFrame(morphId);
    morphId = 0;
    morphFrame(morphTo);
}
function morph(to, animate) {
    cancelAnimationFrame(morphId);
    morphId = 0;
    cancelAnimationFrame(rafId);
    rafId = 0;
    lastT = 0;
    const from = ratio, size0 = cur;
    morphTo = to;
    morphFrame(to); // alamin ang huling laki
    const size1 = cur;
    if (!animate || !MORPH_MS)
        return;
    morphFrame(from, size0); // balik sa simula bago i-paint
    pauseScan();
    let t0;
    const step = t => {
        t0 !== null && t0 !== void 0 ? t0 : (t0 = t);
        const p = Math.min(1, (t - t0) / MORPH_MS);
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        morphFrame(from + (to - from) * e, size0 + (size1 - size0) * e);
        if (p < 1)
            morphId = requestAnimationFrame(step);
        else {
            morphId = 0;
            resumeScanSoon();
        }
    };
    morphId = requestAnimationFrame(step);
}
function setRatio(key, animate = true) {
    const btn = ratioOptions.find(b => b.dataset.ratio === key);
    if (!btn)
        return;
    const [a, b] = key.split(":").map(Number);
    ratioKey = key;
    ratioOptions.forEach(o => o.setAttribute("aria-pressed", o === btn));
    ratioBtn.querySelector("span").textContent = "Ratio " + btn.textContent;
    morph(key === "4:2" ? 9 / 16 : key === "16:9" ? a / b : Math.min(a, b) / Math.max(a, b), animate); // patayo ang 3:2 at 4:2
    save("ratio", ratioKey);
}
const showMenu = open => { ratioMenu.classList.toggle("hidden", !open); ratioBtn.setAttribute("aria-expanded", open); };
ratioBtn.onclick = () => showMenu(ratioMenu.classList.contains("hidden"));
ratioOptions.forEach(o => o.onclick = () => { setRatio(o.dataset.ratio); showMenu(false); });
document.addEventListener("pointerdown", e => { if (!ratioMenu.contains(e.target) && !ratioBtn.contains(e.target))
    showMenu(false); });
function setGrid(on) {
    guide.classList.toggle("nogrid", !on);
    gridBtn.setAttribute("aria-pressed", on);
    gridBtn.querySelector("span").textContent = on ? "Grid on" : "Grid off";
    save("grid", on ? "1" : "0");
}
gridBtn.onclick = () => setGrid(guide.classList.contains("nogrid"));
setGrid(load("grid") !== "0");
setRatio("1:1", false);
/* ================= INTRO / ERROR ================= */
function openIntro() { introOpen = true; intro.classList.remove("hidden", "leaving"); }
function showError(msg) { $("errorMsg").textContent = msg; $("errorBox").classList.remove("hidden"); setHint(); }
function hideError() { $("errorBox").classList.add("hidden"); }
$("introBtn").onclick = () => {
    unlockAudio();
    introOpen = false;
    intro.classList.add("leaving");
    const card = intro.querySelector(".card"), b = card.getBoundingClientRect(); // lumiliit papunta sa kahon
    const fly = card.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${cx - b.left - b.width / 2}px,${cy - b.top - b.height / 2}px) scale(${cur / b.width},${cur / ratio / b.height})`, opacity: 0 }], { duration: calm ? 1 : 550, easing: "cubic-bezier(.7,0,.2,1)", fill: "forwards" });
    sv.classList.add("enter");
    setTimeout(() => { intro.classList.add("hidden"); fly.cancel(); }, 560);
    setTimeout(() => sv.classList.remove("enter"), 1400);
    startScanner(); // dito humihingi ng camera permission
};
$("closeScan").onclick = () => { teardown(); hideError(); setHint(); openIntro(); };
$("retryBtn").onclick = () => { teardown(); startScanner(); };
popupBtn.onclick = () => {
    showCoach(guideState = "");
    const it = items[currentIndex];
    if (!it)
        return;
    const img = $("fullImg"), note = $("imgNote");
    note.textContent = "Binubuksan ang larawan…";
    note.classList.remove("hidden");
    img.classList.add("wait");
    img.onload = () => { img.classList.remove("wait"); note.classList.add("hidden"); };
    img.onerror = () => { note.textContent = "Hindi mabuksan ang larawan: " + it.image; };
    img.removeAttribute("src");
    img.alt = it.title;
    img.src = it.url || it.image;
    const shown = img.decode().catch(() => { });
    $("fullTitle").textContent = it.title;
    $("fullDesc").textContent = it.description;
    Promise.race([shown, new Promise(r => setTimeout(r, 600))]).then(() => {
        $("fullView").classList.remove("hidden", "closing");
        zoom(false);
    });
};
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
function zoom(out) {
    const frames = [{ transform: "scale(.94)", opacity: 0 }, { transform: "none", opacity: 1 }];
    return $("sheet").animate(out ? frames.reverse() : frames, { duration: calm ? 1 : out ? 220 : 380, easing: "cubic-bezier(.22,1,.36,1)", fill: out ? "forwards" : "none" });
}
function closeFull() {
    const v = $("fullView");
    if (v.classList.contains("closing"))
        return;
    v.classList.add("closing");
    const a = zoom(true);
    a.onfinish = () => { v.classList.add("hidden"); a.cancel(); };
}
$("closeFull").onclick = closeFull;
/* bukas ng page: kurtina, saka morph ng scan frame papunta sa guide */
let visit = 0;                                     // tumataas tuwing babalik, para itigil ang naiwang pagbukas
const homeBtn = Object.assign(document.createElement("button"), { type: "button", id: "homeBtn", hidden: true });
homeBtn.setAttribute("aria-label", "Bumalik sa pagpili");
homeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5"/></svg>';
sv.append(homeBtn);
homeBtn.onclick = () => {
    const landing = $("landing");
    visit++;
    teardown();
    hideError();
    setHint();
    introOpen = true;
    sv.inert = true;
    sv.classList.remove("enter");
    intro.classList.remove("hidden", "leaving", "play", "entering");
    guide.classList.remove("loading", "found");
    homeBtn.hidden = true;
    landing.classList.remove("going");
    landing.style.display = "";
    landing.animate([{ opacity: 0, transform: "scale(1.03)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "ease-out" });
};
$("actualBtn").onclick = () => {
    const landing = $("landing");
    if (landing.classList.contains("going"))
        return;
    landing.classList.add("going"); // bumababa ang kurtina, saka bumubukas
    homeBtn.hidden = false;
    museumIntro(revealGuide, () => { if (landing.classList.contains("going")) landing.style.display = "none"; });
};
function revealGuide() {
    sv.inert = false;
    intro.classList.add("play");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches)
        return;
    const card = intro.querySelector(".card"), o = { easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" };
    intro.classList.add("entering"); // nakahinto muna ang demo para magaan ang pasok
    intro.animate([{ backgroundColor: "#0000" }, { backgroundColor: "#000c" }], { duration: 1400, fill: "backwards" });
    // morph: maliit na kahon ng scan na bumubuka bilang guide, kasabay ng kurtina
    card.animate([{ opacity: 0, clipPath: "inset(49.6% 12% round 4px)", transform: "scale(.94)" }, { opacity: 1, offset: .15 }, { clipPath: "inset(30% 22% round 120px)", offset: .42 }, { opacity: 1, clipPath: "inset(0% 0% round 28px)", transform: "none" }], { duration: 1800, easing: "cubic-bezier(.45,0,.2,1)", fill: "backwards" });
    const kids = [...card.children].flatMap(el => el.tagName === "OL" ? [...el.children] : [el]);
    const done = kids.map((el, i) => el.animate([{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { ...o, duration: 800, delay: 450 + i * 100, easing: "ease-out" }).finished);
    Promise.allSettled(done).then(() => intro.classList.remove("entering"));
}
/* ---------- offline: i-save ang app, library, at mga larawan ---------- */
if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("sw.js").catch(e => console.error(e));
/* Pulang kurtina: parehong kurba at talbog, pero iginuguhit sa hiwalay na thread (worker) para hindi tumalon */
function paintCurtain(view, W, H, mk, ready, reveal, done) {
    const dpr = .7, half = W / 2;
    view.width = Math.ceil(W);
    view.height = Math.ceil(H);
    // isang kalahati ng tela: bawat guhit ay may sariling liwanag ayon sa tiklop
    const cw = Math.ceil(half * dpr), ch = Math.ceil(H * dpr), cloth = mk(cw, ch), g = cloth.getContext("2d");
    for (let x = 0; x < cw; x++) {
        const u = x / cw, f = .62 * Math.sin(u * 38 + Math.sin(u * 11) * 2.2) + .28 * Math.sin(u * 83 + 1.3) + .1 * Math.sin(u * 191);
        const l = Math.pow((f + 1) / 2, 2.1);
        g.fillStyle = `rgb(${24 + 150 * l | 0},${1 + 17 * l * l | 0},${6 + 24 * l * l | 0})`;
        g.fillRect(x, 0, 1, ch);
    }
    const shade = g.createLinearGradient(0, 0, 0, ch);
    [[0, .72], [.16, .18], [.5, 0], [.85, .2], [1, .6]].forEach(([at, a]) => shade.addColorStop(at, `rgba(8,0,2,${a})`));
    g.fillStyle = shade;
    g.fillRect(0, 0, cw, ch);
    const grain = g.getImageData(0, 0, cw, ch), px = grain.data; // hibla ng velvet
    for (let i = 0; i < px.length; i += 4) {
        const n = (Math.random() - .5) * 11;
        px[i] += n;
        px[i + 1] += n * .3;
        px[i + 2] += n * .4;
    }
    g.putImageData(grain, 0, 0);
    g.fillStyle = "#a8813f";
    g.fillRect(0, ch - 9 * dpr, cw, 2 * dpr);
    const tela = mk(cw, ch);
    tela.getContext("2d").drawImage(cloth, 0, 0);
    const v = view.getContext("2d");
    view.width = Math.ceil(W * dpr);
    view.height = ch;
    // hinihila ang tela sa may 62% ng taas: doon nauuna, nahuhuli ang itaas at laylayan
    const MOVE = 1350, LAG = 480, STEP = Math.max(4, Math.ceil(ch / 100)), PULL = .62;
    const ease = p => p < .5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    // itaas na tela: buhay na lundo na humihinga, naiipon, at may palawit na umuugoy
    const N = 5, HOLD = 450, sw = view.width / N, drop = Math.min(80, H * .1) * dpr, deep = 46 * dpr;
    // isang lundo na iginuhit nang isang beses; sa bawat frame, inuunat at inaangat lang
    const PAD = 30, swag = mk(Math.ceil(sw), PAD + drop + deep + 16), s = swag.getContext("2d");
    const base = PAD + drop, low = base + deep * 2;
    const curve = f => { s.moveTo(0, base * f); s.quadraticCurveTo(sw / 2, low * f, sw, base * f); };
    s.beginPath();
    curve(1);
    s.lineTo(sw, 0);
    s.lineTo(0, 0);
    s.closePath();
    s.fillStyle = s.createPattern(cloth, "repeat");
    s.fill();
    for (let k = 1; k < 6; k++) {
        s.beginPath();
        curve(k / 6);
        s.lineWidth = k % 2 ? 9 : 3;
        s.strokeStyle = k % 2 ? "rgba(12,0,3,.42)" : "rgba(235,95,100,.28)";
        s.stroke();
    }
    s.beginPath();
    for (let n = 0; n <= 22; n++) {
        const u = n / 22, x = sw * u, y = base + 4 * (1 - u) * u * deep;
        s.moveTo(x, y);
        s.lineTo(x, y + 13);
    }
    s.lineWidth = 1.6;
    s.strokeStyle = "#b8934a";
    s.stroke();
    s.beginPath();
    curve(1);
    s.lineWidth = 4;
    s.strokeStyle = "#d0aa5e";
    s.stroke();
    function valance(t) {
        v.setTransform(1, 0, 0, 1, 0, 0);
        const knots = [];
        for (const i of [0, 4, 1, 3, 2]) {
            const q = Math.min(1, Math.max(0, (t - 500 - (2 - Math.abs(i - 2)) * 110) / 1400));
            const up = (2.6 * q * q * q - 1.6 * q * q) * (drop + deep * 2.6);
            const sag = deep * (1 + .09 * Math.sin(t / 240 + i * 1.3) + .7 * Math.sin(Math.PI * q));
            const k = (base + sag) / (base + deep), top = -PAD - up, y = top + base * k;
            if (top + swag.height * k < 0)
                continue; // lampas na sa screen
            v.drawImage(swag, i * sw, top, swag.width, swag.height * k);
            knots.push([i * sw, y, i], [(i + 1) * sw, y, i]);
        }
        v.lineCap = "butt";
        for (const [x, y, i] of knots) {
            const a = Math.sin(t / 260 + i) * .22, ex = x + Math.sin(a) * 34, ey = y + Math.cos(a) * 34;
            v.strokeStyle = v.fillStyle = "#d0aa5e";
            v.lineWidth = 2;
            v.beginPath();
            v.moveTo(x, y);
            v.lineTo(ex, ey);
            v.stroke();
            v.lineWidth = 7;
            v.beginPath();
            v.moveTo(ex, ey);
            v.lineTo(ex + Math.sin(a) * 14, ey + 14);
            v.stroke();
            v.beginPath();
            v.arc(ex, ey, 4.5, 0, 7);
            v.fill();
        }
    }
    function draw(t) {
        v.clearRect(0, 0, view.width, ch);
        for (const side of [0, 1]) {
            v.setTransform(side ? -1 : 1, 0, 0, 1, side ? view.width : 0, 0);
            const edge = [];
            for (let y = 0; y < ch; y += STEP) {
                const r = y / ch, d = r < PULL ? ((PULL - r) / PULL) ** 1.6 * .75 : ((r - PULL) / (1 - PULL)) ** 1.6;
                const p = Math.min(1, Math.max(0, (t - HOLD - d * LAG) / MOVE)), e = ease(p);
                const wave = Math.sin(r * 7 - t / 170) * half * .035 * Math.sin(Math.PI * p); // alon habang gumagalaw
                const w = Math.max(0, (cw + 2) * (1 - e) + wave * dpr);
                if (w > .5)
                    v.drawImage(tela, 0, y, cw, Math.min(STEP, ch - y), 0, y, w, STEP);
                edge.push([w, y]);
            }
            // anino sa gilid ng tela, para may lalim
            v.beginPath();
            edge.forEach(([x, y]) => v.lineTo(x, y));
            for (const [width, alpha] of [[12, .24]]) {
                v.lineWidth = width * dpr;
                v.strokeStyle = `rgba(0,0,0,${alpha})`;
                if (t > 0)
                    v.stroke();
            }
        }
        valance(t);
    }
    draw(0);
    ready();
    let last, t = 0, shown = false;
    requestAnimationFrame(function frame(now) {
        t += Math.min(34, now - (last !== null && last !== void 0 ? last : now)); // walang talon kapag may naantalang frame
        last = now;
        draw(t);
        if (!shown && t > HOLD) {
            shown = true;
            reveal();
        }
        if (t < HOLD + MOVE + LAG + 200)
            return requestAnimationFrame(frame);
        done();
    });
}
function museumIntro(onReveal, covered) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        covered === null || covered === void 0 ? void 0 : covered();
        onReveal();
        return Promise.resolve();
    }
    const W = innerWidth, H = innerHeight, box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;z-index:2147483647;overflow:hidden;touch-action:none;background:#3a040d";
    document.body.append(box);
    const r = $("actualBtn").getBoundingClientRect();
    const pane = document.createElement("div"); // baligtad ang galaw nito kaya nakapirmi ang kurtina
    pane.style.cssText = "position:absolute;inset:0;transform-origin:0 0;will-change:transform";
    box.style.transformOrigin = "0 0";
    box.style.willChange = "transform";
    box.append(pane);
    if (covered) { // transform lang (GPU): tuloy-tuloy kahit abala ang phone
        const outer = [], inner = [];
        for (let n = 0; n <= 60; n++) {
            const k = n / 60, p = k < .5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
            const x = r.left * (1 - p), y = r.top * (1 - p), sx = r.width / W + (1 - r.width / W) * p, sy = r.height / H + (1 - r.height / H) * p;
            outer.push({ transform: `translate3d(${x}px,${y}px,0) scale(${sx},${sy})`, opacity: Math.min(1, k * 5) });
            inner.push({ transform: `scale(${1 / sx},${1 / sy}) translate3d(${-x}px,${-y}px,0)` });
        }
        const o = { duration: 650, fill: "backwards" };
        pane.animate(inner, o);
        box.animate(outer, o).finished.then(covered);
    }
    return new Promise(resolve => {
        const newView = () => { const c = document.createElement("canvas"); c.style.cssText = "position:absolute;inset:0;width:100%;height:100%"; pane.replaceChildren(c); return c; };
        const ready = () => box.style.background = "none";
        const reveal = () => { onReveal === null || onReveal === void 0 ? void 0 : onReveal(); onReveal = null; };
        const done = () => { box.remove(); reveal(); resolve(); };
        const onMain = () => paintCurtain(newView(), W, H, (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h }), ready, reveal, done);
        const view = newView();
        if (!view.transferControlToOffscreen || !window.OffscreenCanvas)
            return onMain();
        try {
            const src = `${paintCurtain}
        onmessage = ({ data: d }) => paintCurtain(d.view, d.W, d.H, (w, h) => new OffscreenCanvas(w, h),
          () => postMessage("ready"), () => postMessage("reveal"), () => postMessage("done"));`;
            const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" })), worker = new Worker(url);
            const stop = () => { worker.terminate(); URL.revokeObjectURL(url); };
            worker.onmessage = ({ data }) => { if (data === "ready")
                ready();
            else if (data === "reveal")
                reveal();
            else {
                stop();
                done();
            } };
            worker.onerror = () => { stop(); onMain(); };
            const off = view.transferControlToOffscreen();
            worker.postMessage({ view: off, W, H }, [off]);
        }
        catch (e) {
            console.error(e);
            onMain();
        }
    });
}
/* plaka: bilog ang larawan sa gitna, may totoong braso */
(() => {
    const grooves = Array.from({ length: 9 }, (_, i) => `<circle cx="60" cy="66" r="${27 + i * 2.8}" fill="none" stroke="#fff" stroke-opacity="${i % 3 ? .05 : .11}" stroke-width=".5"/>`).join("");
    document.getElementById("playBtn").innerHTML = `<svg class="tt" viewBox="0 0 140 132" aria-hidden="true">
  <defs><clipPath id="lbl"><circle cx="60" cy="66" r="22"/></clipPath><linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbeab8"/><stop offset=".5" stop-color="#b8934a"/><stop offset="1" stop-color="#6d5124"/></linearGradient></defs>
  <circle cx="60" cy="66" r="56" fill="#17120d" stroke="url(#brass)" stroke-width="1.5"/>
  <g class="rec"><circle cx="60" cy="66" r="52" fill="#0b0a09"/>${grooves}<circle cx="60" cy="66" r="22" fill="#b8934a"/>
  <image x="38" y="44" width="44" height="44" preserveAspectRatio="xMidYMid slice" clip-path="url(#lbl)"/><circle cx="60" cy="66" r="22.5" fill="none" stroke="url(#brass)"/></g>
  <path d="M60 66L18 33A53 53 0 0 1 40 17ZM60 66l42 33a53 53 0 0 1-22 16Z" fill="#fff" opacity=".07"/>
  <circle cx="60" cy="66" r="2.6" fill="url(#brass)"/>
  <circle cx="122" cy="18" r="11" fill="#17120d" stroke="url(#brass)" stroke-width="1.5"/>
  <g class="arm" stroke="url(#brass)" fill="none" stroke-linecap="round"><path d="M122 18L124 8" stroke-width="8"/><path d="M122 18L124 62Q124 74 114 86" stroke-width="3"/><path d="M115 85l-8 9" stroke-width="8"/></g>
  <circle cx="122" cy="18" r="4.5" fill="url(#brass)"/></svg>`;
})();
/* pamagat at larawan sa gitna ng plaka */
(() => {
    const img = document.getElementById("fullImg"), title = document.getElementById("fullTitle"), player = document.querySelector("#sheet .player");
    const sync = () => {
        var _a;
        player.dataset.title = title.textContent;
        if (img.getAttribute("src"))
            (_a = player.querySelector("image")) === null || _a === void 0 ? void 0 : _a.setAttribute("href", img.src);
    };
    new MutationObserver(sync).observe(img, { attributes: true, attributeFilter: ["src"] });
    new MutationObserver(sync).observe(title, { childList: true, characterData: true, subtree: true });
})();
let guideState = "", guideNext = "", missSince = 0;
const WARN = { dark: ["Kulang sa liwanag", "Buksan ang flash o lumipat sa maliwanag"], glare: ["May silaw", "Ikiling nang kaunti ang phone"], miss: ["Hindi pa makita", "Lumapit at ipasok nang buo ang larawan"] };
function showCoach(state) {
    const m = WARN[state];
    hintEl.classList.toggle("warn", !!m);
    setHint(m ? `<strong>${m[0]}</strong><span>${m[1]}</span>` : DEFAULT_HINT);
    if (!m)
        return;
    hintEl.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 450, easing: "ease-out", composite: "add" });
}
function screenGuide(light, glare) {
    const now = performance.now();
    if (found.size || !missSince)
        missSince = now;
    // magkaibang antas ng pasok at labas para hindi kumurap-kurap ang babala
    const state = found.size ? "" : light < (guideState === "dark" ? 75 : 55) ? "dark" : glare > (guideState === "glare" ? .07 : .14) ? "glare" : now - missSince > 8000 ? "miss" : "";
    if (state !== guideNext) {
        guideNext = state;
        return;
    }
    if (state !== guideState) {
        guideState = state;
        if (!found.size)
            showCoach(state);
        else
            hintEl.classList.remove("warn");
    }
}
sv.dataset.filter = "1"; // iPhone na kulay, laging naka-on
/* ---------- Isakto ang hugis: ikaw ang magtutugma sa print, isang beses lang bawat larawan ---------- */
var fitIndex = -1;
function savedBox(i) {
    try {
        return JSON.parse(localStorage.getItem("box:" + items[i].image));
    }
    catch {
        return null;
    }
}
function currentBox(i) {
    const b = savedBox(i) || items[i].box;
    if (b)
        return b;
    const f = formOf(i), img = items[i].img;
    if (items[i].scanned || !f || !img)
        return [0, 0, 1, 1];
    const r = f.asp / (img.naturalWidth / img.naturalHeight), du = Math.min(1, r), dv = Math.min(1, 1 / r);
    return [(1 - du) / 2, (1 - dv) / 2, du, dv];
}
var fitBtn = document.createElement("button");
const fitPanel = document.createElement("div");
fitBtn.type = "button";
fitBtn.textContent = "Isakto ang hugis";
fitBtn.style.cssText = "display:none;position:absolute;left:14px;top:calc(64px + env(safe-area-inset-top,0px));z-index:7;padding:8px 14px;border-radius:999px;border:1px solid #e9b968;background:#000b;color:#f4ecda;font:600 .8rem system-ui,sans-serif";
fitPanel.style.cssText = "max-height:80vh;overflow:auto;user-select:text;-webkit-user-select:text;display:none;position:absolute;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:30;padding:12px 16px;border-radius:16px;background:#0d0a08e6;color:#f4ecda;font:.8rem system-ui,sans-serif";
sv.append(fitBtn, fitPanel);
fitBtn.onclick = e => {
    e.stopPropagation();
    const i = fitIndex, b = currentBox(i);
    let size = b[2], tall = b[3] / b[2], mx = b[0] + b[2] / 2, my = b[1] + b[3] / 2;
    fitPanel.innerHTML = `<strong>${items[i].image.split("/").pop()}</strong>` + [["Laki", size, .2, 1.3], ["Taas", tall, b[3] / b[2] * .6, b[3] / b[2] * 1.4], ["Kaliwa o kanan", mx, 0, 1], ["Itaas o ibaba", my, 0, 1]]
        .map(([name, v, min, max]) => `<label style="display:block;margin-top:8px">${name}<input type="range" min="${min}" max="${max}" step="0.005" value="${v}" style="width:100%"></label>`).join("")
        + '<div style="display:flex;gap:8px;margin-top:10px"><button data-a="reset">Ibalik</button><button data-a="save">I-save ang data.json</button><button data-a="close">Tapos</button></div>';
    const inputs = [...fitPanel.querySelectorAll("input")];
    fitPanel.oninput = () => {
        [size, tall, mx, my] = inputs.map(n => +n.value);
        const box = [mx - size / 2, my - size * tall / 2, size, size * tall].map(n => +n.toFixed(4));
        try {
            localStorage.setItem("box:" + items[i].image, JSON.stringify(box));
        }
        catch { }
    };
    fitPanel.style.display = "block";
};
fitPanel.onclick = async (e) => {
    var _a;
    e.stopPropagation();
    const a = (_a = e.target.dataset) === null || _a === void 0 ? void 0 : _a.a;
    if (!a)
        return;
    if (a === "reset")
        try {
            localStorage.removeItem("box:" + items[fitIndex].image);
        }
        catch { }
    if (a === "save") { // ipakita ang laman: kopyahin, i-share, o i-download
        const list = await (await fetch("data.json", { cache: "no-store" })).json();
        list.forEach((it, i) => { const b = savedBox(i); if (b)
            it.box = b; });
        const text = JSON.stringify(list, null, 2);
        fitPanel.oninput = null;
        fitPanel.innerHTML = '<strong>Bagong data.json</strong><textarea readonly style="width:100%;height:34vh;box-sizing:border-box;margin-top:8px;font:11px monospace"></textarea><div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button id="fitCopy">Kopyahin</button><button id="fitShare">I-share</button><button id="fitDown">I-download</button><button data-a="close">Tapos</button></div><p id="fitMsg"></p>';
        const area = fitPanel.querySelector("textarea"), say = t => fitPanel.querySelector("#fitMsg").textContent = t;
        area.value = text;
        fitPanel.querySelector("#fitCopy").onclick = async () => {
            try {
                await navigator.clipboard.writeText(text);
                say("Nakopya na.");
            }
            catch {
                area.focus();
                area.select();
                say(document.execCommand("copy") ? "Nakopya na." : "Pindutin nang matagal ang text, Select all, tapos Copy.");
            }
        };
        fitPanel.querySelector("#fitShare").onclick = async () => {
            var _a;
            const file = new File([text], "data.json.txt", { type: "text/plain" });
            try {
                await navigator.share(((_a = navigator.canShare) === null || _a === void 0 ? void 0 : _a.call(navigator, { files: [file] })) ? { files: [file] } : { text });
            }
            catch (err) {
                if (err.name !== "AbortError")
                    say("Hindi puwede ang share dito. Gamitin ang Kopyahin.");
            }
        };
        fitPanel.querySelector("#fitDown").onclick = async () => {
            var _a;
            const file = new File([text], "data.json.txt", { type: "text/plain" });
            if ((_a = navigator.canShare) === null || _a === void 0 ? void 0 : _a.call(navigator, { files: [file] })) {
                try {
                    await navigator.share({ files: [file] });
                    return;
                }
                catch (err) {
                    if (err.name === "AbortError")
                        return;
                }
            }
            say("Kung walang lumabas na file, hinaharang ito ng browser. Gamitin ang Kopyahin.");
            const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: "data.json" });
            document.body.append(link);
            link.click();
            link.remove();
        };
        return;
    }
    fitPanel.style.display = "none";
};
// sa home pa lang, ihanda na ang engine at mga larawan
if (location.protocol !== "file:") {
    // museum muna, saka analyze para hindi sila nag-aagawan (hindi lalampas sa 12 segundo)
    addEventListener("museum-ready", () => preload(), { once: true });
    setTimeout(() => preload(), 12000);
}
async function readyTargets(sig) {
    try {
        const get = async (url) => {
            const r = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout && AbortSignal.timeout(15000) });
            if (!r.ok) throw new Error(url);
            return r;
        };
        if ((await (await get("targets.sig")).text()).trim() !== sig) return null;   // luma na: mag-analyze ulit
        return new Uint8Array(await (await get("targets.mind")).arrayBuffer());
    }
    catch (e) { return null; }
}
// buksan ang app na may ?export sa dulo ng link para makuha ang dalawang file
function offerExport(sig, buffer) {
    if (!/[?&]export/.test(location.search)) return;
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;display:flex;gap:8px";
    [["targets.mind", buffer], ["targets.sig", sig]].forEach(([name, data]) => {
        const a = Object.assign(document.createElement("a"), { download: name, textContent: "I-save ang " + name, href: URL.createObjectURL(new Blob([data])) });
        a.style.cssText = "flex:1;padding:14px;border-radius:12px;background:#fff;color:#111;text-align:center;font:700 14px system-ui";
        bar.append(a);
    });
    document.body.append(bar);
}
