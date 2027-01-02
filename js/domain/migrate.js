/**
 * migrate.js — версия схемы данных и автомиграции.
 * Вызывать на каждой странице сразу после state.js:  Schema.run();
 * Перед каждой миграцией делается резервная копия затрагиваемых ключей.
 */
(function (global) {
    const VERSION = 9;
    const maxId = ops => Math.max(0, ...ops.map(o => +o.id || 0));

    const MIGRATIONS = {
        // v1: старый формат операций (kind/amount/date/cat/wallet) -> единый (tip/summa/data/kat/koshel)
        1() {
            const ops = State.getOps();
            if (!ops.some(z => z && typeof z === "object" && z.kind)) return;
            AppStorage.set("backup_ops_pre_v1", ops);
            let id = maxId(ops);
            State.setOps(ops.map(z => {
                if (!z || typeof z !== "object" || !z.kind) return z;
                const b = {
                    id: +z.id > 0 ? +z.id : ++id,
                    data: (z.date || "") + " 00:00",
                    koshel: z.wallet,
                    summa: Math.abs(+z.amount || 0)
                };
                if (z.note) b.zametka = z.note;
                if (String(z.cat || "").includes("Корректировка")) return Object.assign(b, { tip: "Корректировка", summa: +z.amount || 0 });
                if (z.kind === "expense") return Object.assign(b, { tip: "Трата", kat: z.cat });
                if (z.kind === "income") return Object.assign(b, { tip: "Доход", kat: z.cat });
                if (z.kind === "transfer") return Object.assign(b, { tip: "Перевод", kuda: z.toWallet });
                return z;
            }));
        },

        // v2: заправки — единое поле суммы total (раньше иногда amount)
        2() {
            const fuels = State.getFuel();
            if (!fuels.some(f => f && f.total == null && f.amount != null)) return;
            AppStorage.set("backup_fuel_pre_v2", fuels);
            State.setFuel(fuels.map(f => {
                if (f && f.total == null && f.amount != null) {
                    const g = Object.assign({}, f, { total: +f.amount || 0 });
                    delete g.amount;
                    return g;
                }
                return f;
            }));
        },

        // v3: бюджет по месяцам. Раньше лимиты (byudzhety) и параметры (budget_cfg) были общими для всех месяцев,
        // из-за чего бюджет декабря «просвечивал» в ноябре. Прежние данные переносим в ОДИН месяц — следующий
        // после текущего (на момент миграции); старые ключи не удаляем (на них смотрит «Финансы»).
        3() {
            if (AppStorage.has("budgets_m")) return;
            const L = AppStorage.get("byudzhety", {}) || {}, C = AppStorage.get("budget_cfg", null);
            const limits = {};
            Object.keys(L).forEach(k => { const v = Number(L[k]); if (v > 0) limits[k] = v; });
            const blank = x => x === "" || x == null;
            const hasCfg = !!C && typeof C === "object" && (!blank(C.salary) || Number(C.extra) > 0 || Number(C.save) > 0);
            if (!Object.keys(limits).length && !hasCfg) return;   // переносить нечего: бюджетов не было
            AppStorage.set("backup_budget_pre_v3", { byudzhety: L, budget_cfg: C });
            const m = UI.date.shift(UI.date.month(), 1);
            AppStorage.set("budgets_m", { [m]: { limits, cfg: {
                salary: C && !blank(C.salary) ? Number(C.salary) : null,
                extra: C ? Number(C.extra) || 0 : 0,
                save: C ? Number(C.save) || 0 : 0
            } } });
        },

        // v4: уборка. traty/dohody (накопительные итоги — их никто не читал и они могли разойтись с журналом),
        // debts/goals (не использовались) и старые общие byudzhety/budget_cfg (уже перенесены в budgets_m в v3).
        // Бюджет удаляем, только если он уже перенесён (budgets_m есть) или переносить было нечего.
        4() {
            ["traty", "dohody", "debts", "goals"].forEach(k => { if (AppStorage.has(k)) AppStorage.remove(k); });
            const L = AppStorage.get("byudzhety", null), C = AppStorage.get("budget_cfg", null);
            const hasOld = (L && Object.keys(L).length) || C;
            if (!hasOld) { AppStorage.remove("byudzhety"); AppStorage.remove("budget_cfg"); return; }
            if (AppStorage.has("budgets_m") || AppStorage.has("backup_budget_pre_v3")) {
                AppStorage.remove("byudzhety"); AppStorage.remove("budget_cfg");
            }
        },

    // v5: «Обязательный платёж» у категорий (categories.fixed — список имён категорий трат) и «месяц бюджета» у задач Плана (t.bm).
    // Старые данные остаются рабочими без изменений (нет поля = «не обязательная» / «месяц самого плана»);
    // миграция только чистит мусор: fixed не массив, дубли, имена несуществующих категорий трат, битые t.bm.
    5() {
        const c = AppStorage.get("categories", null);
        if (c && typeof c === "object" && "fixed" in c) {
            const exp = Array.isArray(c.expense) ? c.expense : [];
            const clean = Array.isArray(c.fixed) ? Array.from(new Set(c.fixed.filter(x => typeof x === "string" && exp.includes(x)))) : [];
            if (JSON.stringify(clean) !== JSON.stringify(c.fixed)) {
                AppStorage.set("backup_categories_pre_v5", c);
                const n = Object.assign({}, c);
                if (clean.length) n.fixed = clean; else delete n.fixed;
                AppStorage.set("categories", n);
            }
        }
        const P = AppStorage.get("plans", null);
        if (P && typeof P === "object") {
            let ch = false;
            Object.values(P).forEach(p => ((p && p.sections) || []).forEach(s => (s.tasks || []).forEach(t => {
                if (t && "bm" in t && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(t.bm))) { delete t.bm; ch = true; }
            })));
            if (ch) AppStorage.set("plans", P);
        }
    },

    // v6: подкатегории. categories.sub чистится (только существующие категории, строки без дублей), а в операциях
    // сбрасывается pod, если такой подкатегории у категории уже нет. Старые данные без подкатегорий не меняются.
    6() {
        const c = AppStorage.get("categories", null);
        if (c && typeof c === "object" && "sub" in c) {
            const clean = {};
            ["expense", "income"].forEach(kind => {
                const m = c.sub && c.sub[kind], list = Array.isArray(c[kind]) ? c[kind] : [], out = {};
                if (m && typeof m === "object") Object.keys(m).forEach(k => {
                    if (!list.includes(k) || !Array.isArray(m[k])) return;
                    const a = Array.from(new Set(m[k].filter(x => typeof x === "string" && x.trim()).map(x => x.trim())));
                    if (a.length) out[k] = a;
                });
                if (Object.keys(out).length) clean[kind] = out;
            });
            if (JSON.stringify(clean) !== JSON.stringify(c.sub)) {
                const n = Object.assign({}, c);
                if (Object.keys(clean).length) n.sub = clean; else delete n.sub;
                AppStorage.set("categories", n);
            }
        }
        // операции: pod остаётся, только если у категории такая подкатегория есть
        const cur = AppStorage.get("categories", null), sub = (cur && cur.sub) || {};
        const ops = AppStorage.get("ops", null);
        if (Array.isArray(ops)) {
            let ch = false;
            ops.forEach(z => {
                if (!z || !("pod" in z)) return;
                const kind = z.tip === "Доход" ? "income" : "expense", list = sub[kind] && sub[kind][z.kat];
                if (!(typeof z.pod === "string" && Array.isArray(list) && list.includes(z.pod))) { delete z.pod; ch = true; }
            });
            if (ch) AppStorage.set("ops", ops);
        }
    },

    // v7: «План» переведён на простую модель: блок доходов / расходов / фонд (кошелёк), галочка = оплачено.
    // Старый «общий котёл» (блоки pot, income+pot, mixed) становится фондом, расходные блоки котла — блоками «из фонда» (payFrom).
    // Старые «оплачено» вручную (fact >= plan) превращаются в галочку. Резервная копия — backup_plans_pre_v7.
    7() {
        const cfg = AppStorage.get("plan_cfg", null);
        if (cfg && typeof cfg === "object" && "potWallet" in cfg) { delete cfg.potWallet; AppStorage.set("plan_cfg", cfg); }
        const P = AppStorage.get("plans", null);
        if (!P || typeof P !== "object" || Array.isArray(P)) return;
        const keys = Object.keys(P).filter(k => P[k] && typeof P[k] === "object" && P[k].v !== 2);
        if (!keys.length) return;
        if (AppStorage.get("backup_plans_pre_v7", null) == null) AppStorage.set("backup_plans_pre_v7", P);
        const INC = /^[^A-Za-zА-Яа-яЁё0-9]*(доход|зарплат|поступлен|приход|общий\s+кот[её]л|взнос)/i;
        const FILL = /^[^A-Za-zА-Яа-яЁё0-9]*(общий\s+кот[её]л|взнос)/i;
        const pn = v => parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")) || 0;
        keys.forEach(k => {
            const p = P[k];
            if (!Array.isArray(p.sections)) p.sections = [];
            let fundKey = "", needFund = false;
            p.sections.forEach((s, i) => {
                if (!s || typeof s !== "object") return;
                if (!Array.isArray(s.tasks)) s.tasks = [];
                if (!s.key) s.key = "s_m" + i + "_" + k;
                const title = String(s.title || ""), inc = s.income === true || (s.income === undefined && INC.test(title));
                const pot = s.pot === true || (inc && FILL.test(title));
                if (s.mixed || (inc && pot)) {
                    s.fund = true; s.income = false;
                    s.tasks.forEach(t => { t.kind = s.mixed ? (t.dir === "in" ? "in" : "out") : "in"; if (t.kind === "in") t.who = "other"; });
                    if (!fundKey) fundKey = s.key;
                } else {
                    s.income = inc;
                    if (pot && !inc) { needFund = true; s.potOut = true; }
                }
                delete s.mixed; delete s.pot;
                s.tasks.forEach(t => {
                    if (!t.id) t.id = "t_m" + Math.random().toString(36).slice(2, 8);
                    delete t.dir;
                    if (!t.done && pn(t.plan) > 0 && pn(t.fact) >= pn(t.plan)) t.done = true;
                });
            });
            // задачи-доходы (источник «зарплата» / «доходы по категории») из расходных блоков — в блок доходов
            const moved = [];
            p.sections.forEach(s => { if (s && !s.fund && !s.income && Array.isArray(s.tasks)) s.tasks = s.tasks.filter(t => { const src = String(t.src || ""); if (src === "salary" || src.startsWith("inc:")) { moved.push(t); return false; } return true; }); });
            if (moved.length) {
                let ib = p.sections.find(s => s && s.income && !s.fund);
                if (!ib) { ib = { key: "s_inc_" + k, title: "💵 Доходы", income: true, tasks: [] }; p.sections.push(ib); }
                moved.forEach(t => ib.tasks.push(t));
            }
            if (needFund && !fundKey) {
                fundKey = "s_fund_" + k;
                p.sections.push({ key: fundKey, title: "💵 Общий котёл", income: false, fund: true, tasks: [] });
            }
            p.sections.forEach(s => { if (s && s.potOut) { s.payFrom = fundKey; delete s.potOut; } });
            delete p.carry; delete p.recSynced;
            p.v = 2;
        });
        AppStorage.set("plans", P);
    }
};

// v8: категории под блок «Траты на жизнь» (химия, питомцы, карманные). Добавляются ОДИН раз (флаг cats_life_v8):
// если такая категория уже есть (по названию) — не дублируем; если пользователь потом удалил — не возвращаем.
MIGRATIONS[8] = function () {
    if (AppStorage.get("cats_life_v8", false)) return;
    const c = AppStorage.get("categories", null);
    if (c && typeof c === "object" && Array.isArray(c.expense)) {
        [["🧴 Химия", /хими/i], ["🐶 Питомцы", /питом/i], ["👛 Карманные", /карманн/i]].forEach(p => {
            if (!c.expense.some(x => p[1].test(String(x)))) c.expense.push(p[0]);
        });
        AppStorage.set("categories", c);
    }
    AppStorage.set("cats_life_v8", true);
};

// v9: (1) даты операций, записанные из конструктора бюджета в чужом формате, восстанавливаются по времени создания;
// (2) раздел «Рассрочки» приложением больше не читается — переносим их в кредиты под 0 %, чтобы долг не терялся;
// (3) убираем застывший автотекст «По «Бюджету». Остаток…» из цели месяца.
MIGRATIONS[9] = function () {
    const ops = State.getOps(), p2 = n => String(n).padStart(2, "0");
    const bad = ops.filter(o => o && o.created && !/^\d{4}-\d{2}-\d{2}/.test(String(o.data || o.date || "")) && !isNaN(new Date(o.created)));
    if (bad.length) {
        AppStorage.set("backup_ops_pre_v9", ops);
        bad.forEach(o => { const d = new Date(o.created); o.data = UI.date.local(d) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()); });
        State.setOps(ops);
    }
    const rs = AppStorage.get("rassrochki", []);
    const plans = AppStorage.get("plans", null), dict = AppStorage.get("budget_dict", null);
    const names = {};   // название рассрочки -> название кредита
    if (Array.isArray(rs) && rs.some(r => r && +r.ostatok > 0)) {
        AppStorage.set("backup_rassrochki_pre_v9", rs);
        const ks = AppStorage.get("kredity", []) || [];
        let id = Math.max(0, ...ks.map(k => +k.id || 0));
        rs.filter(r => r && +r.ostatok > 0).forEach(r => {
            const nazvanie = "Рассрочка " + r.nazvanie;
            names[r.nazvanie] = nazvanie;
            if (!ks.some(k => k.nazvanie === nazvanie))
                ks.push({ id: ++id, nazvanie, vid: "Рассрочка", summa: +r.summa || +r.ostatok, ostatok: +r.ostatok, plat: +r.plat || +r.ostatok, stavka: 0, den: +r.den || 0, koshel: r.koshel || "", posl: r.posl || "" });
        });
        AppStorage.set("kredity", ks);
        AppStorage.set("rassrochki", rs.filter(r => !(r && +r.ostatok > 0)));
    }
    const relink = x => (x && Array.isArray(x.link) ? x.link : []).reduce((ch, l) => {
        if (l && l.k === "installment" && names[l.n]) { l.k = "credit"; l.n = names[l.n]; return true; }
        return ch;
    }, false);
    let pch = false;
    Object.values(plans || {}).forEach(p => {
        if (!p) return;
        if (/^По «Бюджету»\. Остаток за месяц:\s*[-−]?[\d\s.,]+$/.test(String(p.goal || "").trim())) { p.goal = ""; pch = true; }
        (p.sections || []).forEach(s => (s.tasks || []).forEach(t => { if (relink(t)) pch = true; }));
    });
    if (pch) AppStorage.set("plans", plans);
    if (Array.isArray(dict) && dict.filter(relink).length) AppStorage.set("budget_dict", dict);
};

    global.Schema = {
        VERSION,
        run() {
            // Миграции идемпотентны (сами проверяют, есть ли что менять), поэтому гоняем все:
            // так подхватывается и импорт старой копии, где ключ schema мог остаться новым.
            for (let v = 1; v <= VERSION; v++) {
                try { MIGRATIONS[v](); }
                catch (e) { console.error("Schema: миграция v" + v + " не удалась", e); return false; }
            }
            if ((+AppStorage.get("schema", 0) || 0) !== VERSION) AppStorage.set("schema", VERSION);
            return true;
        }
    };
})(window);