/**
 * core.js — маршрутизация app.html (#раздел), формы и общие кусочки разметки.
 */
(function (global) {
    const $ = id => document.getElementById(id), esc = UI.esc, fmt = UI.fmt;
    const routes = {};
    let current = "", saveHandler = null, actions = [];
    // Какой вкладке принадлежит раздел app.html
    const HUB_PAGES = { courier: ["work"], money: ["history", "accounts", "credits", "oblig", "utility", "invest", "analytics"], life: ["calendar", "goals", "auto", "health", "property", "docs"], more: ["data", "security", "print"] };
    const HUB_FILES = { money: "fin.html", courier: "index.html", more: "settings.html" };
    const hubOf = page => Object.keys(HUB_PAGES).find(h => HUB_PAGES[h].includes(page)) || page;

    const Pages = {
        routes,
        add(name, render) { routes[name] = render; },
        start() {
            global.addEventListener("hashchange", () => { Pages.close(); global.scrollTo(0, 0); Pages.render(); });
            global.addEventListener("pageshow", e => { if (e.persisted) Pages.render(); });
            document.addEventListener("click", e => {
                const el = e.target.closest("[data-a]");
                if (el) { e.preventDefault(); actions[+el.dataset.a](); }
                else if (e.target.id === "ov") Pages.close();
            });
            document.addEventListener("keydown", e => { if (e.key === "Escape") Pages.close(); });
            Pages.render();
        },
        render() {
            current = (location.hash || "#home").slice(1);
            if (!routes[current]) current = "home";
            actions = [];
            document.querySelectorAll(".tabbar a").forEach(a => {
                a.classList.toggle("active", a.getAttribute("href") === (HUB_FILES[hubOf(current)] || "app.html#" + hubOf(current)));
            });
            try { routes[current]($("app")); }
            catch (e) { console.error(e); $("app").innerHTML = `<div class="card bad">Ошибка раздела: ${esc(e.message)}</div>`; }
        },
        // Атрибут для клика по элементу: `<div ${on(() => …)}>`
        on(fn) { return `data-a="${actions.push(fn) - 1}"`; },
        close() { $("ov").classList.remove("on"); $("sh").innerHTML = ""; saveHandler = null; },
        fail(e) { Notify.error(e && e.message ? e.message : String(e)); },
        done(msg) { Pages.close(); Pages.render(); Notify.show(msg || "Сохранено"); },

        /* Форма в нижней шторке.
           fields: [{k, label, type, opts, value, ph}] ; type: text|number|date|time|select|textarea|check|file|password|month
           opts — строки или пары [значение, подпись]. save(values) может быть async; ошибка остаётся в форме. */
        form(title, fields, save, extra) {
            const field = f => {
                const v = f.value == null ? "" : f.value, id = "f_" + f.k, ph = f.ph ? ` placeholder="${esc(f.ph)}"` : "";
                if (f.type === "check") return `<label class="chk"><input type="checkbox" id="${id}"${v ? " checked" : ""}> ${esc(f.label)}</label>`;
                let c;
                if (f.type === "select") c = `<select id="${id}">${(f.opts || []).map(o => { const [val, text] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}"${String(val) === String(v) ? " selected" : ""}>${esc(text)}</option>`; }).join("")}</select>`;
                else if (f.type === "textarea") c = `<textarea id="${id}" rows="3"${ph}>${esc(v)}</textarea>`;
                else if (f.type === "file") c = `<input id="${id}" type="file" accept="${f.accept || "application/pdf,image/jpeg,image/png"}">`;
                else c = `<input id="${id}" type="${f.type === "number" ? "text" : f.type || "text"}"${f.type === "number" ? ' inputmode="decimal"' : ""} value="${esc(v)}"${ph}>`;
                return `<label for="${id}">${esc(f.label)}</label>${c}`;
            };
            $("sh").innerHTML = `<b>${esc(title)}</b><form id="frm">${fields.map(field).join("")}<div class="err" id="ferr"></div>` +
                (save ? '<button class="bt pri" type="submit">Сохранить</button>' : "") + `</form><div id="fx"></div><button class="bt" id="fclose">Закрыть</button>`;
            (extra || []).forEach(([text, fn, cls]) => {
                const b = document.createElement("button"); b.type = "button"; b.className = "bt " + (cls || ""); b.textContent = text;
                b.onclick = async () => { try { await fn(); } catch (e) { $("ferr").textContent = e.message; Notify.error(e.message); } };
                $("fx").appendChild(b);
            });
            $("fclose").onclick = Pages.close;
            saveHandler = save;
            $("frm").onsubmit = async ev => {
                ev.preventDefault();
                if (!saveHandler || !guardAction("form", 500)) return;
                const v = {};
                fields.forEach(f => { const el = $("f_" + f.k); v[f.k] = f.type === "check" ? el.checked : f.type === "file" ? el.files[0] : el.value.trim(); });
                try { const r = await saveHandler(v); if (r !== false) Pages.done(typeof r === "string" ? r : ""); }
                catch (e) { if ($("ferr")) $("ferr").textContent = e.message || String(e); Notify.error(e.message || String(e)); }
            };
            $("ov").classList.add("on");
        },
        menu(title, items) { Pages.form(title, [], null, items); },
        remove(key, id, what) {
            return ["🗑 Удалить", () => { if (confirm("Удалить " + (what || "запись") + "?")) { Cab.remove(key, id); Pages.done("Удалено"); } }, "del"];
        },

        // ---- разметка ----
        head(title, sub, back) {
            // «Назад» ведёт в тот раздел нижнего меню, к которому относится страница
            if (back === "more" || (!back && (current === "calendar" || current === "goals"))) back = hubOf(current);
            return (back ? `<a class="back" href="${HUB_FILES[back] || "#" + back}">← Назад</a>` : "") + `<h1>${esc(title)}</h1><div class="sub">${esc(sub || "")}</div>`; },
        card(title, body, link) { return `<div class="card">${title ? `<h2><span>${esc(title)}</span>${link || ""}</h2>` : ""}${body}</div>`; },
        row(left, sub, right, fn, cls) { return `<div class="row"${fn ? " " + Pages.on(fn) : ""}><span>${esc(left)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b class="${cls || ""}">${esc(right || "")}</b></div>`; },
        rows(a, empty) { return a.length ? a.join("") : `<div class="mut">${esc(empty || "Пока пусто")}</div>`; },
        stat(label, value, cls, fn) { return `<div class="stat"${fn ? " " + Pages.on(fn) + ' role="button" style="cursor:pointer"' : ""}>${esc(label)}<b class="${cls || ""}">${esc(value)}</b></div>`; },
        button(text, fn, cls) { return `<button class="bt ${cls || ""}" ${Pages.on(fn)}>${esc(text)}</button>`; },
        chips(list, sel, pick) { return `<div class="chips">${list.map(([k, t]) => `<button class="${k === sel ? "on" : ""}" ${Pages.on(() => pick(k))}>${esc(t)}</button>`).join("")}</div>`; },

        // ---- общие списки для форм ----
        money(x) { return fmt(x) + " лей"; },
        date: d => UI.date.ru(String(d || "").slice(0, 10)),
        SIGN: { MDL: "лей", USD: "$", EUR: "€", RON: "RON", UAH: "грн", RUB: "₽", GBP: "£", CHF: "CHF" },
        sign(w) { const c = Cab.walletCur(w); return Pages.SIGN[c] || c; },
        wallets(onlyCur) { const ws = State.getWallets(); return Object.keys(ws).filter(w => !onlyCur || Cab.walletCur(w) === onlyCur).map(w => [w, `${w} · ${fmt(ws[w])} ${Pages.sign(w)}`]); },
        cats(kind) { return (State.getCategories()[kind] || []).slice(); }
    };
    global.Pages = Pages;
})(window);
