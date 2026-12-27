/**
 * docs.js — файлы документов (PDF, JPG, PNG) в IndexedDB и зашифрованная копия всех данных.
 */
(function (global) {
    const DB = "cabinet-docs", STORE = "docs", MAX = 10 * 1024 * 1024;
    const TYPES = { "application/pdf": 1, "image/jpeg": 1, "image/png": 1 };
    const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const open = () => new Promise((res, rej) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    async function tx(mode, fn) {
        const db = await open();
        try {
            const t = db.transaction(STORE, mode), out = fn(t.objectStore(STORE));
            const done = new Promise((res, rej) => { t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error("Не удалось сохранить файл")); });
            const v = out ? await wrap(out) : undefined; await done; return v;
        } finally { db.close(); }
    }
    const Docs = {
        all: () => tx("readonly", s => s.getAll()),
        get: id => tx("readonly", s => s.get(id)),
        remove: id => tx("readwrite", s => { s.delete(id); }),
        clear: () => tx("readwrite", s => { s.clear(); }),
        // link: "op:12" | "thing:abc" | ""
        async add(file, { name, category, link } = {}) {
            if (!TYPES[file.type]) throw new Error("Поддерживаются только PDF, JPG и PNG");
            if (file.size > MAX) throw new Error("Файл больше 10 МБ");
            const id = Cab.uid();
            const rec = { id, name: name || file.name, category: category || "Личные документы", link: link || "", type: file.type, size: file.size, date: UI.date.local(), data: await file.arrayBuffer() };
            await tx("readwrite", s => { s.put(rec); });
            return id;
        },
        put: rec => tx("readwrite", s => { s.put(rec); }),
        // Все файлы одной транзакцией: либо записаны все, либо ни один
        putAll: recs => tx("readwrite", s => { recs.forEach(r => s.put(r)); }),
        async view(id) {
            const d = await this.get(id); if (!d) throw new Error("Файл не найден");
            const url = URL.createObjectURL(new Blob([d.data], { type: d.type })), a = document.createElement("a");
            a.href = url; a.target = "_blank"; a.rel = "noopener";
            if (d.type === "application/pdf") a.download = d.name;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
    };

    // ---- Шифрованная копия: AES-256-GCM, ключ из пароля (PBKDF2) ----
    const MAGIC = "MYCAB1", ITER = 310000;
    const b64 = u => { let s = ""; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); };
    const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    async function key(password, salt) {
        const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
        return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    }
    const Vault = {
        async seal(text, password) {
            const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
            const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(password, salt), new TextEncoder().encode(text));
            return JSON.stringify({ magic: MAGIC, salt: b64(salt), iv: b64(iv), data: b64(data) });
        },
        async open(sealed, password) {
            let o; try { o = JSON.parse(sealed); } catch (e) {}
            if (!o || o.magic !== MAGIC) throw new Error("Это не зашифрованная копия «Моего кабинета»");
            try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv) }, await key(password, unb64(o.salt)), unb64(o.data))); }
            catch (e) { throw new Error("Неверный пароль или файл повреждён"); }
        },
        async backup(password) {
            const data = Backup.build("json").text;
            const docs = (await Docs.all()).map(d => Object.assign({}, d, { data: b64(d.data) }));
            return this.seal(JSON.stringify({ data, docs }), password);
        },
        // Полное восстановление: текущие данные уходят в снимок и заменяются
        async restore(sealed, password) {
            const o = JSON.parse(await this.open(sealed, password)), parsed = Backup.parse(o.data).data;
            const keys = Object.keys(parsed);
            if (!keys.length) throw new Error("Копия пустая");
            // Файлы разбираем до любых изменений: битый файл не должен оставить восстановление на полпути
            const files = (o.docs || []).map(d => Object.assign(Backup.clean(Object.assign({}, d, { data: "" }), ""),
                { type: TYPES[d.type] ? d.type : "application/octet-stream", data: unb64(d.data).buffer }));
            if (!Backup.ensureSnapshot()) return 0;
            AppStorage.keys().filter(k => !/^(snap_|backup_)/.test(k)).forEach(k => AppStorage.remove(k));
            keys.forEach(k => AppStorage.set(k.replace(/^cabinet\.v1\./, ""), parsed[k]));
            // Имеющиеся документы не удаляем: снимок для отката файлы не хранит
            await Docs.putAll(files);
            if (AppStorage.isUnsaved()) throw new Error("Не хватило места в памяти телефона — восстановите прежний снимок в «Настройках»");
            return keys.length;
        }
    };
    global.Docs = Docs;
    global.Vault = Vault;
})(window);
