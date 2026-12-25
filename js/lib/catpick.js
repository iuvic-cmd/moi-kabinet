/**
 * catpick.js — категории и подкатегории.
 *
 * В данных категория по-прежнему одна строка «Группа-Подкатегория»
 * (например «• Продукты-Мясо и птица 🥩»), поэтому журнал, бюджет, план и резервные копии
 * остаются совместимыми. Здесь только разбор такой строки и выпадающие списки в два шага:
 * сначала группа, потом подкатегория.
 *
 * Любой <select data-cat> со списком категорий автоматически превращается в пару списков.
 * Сам <select> остаётся в странице (скрытый) и хранит итоговое значение, поэтому весь код,
 * который читает $("…").value, работает как раньше. Если страница меняет options у такого
 * select (например, при смене «Трата/Доход»), пара списков перестраивается сама.
 *   data-cat-group — пункт, равный названию группы (без «-Подкатегории»), подписывается «Вся группа».
 *                    Такие пункты страница добавляет в options сама (см. «План»).
 */
(function (global) {
    const BUL = /^\s*[•·▪●]\s*/;
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    // «• Продукты-Мясо» → { g: "• Продукты", s: "Мясо" }; без дефиса вся строка — группа без подкатегории
    function split(name) {
        name = String(name == null ? "" : name);
        const i = name.indexOf("-");
        return i > 0 ? { g: name.slice(0, i).trim(), s: name.slice(i + 1).trim() } : { g: name.trim(), s: "" };
    }
    const join = (g, s) => (s ? String(g).trim() + "-" + String(s).trim() : String(g).trim());
    // Название группы для показа: без маркера «•»
    const label = g => String(g).replace(BUL, "").trim() || String(g);
    // Новое имя категории при смене группы: хвост «-Подкатегория» сохраняется как был
    const regroup = (name, newG) => { const i = String(name).indexOf("-"); return i > 0 ? newG + String(name).slice(i) : newG; };

    // list: строки или { value, text }. Результат: [{ g, label, items: [{ full, s, label }] }] в порядке появления.
    function group(list, opts) {
        opts = opts || {};
        const map = new Map();
        (list || []).forEach(x => {
            const full = typeof x === "object" && x ? String(x.value) : String(x);
            const text = typeof x === "object" && x ? String(x.text) : full;
            const p = full === "" ? { g: "", s: "" } : split(full);
            if (!map.has(p.g)) map.set(p.g, { g: p.g, label: full === "" ? (text || "—") : label(p.g), items: [] });
            map.get(p.g).items.push({ full, s: p.s });
        });
        const out = [...map.values()];
        out.forEach(G => {
            const hasSubs = G.items.some(it => it.s);
            G.items.forEach(it => { it.label = it.s || (it.full === "" ? "—" : (opts.allowGroup ? "Вся группа" : hasSubs ? "Без подкатегории" : "—")); });
        });
        return out;
    }

    // ---- выпадающие списки в два шага ----
    function mount(sel) {
        if (sel._cp) { sel._cp.build(); return; }
        const box = document.createElement("div"), gs = document.createElement("select"), ss = document.createElement("select");
        box.className = "catpick";
        gs.className = ss.className = sel.className;
        gs.setAttribute("aria-label", "Группа"); ss.setAttribute("aria-label", "Подкатегория");
        box.appendChild(gs); box.appendChild(ss);
        sel.parentNode.insertBefore(box, sel);
        sel.style.display = "none";
        let G = [];
        const fire = () => sel.dispatchEvent(new Event("change", { bubbles: true }));
        const fillSub = (gi, pick) => {
            const g = G[gi];
            ss.innerHTML = g.items.map((it, i) => `<option value="${i}"${i === pick ? " selected" : ""}>${esc(it.label)}</option>`).join("");
            ss.style.display = g.items.length > 1 ? "" : "none";
        };
        function build() {
            G = group([...sel.options].map(o => ({ value: o.value, text: o.text })), { allowGroup: sel.hasAttribute("data-cat-group") });
            const cur = sel.value; let gi = 0, ii = 0;
            G.forEach((g, a) => g.items.forEach((it, b) => { if (it.full === cur) { gi = a; ii = b; } }));
            gs.innerHTML = G.map((g, a) => `<option value="${a}"${a === gi ? " selected" : ""}>${esc(g.label)}</option>`).join("");
            if (G.length) fillSub(gi, ii); else ss.innerHTML = "";
            box.style.display = G.length ? "" : "none";
        }
        gs.onchange = () => { const a = +gs.value; fillSub(a, 0); sel.value = G[a].items[0].full; fire(); };
        ss.onchange = () => { sel.value = G[+gs.value].items[+ss.value].full; fire(); };
        sel._cp = { build };
        build();
        if (typeof MutationObserver !== "undefined") new MutationObserver(build).observe(sel, { childList: true });
    }
    // Если страница сама поменяла sel.value — перерисовать пару списков
    const sync = sel => { if (sel && sel._cp) sel._cp.build(); };
    function scan(root) {
        if (!root || root.nodeType !== 1) return;
        if (root.matches && root.matches("select[data-cat]")) mount(root);
        if (root.querySelectorAll) root.querySelectorAll("select[data-cat]").forEach(mount);
    }
    function watch() {
        if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
        const start = () => {
            if (!document.body) return;
            scan(document.body);
            new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
        };
        if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
    }

    global.CatPick = { split, join, label, regroup, group, mount, sync, scan };
    watch();
})(typeof window !== "undefined" ? window : globalThis);
