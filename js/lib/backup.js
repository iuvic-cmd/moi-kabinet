/**
 * backup.js — резервные копии, снимки перед опасными действиями, защита от автоочистки.
 * Нужен: storage.js (AppStorage). Данные приложения лежат в localStorage с префиксом cabinet.v1.
 */
(function (global) {
    const PREFIX = "cabinet.v1.";
    const INTERNAL = /^(snap_|backup_)/; // служебные ключи в копию не входят
    const pad = n => String(n).padStart(2, "0");
    const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };

    function collect() {
        const out = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith(PREFIX)) continue;
            const name = k.slice(PREFIX.length);
            if (INTERNAL.test(name)) continue;
            try { out[name] = JSON.parse(localStorage.getItem(k)); } catch (e) { out[name] = localStorage.getItem(k); }
        }
        // Данные, которые не удалось записать в localStorage и живут только в памяти
        if (global.AppStorage && AppStorage.memEntries) {
            const m = AppStorage.memEntries();
            Object.keys(m).forEach(name => { if (!INTERNAL.test(name)) out[name] = m[name]; });
        }
        return out;
    }

    // Значение -> литерал Python (компактно)
    function py(v) {
        if (v === null || v === undefined) return "None";
        if (v === true) return "True";
        if (v === false) return "False";
        if (typeof v === "number") return String(v);
        if (typeof v === "string") return "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + "'";
        if (Array.isArray(v)) return "[" + v.map(py).join(",") + "]";
        return "{" + Object.keys(v).map(k => py(k) + ":" + py(v[k])).join(",") + "}";
    }

    // Что не нужно хранить в файле копии (приложение восстановит само):
    //  • пустые автоматические дни графика (generated:true без заказов и заметки) — «Учёт» пересоздаёт их по графику смены;
    //  • scooter_undo — временный стек отмены.
    const AUTO = { help: 1, short: 1, work: 1, weekend: 1 };
    const slim = (name, v) => {
        if (name === "days" && v && typeof v === "object")
            return Object.fromEntries(Object.entries(v).filter(([, r]) => !(r && r.generated === true && AUTO[r.type] && !r.night && !r.ap && !r.total && !r.note)));
        return v;
    };

    // ===== Темы экспорта =====
    // Тема — часть данных по смыслу (скутер, долги и т.д.): ключи хранилища + выборка операций из общего журнала `ops`.
    // Файл темы — «частичная копия»: в нём помечено, что это часть, и импорт такого файла дополняет данные, ничего не удаляя.
    const SCOOTER_COMP = ["comp_oil", "comp_air_filter", "comp_belt", "comp_brakes", "official_tech", "official_tax", "official_insurance"];
    const opRefT = o => (o && o.ref && typeof o.ref === "object") ? o.ref.t : null;
    const THEMES = [
        { id: "scooter", icon: "🏍️", name: "Скутер", hint: "пробег, заправки, расходники, документы и все связанные траты",
          keys: ["scooter", "scooter_fuel", "mileage_log", "scooter_expenses"].concat(SCOOTER_COMP),
          // операции: категория со «Скутер»/«мопед», ссылка на заправку/замену/документ, либо операция, на которую ссылается запись скутера
          ops(o, ctx) {
              return /скутер|мопед/i.test(o.kat || "") || /^(fuel|comp|off)$/.test(opRefT(o) || "") || ctx.scooterOps.has(o.id);
          } },
        { id: "debts", icon: "💳", name: "Долги и обязательства", hint: "долги, кредиты, кредитки, ломбард, рассрочки, регулярные платежи и операции по ним",
          keys: ["dolgi", "kredity", "kartki", "lombard", "lombard_info", "rassrochki", "regulyarnye", "kursy", "valyuty"],
          ops: o => /^(Долг|Кредит|Кредитка|Ломбард|Рассрочка)$/.test(o.tip || "") },
        { id: "money", icon: "💼", name: "Кошельки и операции", hint: "кошельки, весь журнал операций, категории, курсы, цели, активы",
          keys: ["wallets", "ops", "categories", "kursy", "valyuty", "celi", "aktivy", "regulyarnye", "arhiv"],
          ops: () => true },
        { id: "savings", icon: "🎯", name: "Цели и активы", hint: "накопления, активы и операции по целям",
          keys: ["celi", "aktivy"],
          ops: o => o.tip === "Цель" },
        { id: "work", icon: "📆", name: "Работа и зарплата", hint: "дни и заказы, график смен, тариф, закрытые периоды, зарплата и чаевые",
          keys: ["days", "orders_log", "shift", "help", "roster", "tariff", "salary_pc", "salary_closed"],
          ops: o => opRefT(o) === "salary" || /зарплат|чаев/i.test(o.kat || "") },
        { id: "cabinet", icon: "🗄️", name: "Мой кабинет", hint: "обязательства, задачи, работа, автомобиль, здоровье, привычки, имущество, инвестиции (без файлов документов)",
          keys: ["cab_oblig", "cab_tasks", "cab_work", "cab_cars", "cab_car_log", "cab_health", "cab_habits", "cab_things", "cab_wishes", "cab_invest",
                 "cab_goals", "cab_goal_meta", "cab_acc", "cab_nw", "cab_audit", "cab_imports", "cab_debt_due",
                 "cab_util_bills", "cab_util_meters", "cab_util_readings", "cab_util_types", "cab_util_day"],
          ops: o => o.tip === "Инвестиция" },
        { id: "plan", icon: "📋", name: "План и бюджет", hint: "планы по месяцам, лимиты бюджета, настройки плана",
          keys: ["budgets_m", "budget_own", "budget_dict", "plans", "plan", "plan_archive", "plan_cfg", "plan_auto_off"],
          ops: null }
    ];
    const themeById = id => THEMES.find(t => t.id === id) || null;
    const asTheme = t => (t && typeof t === "object") ? t : themeById(t);

    // Идентификаторы операций, на которые ссылаются записи скутера (opId в истории замен, заправках, расходах)
    function scooterOpIds(data) {
        const ids = new Set(), add = v => { if (v !== null && v !== undefined && v !== "") ids.add(v); };
        SCOOTER_COMP.forEach(k => { const h = data[k] && data[k].history; if (Array.isArray(h)) h.forEach(r => r && add(r.opId)); });
        ["scooter_fuel", "scooter_expenses"].forEach(k => { if (Array.isArray(data[k])) data[k].forEach(r => r && add(r.opId)); });
        return ids;
    }

    // Выбрать из данных часть, относящуюся к теме
    function pickTheme(data, theme) {
        const out = {}, ctx = { scooterOps: scooterOpIds(data) };
        theme.keys.forEach(k => {
            if (!(k in data) || k === "ops") return;
            const v = data[k];
            if (v === null || v === undefined) return;
            if ((Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) return;
            out[k] = v;
        });
        if (theme.ops && Array.isArray(data.ops)) {
            const list = data.ops.filter(o => o && theme.ops(o, ctx));
            if (list.length) out.ops = list;
        }
        return out;
    }

    function build(fmt, theme) {
        const th = theme ? asTheme(theme) : null;
        let data = collect(), names;
        Object.keys(data).forEach(k => { data[k] = slim(k, data[k]); });
        if (th) data = pickTheme(data, th);
        names = Object.keys(data).filter(k => k !== "scooter_undo").sort();
        const suffix = th ? "-" + th.id : "";
        if (fmt === "json") {
            const o = {};
            if (th) o._part = th.id;
            names.forEach(k => o[PREFIX + k] = data[k]);
            return { text: JSON.stringify(o, null, 2), count: names.length, ext: "json", mime: "application/json", suffix, theme: th };
        }
        const lines = ["# Копия данных «Учёт» " + today()];
        if (th) lines.push("# ЧАСТЬ: " + th.id + " (" + th.name + ") — частичная копия: при импорте дополняет данные, ничего не удаляя");
        names.forEach(k => lines.push(k + " = " + py(data[k])));
        return { text: lines.join("\n") + "\n", count: names.length, ext: "txt", mime: "text/plain", suffix, theme: th };
    }

    // Импорт частичной копии: ключи из файла заменяются, остальные не трогаются; журнал операций сливается.
    // Номер (id) — это «максимум + 1», поэтому на двух устройствах и после отмены он достаётся разным операциям.
    // Одна и та же операция = тот же id и та же дата создания (у старых записей без неё — дата, тип и кошелёк).
    // Чужая операция с занятым номером получает новый; remap (Map старый id -> новый) нужен для ссылок opId.
    function mergeOps(cur, incoming, remap) {
        const byId = new Map(), extra = [], taken = new Set(), pending = [];
        (Array.isArray(cur) ? cur : []).forEach(o => { if (o && o.id !== undefined) byId.set(o.id, o); });
        const sameById = (a, b) => (a.created && b.created) ? a.created === b.created
            : a.data === b.data && a.tip === b.tip && a.koshel === b.koshel;
        const print = o => o.created ? [o.created, o.data, o.tip, o.summa, o.koshel].join("|") : [o.data, o.tip, o.summa, o.koshel, o.kat].join("|");
        (Array.isArray(incoming) ? incoming : []).forEach(o => {
            if (!o || o.id === undefined) return extra.push(o);
            const c = byId.get(o.id);
            if (c && !taken.has(o.id) && sameById(c, o)) { byId.set(o.id, o); taken.add(o.id); }
            else pending.push(o);
        });
        // Уже импортированные под другим номером: чтобы повторный импорт того же файла не плодил дубли
        const known = new Map();
        byId.forEach((o, id) => { if (!taken.has(id)) known.set(print(o), id); });
        let max = [...byId.keys(), ...pending.map(o => o.id)].reduce((m, id) => Math.max(m, +id || 0), 0);
        pending.forEach(o => {
            let id = known.get(print(o));
            if (id !== undefined) known.delete(print(o));
            else id = byId.has(o.id) ? ++max : o.id;
            if (id !== o.id && remap) remap.set(String(o.id), id);
            byId.set(id, id === o.id ? o : Object.assign({}, o, { id }));
        });
        return Array.from(byId.values()).sort((a, b) => (a.id > b.id) - (a.id < b.id)).concat(extra);
    }
    // Переписывает ссылки opId в данных из файла после смены номеров
    function remapRefs(v, remap) {
        if (!v || typeof v !== "object") return v;
        Object.keys(v).forEach(k => {
            if (k === "opId" && v[k] != null && remap.has(String(v[k]))) v[k] = remap.get(String(v[k]));
            else remapRefs(v[k], remap);
        });
        return v;
    }


    // ===== Копирование в буфер обмена =====
    // Запасной путь: скрытый textarea + document.execCommand('copy'). Нужен, когда navigator.clipboard недоступен
    // (небезопасный контекст, PWA на iOS, запрет разрешения) или вызов отклонён.
    function legacyCopy(text) {
        if (typeof document === "undefined" || !document.body || !document.createElement) return false;
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.setAttribute("aria-hidden", "true");
        ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none";
        document.body.appendChild(ta);
        let ok = false;
        try {
            ta.focus();
            ta.select();
            try { ta.setSelectionRange(0, text.length); } catch (e) {}   // iOS Safari: select() не выделяет весь текст
            ok = !!document.execCommand("copy");
        } catch (e) { console.warn("Backup.legacyCopy:", e); ok = false; }
        finally { try { ta.remove(); } catch (e) {} }
        return ok;
    }
    // true — скопировано, false — не вышло ни одним способом (исключений не бросает)
    async function copyText(text) {
        try {
            if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (e) { console.warn("Backup.copyText: navigator.clipboard отклонил запись, пробуем execCommand", e); }
        try { return legacyCopy(text); } catch (e) { return false; }
    }

    // ===== Разбор копии (импорт): Python-текст, JSON и старый формат «Финансов» =====
    function decodePyStr(v) {
        return v.replace(/\\([\s\S])/g, (m, c) => ({ n: "\n", t: "\t", r: "\r" })[c] || c);
    }
    function pyToJson(s) {
        let o = "", seg = "", i = 0;
        const flush = () => {
            o += seg.replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false").replace(/\bNone\b/g, "null").replace(/,(\s*[}\]])/g, "$1");
            seg = "";
        };
        while (i < s.length) {
            const c = s[i];
            if (c === "'" || c === '"') {
                flush();
                let j = i + 1, v = "";
                while (j < s.length && s[j] !== c) {
                    if (s[j] === "\\" && j + 1 < s.length) { v += s[j] + s[j + 1]; j += 2; } else v += s[j++];
                }
                o += JSON.stringify(decodePyStr(v));
                i = j + 1;
            } else { seg += c; i++; }
        }
        flush();
        return o;
    }
    const LEGACY_NAMES = { kohelki: "wallets", istorija: "ops" };
    function fromLegacy(data) {
        const g = n => data[PREFIX + n], out = {};
        Object.keys(data).forEach(k => {
            const n = k.slice(PREFIX.length);
            if (n === "kat_trat" || n === "kat_dohodov") return;
            out[PREFIX + (LEGACY_NAMES[n] || n)] = data[k];
        });
        if (g("kat_trat") || g("kat_dohodov")) out[PREFIX + "categories"] = { expense: g("kat_trat") || [], income: g("kat_dohodov") || [] };
        return out;
    }
    // Чужой файл копии не должен приносить разметку или код в номера и даты: они подставляются в HTML и onclick.
    const ID_KEYS = /^(id|hid|cid|did|key|payFrom)$|Id$/, DATE_KEYS = /^(date|data|nextDate|lastDate|next|ym)$/;
    const NUM_KEYS = /^(night|ap|addedNight|addedAp|cost)$/;
    const numeric = v => typeof v !== "string" || /^[\d\s.,+-]*$/.test(v) ? v : 0;
    function clean(v, k) {
        if (typeof v === "string") {
            if (NUM_KEYS.test(k)) return numeric(v);
            if (ID_KEYS.test(k)) return v.replace(/[<>"'`\\]/g, "");   // пробелы и скобки законны: номер содержит название
            if (DATE_KEYS.test(k)) return v.replace(/[^0-9TZ .:+\/-]/g, "");
            return v;
        }
        if (Array.isArray(v)) return v.map(x => clean(x, ""));
        if (!v || typeof v !== "object") return v;
        return Object.fromEntries(Object.entries(v).map(([n, x]) => [n, clean(x, n)]));
    }
    function parseBackup(text) {
        const r = parseRaw(text);
        Object.keys(r.data).forEach(k => { r.data[k] = clean(r.data[k], ""); });
        // Номера этих списков подставляются в onclick без кавычек, поэтому только цифры
        ["ops", "dolgi", "kredity", "kartki", "lombard", "rassrochki", "regulyarnye", "aktivy", "arhiv"].forEach(n => {
            const a = r.data[PREFIX + n];
            if (Array.isArray(a)) a.forEach(o => { if (o && typeof o.id === "string") o.id = o.id.replace(/\D/g, ""); });
        });
        const w = r.data[PREFIX + "wallets"];
        if (w && typeof w === "object") Object.keys(w).forEach(n => { w[n] = numeric(w[n]); });
        return r;
    }

    // -> { data: {"cabinet.v1.ключ": значение}, failed: [ключи, которые не разобрались], legacy, part: id темы или null }
    function parseRaw(text) {
        const t = String(text).trim();
        const legacy = t.includes("# >>> ДАННЫЕ НАЧАЛО");
        const pm = t.match(/^# ЧАСТЬ:\s*([A-Za-z_]\w*)/m), part = pm ? pm[1] : null;
        const data = {}, failed = [];
        if (t.startsWith("{")) {
            const obj = JSON.parse(t);
            for (const k in obj) if (/^(cabinet\.v1|uchot\.v2)\./.test(k)) data[PREFIX + k.replace(/^(cabinet\.v1|uchot\.v2)\./, "")] = obj[k];
            return { data, failed, legacy: false, part: typeof obj._part === "string" ? obj._part : null };
        }
        t.split(/\r?\n/).forEach(line => {
            const m = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
            if (!m) return;
            try { data[PREFIX + m[1]] = JSON.parse(pyToJson(m[2].trim())); }
            catch (e) { failed.push(m[1]); }
        });
        return { data: legacy ? fromLegacy(data) : data, failed, legacy, part };
    }

    // ===== Автокопия внутри телефона (IndexedDB): вторая копия на случай очистки localStorage =====
    // Записи: "latest" — одна самая свежая копия; "meta" — служебное.
    const IDB = "cabinet-mirror", STORE = "copies";
    const NOT_REAL = /^(schema|last_backup|scooter_undo|integrity_last)$/;
    const realCount = data => Object.keys(data).filter(k => !NOT_REAL.test(k) && !INTERNAL.test(k)).length;
    const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    function openDb() {
        return new Promise((res, rej) => {
            if (!global.indexedDB) return rej(new Error("IndexedDB недоступна"));
            const r = indexedDB.open(IDB, 1);
            r.onupgradeneeded = () => r.result.createObjectStore(STORE);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error("IndexedDB заблокирована"));
        });
    }
    async function idbGet(key) { const db = await openDb(); try { return await wrap(db.transaction(STORE, "readonly").objectStore(STORE).get(key)); } finally { db.close(); } }
    async function idbKeys() { const db = await openDb(); try { return await wrap(db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys()); } finally { db.close(); } }
    async function idbPut(key, val) { const db = await openDb(); try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(val, key); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { db.close(); } }
    async function idbDel(key) { const db = await openDb(); try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).delete(key); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); } finally { db.close(); } }
    const sigOf = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return h + ":" + str.length; };
    let saving = false;

    // Сохранить автокопию, если данные изменились. Пустые/почти пустые данные не пишем: они не должны затереть хорошую копию.
    async function autoSave() {
        // Пока есть неразобранные повреждения, хорошую автокопию не затираем
        if (saving || (global.AppStorage && AppStorage.hasCorrupt && AppStorage.hasCorrupt())) return false;
        saving = true;
        try {
            const data = collect();
            delete data.scooter_undo; delete data.last_backup;
            const n = realCount(data);
            if (n < 3) return false;
            // Старые дневные копии удаляем — но только когда свежая уже есть
            const dropOld = async () => { for (const k of (await idbKeys()).filter(k => /^d-/.test(k))) await idbDel(k); };
            const sig = sigOf(JSON.stringify(data));
            const latest = await idbGet("latest");
            if (latest && latest.sig === sig) { await dropOld(); return false; }
            // Копия одна: не затираем её, если данные резко уменьшились (больше чем вдвое) не из-за сброса
            const m = await idbGet("meta");
            if (latest && n < latest.count * 0.5 && !(m && m.reset)) return false;
            await idbPut("latest", { at: new Date().toISOString(), count: n, sig, data });
            await dropOld();
            const meta = await idbGet("meta");
            if (meta && meta.reset) await idbPut("meta", Object.assign({}, meta, { reset: false }));
            return true;
        } catch (e) { console.warn("Backup.autoSave:", e); return false; }
        finally { saving = false; }
    }
    async function mirrorList() {
        try {
            const keys = (await idbKeys()).filter(k => k === "latest" || /^d-/.test(k));
            const out = [];
            for (const k of keys) { const r = await idbGet(k); if (r && r.data) out.push({ key: k, at: r.at, count: r.count, ops: Array.isArray(r.data.ops) ? r.data.ops.length : 0 }); }
            return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        } catch (e) { return []; }
    }
    // Возвращает данные из автокопии. Текущие данные сначала уходят в снимок для отката.
    async function restoreMirror(key) {
        const rec = await idbGet(key);
        if (!rec || !rec.data) throw new Error("Автокопия не найдена");
        if (realCount(collect()) > 0) Backup.snapshot();
        Object.keys(collect()).forEach(k => AppStorage.remove(k));
        Object.keys(rec.data).forEach(k => AppStorage.set(k, rec.data[k]));
        try { const m = await idbGet("meta"); await idbPut("meta", Object.assign({}, m, { reset: false })); } catch (e) {}
        return Object.keys(rec.data).length;
    }
    // Полный сброс: снимок и автокопия тоже должны исчезнуть
    async function wipe() {
        try { localStorage.removeItem(PREFIX + "snap_last"); } catch (e) {}
        for (const k of await idbKeys()) await idbDel(k);
        await markReset();
    }
    async function markReset() { try { const m = await idbGet("meta"); await idbPut("meta", Object.assign({}, m, { reset: true })); } catch (e) {} }

    // Данных нет, а автокопия есть (браузер почистил память) — предлагаем вернуть
    async function offerRestore() {
        try {
            if (realCount(collect()) > 0 || !document.body) return false;
            const meta = await idbGet("meta");
            if (meta && meta.reset) return false;
            const rec = await idbGet("latest");
            if (!rec || !rec.data || realCount(rec.data) < 3) return false;
            const ov = document.createElement("div");
            ov.setAttribute("style", "position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px");
            const when = new Date(rec.at).toLocaleString("ru-RU");
            ov.innerHTML = '<div style="background:var(--panel,#fff);color:var(--text,#000);border-radius:20px;padding:22px 18px;max-width:340px;width:100%;font:15px/1.45 -apple-system,sans-serif;text-align:center">' +
                '<div style="font-size:18px;font-weight:700;margin-bottom:8px">Данные не найдены</div>' +
                '<div style="margin-bottom:16px">Браузер мог очистить память приложения. Найдена автокопия от <b>' + when + '</b> (записей: ' + rec.count + '). Вернуть данные?</div>' +
                '<button id="arYes" style="width:100%;padding:13px;border:0;border-radius:12px;background:var(--accent,#007aff);color:#fff;font:600 16px inherit;margin-bottom:8px">♻ Восстановить</button>' +
                '<button id="arNo" style="width:100%;padding:13px;border:0;border-radius:12px;background:var(--border,#e5e5ea);color:var(--text,#000);font:600 16px inherit">Начать с нуля</button></div>';
            document.body.appendChild(ov);
            ov.querySelector("#arYes").onclick = async () => {
                try { await restoreMirror("latest"); location.reload(); } catch (e) { alert(e.message); }
            };
            ov.querySelector("#arNo").onclick = async () => { await markReset(); ov.remove(); };
            return true;
        } catch (e) { return false; }
    }
    function watch() {
        const run = () => { autoSave(); };
        document.addEventListener("visibilitychange", () => { if (document.hidden) run(); });
        global.addEventListener("pagehide", run);
        setInterval(run, 120000);
        // Небольшая пауза: сначала страница и миграции, потом проверка и сохранение
        setTimeout(async () => {
            const onSettings = /settings\.html/.test(location.pathname);
            const shown = onSettings ? false : await offerRestore();
            if (!shown) run();
        }, 1500);
    }

    const Backup = {
        format() { try { return localStorage.getItem("export_fmt") === "json" ? "json" : "py"; } catch (e) { return "py"; } },
        build,
        themes: THEMES,
        theme: themeById,
        mergeOps,
        remapRefs,

        mark() { AppStorage.set("last_backup", new Date().toISOString()); },
        daysSince() {
            const v = AppStorage.get("last_backup", null);
            if (!v) return null;
            const t = new Date(v).getTime();
            return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 86400000));
        },

        // Скачать файл копии. Бросает Error, если данных нет.
        download(fmt, theme) {
            const { text, count, ext, mime, suffix } = build(fmt || this.format(), theme);
            if (!count) throw new Error(theme ? "По этой теме данных нет" : "Нет данных для копии");
            const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
            const a = document.createElement("a");
            a.href = url; a.download = "uchot-backup" + suffix + "-" + today() + "." + ext;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            if (!theme) this.mark();   // частичная копия не сбрасывает напоминание о полной
            return count;
        },

        // Скопировать копию данных в буфер. Возвращает { count, text }. Бросает Error, если данных нет или буфер недоступен
        // (текст в ошибке не теряется: err.text — его можно показать пользователю и скопировать вручную).
        async copy(fmt, theme) {
            const { text, count } = build(fmt || this.format(), theme);
            if (!count) throw new Error(theme ? "По этой теме данных нет" : "Нет данных для копии");
            if (!(await copyText(text))) {
                const e = new Error("Буфер обмена недоступен. Текст показан ниже — выделите и скопируйте его вручную");
                e.text = text; e.count = count;
                throw e;
            }
            if (!theme) this.mark();
            return { count, text };
        },
        copyText,

        // Снимок «на всякий случай» перед импортом или сбросом (один, последний).
        // Возвращает true, если снимок сохранён; false — если не хватило места.
        snapshot() {
            const data = collect(), key = PREFIX + "snap_last";
            const text = JSON.stringify({ at: new Date().toISOString(), count: Object.keys(data).length, data });
            try { localStorage.setItem(key, text); return true; } catch (e) {}
            try { localStorage.removeItem(key); localStorage.setItem(key, text); return true; }
            catch (e) { console.warn("Backup.snapshot:", e); return false; }
        },
        // Снимок перед опасным действием. Не вышло (мало места) — спрашиваем, продолжать ли без отката.
        // Единственное место с этой логикой: страницы вызывают Backup.ensureSnapshot().
        ensureSnapshot() {
            return this.snapshot() || confirm("Не удалось сохранить снимок для отката (мало места). Продолжить без него?");
        },
        snapshotInfo() {
            const s = AppStorage.get("snap_last", null);
            return s && s.data ? { at: s.at, count: s.count } : null;
        },
        // Возвращает данные из снимка. Текущие данные становятся новым снимком (повторный вызов вернёт всё обратно).
        restoreSnapshot() {
            const s = AppStorage.get("snap_last", null);
            if (!s || !s.data) throw new Error("Снимка нет");
            const cur = collect();
            Object.keys(cur).forEach(k => AppStorage.remove(k));
            Object.keys(s.data).forEach(k => AppStorage.set(k, s.data[k]));
            try { localStorage.setItem(PREFIX + "snap_last", JSON.stringify({ at: new Date().toISOString(), count: Object.keys(cur).length, data: cur })); } catch (e) {}
            return Object.keys(s.data).length;
        },

        parse: parseBackup,
        clean, wipe,
        autoSave, mirrorList, restoreMirror, markReset, offerRestore,
        realCount() { return realCount(collect()); },

        // «Поделиться»: системное меню телефона (Файлы, iCloud, почта, мессенджер). Нет такой возможности — скачивается файл.
        async share(fmt, theme) {
            const { text, count, ext, mime, suffix } = build(fmt || this.format(), theme);
            if (!count) throw new Error(theme ? "По этой теме данных нет" : "Нет данных для копии");
            const name = "uchot-backup" + suffix + "-" + today() + "." + ext;
            let file = null;
            try { file = new File([text], name, { type: mime }); } catch (e) {}
            if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file], title: "Копия «Учёт»" + (theme ? " — " + build("py", theme).theme.name : "") + " " + today() }); if (!theme) this.mark(); return { shared: true, count }; }
                catch (e) { if (e && e.name === "AbortError") return { shared: false, cancelled: true, count }; throw e; }
            }
            this.download(fmt, theme);
            return { shared: false, count };
        },

        // Просим браузер не удалять данные при нехватке места
        persist() {
            try { if (navigator.storage && navigator.storage.persist) return navigator.storage.persist().catch(() => false); } catch (e) {}
            return Promise.resolve(false);
        },
        isPersisted() {
            try { if (navigator.storage && navigator.storage.persisted) return navigator.storage.persisted().catch(() => false); } catch (e) {}
            return Promise.resolve(false);
        }
    };

    global.Backup = Backup;
    if (typeof document !== "undefined" && document.addEventListener) watch();
})(window);
