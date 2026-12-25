/**
 * pin.js — блокировка экрана: пароль (с биометрией) или PIN, автоблокировка. Подключается на каждой странице.
 * Это замок на вход, а не шифрование базы: данные в браузере лежат открыто (шифруются только резервные копии).
 * Ключи: cab_lock {salt, hash, bio, auto}; старые pin, pin_on. Разблокировка действует до закрытия или простоя.
 */
(function (global) {
    const SS = "cabUnlocked", SEEN = "appSeen", ITER = 210000;
    const get = (k, d) => { try { return AppStorage.get(k, d); } catch (e) { return d; } };
    const ses = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} }, del: k => { try { sessionStorage.removeItem(k); } catch (e) {} } };
    const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
    const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
    async function derive(password, salt) {
        const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
        return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: bytes(salt), iterations: ITER, hash: "SHA-256" }, base, 256));
    }
    const lock = () => get("cab_lock", null);
    const pinOn = () => get("pin_on", false) === true && /^\d{4}$/.test(String(get("pin", "") || ""));
    const enabled = () => !!(lock() && lock().hash) || pinOn();

    const Lock = {
        enabled, info: lock,
        async setPassword(password, auto) {
            if (String(password).length < 6) throw new Error("Пароль — не короче 6 символов");
            const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
            AppStorage.set("cab_lock", Object.assign({}, lock(), { salt, hash: await derive(password, salt), auto: auto == null ? 5 : +auto }));
            ses.set(SS, "true");
        },
        async check(password) { const l = lock(); return !!l && await derive(password, l.salt) === l.hash; },
        setAuto(min) { const l = lock(); if (l) AppStorage.set("cab_lock", Object.assign({}, l, { auto: +min })); },
        disable() { AppStorage.remove("cab_lock"); },
        async bioAvailable() { try { return !!global.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; } },
        async enableBio() {
            const cred = await navigator.credentials.create({ publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: "Мой кабинет" },
                user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "owner", displayName: "Владелец" },
                pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
                authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" }, timeout: 60000 } });
            AppStorage.set("cab_lock", Object.assign({}, lock(), { bio: hex(cred.rawId) }));
        },
        disableBio() { const l = Object.assign({}, lock()); delete l.bio; AppStorage.set("cab_lock", l); },
        async unlockBio() {
            await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), userVerification: "required", timeout: 60000,
                allowCredentials: [{ type: "public-key", id: bytes(lock().bio) }] } });
        },
        now() { ses.del(SS); location.reload(); }
    };
    global.Lock = Lock;

    // Автоблокировка: после простоя/сворачивания дольше заданного времени
    const minutes = () => { const l = lock(); return l && l.hash ? +l.auto || 0 : 5; };
    const idle = () => { const t = +ses.get(SEEN); return t && minutes() && Date.now() - t > minutes() * 60000; };
    const touch = () => ses.set(SEEN, String(Date.now()));
    if (!enabled()) return;
    if (idle()) ses.del(SS);
    if (global.document && document.addEventListener) {
        ["pointerdown", "keydown"].forEach(e => document.addEventListener(e, touch, true));
        document.addEventListener("visibilitychange", () => { if (document.hidden) touch(); else if (idle()) { ses.del(SS); location.reload(); } else touch(); });
        setInterval(() => { if (!document.hidden && ses.get(SS) === "true" && idle()) { ses.del(SS); location.reload(); } }, 15000);
    }
    if (ses.get(SS) === "true") { touch(); return; }

    const usePassword = !!(lock() && lock().hash);
    const st = document.createElement("style");
    st.textContent = "#plock{position:fixed;inset:0;z-index:99999;background:var(--bg);color:var(--text);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px}" +
        "#plock .pl-t{font-size:20px;font-weight:600;margin-bottom:22px}#plock input{width:260px;padding:13px;border-radius:12px;border:1px solid var(--border);background:var(--panel);color:var(--text);text-align:center}" +
        "#plock button{width:260px;margin-top:10px;padding:13px;border-radius:12px;border:0;background:var(--accent);color:#fff;font:600 16px -apple-system,sans-serif}" +
        "#plock button.pl-2{background:var(--panel);color:var(--text);border:1px solid var(--border)}#plock .pl-e{color:var(--red);min-height:20px;margin-top:10px;font-size:14px;text-align:center}";
    document.head.appendChild(st);
    const box = document.createElement("div");
    box.id = "plock";
    box.innerHTML = '<div class="pl-t">🔒 Мой кабинет</div><form style="display:flex;flex-direction:column;align-items:center">' +
        '<input type="password" autocomplete="current-password" ' + (usePassword ? 'placeholder="Пароль"' : 'inputmode="numeric" maxlength="4" placeholder="PIN-код"') + '>' +
        '<button type="submit">Войти</button></form>' + (usePassword && lock().bio ? '<button class="pl-2" data-bio>👆 Биометрия</button>' : "") + '<div class="pl-e"></div>';
    document.body.appendChild(box);
    document.body.style.overflow = "hidden";
    const err = m => { box.querySelector(".pl-e").textContent = m; };
    const unlock = () => { ses.set(SS, "true"); touch(); box.remove(); document.body.style.overflow = ""; };
    box.querySelector("form").addEventListener("submit", async e => {
        e.preventDefault();
        const i = box.querySelector("input"), v = i.value;
        try {
            const ok = usePassword ? await Lock.check(v) : v === String(get("pin", ""));
            if (ok) return unlock();
            i.value = ""; err(usePassword ? "Неверный пароль" : "Неверный PIN");
        } catch (x) { err("Не удалось проверить пароль: откройте приложение по https"); }
    });
    // Для простого PIN — как раньше, его можно выключить; пароль так обойти нельзя
    if (!usePassword) {
        const f = document.createElement("button");
        f.className = "pl-2"; f.textContent = "Забыли PIN?";
        f.onclick = () => { if (confirm("Выключить PIN-код? Данные не удалятся.")) { AppStorage.set("pin_on", false); unlock(); } };
        box.appendChild(f);
    }
    const bio = box.querySelector("[data-bio]");
    if (bio) bio.onclick = () => Lock.unlockBio().then(unlock).catch(() => err("Биометрия не сработала — введите пароль"));
})(window);
