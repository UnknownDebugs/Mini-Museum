/* Detail view: motion entrance + lyrics na sumasabay sa audio. Ilagay pagkatapos ng script.js */
(() => {
    const view = $("fullView"), box = $("lyrics"), playBtn = $("playBtn"), seek = $("seek"), note = $("audioNote");
    const audio = new Audio();
    // frame: ang larawan ay nakapuwesto sa puwang nito gamit ang porsiyento, kaya pantay sa kahit anong screen
    let hole = null;
    // ang frame ay ginagamit nang hindi ine-edit: dito na ginagawang transparent ang puti at sinusukat ang puwang
    const frameCache = new Map();
    const readFrame = src => frameCache.get(src) || frameCache.set(src, cutFrame(src).catch(() => (frameCache.delete(src), null))).get(src);
    window.readFrame = src => readFrame(src);
    async function cutFrame(src) {
        const im = new Image();
        im.src = src;
        await im.decode();
        const s = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), turn = src.endsWith("#landscape"), W = Math.round((turn ? im.naturalHeight : im.naturalWidth) * s), H = Math.round((turn ? im.naturalWidth : im.naturalHeight) * s);
        const cv = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = cv.getContext("2d", { willReadFrequently: true });
        if (turn) {
            g.translate(W, 0);
            g.rotate(Math.PI / 2);
            g.drawImage(im, 0, 0, H, W);
            g.setTransform(1, 0, 0, 1, 0, 0);
        }
        else
            g.drawImage(im, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H), px = d.data, mark = new Uint8Array(W * H);
        const blank = i => px[i * 4 + 3] < 128 || Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) > 232;
        const flood = (seeds, v) => {
            const q = seeds.filter(i => blank(i) && !mark[i]);
            q.forEach(i => mark[i] = v);
            while (q.length) {
                const i = q.pop(), x = i % W;
                for (const n of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W])
                    if (n >= 0 && n < W * H && !mark[n] && blank(n)) {
                        mark[n] = v;
                        q.push(n);
                    }
            }
        };
        flood([(H >> 1) * W + (W >> 1)], 1);
        const edge = [];
        for (let x = 0; x < W; x++)
            edge.push(x, (H - 1) * W + x);
        for (let y = 0; y < H; y++)
            edge.push(y * W, y * W + W - 1);
        flood(edge, 2);
        let x0 = W, y0 = H, x1 = 0, y1 = 0;
        mark.forEach((v, i) => { if (v)
            px[i * 4 + 3] = 0; if (v === 1) {
            const x = i % W, y = (i / W) | 0;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        } });
        if (x1 <= x0)
            throw 0;
        g.putImageData(d, 0, 0);
        x0 -= 4;
        y0 -= 4;
        x1 += 4;
        y1 += 4;
        const w = x1 - x0, h = y1 - y0, mk = Object.assign(document.createElement("canvas"), { width: w, height: h }), m = mk.getContext("2d");
        const hd = m.createImageData(w, h);
        mark.forEach((v, i) => { if (v === 1)
            hd.data[((((i / W) | 0) - y0) * w + (i % W) - x0) * 4 + 3] = 255; });
        const solid = Object.assign(document.createElement("canvas"), { width: w, height: h });
        solid.getContext("2d").putImageData(hd, 0, 0);
        for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, -2], [2, -2], [-2, 2]])
            m.drawImage(solid, dx, dy);
        const p = Array.from({ length: 72 }, (_, i) => {
            const a = i / 72 * 2 * Math.PI;
            let r = 0, u, v;
            do {
                r += 0.005;
                u = 0.5 + Math.cos(a) * r;
                v = 0.5 + Math.sin(a) * r;
            } while (u >= 0 && u < 1 && v >= 0 && v < 1 && mark[(y0 + ((v * h) | 0)) * W + x0 + ((u * w) | 0)] === 1);
            return [u, v];
        });
        const blob = await new Promise(r => cv.toBlob(r));
        return { url: URL.createObjectURL(blob), mask: mk.toDataURL(), ratio: W / H, x: x0 / W, y: y0 / H, w: w / W, h: h / H, p };
    }
    fetch("data.json").then(r => r.json()).then(async (l) => { for (const f of new Set(l.map(i => i.frame).filter(Boolean)))
        await readFrame(f); }).catch(() => { });
    const gold = Object.assign(document.createElement("img"), { id: "frameImg", alt: "" });
    const shade = Object.assign(document.createElement("img"), { id: "frameShade", alt: "" });
    const PAD = 60, shades = new Map();
    function bakeShade(img, src) {
        if (!shades.has(src)) {
            const w = 500, h = Math.round(w * img.naturalHeight / img.naturalWidth), far = 4000;
            const c = Object.assign(document.createElement("canvas"), { width: w + PAD * 2, height: h + PAD * 2 }), g = c.getContext("2d");
            g.shadowColor = "#000b";
            g.shadowBlur = 34;
            g.shadowOffsetX = far;
            g.shadowOffsetY = 16;
            g.drawImage(img, PAD - far, PAD, w, h); // anino lang ang pumapasok sa canvas
            shades.set(src, { url: c.toDataURL(), x: PAD / w * 100, y: PAD / h * 100 });
        }
        return shades.get(src);
    }
    async function frameUp(src) {
        shade.remove();
        const art = document.querySelector("#sheet>.art"), f = src ? await readFrame(src) : null;
        gold.remove();
        hole = null;
        art.classList.remove("framed");
        if (!f)
            return;
        gold.src = f.url;
        try {
            await gold.decode();
        }
        catch {
            return;
        }
        const s = bakeShade(gold, f.url);
        shade.src = s.url;
        shade.style.cssText = `left:${-s.x}%;top:${-s.y}%;width:${100 + 2 * s.x}%;height:${100 + 2 * s.y}%`;
        await shade.decode().catch(() => { });
        hole = f;
        art.prepend(shade);
        art.append(gold);
        art.classList.add("framed");
        art.style.setProperty("--fr", f.ratio);
        for (const k of ["x", "y", "w", "h"])
            art.style.setProperty("--h" + k, f[k] * 100 + "%");
        art.style.setProperty("--mask", `url("${f.mask}")`);
    }
    // ang frame ay sumasabay mula sa puwesto ng na-scan
    function frameIn() {
        if (!hole || calm)
            return { finished: Promise.resolve(), cancel() { }, finish() { } };
        const b = gold.getBoundingClientRect(), ox = hole.x + hole.w / 2, oy = hole.y + hole.h / 2;
        const mx = startQuad.reduce((a, q) => a + q[0], 0) / 4, my = startQuad.reduce((a, q) => a + q[1], 0) / 4;
        const k = Math.hypot(startQuad[1][0] - startQuad[0][0], startQuad[1][1] - startQuad[0][1]) / (b.width * hole.w);
        gold.style.transformOrigin = `${ox * 100}% ${oy * 100}%`;
        return gold.animate([{ opacity: 0, transform: `translate(${mx - b.left - b.width * ox}px,${my - b.top - b.height * oy}px) scale(${k})` }, { opacity: 1, offset: 0.6 }, { opacity: 1, transform: "none" }], { duration: 1000, easing: "cubic-bezier(.65,0,.35,1)", fill: "backwards" });
    }
    document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", crossOrigin: "anonymous", href: "https://fonts.googleapis.com/css2?family=Outfit:wght@800&family=Plus+Jakarta+Sans:wght@700&display=swap" }));
    const subtitle = it => $("fullName").textContent = (document.documentElement.lang === "en" && it.subtitle_en) || it.subtitle || "";
    const wave = document.createElement("div");
    wave.className = "wave";
    seek.before(wave);
    const bars = Array.from({ length: 36 }, (_, i) => `<i style="--h:${30 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 70}%;--d:${-(i % 9) * 0.11}s"></i>`).join("");
    wave.innerHTML = `<div>${bars}</div><div class="lit">${bars}</div>`;
    wave.append(seek);
    let lines = [], total = 0, real = false, playing = false, t = 0, last = 0, raf = 0, active = -1, token = 0, blobUrl = "", userScroll = 0, preview = false;
    const fmt = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
    function build(desc) {
        const src = Array.isArray(desc) ? desc : String(desc || "").split(/(?<=[.!?])\s+/).filter(Boolean);
        box.innerHTML = "";
        lines = src.map(x => {
            var _a;
            const text = ((_a = x.text) !== null && _a !== void 0 ? _a : x).trim(), el = document.createElement("button");
            el.type = "button";
            const words = text.split(/\s+/).map((w, i) => { const s = document.createElement("span"); [...w].forEach((c, n) => { const b = document.createElement("b"); b.textContent = c; b.style.setProperty("--n", n); s.append(b); }); s.append(" "); el.append(s); return s; });
            box.append(el);
            const line = { el, words, len: text.length + 6, at: x.t };
            el.onclick = () => { userScroll = 0; seekTo(line.start + 0.01); if (!preview && !playing)
                play(); };
            return line;
        });
    }
    // may "t" = eksaktong oras; wala = hahatiin ang haba ng audio ayon sa dami ng letra
    // itinutugma ang LAHAT ng simula ng linya sa mga hinto nang sabay, para hindi madamay ang iba sa isang maling pili
    function align(share) {
        const P = voice.pauses, skip = 1.6, memo = new Map();
        const want = share.map(f => f * voice.spoken);
        const best = (i, j) => {
            if (i === lines.length)
                return [0, []];
            const key = i * 10000 + j;
            if (memo.has(key))
                return memo.get(key);
            const rest = best(i + 1, j);
            let out = [rest[0] + skip, [null, ...rest[1]]];
            for (let k = j; k < P.length; k++) {
                const off = vo(P[k].at) - want[i];
                if (off > 4)
                    break;
                if (off < -4)
                    continue;
                const next = best(i + 1, k + 1), cost = Math.abs(off) - 2 * Math.min(P[k].long, 1) + next[0];
                if (cost < out[0])
                    out = [cost, [P[k].at, ...next[1]]];
            }
            memo.set(key, out);
            return out;
        };
        const found = best(0, 0)[1];
        // ang walang katugmang hinto ay hinahati sa pagitan ng mga siguradong punto
        let a = 0, fa = 0, va = 0;
        for (let i = 0; i <= lines.length; i++) {
            if (i < lines.length && found[i] == null)
                continue;
            const fb = i < lines.length ? share[i] : 1, vb = i < lines.length ? vo(found[i]) : voice.spoken;
            for (let k = a; k < i; k++)
                if (lines[k].at == null)
                    lines[k].start = timeAt(va + (share[k] - fa) / Math.max(0.001, fb - fa) * (vb - va));
            if (i < lines.length && lines[i].at == null)
                lines[i].start = found[i];
            a = i + 1;
            fa = fb;
            va = vb;
        }
    }
    // title: salita-salitang puti habang binibigkas
    function sing() {
        const el = $("fullTitle");
        if (!el.querySelector(".tw"))
            el.replaceChildren(...el.textContent.split(/\s+/).filter(Boolean).flatMap((w, i) => {
                const s = Object.assign(document.createElement("span"), { className: "tw", textContent: w });
                return i ? [" ", s] : [s];
            }));
        const on = !!lines.length && real && audio.currentTime > 0 && audio.currentTime < lines[0].start;
        el.classList.toggle("saying", on);
        const words = [...el.querySelectorAll(".tw")], all = words.reduce((n, w) => n + w.textContent.length, 0);
        const head = on ? vo(audio.currentTime) / Math.max(0.1, vo(lines[0].start)) * all * 1.15 : 0;
        let done = 0;
        words.forEach(w => { w.classList.toggle("sung", on && head >= done); done += w.textContent.length; });
    }
    function schedule(duration) {
        // hinto ayon sa bantas: tuldok mahaba, kuwit maikli (binibilang na parang dagdag na letra)
        lines.forEach(l => {
            l.weight = l.len + 2; // hinga sa dulo ng linya
            l.words.forEach(w => {
                var _a;
                const end = w.textContent.trim().replace(/["'”’)\]]+$/, "");
                w.pause = /[.!?]$/.test(end) ? 7 : /[,;:—]$/.test(end) ? 3 : 0;
                if (voice)
                    w.pause = 0; // ang totoong katahimikan na ang hinto
                l.weight += w.pause + (((_a = w.textContent.match(/\d/g)) === null || _a === void 0 ? void 0 : _a.length) || 0) * 4; // mas mahaba bigkasin ang numero
            });
        });
        const sum = lines.reduce((a, l) => a + l.weight, 0) || 1;
        const intro = ($("fullTitle").textContent.length + 10) * (lines.length ? 1 : 0); // binabasa muna ang title
        total = duration || (sum + intro) * 0.12;
        let acc = intro;
        const share = lines.map(l => { const f = acc / (sum + intro); acc += l.weight; return f; });
        lines.forEach((l, i) => { var _a; return l.start = (_a = l.at) !== null && _a !== void 0 ? _a : (voice && duration ? timeAt(share[i] * voice.spoken) : share[i] * total); });
        if (voice && duration)
            align(share);
        lines.forEach((l, i) => { var _a, _b; return l.end = (_b = (_a = lines[i + 1]) === null || _a === void 0 ? void 0 : _a.start) !== null && _b !== void 0 ? _b : total; });
        paint();
    }
    window.relang = it => {
        subtitle(it);
        $("fullTitle").textContent = it.title || it.name || "";
        flowing = null;
        build(it.description);
        active = -1;
        schedule(real && isFinite(audio.duration) ? audio.duration : 0);
    };
    let gliding = 0;
    function glide(to) {
        cancelAnimationFrame(gliding);
        const from = box.scrollTop, end = Math.max(0, Math.min(to, box.scrollHeight - box.clientHeight)), start = performance.now();
        const step = now => {
            const p = calm ? 1 : Math.min(1, (now - start) / 800);
            box.scrollTop = from + (end - from) * (1 - Math.pow(1 - p, 4));
            if (p < 1)
                gliding = requestAnimationFrame(step);
        };
        gliding = requestAnimationFrame(step);
    }
    function paint() {
        sing();
        let i = -1;
        if (playing || t > 0)
            lines.forEach((l, n) => { if (t >= l.start)
                i = n; });
        if (i !== active) {
            active = i;
            lines.forEach((l, n) => {
                l.el.className = n === i ? "on" : n < i ? "past" : "";
                const d = Math.abs(n - Math.max(0, i));
                l.el.style.opacity = n === i ? 1 : Math.max(0.22, 0.6 - d * 0.13);
            });
            aimed = -1e9;
        }
        flow(lines[i]);
        follow(lines[Math.max(0, i)]);
        const p = total && !preview ? Math.min(1, t / total) : 0;
        seek.value = p * 1000;
        wave.style.setProperty("--p", p * 100 + "%");
        $("time").textContent = fmt(preview ? 0 : t) + " / " + fmt(total);
    }
    let aimed = -1e9, aimedLine = null;
    function follow(l) {
        if (!l || touching || performance.now() - userScroll < 600)
            return;
        const said = l.el.querySelectorAll(".said"), el = l.el.querySelector(".now") || said[said.length - 1] || l.el; // sa pagitan ng salita: manatili sa huling nasabi
        const to = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight * 0.3;
        const fresh = l !== aimedLine || aimed < -1e8;
        if (fresh || to > aimed + 24) {
            aimedLine = l;
            glide(aimed = to);
        }
    }
    let flowing = null;
    function flow(l) {
        if (flowing && flowing !== l)
            flowing.words.forEach(w => { w.style.cssText = ""; w.classList.remove("now", "said"); [...w.children].forEach(b => b.style.transform = ""); });
        flowing = l;
        if (!l)
            return;
        const len = l.words.reduce((n, w) => n + w.textContent.length, 0), span = Math.max(0.4, (l.end - l.start) * 0.9);
        const head = (vo(t) - vo(l.start)) / Math.max(0.1, vo(l.end) - vo(l.start)) * l.weight;
        let done = 0;
        l.words.forEach(w => {
            const n = w.textContent.length;
            w.classList.toggle("now", head >= done && head < done + n);
            w.classList.toggle("said", head >= done + n);
            w.style.opacity = 0.42 + 0.58 * Math.min(1, Math.max(0, (head - done + 3) / 5));
            [...w.children].forEach((b, c) => {
                const d = Math.abs(head - done - c) / 7;
                const k = calm || d >= 1 ? 0 : (1 + Math.cos(Math.PI * d)) / 2;
                b.style.transform = k ? `translate3d(0,${(-3 * k).toFixed(2)}px,0)` : "";
            });
            done += n + w.pause;
        });
    }
    function loop(now) {
        var _a;
        if (!playing)
            return;
        t = real ? audio.currentTime : t + Math.max(0, now - last) / 1000;
        last = now;
        if (preview) {
            if (t >= total)
                t = 0;
        }
        else if (!real && t >= total)
            return finish();
        if (((_a = document.getElementById("zoomView")) === null || _a === void 0 ? void 0 : _a.classList.contains("hidden")) !== false)
            paint();
        raf = requestAnimationFrame(loop);
    }
    function setPlaying(on) {
        playing = on;
        view.classList.toggle("playing", on && !preview);
        playBtn.setAttribute("aria-label", on && !preview ? "I-pause" : "Pakinggan");
        cancelAnimationFrame(raf);
        if (on) {
            last = performance.now();
            raf = requestAnimationFrame(loop);
        }
    }
    function startPreview() { preview = true; t = 0; active = -1; setPlaying(true); }
    function play() {
        if (preview) {
            preview = false;
            setPlaying(false);
            seekTo(0);
        }
        if (t >= total - 0.05)
            seekTo(0);
        userScroll = 0;
        active = -1;
        if (real)
            audio.play().then(() => setPlaying(true)).catch(() => note.textContent = "Hindi ma-play ang audio. Pindutin ulit.");
        else
            setPlaying(true);
    }
    function pause() { audio.pause(); setPlaying(false); }
    function seekTo(s) { t = s; if (real && !preview)
        audio.currentTime = s; paint(); }
    function finish() { setPlaying(false); startPreview(); } // tuloy ang galaw ng text
    audio.onended = finish;
    audio.onpause = () => { if (!audio.ended && !preview)
        setPlaying(false); };
    playBtn.onclick = () => playing && !preview ? pause() : play();
    seek.oninput = () => { userScroll = 0; seekTo(seek.value / 1000 * total); };
    // habang nakadampi o umaandar pa ang swipe: hintay. Pagtigil, balik agad.
    let touching = false;
    const hands = () => { cancelAnimationFrame(gliding); userScroll = performance.now(); aimed = -1e9; };
    box.addEventListener("touchstart", () => { touching = true; hands(); }, { passive: true });
    ["touchend", "touchcancel"].forEach(e => box.addEventListener(e, () => { touching = false; hands(); }, { passive: true }));
    ["wheel", "pointerdown"].forEach(e => box.addEventListener(e, hands, { passive: true }));
    box.addEventListener("scroll", () => { if (performance.now() - userScroll < 600)
        userScroll = performance.now(); }, { passive: true });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden)
            pause();
        else if (preview && !view.classList.contains("hidden"))
            setPlaying(true);
    });
    // buong file bilang blob: gumagana kahit offline at naka-cache
    let voice = null;
    const vo = t => voice ? voice.cum[Math.max(0, Math.min(voice.cum.length - 1, Math.floor(t / 0.02)))] : t;
    const timeAt = v => Math.max(0, voice.cum.findIndex(c => c >= v)) * 0.02;
    const audioCache = new Map(), audioBlobs = new Map();
    const getAudio = src => audioCache.get(src) || audioCache.set(src, fetch(src).then(r => { if (!r.ok)
        throw 0; return r.blob(); }).then(b => (audioBlobs.set(src, b), b)).catch(e => { audioCache.delete(src); throw e; })).get(src);
    fetch("data.json").then(r => r.json()).then(async (list) => {
        while (!engineReady)
            await new Promise(r => setTimeout(r, 1000));   // unahin ang engine at mga larawan for (const it of list)
        if (it.audio)
            await getAudio(it.audio).catch(() => { }); }).catch(() => { });
    async function listen(blob) {
        const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
        const data = buf.getChannelData(0), step = Math.round(buf.sampleRate * 0.02), level = [];
        for (let i = 0; i < data.length; i += step) {
            let s = 0, n = 0;
            for (let j = i; j < i + step && j < data.length; j += 4) {
                s += data[j] * data[j];
                n++;
            }
            level.push(Math.sqrt(s / n));
        }
        const limit = [...level].sort((a, b) => a - b)[Math.floor(level.length * 0.95)] * 0.08;
        const on = Math.max(0, level.findIndex(v => v > limit)), pauses = [];
        let off = on, quiet = 0, spoken = 0;
        const cum = [];
        level.forEach((v, i) => {
            if (i >= on) {
                if (v <= limit)
                    quiet++;
                else {
                    if (quiet >= 9)
                        pauses.push({ at: i * 0.02, long: quiet * 0.02 });
                    else
                        spoken += quiet * 0.02;
                    quiet = 0;
                    off = i + 1;
                    spoken += 0.02;
                }
            }
            cum.push(spoken);
        });
        return { on: on * 0.02, off: off * 0.02, pauses, cum, spoken };
    }
    async function loadAudio(src, my) {
        voice = null;
        playBtn.disabled = !src;
        note.textContent = src ? "" : "Walang audio, teksto lang ang gagalaw.";
        if (!src)
            return;
        const ready = audioBlobs.get(src);
        real = true;
        audio.onloadedmetadata = () => { if (my === token && isFinite(audio.duration))
            schedule(audio.duration); };
        audio.onerror = () => { if (my !== token)
            return; real = false; note.textContent = "Hindi mahanap o ma-play: " + src; schedule(0); };
        if (ready)
            blobUrl = URL.createObjectURL(ready);
        audio.src = ready ? blobUrl : src;
        audio.load();
        try {
            const heard = await listen(await getAudio(src));
            if (my !== token)
                return;
            voice = heard;
            if (isFinite(audio.duration))
                schedule(audio.duration);
        }
        catch { }
    }
    function resumeScanner() {
        if (running)
            video.play().catch(() => { });
        if (controller && scanCanvas && running)
            controller.processVideo(scanCanvas);
    }
    function reset() {
        token++;
        pause();
        preview = false;
        audio.removeAttribute("src");
        audio.load();
        if (blobUrl)
            URL.revokeObjectURL(blobUrl);
        blobUrl = "";
        real = false;
        t = 0;
        active = -1;
    }
    // puwesto ng larawan kapag nasa loob pa ng scan box
    // morph: ang larawan ay nagsisimula sa eksaktong puwesto, anggulo at hugis ng na-scan
    let startQuad = null, startShape = null;
    function scanned() {
        if (window.quad && performance.now() - window.quad.at < 700)
            return window.quad.pts;
        const l = cx - cur / 2, t = cy - cur / ratio / 2, r = l + cur, b = t + cur / ratio;
        return [[l, t], [r, t], [r, b], [l, b]];
    }
    function morph(el, closing, duration, delay = 0) {
        el.style.transform = "";
        const box = el.getBoundingClientRect(), W = box.width, H = box.height;
        let quad = startQuad, outline = !closing && startShape;
        if (hole) { // tanging bahaging kita sa loob ng frame ang itatapat sa na-scan
            const ar = $("fullImg").naturalWidth / $("fullImg").naturalHeight, du = Math.min(1, W / H / ar), dv = Math.min(1, ar / (W / H)), u0 = (1 - du) / 2, v0 = (1 - dv) * 0.3;
            const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            const at = (u, v) => mix(mix(startQuad[0], startQuad[1], u), mix(startQuad[3], startQuad[2], u), v);
            quad = [at(u0, v0), at(u0 + du, v0), at(u0 + du, v0 + dv), at(u0, v0 + dv)];
            if (outline)
                outline = outline.map(([u, v]) => [(u - u0) / du, (v - v0) / dv]);
        }
        const from = quad.map(([x, y]) => [x - box.left, y - box.top]), to = [[0, 0], [W, 0], [W, H], [0, H]];
        const shape = outline;
        const edge = shape ? shape.map(([u, v]) => { if (hole)
            return hole.p[(Math.round(Math.atan2(v - 0.5, u - 0.5) / (2 * Math.PI) * 72) + 72) % 72]; const s = 0.5 / Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5), 0.001); return [0.5 + (u - 0.5) * s, 0.5 + (v - 0.5) * s]; }) : [];
        if (shape && !hole)
            [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(c => {
                let best = 0;
                edge.forEach((q, i) => { if (Math.hypot(q[0] - c[0], q[1] - c[1]) < Math.hypot(edge[best][0] - c[0], edge[best][1] - c[1]))
                    best = i; });
                edge[best] = c;
            });
        const draw = p => {
            if (shape)
                el.style.clipPath = `polygon(${shape.map(([u, v], i) => `${((u + (edge[i][0] - u) * p) * W).toFixed(1)}px ${((v + (edge[i][1] - v) * p) * H).toFixed(1)}px`).join(",")})`; // p: 0 = nasa scan, 1 = full screen
            const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = from.map((q, i) => [q[0] + (to[i][0] - q[0]) * p, q[1] + (to[i][1] - q[1]) * p]);
            const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
            const den = dx1 * dy2 - dx2 * dy1 || 1, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
            el.style.transformOrigin = "0 0";
            el.style.transform = `matrix3d(${(x1 - x0 + g * x1) / W},${(y1 - y0 + g * y1) / W},0,${g / W},${(x3 - x0 + h * x3) / H},${(y3 - y0 + h * y3) / H},0,${h / H},0,0,1,0,${x0},${y0},0,1)`;
            el.style.webkitMaskImage = el.style.maskImage = hole ? "none" : `linear-gradient(#000 ${100 - 28 * p}%, transparent ${128 - 28 * p}%)`;
        };
        let raf = 0, done, start = 0;
        const finished = new Promise(r => done = r);
        const reset = () => el.style.clipPath = el.style.transform = el.style.transformOrigin = el.style.maskImage = el.style.webkitMaskImage = "";
        const step = now => {
            start || (start = now + (calm ? 0 : delay));
            const k = calm ? 1 : Math.max(0, Math.min(1, (now - start) / duration));
            const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
            draw(closing ? 1 - e : e);
            if (k < 1)
                raf = requestAnimationFrame(step);
            else {
                if (!closing)
                    reset();
                done();
            }
        };
        draw(closing ? 1 : 0);
        raf = requestAnimationFrame(step);
        return { finished, cancel() { cancelAnimationFrame(raf); reset(); done(); }, finish() { this.cancel(); } };
    }
    const EASE = "cubic-bezier(.22,1,.36,1)";
    let anims = [];
    // pinaliit na kopya (isang beses lang): mabigat i-animate ang malaking litrato
    async function lighten(it) {
        if (it.light)
            return it.light;
        const i = it.img, k = Math.min(1, 1080 / Math.max(i.naturalWidth, i.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(i.naturalWidth * k);
        c.height = Math.round(i.naturalHeight * k);
        c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
        const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
        c.width = c.height = 16;
        c.getContext("2d").drawImage(i, 0, 0, 16, 16);
        it.tint = c.toDataURL();
        return it.light = URL.createObjectURL(blob);
    }
    const warm = setInterval(() => { if (engineReady) {
        clearInterval(warm);
        (async () => { for (const it of items)
            await lighten(it).catch(() => { }); })();
    } }, 500);
    popupBtn.onclick = async () => {
        var _a;
        const it = items[currentIndex];
        if (!it || !view.classList.contains("hidden"))
            return;
        reset();
        const my = token, img = $("fullImg");
        const hit = found.get(currentIndex) || seen.get(currentIndex); // ang mismong larawang pinindot, hindi ang huling na-track na iba
        startQuad = (hit === null || hit === void 0 ? void 0 : hit.quad) || scanned();
        startShape = ((_a = ((hit === null || hit === void 0 ? void 0 : hit.shape) || (window.quad && performance.now() - window.quad.at < 700 ? window.quad.shape : null))) === null || _a === void 0 ? void 0 : _a.map(p => [...p])) || null; // kunin agad bago tumigil ang tracking
        const off = sv.getBoundingClientRect();
        startQuad = startQuad.map(([x, y]) => [x + off.left, y + off.top]);
        video.pause(); // nakahinto ang camera para hindi umalis ang larawan sa pinanggalingan
        img.src = await lighten(it);
        img.alt = it.title || "";
        await img.decode().catch(() => { });
        await frameUp(it.frame);
        if (my !== token)
            return;
        img.closest(".frame-art").style.setProperty("--ar", img.naturalWidth / img.naturalHeight || 1);
        $("sheet").style.setProperty("--ar", img.naturalWidth / img.naturalHeight || 1);
        $("backdrop").style.backgroundImage = `url(${img.src})`;
        $("backdrop").dataset.tint = it.tint;
        $("fullTitle").textContent = it.title || it.name || "";
        subtitle(it);
        build(it.description);
        schedule(0);
        try {
            controller === null || controller === void 0 ? void 0 : controller.stopProcessVideo();
        }
        catch { }
        view.classList.remove("hidden", "closing");
        box.scrollTop = 0;
        loadAudio(it.audio, token);
        if (it.audio)
            setTimeout(() => { if (my === token && preview !== true && !playing)
                play(); }, 900);
        else
            startPreview();
        const run = (el, frames, duration, delay = 0) => el.animate(frames, { duration: calm ? 1 : duration, delay: calm ? 0 : delay, easing: EASE, fill: "both" });
        const art = img.parentElement;
        const $s = q => $("sheet").querySelector(q);
        const rise = (el, y, delay) => run(el, [{ opacity: 0, transform: `translate3d(0,${y}px,0)` }, { opacity: 1, transform: "none" }], 620, delay);
        // kopya ng buong larawan: sa simula, kung ano lang ang na-scan ang kita at nasa mismong puwesto nito
        const flight = () => {
            const wrap = $s(".art"), a = art.getBoundingClientRect(), ar = img.naturalWidth / img.naturalHeight;
            const du = hole ? Math.min(1, a.width / a.height / ar) : 1, dv = hole ? Math.min(1, ar / (a.width / a.height)) : 1;
            const Z = hole ? 1.05 : 1, iu = du / Z, iv = dv / Z;
            const u0 = (1 - iu) / 2, v0 = (1 - dv) * 0.3 + (dv - iv) / 2, w = a.width / iu, h = a.height / iv, x = a.left - u0 * w, y = a.top - v0 * h;
            const end = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
            const shape = startShape || [[0, 0], [1, 0], [1, 1], [0, 1]];
            const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length, cy = shape.reduce((s, p) => s + p[1], 0) / shape.length;
            const ring = Array.from({ length: 72 }, (_, n) => {
                const dx = Math.cos(n / 72 * 2 * Math.PI), dy = Math.sin(n / 72 * 2 * Math.PI);
                let near = Infinity;
                shape.forEach(([ax, ay], i) => {
                    const [bx, by] = shape[(i + 1) % shape.length], ex = bx - ax, ey = by - ay, d = dx * ey - dy * ex;
                    if (!d)
                        return;
                    const t = ((ax - cx) * ey - (ay - cy) * ex) / d, q = ((ax - cx) * dy - (ay - cy) * dx) / d;
                    if (t > 0 && q >= -1e-6 && q <= 1 + 1e-6)
                        near = Math.min(near, t);
                });
                const r = near === Infinity ? 0.5 : near, box = 0.5 / Math.max(Math.abs(dx), Math.abs(dy));
                const [hu, hv] = hole ? hole.p[n] : [0.5 + dx * box, 0.5 + dy * box];
                return [[cx + dx * r, cy + dy * r], [u0 + hu * iu, v0 + hv * iv]];
            });
            const fly = Object.assign(img.cloneNode(), { id: "", alt: "" });
            fly.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;max-width:none;max-height:none;margin:0;z-index:5;pointer-events:none;transform-origin:0 0;will-change:transform`;
            const frames = Array.from({ length: 49 }, (_, n) => {
                const k = n / 48, p = k < .5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
                const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = startQuad.map((c, i) => [c[0] + (end[i][0] - c[0]) * p, c[1] + (end[i][1] - c[1]) * p]);
                const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
                const den = dx1 * dy2 - dx2 * dy1 || 1, g = (sx * dy2 - dx2 * sy) / den, j = (dx1 * sy - sx * dy1) / den;
                return {
                    transform: `matrix3d(${(x1 - x0 + g * x1) / w},${(y1 - y0 + g * y1) / w},0,${g / w},${(x3 - x0 + j * x3) / h},${(y3 - y0 + j * y3) / h},0,${j / h},0,0,1,0,${x0},${y0},0,1)`,
                    clipPath: `polygon(${ring.map(([[u, v], [x2, y2]]) => `${(u + (x2 - u) * p) * w}px ${(v + (y2 - v) * p) * h}px`).join(",")})`,
                    offset: k
                };
            });
            view.append(fly);
            const move = fly.animate(frames, { duration: calm ? 1 : 950, easing: "linear", fill: "both" });
            const fade = run(fly, [{ opacity: 1 }, { opacity: 0 }], 160, 1300);
            fade.onfinish = fade.oncancel = () => fly.remove();
            return [move, fade, run(wrap, [{ opacity: 0 }, { opacity: 1 }], 550, 750)];
        };
        anims = [
            run($("sheet"), [{ backgroundColor: "rgba(13,13,16,0)" }, { backgroundColor: "rgba(13,13,16,1)" }], 800),
            run($("backdrop"), [{ opacity: 0 }, { opacity: 0.3 }], 700, 250),
            run($("closeFull"), [{ opacity: 0 }, { opacity: 1 }], 400, 600),
            ...flight(),
            rise($("fullName"), 16, 760), rise($("fullTitle"), 20, 840), rise($s("#lyrics"), 26, 940), rise($s(".player"), 34, 1040)
        ];
    };
    // sa mismong pindot: payagan ang audio ng browser, at humingi ng sensor para sa depth
    const openFull = popupBtn.onclick;
    let base = null;
    const art = () => document.querySelector("#sheet>.art");
    function tilt(x, y) {
        const a = art();
        if (!a.classList.contains("depth"))
            return;
        x = Math.max(-1, Math.min(1, x));
        y = Math.max(-1, Math.min(1, y));
        a.style.setProperty("--x", x);
        a.style.setProperty("--y", y);
    }
    const onTilt = e => { if (e.gamma == null)
        return; base || (base = [e.gamma, e.beta]); tilt((e.gamma - base[0]) / 18, (e.beta - base[1]) / 18); };
    popupBtn.onclick = () => {
        var _a, _b;
        const it = items[currentIndex];
        if (!it || !view.classList.contains("hidden"))
            return;
        try {
            (_b = (_a = window.DeviceOrientationEvent) === null || _a === void 0 ? void 0 : _a.requestPermission) === null || _b === void 0 ? void 0 : _b.call(_a).catch(() => { });
        }
        catch { }
        openFull(); // sabay na tumatakbo hanggang sa unang await
        if (it.audio) {
            audio.src = it.audio;
            audio.muted = true;
            audio.play().catch(() => { });
            audio.pause();
            audio.muted = false;
        }
        base = null;
        art().classList.remove("depth");
        art().removeAttribute("style");
        const my = token;
        setTimeout(() => { if (my === token && !matchMedia("(prefers-reduced-motion: reduce)").matches)
            art().classList.add("depth"); }, 1600);
    };
    addEventListener("deviceorientation", onTilt);
    $("sheet").addEventListener("pointermove", e => {
        const r = art().getBoundingClientRect();
        if (e.clientY < r.bottom)
            tilt((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1);
    });
    // pagsara: bagong animation mula sa kasalukuyang puwesto, walang talon o kurap
    $("closeFull").onclick = async () => {
        if (view.classList.contains("closing"))
            return;
        view.classList.add("closing");
        $("zoomView").classList.add("hidden");
        token++;
        audio.pause();
        setPlaying(false);
        anims.forEach(a => a.finish()); // itigil muna ang pasok bago ang labas
        const art = $("fullImg").parentElement, o = { duration: calm ? 1 : 420, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" };
        const drop = (q, y, delay) => $("sheet").querySelector(q).animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate3d(0,${y}px,0)` }], { ...o, duration: calm ? 1 : 220, delay: calm ? 0 : delay });
        const out = [
            drop(".player", 60, 0), drop("#lyrics", 34, 40), drop(".head", 24, 80),
            document.querySelector("#sheet>.art").animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-10px) scale(1.04)", opacity: 1, offset: 0.3 }, { transform: "translateY(24px) scale(.8)", opacity: 0 }], { ...o, duration: calm ? 1 : 620, delay: calm ? 0 : 100, easing: "cubic-bezier(.7,0,.2,1)" }),
            $("sheet").animate([{ opacity: 1 }, { opacity: 0 }], { ...o, duration: calm ? 1 : 320, delay: calm ? 0 : 420, easing: "ease-in-out" })
        ];
        await Promise.all(out.map(a => a.finished)).catch(() => { });
        view.classList.add("hidden");
        [...anims, ...out].forEach(a => a.cancel());
        anims = [];
        reset();
        setTimeout(() => { if (view.classList.contains("hidden"))
            resumeScanner(); }, 150);
    };
})();
// kapag mabagal ang phone, patayin ang blur nang kusa
let frames = 0, t0 = 0;
setTimeout(() => requestAnimationFrame(function count(t) {
    t0 || (t0 = t);
    frames++;
    if (t - t0 < 2000)
        return requestAnimationFrame(count);
    if (frames / ((t - t0) / 1000) < 40)
        document.body.classList.add("lite");
}), 8000);
// pindutin ang larawan: buong view na may zoom (kurot, double tap, hila, scroll)
(() => {
    const lb = document.createElement("div");
    lb.id = "zoomView";
    lb.className = "hidden";
    lb.innerHTML = '<img alt=""><button class="x" aria-label="Isara ang zoom">✕</button><div class="zbar"><button data-z="0.7" aria-label="Paliitin">−</button><span>100%</span><button data-z="1.4" aria-label="Palakihin">+</button></div><p>Kurutin o i-double tap para mag-zoom</p>';
    $("fullView").append(lb);
    const img = lb.querySelector("img"), pts = new Map();
    let queued = 0, z = 1, x = 0, y = 0, lastTap = 0, moved = 0;
    const apply = smooth => {
        z = Math.min(5, Math.max(1, z));
        const mx = (z - 1) * img.clientWidth / 2, my = (z - 1) * img.clientHeight / 2;
        x = Math.min(mx, Math.max(-mx, x));
        y = Math.min(my, Math.max(-my, y));
        img.style.transition = smooth ? "transform .25s ease-out" : "none";
        queued || (queued = requestAnimationFrame(() => {
            queued = 0;
            img.style.transform = `translate3d(${x}px,${y}px,0) scale(${z})`;
            lb.querySelector("span").textContent = Math.round(z * 100) + "%";
        }));
    };
    const clip = $("fullImg").parentElement;
    clip.tabIndex = 0;
    clip.setAttribute("role", "button");
    clip.setAttribute("aria-label", "Tingnan nang buo");
    const fromClip = () => {
        const a = clip.getBoundingClientRect(), b = img.getBoundingClientRect();
        return `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${Math.max(a.width / b.width, a.height / b.height)})`;
    };
    clip.onclick = async () => {
        img.src = $("fullImg").src;
        z = 1;
        x = y = 0;
        pts.clear();
        lb.classList.remove("hidden");
        apply();
        lb.style.setProperty("--tint", `url(${$("backdrop").dataset.tint})`);
        if (calm)
            return;
        lb.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "ease-out" });
        await img.decode().catch(() => { });
        img.animate([{ transform: fromClip() }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.22,1,.36,1)" });
    };
    clip.onkeydown = e => { if (e.key === "Enter")
        clip.onclick(); };
    lb.querySelector(".x").onclick = async () => {
        if (!calm) {
            const o = { duration: 360, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" };
            const move = img.animate([{ transform: img.style.transform || "none" }, { transform: fromClip() }], o);
            const fade = lb.animate([{ opacity: 1 }, { opacity: 1, offset: .4 }, { opacity: 0 }], o);
            await fade.finished;
            lb.classList.add("hidden");
            move.cancel();
            fade.cancel();
        }
        lb.classList.add("hidden");
    };
    lb.querySelectorAll("[data-z]").forEach(b => b.onclick = () => { z *= +b.dataset.z; apply(true); });
    img.onpointerdown = e => {
        img.setPointerCapture(e.pointerId);
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        moved = 0;
    };
    img.onpointermove = e => {
        var _a;
        const old = pts.get(e.pointerId);
        if (!old)
            return;
        const other = (_a = [...pts].find(([id]) => id !== e.pointerId)) === null || _a === void 0 ? void 0 : _a[1];
        if (other)
            z *= Math.hypot(e.clientX - other[0], e.clientY - other[1]) / (Math.hypot(old[0] - other[0], old[1] - other[1]) || 1);
        else {
            x += e.clientX - old[0];
            y += e.clientY - old[1];
        }
        moved += Math.abs(e.clientX - old[0]) + Math.abs(e.clientY - old[1]);
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        apply();
    };
    img.onpointerup = e => {
        pts.delete(e.pointerId);
        if (moved > 8 || pts.size)
            return;
        if (e.timeStamp - lastTap < 300) {
            z = z > 1 ? 1 : 2.5;
            x = y = 0;
            apply(true);
            lastTap = 0;
        }
        else
            lastTap = e.timeStamp;
    };
    img.onpointercancel = e => pts.delete(e.pointerId);
    lb.onwheel = e => { e.preventDefault(); z *= e.deltaY < 0 ? 1.12 : 0.89; apply(); };
})();
// Tagalog / English para sa buong program
(() => {
    const D = Object.fromEntries(`I-scan ang larawan|Scan the picture
Paano mo gustong tumingin?|How would you like to look?
Tingnan sa 3D|View in 3D
Malapit na|Coming soon
Bawat larawan ay may kuwentong naghihintay.|Every picture has a story waiting.
I-scan ang obra|Scan the artwork
May lihim ang bawat obra|Every artwork holds a secret
Gamitin ang camera sa totoong larawan|Use your camera on the real picture
Itapat|Point
ang phone sa larawan.|your phone at the picture.
Ipasok|Fit
ito nang buo sa kahon.|the whole picture inside the box.
Pindutin|Tap
ang “Tignan”.|“View” to open it.
Tip: kurutin ang screen, o hilahin ang isang kanto ng kahon gamit ang isang daliri, para baguhin ang laki.|Tip: pinch the screen, or drag a corner of the box with one finger, to resize it.
Naiintindihan ko|Got it
Pindutin para may tunog|Tap for sound
May tunog ang guide|Guide sound on
Tignan|View
Itapat ang picture sa loob|Place the picture inside
Itapat ang larawan sa loob ng kahon|Place the picture inside the box
Dapat buo itong kita.|The whole picture should be visible.
Wait sa scan…|Preparing the scanner…
Handa na ang scanner|Scanner is ready
Ina-analyze ang mga larawan…|Analyzing pictures…
Kinukuha ang mga larawan...|Getting the pictures...
Hindi natapos ang pag-analyze|Analysis did not finish
Binubuksan ang camera...|Opening camera...
Dina-download ang scanner engine...|Downloading the scanner...
Mabagal ang internet, hintay lang po.|Slow internet, please wait.
Isang beses lang ito, pagkatapos ay naka-save na.|This happens once, then it is saved.
Hindi mabuksan ang scanner|Scanner could not open
Hindi pinayagan ang camera. Payagan ito sa settings ng browser, tapos subukan ulit.|Camera was blocked. Allow it in browser settings, then try again.
Subukan ulit|Try again
Walang flash|No flash
Sandali, ina-analyze pa|One moment, still analyzing
Huwag gumalaw|Hold still
Ayos na|All set
Buksan gamit ang https o localhost, hindi direkta mula sa file|Open with https or localhost, not from a file
Binubuksan ang larawan…|Opening picture…
Kurutin o i-double tap para mag-zoom|Pinch or double tap to zoom
Inihahanda ang audio…|Preparing audio…
Walang audio, teksto lang ang gagalaw.|No audio, text only.
Hindi mahanap ang audio, teksto lang ang gagalaw.|Audio not found, text only.
Hindi ma-play ang audio. Pindutin ulit.|Audio could not play. Tap again.`.split("\n").map(l => l.split("|")));
    const P = [[/^Ina-analyze ang mga larawan\.\.\./, "Analyzing pictures..."], [/^Ina-analyze…/, "Analyzing…"], [/^Hindi mahanap ang file:/, "File not found:"], [/^Hindi mabuksan ang larawan:/, "Could not open picture:"], [/^Hindi gumana ang face detection:/, "Face detection failed:"]];
    let lang = "tl";
    try {
        lang = localStorage.getItem("lang") || "tl";
    }
    catch { }
    const english = s => { const k = s.trim(); if (D[k])
        return s.replace(k, D[k]); const p = P.find(p => p[0].test(k)); return p ? s.replace(p[0], p[1]) : s; };
    const tr = n => {
        if (n.nodeValue !== n.en)
            n.tl = n.nodeValue;
        const want = lang === "en" ? english(n.tl) : n.tl;
        n.en = lang === "en" ? want : undefined;
        if (n.nodeValue !== want)
            n.nodeValue = want;
    };
    const walk = root => {
        if (root.nodeType === 3)
            return tr(root);
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (w.nextNode())
            if (!w.currentNode.parentElement.closest("#lyrics,#fullTitle,style,script"))
                tr(w.currentNode);
    };
    const sw = document.createElement("button");
    sw.id = "langBtn";
    document.body.append(sw);
    const show = () => {
        sw.innerHTML = `<b>${lang.toUpperCase()}</b>`;
        sw.setAttribute("aria-label", lang === "tl" ? "Translate to English" : "Isalin sa Tagalog");
        document.documentElement.lang = lang === "tl" ? "fil" : "en";
        walk(document.body);
    };
    new MutationObserver(list => list.forEach(m => m.type === "characterData" ? tr(m.target) : m.addedNodes.forEach(walk)))
        .observe(document.body, { subtree: true, childList: true, characterData: true });
    // sariling teksto mo: title_en / description_en mula sa data.json
    const open = popupBtn.onclick;
    let shown = -1;
    popupBtn.onclick = () => {
        var _a;
        const it = items[currentIndex];
        if (!it)
            return;
        shown = currentIndex;
        (_a = it.tlText) !== null && _a !== void 0 ? _a : (it.tlText = [it.title, it.description]);
        [it.title, it.description] = lang === "en" ? [it.title_en || it.tlText[0], it.description_en || it.tlText[1]] : it.tlText;
        return open();
    };
    let busy = false;
    sw.onclick = async () => {
        if (busy)
            return;
        busy = true;
        lang = lang === "tl" ? "en" : "tl";
        try {
            localStorage.setItem("lang", lang);
        }
        catch { }
        const open = !$("fullView").classList.contains("hidden");
        const parts = [...document.querySelectorAll(open ? "#fullTitle, #lyrics, #audioNote" : "#intro .card>*:not(svg), #hint, #popupBtn, #toolbar span, #errorBox>*")];
        const fade = (from, to, duration) => parts.map(el => el.animate([{ opacity: from }, { opacity: to }], { duration: calm ? 1 : duration, easing: "ease", fill: "forwards" }));
        const out = fade(1, 0, 110);
        await Promise.all(out.map(a => a.finished)).catch(() => { });
        show();
        const it = items[shown];
        if (open && (it === null || it === void 0 ? void 0 : it.tlText)) {
            [it.title, it.description] = lang === "en" ? [it.title_en || it.tlText[0], it.description_en || it.tlText[1]] : it.tlText;
            window.relang(it);
        }
        const back = fade(0, 1, 180);
        out.forEach(a => a.cancel());
        await Promise.all(back.map(a => a.finished)).catch(() => { });
        back.forEach(a => a.cancel());
        busy = false;
    };
    show();
})();
// tunog sa bawat hakbang ng guide (kailangan muna ng isang tap, patakaran ng browser)
(() => {
    let ctx = null, step = -1;
    function chime(i) {
        const t = ctx.currentTime, root = [523.25, 659.25, 783.99][i];
        [[1, 0, 0.16], [2, 0.01, 0.05], [1.5, 0.09, 0.1], [3, 0.09, 0.025]].forEach(([mult, at, vol]) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.setValueAtTime(root * mult * 0.97, t + at);
            o.frequency.exponentialRampToValueAtTime(root * mult, t + at + 0.05);
            g.gain.setValueAtTime(0.0001, t + at);
            g.gain.exponentialRampToValueAtTime(vol, t + at + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.7);
            o.connect(g);
            g.connect(ctx.destination);
            o.start(t + at);
            o.stop(t + at + 0.75);
        });
    }
    const unlock = () => { ctx !== null && ctx !== void 0 ? ctx : (ctx = new (window.AudioContext || window.webkitAudioContext)()); if (ctx.state !== "running")
        ctx.resume(); };
    ["pointerdown", "keydown"].forEach(e => document.addEventListener(e, unlock, { passive: true }));
    unlock();
    setInterval(() => {
        if (ctx.state !== "running" || document.hidden || intro.classList.contains("hidden") || intro.classList.contains("leaving") || !intro.classList.contains("play") || intro.classList.contains("entering"))
            return step = -1;
        const a = intro.querySelector("li").getAnimations()[0];
        if (!a)
            return;
        const ms = a.currentTime % 7000, now = ms < 2300 ? 0 : ms < 4550 ? 1 : 2;
        if (now !== step) {
            step = now;
            chime(now);
        }
    }, 80);
})();
setInterval(() => { const s = $("seek"); s.style.setProperty("--p", s.value / 10 + "%"); }, 200);

