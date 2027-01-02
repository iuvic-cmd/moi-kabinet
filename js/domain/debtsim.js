/**
 * debtsim.js — Симулятор выхода из долгов (чистые расчёты, без доступа к хранилищу).
 *
 * Долг: { id, name, bal, mr, min }
 *   bal — остаток, mr — месячная ставка в долях (0.02 = 2% в месяц), min — минимальный платёж в месяц,
 *   ib — (необязательно) сумма, от которой считаются проценты, пока долг не погашен полностью (заём ломбарда: проценты от суммы займа,
 *        частичные платежи их не уменьшают), mi — минимальный платёж = проценты за месяц.
 *   pri — приоритет 1..4 (1 — самый срочный, 3 — обычный по умолчанию, 4 — может подождать).
 * Параметры: { budget, budgets, strategy: "avalanche" | "snowball" | "priority" | "min", lump, maxMonths }
 *   budgets — (необязательно) массив бюджетов по месяцам: budgets[0] — 1-й месяц; null/пусто — взять общий budget.
 *   budget — сколько всего в месяц готов отдавать на долги (включает минимальные платежи),
 *   lump — разовая сумма, которая уходит на долги в первый месяц,
 *   "min" — платим только минимальные платежи, освободившиеся деньги никуда не переходят.
 */
(function (global) {
    const r2 = x => Math.round(x * 100) / 100;
    const EPS = 0.005;

    // Проценты в месяц на единицу остатка. Для займа ломбарда проценты считаются от всей суммы займа (ib),
    // поэтому чем ближе выкуп, тем «дороже» каждый оставшийся лей.
    const eff = d => Math.round((d.ib != null ? d.ib : d.b) * d.mr / Math.max(d.b, 0.01) * 1e6);

    function order(list, strategy) {
        const a = list.slice();
        if (strategy === "priority") a.sort((x, y) => x.pri - y.pri || eff(y) - eff(x) || x.b - y.b); // мои приоритеты: 1 — самые срочные
        else if (strategy === "snowball") a.sort((x, y) => x.b - y.b || eff(y) - eff(x));
        else a.sort((x, y) => eff(y) - eff(x) || x.b - y.b); // лавина: дорогие долги первыми
        return a;
    }

    function simulate(debts, opt) {
        opt = opt || {};
        const strategy = opt.strategy || "avalanche";
        const maxM = opt.maxMonths || 600;
        const ds = (debts || []).filter(d => d.on !== false && +d.bal > EPS).map(d => ({
            id: d.id, name: d.name, pri: +d.pri || 3, mr: Math.max(0, +d.mr || 0), min: Math.max(0, +d.min || 0),
            ib: d.ib != null ? Math.max(0, +d.ib || 0) : null, mi: !!d.mi,
            b: r2(+d.bal), start: r2(+d.bal), paidOff: null, interest: 0, ser: []
        }));
        ds.forEach(d => d.ser.push(d.b));
        ds.forEach(d => { d.ser = [d.b]; });
        const start = r2(ds.reduce((a, d) => a + d.b, 0));
        const minOf = d => d.mi ? r2((d.ib || 0) * d.mr) : d.min;
        const mins = r2(ds.reduce((a, d) => a + minOf(d), 0));
        const res = { months: 0, totalInterest: 0, totalPaid: 0, series: [start], rows: [], per: null, order: [], never: false, start, mins, short: false };
        if (!ds.length) { res.per = []; return res; }

        const baseBudget = strategy === "min" ? mins : Math.max(+opt.budget || 0, 0);
        res.short = res.shortBase = strategy !== "min" && baseBudget + EPS < mins; // бюджет не покрывает минимальные платежи
        res.shortMonths = 0;
        let m = 0, prevPaid = 0, prevInt = 0;
        while (m < maxM) {
            m++;
            const mp = {};
            // 1) начисление процентов
            ds.forEach(d => { if (d.b > EPS) { const i = r2((d.ib != null ? d.ib : d.b) * d.mr); d.b = r2(d.b + i); d.interest = r2(d.interest + i); res.totalInterest = r2(res.totalInterest + i); } });
            // 2) минимальные платежи
            const bm = strategy !== "min" && opt.budgets && opt.budgets[m - 1] != null && opt.budgets[m - 1] !== "" ? Math.max(+opt.budgets[m - 1] || 0, 0) : baseBudget;
            if (strategy !== "min" && bm + EPS < mins) { res.short = true; if (bm !== baseBudget) res.shortMonths++; }
            let avail = bm + (m === 1 && strategy !== "min" ? Math.max(+opt.lump || 0, 0) : 0);
            ds.forEach(d => {
                if (d.b <= EPS) return;
                const p = Math.min(minOf(d), d.b);
                d.b = r2(d.b - p); avail = r2(avail - p); res.totalPaid = r2(res.totalPaid + p); mp[d.id] = r2((mp[d.id] || 0) + p);
            });
            // 3) всё, что осталось, — на самый приоритетный долг
            if (strategy !== "min" && avail > EPS) {
                order(ds.filter(d => d.b > EPS), strategy).forEach(d => {
                    if (avail <= EPS) return;
                    const p = Math.min(avail, d.b);
                    d.b = r2(d.b - p); avail = r2(avail - p); res.totalPaid = r2(res.totalPaid + p); mp[d.id] = r2((mp[d.id] || 0) + p);
                });
            }
            ds.forEach(d => {
                if (d.b <= EPS && d.paidOff == null) { d.b = 0; d.paidOff = m; res.order.push({ id: d.id, name: d.name, month: m, start: d.start, interest: d.interest }); }
            });
            const total = r2(ds.reduce((a, d) => a + d.b, 0));
            res.series.push(total);
            ds.forEach(d => d.ser.push(d.b));
            res.rows.push({ m, by: mp, paid: r2(res.totalPaid - prevPaid), interest: r2(res.totalInterest - prevInt), bal: total });
            prevPaid = res.totalPaid; prevInt = res.totalInterest;
            res.months = m;
            if (total <= EPS) break;
            if (total > start * 20 + 1000) { res.never = true; break; } // долг растёт быстрее, чем гасится
        }
        if (ds.some(d => d.b > EPS)) res.never = true;
        res.per = ds.map(d => ({ id: d.id, name: d.name, ser: d.ser }));
        res.remaining = r2(ds.reduce((a, d) => a + d.b, 0));
        return res;
    }

    // Минимальный месячный бюджет, при котором долги закрываются не позже чем за months месяцев
    function budgetFor(debts, months, strategy) {
        const base = simulate(debts, { strategy: "min" });
        let lo = base.mins, hi = Math.max(base.start * 1.5, base.mins * 2, 100);
        const ok = b => { const r = simulate(debts, { budget: b, strategy: strategy || "avalanche", maxMonths: months + 1 }); return !r.never && r.months <= months; };
        if (!ok(hi * 4)) return null;
        hi *= 4;
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
        return Math.ceil(hi);
    }

    const api = { simulate, budgetFor };
    global.DebtSim = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
