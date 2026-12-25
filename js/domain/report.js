/**
 * report.js — расчёты для страницы «Отчёты» (экономика заказа, прогноз, ряды для графиков, категории).
 * Чистые функции поверх итогов месяца Calc.month(); DOM не трогают.
 */
(function (global) {
    const num = v => Number(v) || 0;
    const pad = n => String(n).padStart(2, "0");

    // Эффективность и экономика заказа. Рабочие расходы — топливо и скутер; быт в экономику заказа не входит.
    function economy(M) {
        const { salary, totalOrders, workDays, nightSum, apSum, fuelCost, maintCost } = M;
        const avgDay = workDays ? salary / workDays : 0;
        const avgOrder = totalOrders ? salary / totalOrders : 0;
        const workExp = fuelCost + maintCost, workNet = salary - workExp;
        const kpd = salary > 0 ? workNet / salary * 100 : 0;
        const nightPct = totalOrders > 0 ? Math.round(nightSum / totalOrders * 100) : null;
        const tips = [];
        if (salary > 0) {
            if (kpd < 40) tips.push("⚠ Низкий КПД, проверь расходы");
            else if (kpd >= 60) tips.push("✅ Отличный КПД!");
        }
        return {
            avgDay, avgOrder, workExp, workNet, kpd,
            fuelPerOrder: totalOrders ? fuelCost / totalOrders : 0,
            expPerOrder: totalOrders ? workExp / totalOrders : 0,
            netPerOrder: totalOrders ? workNet / totalOrders : 0,
            netPerDay: workDays ? workNet / workDays : 0,
            nightPct, mix: nightPct == null ? null : { night: nightSum, ap: apSum, nightPct, apPct: 100 - nightPct },
            tips: tips.join(" • ") || (salary > 0 ? "Держите курс!" : "—")
        };
    }

    // Заработок по месяцам (последние n, не позже nowYm; пустые месяцы пропускаются, кроме текущего)
    function monthlyTotals(days, nowYm, n) {
        const byMonth = {};
        Object.keys(days).forEach(k => { const m = k.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + num(days[k].total); });
        const keys = Object.keys(byMonth).filter(k => k <= nowYm && (byMonth[k] > 0 || k === nowYm)).sort().slice(-(n || 6));
        return { keys, values: keys.map(k => byMonth[k]) };
    }

    // Сколько дней каждого типа среди дней с работой
    function typeCounts(days, monthKeys) {
        const c = {};
        monthKeys.forEach(k => {
            const r = days[k];
            if (num(r.total) > 0 || num(r.night) + num(r.ap) > 0) { const t = r.type || "work"; c[t] = (c[t] || 0) + 1; }
        });
        return c;
    }

    const topDays = (days, monthKeys, n) => monthKeys.map(k => ({ date: k, total: num(days[k].total) }))
        .filter(d => d.total > 0).sort((a, b) => b.total - a.total).slice(0, n || 5);

    // Прогноз заработка за месяц: по среднему за день и по средним доходам типов дней. now — «сегодня».
    function forecast(ym, M, days, now) {
        const [y, mo] = ym.split("-").map(Number), m = mo - 1, dim = new Date(y, mo, 0).getDate();
        const curKey = now.getFullYear() * 12 + now.getMonth(), viewKey = y * 12 + m;
        const passedDays = viewKey < curKey ? dim : viewKey > curKey ? 0 : now.getDate();
        const remain = dim - passedDays, salary = M.salary;
        const byAvg = passedDays > 0 ? salary + (salary / passedDays) * remain : salary;
        const typeSum = {}, typeN = {};
        M.dayKeys.forEach(k => {
            const r = days[k], t = r.type || "work";
            if (num(r.total) > 0) { typeSum[t] = (typeSum[t] || 0) + num(r.total); typeN[t] = (typeN[t] || 0) + 1; }
        });
        const typeAvg = t => typeN[t] ? typeSum[t] / typeN[t] : 0;
        let byType = salary;
        for (let d = passedDays + 1; d <= dim; d++) {
            const ds = ym + "-" + pad(d), dow = new Date(y, m, d).getDay(), planned = days[ds];
            if (planned && num(planned.total) > 0) continue;   // уже учтено в salary
            const t = planned ? (planned.type || "work") : (dow === 0 || dow === 6 ? "weekend" : "work");
            byType += t === "weekend" ? 0 : typeAvg(t) || typeAvg("work");
        }
        return { salary, passedDays, daysInMonth: dim, byType, byAvg };
    }

    // Расходы по категориям, по убыванию
    function categoryTotals(expenseOps) {
        const cats = {};
        expenseOps.forEach(o => { const c = o.cat || "Без категории"; cats[c] = (cats[c] || 0) + Math.abs(num(o.amount)); });
        const list = Object.entries(cats).sort((a, b) => b[1] - a[1]);
        // subs: { категория: [[подкатегория, сумма], …] } — только для операций с подкатегорией; «без подкатегории» — остаток
        const subs = {};
        expenseOps.forEach(o => {
            if (!o.sub) return;
            const c = o.cat || "Без категории", m = subs[c] || (subs[c] = {});
            m[o.sub] = (m[o.sub] || 0) + Math.abs(num(o.amount));
        });
        Object.keys(subs).forEach(c => {
            const arr = Object.entries(subs[c]).sort((a, b) => b[1] - a[1]), rest = cats[c] - arr.reduce((a, [, v]) => a + v, 0);
            if (rest > 0.004) arr.push(["без подкатегории", rest]);
            subs[c] = arr;
        });
        return { list, total: list.reduce((a, [, v]) => a + v, 0), subs };
    }

    // Строка про начало журнала операций (чтобы не путать «нет расходов» и «журнал ещё не велся»)
    function journalNote(ym, opsList, ru) {
        const firstEver = opsList.map(o => String(o.data || o.date || "").slice(0, 10)).filter(Boolean).sort()[0] || "";
        if (!firstEver) return { firstEver, kind: null };
        if (ym < firstEver.slice(0, 7)) return { firstEver, kind: "before" };
        if (ym === firstEver.slice(0, 7) && firstEver.slice(8) !== "01") return { firstEver, kind: "partial" };
        return { firstEver, kind: null };
    }

    // ===== Месячный и годовой отчёты =====
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const r2 = x => Math.round(num(x) * 100) / 100;
    const defFmt = x => String(r2(x)).replace(".", ",");

    // Сравнение двух периодов: dir "up" — рост это хорошо, "down" — рост это плохо (расходы)
    function compare(A, B) {
        const rows = [
            ["Заработано", "salary", "up"], ["Прочие доходы", "income", "up"], ["Расходы", "expenses", "down"],
            ["Чистый доход", "net", "up"], ["Заказы", "totalOrders", "up"], ["Рабочие дни", "workDays", "up"]
        ];
        return rows.map(([label, key, dir]) => {
            const cur = num(A[key]), prev = num(B[key]), diff = r2(cur - prev);
            return { label, key, cur, prev, diff, pct: prev !== 0 ? Math.round(diff / Math.abs(prev) * 100) : null,
                good: diff === 0 ? null : (diff > 0) === (dir === "up") };
        });
    }

    // Всё для отчёта за месяц ym ("ГГГГ-ММ"): итоги, экономика, скутер, зарплата по периодам, категории, сравнение с прошлым месяцем
    function monthReport(ym, C) {
        C = C || global.Calc;
        const days = global.State.getDays() || {};
        const M = C.month(ym), E = economy(M), SC = C.scooter(ym, M), S = C.salary(ym);
        const prevYm = global.UI.date.shift(ym, -1), PM = C.month(prevYm);
        return {
            ym, M, E, SC, S, prevYm, PM,
            cats: categoryTotals(M.expenseOps), inc: categoryTotals(M.incomeOps),
            types: typeCounts(days, M.dayKeys), top: topDays(days, M.dayKeys, 5),
            cmp: compare(M, PM), hasData: M.salary > 0 || M.income > 0 || M.expenses > 0 || M.totalOrders > 0
        };
    }

    // Всё для отчёта за год y: 12 месяцев, итоги, лучший/худший месяц, категории, скутер, сравнение с прошлым годом
    function yearReport(y, C) {
        C = C || global.Calc;
        const ys = String(y), days = global.State.getDays() || {};
        const months = [];
        for (let i = 1; i <= 12; i++) {
            const ym = ys + "-" + pad(i), M = C.month(ym);
            months.push({ ym, mo: i, name: MONTHS[i - 1], M, active: M.salary > 0 || M.income > 0 || M.expenses > 0 || M.totalOrders > 0 });
        }
        const sum = f => r2(months.reduce((t, x) => t + num(f(x.M)), 0));
        const T = {
            salary: sum(M => M.salary), income: sum(M => M.income), expenses: sum(M => M.expenses), net: sum(M => M.net),
            netAfterTax: sum(M => M.netAfterTax), tax: sum(M => M.salaryTax), received: sum(M => M.salaryReceived), due: sum(M => M.salaryDue),
            totalOrders: sum(M => M.totalOrders), workDays: sum(M => M.workDays), nightSum: sum(M => M.nightSum), apSum: sum(M => M.apSum),
            fuelCost: sum(M => M.fuelCost), maintCost: sum(M => M.maintCost), washCost: sum(M => M.washCost), parkCost: sum(M => M.parkCost), serviceCost: sum(M => M.serviceCost)
        };
        const km = r2(C.kmDeltas().filter(d => String(d.date).startsWith(ys)).reduce((t, d) => t + num(d.km), 0));
        const liters = r2(months.reduce((t, x) => t + x.M.fuels.reduce((a, f) => a + num(f.liters), 0), 0));
        const activeN = months.filter(m => m.M.salary > 0).length;
        const withSal = months.filter(m => m.M.salary > 0);
        const best = withSal.length ? withSal.reduce((a, b) => b.M.salary > a.M.salary ? b : a) : null;
        const worst = withSal.length > 1 ? withSal.reduce((a, b) => b.M.salary < a.M.salary ? b : a) : null;
        const dayKeys = [].concat(...months.map(m => m.M.dayKeys));
        const allExp = [].concat(...months.map(m => m.M.expenseOps)), allInc = [].concat(...months.map(m => m.M.incomeOps));
        const E = economy(Object.assign({}, T));
        const PT = prevYearTotals(y - 1, C);
        return {
            year: +y, months, T, E, km, liters, activeN, best, worst,
            avgMonth: activeN ? r2(T.salary / activeN) : 0, avgNetMonth: activeN ? r2(T.net / activeN) : 0,
            costKm: km > 0 ? T.fuelCost / km : 0, cons: km > 0 && liters > 0 ? liters / km * 100 : 0,
            cats: categoryTotals(allExp), inc: categoryTotals(allInc),
            types: typeCounts(days, dayKeys), top: topDays(days, dayKeys, 5),
            prevYear: PT, cmp: compare(T, PT), hasPrev: PT.salary > 0 || PT.income > 0 || PT.expenses > 0 || PT.totalOrders > 0,
            hasData: months.some(m => m.active)
        };
    }
    function prevYearTotals(y, C) {
        const t = { salary: 0, income: 0, expenses: 0, net: 0, totalOrders: 0, workDays: 0 };
        for (let i = 1; i <= 12; i++) {
            const M = C.month(y + "-" + pad(i));
            t.salary += M.salary; t.income += M.income; t.expenses += M.expenses; t.net += M.net; t.totalOrders += M.totalOrders; t.workDays += M.workDays;
        }
        Object.keys(t).forEach(k => { t[k] = r2(t[k]); });
        return t;
    }

    // ----- Текст (для мессенджера / буфера) и CSV (для Excel, разделитель «;», десятичная запятая) -----
    const sgn = (v, f) => (v > 0 ? "+" : v < 0 ? "−" : "") + f(Math.abs(v));
    function cmpLines(cmp, f, label) {
        return [label].concat(cmp.map(c => `• ${c.label}: ${f(c.cur)} (было ${f(c.prev)}, ${sgn(c.diff, f)}${c.pct != null ? ", " + sgn(c.pct, String) + "%" : ""})`));
    }
    function monthText(R, f) {
        f = f || defFmt;
        const { M, E, SC, S } = R, [y, m] = R.ym.split("-");
        const L = [`📈 Отчёт за ${MONTHS[+m - 1].toLowerCase()} ${y}`, ""];
        L.push("💰 Итоги", `• Заработано: ${f(M.salary)} лей`, `• Прочие доходы: ${f(M.income)} лей`, `• Расходы: ${f(M.expenses)} лей`,
            `• Чистый доход: ${f(M.net)} лей`, `• Налог с зарплаты: ${f(M.salaryTax)} лей`, `• Чистый после налога: ${f(M.netAfterTax)} лей`, "");
        L.push("💼 Зарплата по периодам");
        S.periods.forEach(p => L.push(`• ${p.from}–${p.to}: начислено ${f(p.accrued)}, получено ${f(p.received)}` + (p.tax > 0 ? `, налог ${f(p.tax)}` : p.due > 0 ? `, осталось ${f(p.due)}` : "")));
        L.push("", "📦 Работа", `• Заказов: ${M.totalOrders} (🌙 ${M.nightSum} · 📦 ${M.apSum})`, `• Рабочих дней: ${M.workDays}`,
            `• В день: ${f(E.avgDay)} лей · за заказ: ${f(E.avgOrder)} лей`, "");
        L.push("🛵 Скутер", `• Топливо: ${f(M.fuelCost)} лей`, `• Мойка: ${f(M.washCost)} лей · Парковка: ${f(M.parkCost)} лей · ТО и расходники: ${f(M.serviceCost)} лей`,`• Скутер на 1 заказ: ${M.totalOrders > 0 ? ((M.fuelCost + M.maintCost) / M.totalOrders).toFixed(2) : "—"} лей`,
            `• КПД: ${E.kpd.toFixed(1)}% · прибыль: ${f(E.workNet)} лей (${f(E.netPerDay)} лей в день)`);
        if (SC.kmIsMonthly) L.push(`• Пробег: ${f(SC.km)} км · расход ${SC.cons.toFixed(2)} л/100 км · 1 км = ${f(SC.costKm)} лей`);
        if (R.cats.list.length) { L.push("", "🗂 Расходы по категориям"); R.cats.list.forEach(([c, v]) => L.push(`• ${c}: ${f(v)}`)); L.push(`Итого: ${f(R.cats.total)} лей`); }
        if (R.inc.list.length) { L.push("", "💵 Прочие доходы"); R.inc.list.forEach(([c, v]) => L.push(`• ${c}: ${f(v)}`)); }
        if (R.PM && (R.PM.salary > 0 || R.PM.expenses > 0)) { L.push(""); cmpLines(R.cmp, f, "↔ К прошлому месяцу").forEach(x => L.push(x)); }
        return L.join("\n");
    }
    function yearText(R, f) {
        f = f || defFmt;
        const { T, E } = R;
        const L = [`📅 Отчёт за ${R.year} год`, ""];
        L.push("💰 Итоги года", `• Заработано: ${f(T.salary)} лей`, `• Прочие доходы: ${f(T.income)} лей`, `• Расходы: ${f(T.expenses)} лей`, `• Чистый доход: ${f(T.net)} лей`,
            `• Налог с зарплаты: ${f(T.tax)} лей`, `• Чистый после налога: ${f(T.netAfterTax)} лей`, "");
        L.push("📦 Работа", `• Заказов: ${T.totalOrders} · рабочих дней: ${T.workDays}`, `• Среднее в месяц: ${f(R.avgMonth)} лей (месяцев с работой: ${R.activeN})`,
            `• В день: ${f(E.avgDay)} лей · за заказ: ${f(E.avgOrder)} лей`);
        if (R.best) L.push(`• Лучший месяц: ${R.best.name.toLowerCase()} — ${f(R.best.M.salary)} лей`);
        if (R.worst) L.push(`• Слабый месяц: ${R.worst.name.toLowerCase()} — ${f(R.worst.M.salary)} лей`);
        L.push("", "🛵 Скутер", `• Топливо: ${f(T.fuelCost)} лей · мойка: ${f(T.washCost)} · парковка: ${f(T.parkCost)} · ТО: ${f(T.serviceCost)}`, `• КПД: ${E.kpd.toFixed(1)}% · прибыль: ${f(E.workNet)} лей`);
        if (R.km > 0) L.push(`• Пробег: ${f(R.km)} км · 1 км = ${f(R.costKm)} лей`);
        L.push("", "🗓 По месяцам (заработано / расходы / чистый)");
        R.months.filter(x => x.active).forEach(x => L.push(`• ${x.name}: ${f(x.M.salary)} / ${f(x.M.expenses)} / ${f(x.M.net)}`));
        if (R.cats.list.length) { L.push("", "🗂 Расходы по категориям"); R.cats.list.slice(0, 15).forEach(([c, v]) => L.push(`• ${c}: ${f(v)}`)); L.push(`Итого: ${f(R.cats.total)} лей`); }
        if (R.hasPrev) { L.push(""); cmpLines(R.cmp, f, `↔ К ${R.year - 1} году`).forEach(x => L.push(x)); }
        return L.join("\n");
    }

    const cell = v => { const s = typeof v === "number" ? String(r2(v)).replace(".", ",") : String(v == null ? "" : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const toCsv = rows => "\uFEFF" + rows.map(r => r.map(cell).join(";")).join("\r\n");
    function monthCsv(R) {
        const { M, E, SC, S } = R, rows = [["Отчёт за месяц", R.ym], [], ["Показатель", "Значение"],
            ["Заработано", M.salary], ["Прочие доходы", M.income], ["Расходы", M.expenses], ["Чистый доход", M.net], ["Налог с зарплаты", M.salaryTax],
            ["Чистый после налога", M.netAfterTax], ["Зарплата получена", M.salaryReceived], ["К получению", M.salaryDue],
            ["Заказов", M.totalOrders], ["Ночных", M.nightSum], ["Единых", M.apSum], ["Рабочих дней", M.workDays], ["В день", E.avgDay], ["За заказ", E.avgOrder],
            ["Топливо", M.fuelCost], ["Мойка", M.washCost], ["Парковка", M.parkCost], ["ТО и расходники", M.serviceCost], ["КПД, %", E.kpd], ["Прибыль", E.workNet], ["Пробег, км", SC.kmIsMonthly ? SC.km : 0], [],
            ["Период зарплаты", "Начислено", "Получено", "Налог", "Осталось"]];
        S.periods.forEach(p => rows.push([p.from + "–" + p.to, p.accrued, p.received, p.tax, p.due]));
        rows.push([], ["Расходы по категориям", "Сумма"]); R.cats.list.forEach(([c, v]) => rows.push([c, v]));
        rows.push([], ["Прочие доходы", "Сумма"]); R.inc.list.forEach(([c, v]) => rows.push([c, v]));
        return toCsv(rows);
    }
    function yearCsv(R) {
        const rows = [["Отчёт за год", R.year], [], ["Месяц", "Заработано", "Прочие доходы", "Расходы", "Чистый", "Налог", "Чистый после налога", "Заказов", "Рабочих дней", "Топливо", "Скутер (мойка, парковка, ТО)"]];
        R.months.forEach(x => rows.push([x.name, x.M.salary, x.M.income, x.M.expenses, x.M.net, x.M.salaryTax, x.M.netAfterTax, x.M.totalOrders, x.M.workDays, x.M.fuelCost, x.M.maintCost]));
        const T = R.T;
        rows.push(["ИТОГО", T.salary, T.income, T.expenses, T.net, T.tax, T.netAfterTax, T.totalOrders, T.workDays, T.fuelCost, T.maintCost]);
        rows.push([], ["Расходы по категориям", "Сумма"]); R.cats.list.forEach(([c, v]) => rows.push([c, v]));
        rows.push([], ["Прочие доходы", "Сумма"]); R.inc.list.forEach(([c, v]) => rows.push([c, v]));
        return toCsv(rows);
    }

    global.Report = { economy, monthlyTotals, typeCounts, topDays, forecast, categoryTotals, journalNote,
        compare, monthReport, yearReport, monthText, yearText, monthCsv, yearCsv };

    // Один разбор хранилища на весь расчёт
    Object.keys(global.Report).forEach(k => {
        const f = global.Report[k];
        if (typeof f === "function" && true) global.Report[k] = function () { return AppStorage.batch(() => f.apply(this, arguments)); };
    });


})(typeof window !== "undefined" ? window : globalThis);