/* 3D: inihahanda na sa home pa lang, kaya morph agad pagpindot */
(() => {
const btn = document.getElementById("view3dBtn"), scan = document.getElementById("actualBtn"), landing = document.getElementById("landing");
if (!btn || !landing) return;
const wait = ms => new Promise(r => setTimeout(r, ms));
const note = document.createElement("p");
note.setAttribute("role", "status");
note.style.cssText = "grid-column:1/-1;margin:10px 0 0;text-align:center;color:#d9bd7c;font:14px system-ui,sans-serif";
landing.append(note);
const boot = document.getElementById("boot");
if (boot) boot.remove();

const host = document.createElement("div");       // hindi ito inililipat, para hindi mag-reload ang museum
host.style.cssText = "position:fixed;inset:0;transform-origin:0 0;overflow:hidden;opacity:0;pointer-events:none;z-index:0;visibility:visible";
host.innerHTML = '<div style="position:absolute;inset:0;transform-origin:0 0"><iframe title="3D museum" tabindex="-1" style="position:absolute;inset:0;width:100%;height:100%;border:0;background:#140c0e"></iframe></div>'
  + '<button type="button" aria-label="Bumalik" style="position:absolute;left:14px;top:calc(12px + env(safe-area-inset-top,0px));width:44px;height:44px;padding:0;border-radius:50%;border:1px solid #d9a441;background:#1c1012e6;color:#f6ecd9;font:26px/1 system-ui;transition:opacity .3s">‹</button>';
host.setAttribute("inert", "");
document.body.prepend(host);
const pane = host.children[0], frame = pane.firstChild, back = host.children[1];
let win = null, open = false, moving = [];
// bintanang lumalaki mula sa button: baligtad ang galaw ng loob kaya hindi napipiga ang museum
function morph(out) {
  moving.forEach(a => a.cancel());
  const r = btn.getBoundingClientRect(), W = innerWidth, H = innerHeight, outer = [], inner = [];
  for (let n = 0; n <= 60; n++) {
    const k = n / 60, e = k < .5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2, p = out ? 1 - e : e;
    const x = r.left * (1 - p), y = r.top * (1 - p), sx = r.width / W + (1 - r.width / W) * p, sy = r.height / H + (1 - r.height / H) * p;
    outer.push({ transform: `translate3d(${x}px,${y}px,0) scale(${sx},${sy})`, opacity: Math.min(1, p * 3) });
    inner.push({ transform: `scale(${1 / sx},${1 / sy}) translate3d(${-x}px,${-y}px,0)` });
  }
  const o = { duration: 700, fill: "both" };
  moving = [host.animate(outer, o), pane.animate(inner, o)];
  host.style.overflow = "hidden";
  return moving[0].finished;
}

function close() {
  if (!open) return;
  open = false;
  back.style.opacity = 0; host.style.pointerEvents = "none"; host.setAttribute("inert", "");
  if (win) { const x = win.document.getElementById("x"); if (x) x.click(); if (win.museum && win.museum.inside()) win.museum.enter(); }   // umaatras habang lumiliit
  morph(true).then(() => {
    if (open) return;
    host.style.opacity = 0; host.style.zIndex = 0; moving.forEach(a => a.cancel());
    if (win && win.museum) win.museum.outside();
  }).catch(() => {});
}
addEventListener("popstate", close);
back.onclick = () => history.back();

btn.addEventListener("click", async () => {
  if (open) return;
  open = true;
  if (!frame.getAttribute("src")) frame.src = "museum.html";
  history.pushState({ museum: true }, "");
  host.removeAttribute("inert");
  host.style.opacity = 1; host.style.pointerEvents = "auto"; host.style.zIndex = 100;
  back.style.opacity = 1;
  if (win && win.museum) {
    win.museum.outside();
    setTimeout(() => { if (open && !win.museum.inside()) win.museum.enter(); }, 380);   // habang patapos ang morph
  }
  await morph(false).catch(() => {});
  if (open) back.style.opacity = 1;
});

// indicator: hiwalay ang lagay ng 3D at ng scanner, at parehong laging napipindot
note.style.cssText += ";line-height:1.8;white-space:pre-line";
let museum = "Inihahanda ang 3D…";
const lib = document.getElementById("libStatus");
const tick = setInterval(() => {
  if (!note.isConnected) return clearInterval(tick);
  const scanner = engineReady ? "Handa na ang scanner"
    : /Hindi natapos/.test(lib.textContent) ? "Scanner: susubukan ulit pagpindot"
    : analyzePct ? `Scanner: ina-analyze ${Math.round(analyzePct)}%` : "Scanner: naghahanda…";
  note.textContent = museum + "\n" + scanner;
}, 300);

// ang museum ang unang inihahanda, kasimbilis ng manual na pagbukas
(() => {
  frame.src = "museum.html";
  const began = performance.now();
  const check = setInterval(() => {
    let w = null, done = false;
    try {
      w = frame.contentWindow;
      const d = w.document;
      done = d.readyState === "complete" && !d.getElementById("ld") && !!d.querySelector("canvas");
    } catch (e) {}
    const late = performance.now() - began > 30000;
    if (!done && !late) return;
    clearInterval(check);
    if (done) {
      win = w;
      if (!open && win.museum) {
        try { if (win.museum.warm) win.museum.warm(); else win.museum.outside(); } catch (e) { win.museum.outside(); }
      }
      back.hidden = !!win.document.getElementById("k");     // may sariling Bumalik na ang bagong museum.html
    }
    museum = done ? "Handa na ang 3D" : "Hindi pa handa ang 3D, subukan pa ring pindutin";
    dispatchEvent(new Event("museum-ready"));               // saka pa lang mag-a-analyze
  }, 100);
})();
})();
