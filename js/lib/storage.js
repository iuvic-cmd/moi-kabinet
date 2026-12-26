/**
 * storage.js — Единственный слой доступа к localStorage.
 * Все ключи приложения живут в префиксе "cabinet.v1."
 * Если запись не удалась (нет места, приватный режим), данные временно держатся в памяти,
 * а сверху показывается красная плашка: иначе они молча пропали бы при закрытии приложения.
 */
(function (global) {
    const PREFIX = "cabinet.v1.";
    const memFallback = {}; // Запасник на случай Private Mode или ошибки записи
    let banner = null, blocked = false;
    let depth = 0; const cache = new Map();   // кэш разобранного JSON на время одного расчёта (см. batch)

    const PENDING = PREFIX + "pending";          // копия несохранённого в sessionStorage: переживает переход между страницами
    const CORRUPT = PREFIX + "backup_corrupt_";   // нетронутый текст ключей, которые не читаются (в копии не входит: backup_*)
    const ACK = PREFIX + "backup_corrupt-ack";
    let mirrored = true;                          // удалось ли положить несохранённое в sessionStorage

    function persistPending() {
        try {
            if (Object.keys(memFallback).length) sessionStorage.setItem(PENDING, JSON.stringify(memFallback));
            else sessionStorage.removeItem(PENDING);
            mirrored = true;
        } catch (e) { mirrored = false; }
    }
    const readable = raw => { try { JSON.parse(raw); return true; } catch (e) { return false; } };
    function corruptCopies() {
        const out = [];
        try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(CORRUPT)) out.push(k); } } catch (e) {}
        return out;
    }
    // Сохраняет нечитаемый текст отдельно. false — сохранить не удалось (тогда оригинал перезаписывать нельзя)
    function quarantine(fullKey, raw) {
        try {
            if (corruptCopies().some(k => localStorage.getItem(k) === raw)) return true;
            let name = CORRUPT + fullKey.slice(PREFIX.length);
            if (localStorage.getItem(name) !== null) name += "_" + Date.now();
            localStorage.setItem(name, raw);
            localStorage.removeItem(ACK);
            showCorrupt();
            return true;
        } catch (e) { showCorrupt(); return false; }
    }

    function whenBody(fn) {
        if (typeof document === "undefined") return;
        if (document.body) fn(); else if (document.addEventListener) document.addEventListener("DOMContentLoaded", fn);
    }
    function download(name, text) {
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })), a = document.createElement("a");
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    let corruptBanner = null;
    function showCorrupt() {
        whenBody(() => {
            if (corruptBanner) return;
            corruptBanner = document.createElement("div");
            corruptBanner.id = "corruptWarn";
            corruptBanner.setAttribute("style", "position:fixed;left:0;right:0;bottom:80px;z-index:9001;background:#b45309;color:#fff;padding:10px 12px;font:600 13px/1.35 -apple-system,sans-serif;text-align:center");
            corruptBanner.innerHTML = '⚠ Часть данных повреждена. Оригинал сохранён отдельно. Прежние данные можно вернуть в «Настройках» из автокопии.<br>' +
                '<button type="button" data-dl>Скачать повреждённое</button> <button type="button" data-ok>Понятно</button>';
            corruptBanner.querySelector("[data-dl]").onclick = () => download("povrezhdennye-dannye.txt",
                corruptCopies().map(k => k + "\n" + localStorage.getItem(k)).join("\n\n"));
            corruptBanner.querySelector("[data-ok]").onclick = () => { try { localStorage.setItem(ACK, "1"); } catch (e) {} corruptBanner.remove(); corruptBanner = null; };
            document.body.appendChild(corruptBanner);
        });
    }

    function showBanner() {
        const build = () => {
            if (banner || !document.body) return;
            banner = document.createElement("div");
            banner.id = "storageWarn";
            banner.setAttribute("style", "position:fixed;left:0;right:0;top:0;z-index:9000;background:#ff3b30;color:#fff;" +
                "padding:calc(8px + env(safe-area-inset-top,0px)) 12px 8px;font:600 13px/1.35 -apple-system,sans-serif;text-align:center");
            banner.innerHTML = '⚠ Данные не сохраняются в память телефона. Не закрывайте приложение и сделайте копию: ' +
                '<button type="button" id="storageSave">Скачать копию сейчас</button>';
            document.body.appendChild(banner);
            const b = banner.querySelector && banner.querySelector("#storageSave");
            if (b) b.onclick = () => { try { Backup.download(); } catch (e) { alert(e.message); } };
        };
        if (document.body) build(); else document.addEventListener("DOMContentLoaded", build);
    }
    function hideBanner() {
        if (banner && !blocked && !Object.keys(memFallback).length) { banner.remove(); banner = null; }
    }

    // Проверка при загрузке: работает ли запись вообще
    try { const k = PREFIX + "__probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); }
    catch (e) { blocked = true; showBanner(); }

    // Несохранённое с прошлой страницы: возвращаем в память и пробуем записать
    try {
        const saved = JSON.parse(sessionStorage.getItem(PENDING) || "{}");
        Object.keys(saved).forEach(k => {
            try { localStorage.setItem(k, JSON.stringify(saved[k])); }
            catch (e) { memFallback[k] = saved[k]; }
        });
        persistPending();
        if (Object.keys(memFallback).length) showBanner();
    } catch (e) {}
    // Проверка при загрузке: все ли ключи читаются
    try {
        const bad = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(PREFIX) && !k.startsWith(CORRUPT) && !readable(localStorage.getItem(k))) bad.push(k);
        }
        bad.forEach(k => quarantine(k, localStorage.getItem(k)));
        if (corruptCopies().length && localStorage.getItem(ACK) === null) showCorrupt();
    } catch (e) {}
    if (global.addEventListener) global.addEventListener("beforeunload", e => {
        if (!mirrored && Object.keys(memFallback).length) { e.preventDefault(); e.returnValue = ""; }
    });

    const Storage = {
        get(key, defaultValue = null) {
            const fullKey = PREFIX + key;

            // Сначала проверяем память (если localStorage упал при записи)
            if (memFallback[fullKey] !== undefined) {
                return memFallback[fullKey];
            }

            if (depth && cache.has(fullKey)) return cache.get(fullKey);

            try {
                const raw = localStorage.getItem(fullKey);
                if (raw === null) return defaultValue;
                const value = JSON.parse(raw);
                if (depth) cache.set(fullKey, value);
                return value;
            } catch (e) {
                const raw = localStorage.getItem(fullKey);
                if (raw !== null) quarantine(fullKey, raw);
                return defaultValue;
            }
        },

        set(key, value) {
            const fullKey = PREFIX + key;
            const serialized = JSON.stringify(value);
            cache.delete(fullKey);
            // Нечитаемое значение перезаписываем, только когда его текст сохранён отдельно
            let old = null;
            try { old = localStorage.getItem(fullKey); } catch (e) {}
            if (old !== null && !readable(old) && !quarantine(fullKey, old))
                throw new Error("Данные «" + key + "» повреждены, а места для их сохранения нет. Запись отменена.");
            try {
                localStorage.setItem(fullKey, serialized);
                if (fullKey in memFallback) { delete memFallback[fullKey]; persistPending(); hideBanner(); }
            } catch (e) {
                // Если места нет или Safari в приватном режиме — пишем в память и предупреждаем
                memFallback[fullKey] = value;
                persistPending();
                console.warn("Storage: использован fallback (память).", e);
                showBanner();
            }
        },

        remove(key) {
            const fullKey = PREFIX + key;
            cache.delete(fullKey);
            try { localStorage.removeItem(fullKey); } catch (e) {}
            delete memFallback[fullKey];
            persistPending();
            hideBanner();
        },

        // Для расчётов «только чтение»: каждый ключ разбирается из JSON один раз, а не десятки.
        // fn должна быть синхронной и не менять полученные объекты без последующего set.
        batch(fn) {
            depth++;
            try { return fn(); }
            finally { if (!--depth) cache.clear(); }
        },

        has(key) {
            return this.get(key, null) !== null;
        },

        // Данные, которые не удалось записать в localStorage (имя без префикса -> значение).
        // Нужны экспорту, чтобы копия включала и их.
        memEntries() {
            const out = {};
            Object.keys(memFallback).forEach(k => { out[k.slice(PREFIX.length)] = memFallback[k]; });
            return out;
        },
        // Забыть несохранённое: вызывают импорт и сброс, которые пишут в localStorage напрямую
        discardPending(names) {
            (names ? names.map(n => PREFIX + n) : Object.keys(memFallback)).forEach(k => delete memFallback[k]);
            persistPending();
            hideBanner();
        },
        // Есть ли повреждения, о которых пользователь ещё не подтвердил, что знает
        hasCorrupt() { try { return corruptCopies().length > 0 && localStorage.getItem(ACK) === null; } catch (e) { return false; } },
        // Имена всех ключей приложения (без префикса), включая живущие только в памяти
        keys() {
            const out = new Set(Object.keys(memFallback).map(k => k.slice(PREFIX.length)));
            try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX)) out.add(k.slice(PREFIX.length)); } } catch (e) {}
            return [...out];
        },
        isUnsaved() { return blocked || Object.keys(memFallback).length > 0; }
    };

    global.AppStorage = Storage;
})(window);