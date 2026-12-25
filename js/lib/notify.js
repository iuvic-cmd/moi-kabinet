/**
 * notify.js — Всплывающие уведомления (тосты) и звуки (в стиле старой «аськи», синтезируются в браузере, файлов нет).
 */
(function (global) {

    // ---------- Звуки ----------
    // Файлы лежат в папке sounds/ (кэшируются сервис-воркером). Играем через Web Audio: мгновенно и без задержки.
    const SKEY = "snd_on";
    // Каждому событию — свой звук: вкладки (шелест листа — page), месяцы (flip), галочки плана, трата, доход, перевод, платёж, отмена.
    // Резкий короткий «tap» теперь только для запретов и ошибок (err): не хватает денег, нельзя удалить, неверный ввод.
    const FILES = { tap: ["sounds/tap.mp3", 0.8], page: ["sounds/page.mp3", 1], flip: ["sounds/flip.mp3", 1], done: ["sounds/done.mp3", 0.8], undo: ["sounds/undo.mp3", 0.6],
        err: ["sounds/tap.mp3", 0.8], spend: ["sounds/spend.mp3", 0.8], income: ["sounds/income.mp3", 0.8], transfer: ["sounds/transfer.mp3", 0.8],
        pay: ["sounds/pay.mp3", 0.6], ok: ["sounds/spend.mp3", 0.8] };
    let actx = null, loading = false;
    const bufs = {};
    const enabled = () => { try { return localStorage.getItem(SKEY) !== "0"; } catch (e) { return true; } };
    // Контекст создаётся сразу при открытии страницы (в «спящем» виде), и звуки загружаются заранее —
    // иначе самое первое нажатие на каждой странице проходило бы без звука. «Просыпается» он на нажатии.
    function ctx(wake = true) {
        try {
            if (!actx) { const C = global.AudioContext || global.webkitAudioContext; if (!C) return null; actx = new C(); }
            if (wake && actx.state === "suspended") actx.resume();
            if (!loading) { loading = true; load(); }
            return actx;
        } catch (e) { return null; }
    }
    ctx(false);
    function load() {
        Object.keys(FILES).forEach(k => {
            if (k === "ok") return;
            fetch(FILES[k][0]).then(r => r.arrayBuffer())
                .then(ab => new Promise((ok, no) => actx.decodeAudioData(ab, ok, no)))
                .then(b => { bufs[k] = b; }).catch(() => { /* звук не обязателен */ });
        });
    }
    function play(name) {
        if (!enabled() || !FILES[name]) return;
        const c = ctx(); if (!c) return;
        if (name === "ok") name = "spend";
        if (!bufs[name]) return;
        try {
            const src = c.createBufferSource(), g = c.createGain();
            src.buffer = bufs[name]; g.gain.value = (FILES[name] || FILES.spend)[1];
            src.connect(g); g.connect(c.destination); src.start(0);
        } catch (e) { /* звук не обязателен */ }
    }
    // Нижнее меню: шелест листа при переходе. Страница перезагружается, поэтому переход чуть откладываем (0,3 с), чтобы звук успел прозвучать.
    document.addEventListener("click", ev => {
        const a = ev.target && ev.target.closest ? ev.target.closest(".tabbar a[href]") : null;
        if (!a || !enabled() || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
        const href = a.getAttribute("href");
        if (a.classList.contains("active") || !ctx()) return;
        ev.preventDefault();
        play("page");
        setTimeout(() => { location.href = href; }, 300);
    }, true);
    // Кнопка «выключить звук» на каждой странице (маленькая, слева над нижним меню)
    function muteBtn() {
        if (document.getElementById("sndMute") || !document.body) return;
        const b = document.createElement("button");
        b.id = "sndMute"; b.type = "button"; b.setAttribute("aria-label", "Включить или выключить звуки");
        b.style.cssText = "position:fixed;left:8px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:40;width:34px;height:34px;border-radius:50%;border:1px solid var(--border,#ccc);background:var(--card,#fff);color:inherit;font-size:16px;line-height:1;padding:0;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.18);-webkit-tap-highlight-color:transparent";
        const paint = () => { const on = enabled(); b.textContent = on ? "🔔" : "🔕"; b.style.opacity = on ? ".7" : ".5"; };
        b.onclick = () => { Sound.set(!enabled()); };
        global.addEventListener("snd-change", paint);
        paint(); document.body.appendChild(b);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", muteBtn); else muteBtn();

    function show(message, isError = false) {
        if (isError) play("err");
        // Удаляем предыдущее, если висит
        const old = document.querySelector(".toast");
        if (old) old.remove();

        const el = document.createElement("div");
        el.className = "toast" + (isError ? " error" : "");
        el.innerText = message;
        
        document.body.appendChild(el);
        
        // Плавное появление (анимация в CSS)
        requestAnimationFrame(() => el.classList.add("show"));
        
        // Скрытие через 2.5 секунды
        setTimeout(() => {
            el.classList.remove("show");
            setTimeout(() => el.remove(), 300);
        }, 2500);
    }

    global.Notify = {
        show(msg) { show(msg, false); },
        error(msg) { show(msg, true); }
    };
    global.Sound = {
        play,
        isOn: enabled,
        set(v) {
            try { localStorage.setItem(SKEY, v ? "1" : "0"); } catch (e) { /* ничего */ }
            try { global.dispatchEvent(new Event("snd-change")); } catch (e) { /* ничего */ }
            if (v) play("done");
        }
    };
})(window);