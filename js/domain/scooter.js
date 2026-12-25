/**
 * scooter.js — расчёты по скутеру: сроки замен/обслуживания, статистика топлива, пропущенные дни пробега.
 * Чистые функции: текущая дата (today, "ГГГГ-ММ-ДД") и данные передаются параметрами, DOM и хранилище не трогаются.
 */
(function (global) {
    const MONTHS_RU = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const monthLabel = ym => MONTHS_RU[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
    const fuelSum = f => +(f.total != null ? f.total : f.amount) || 0;   // старые записи хранят сумму в amount
    const daysBetween = (a, b) => UI.date.diff(a, b);

    // Прибавить n месяцев; день обрезается по длине месяца (31 янв + 1 мес = 28/29 фев)
    function addMonths(ds, n) {
        const [y, m, d] = ds.split("-").map(Number);
        const dt = new Date(y, m - 1 + n, 1);
        const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
        dt.setDate(Math.min(d, last));
        return UI.date.local(dt);
    }

    // После удаления записи истории пересчитать «последнюю» (км/дата — у деталей, дата/срок/цена — у документов)
    function recalcLast(kind, data) {
        const h = data.history || [];
        if (kind === "comp") {
            const last = h.slice().sort((a, b) => (+a.km || 0) - (+b.km || 0)).pop();
            data.lastKm = last ? +last.km : 0;
            data.lastDate = last ? last.date : "";
        } else {
            const last = h.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
            data.lastDate = last ? last.date : "";
            data.nextDate = last ? last.nextDate : "";
            data.cost = last ? +last.cost || 0 : 0;
        }
    }

    const kmInRange = (deltas, a, b) => deltas.filter(d => d.date >= a && d.date <= b).reduce((s, d) => s + d.km, 0);

    // Статистика топлива за выбранный период: месяц / от точки отсчёта (полный бак) / с покупки.
    // sc = { currentKm, startKm, raw }, deltas = Calc.kmDeltas()
    function fuelStats(sc, fuels, deltas, today) {
        const raw = sc.raw || {};
        let p = raw.fuelPeriod || (raw.fuelBase ? "base" : "all");
        if (p === "base" && !(raw.fuelBase && raw.fuelBase.date)) p = "all";
        let list, km, label;
        if (p === "month") {
            const ym = raw.fuelMonth || today.slice(0, 7);
            list = fuels.filter(f => String(f.date).startsWith(ym));
            km = kmInRange(deltas, ym + "-01", ym + "-31");
            label = monthLabel(ym);
        } else if (p === "base") {
            const b = raw.fuelBase;
            // Точка отсчёта = заправка до полного бака в день b.date. Литры берём по заправкам ПОСЛЕ неё,
            // км — от следующего дня до дня последней заправки: топливо после неё ещё в баке, не сгорело.
            list = fuels.filter(f => String(f.date) > b.date);
            const last = list.reduce((m, f) => (!m || String(f.date) >= String(m.date)) ? f : m, null);
            const next = UI.date.local(new Date(new Date(b.date + "T12:00:00").getTime() + 86400000));
            km = last ? kmInRange(deltas, next, String(last.date)) : 0;
            label = last ? `с ${UI.date.ru(b.date)} (до заправки ${UI.date.ru(last.date)})` : `с ${UI.date.ru(b.date)} (ждём следующую заправку)`;
        } else {
            list = fuels;
            km = Math.max(sc.currentKm - sc.startKm, 0);
            label = "с покупки";
        }
        const liters = list.reduce((s, f) => s + (+f.liters || 0), 0);
        const cost = list.reduce((s, f) => s + fuelSum(f), 0);
        return { p, label, liters, cost, km, count: list.length,
            l100: km > 0 ? liters / km * 100 : 0, perKm: km > 0 ? cost / km : 0, avgPrice: liters > 0 ? cost / liters : 0 };
    }

    // Когда следующая замена детали (c = {interval}, data = сохранённые настройки/история, sc = {currentKm,startKm,purchaseDate})
    function calcDue(c, data, sc, today) {
        const hist = Array.isArray(data.history) ? data.history : [];
        const hasLast = hist.length > 0 || +data.lastKm > 0;
        const base = hasLast
            ? { km: +data.lastKm || 0, date: data.lastDate || "", ik: +data.intervalKm > 0 ? +data.intervalKm : c.interval, im: +data.intervalMonths || 0 }
            : { km: sc.startKm, date: sc.purchaseDate || "", ik: +data.firstKm || 0, im: +data.firstMonths || 0 };
        const nextKm = base.ik > 0 ? base.km + base.ik : null;
        const kmLeft = nextKm != null ? Math.round(nextKm - sc.currentKm) : null;
        const nextDate = base.im > 0 && base.date ? addMonths(base.date, base.im) : null;
        const daysLeft = nextDate ? daysBetween(today, nextDate) : null;
        const driven = Math.max(0, Math.round(sc.currentKm - base.km));
        let frac = 0;
        if (base.ik > 0) frac = Math.max(frac, driven / base.ik);
        if (nextDate) {
            const total = daysBetween(base.date, nextDate), el = daysBetween(base.date, today);
            if (total > 0) frac = Math.max(frac, el / total);
        }
        return {
            first: !hasLast, base, nextKm, kmLeft, nextDate, daysLeft, driven,
            frac: Math.min(1, Math.max(0, frac)),
            overdue: (kmLeft != null && kmLeft <= 0) || (daysLeft != null && daysLeft <= 0),
            configured: base.ik > 0 || !!nextDate
        };
    }

    // Текст под деталью; ru — функция форматирования даты (UI.date.ru)
    function dueText(d, ru) {
        if (!d.configured) return d.first ? "Не задано, когда первая замена. Откройте «⚙ Интервалы»." : "Интервал не задан. Откройте «⚙ Интервалы».";
        const parts = [];
        if (d.kmLeft != null) parts.push(d.kmLeft <= 0 ? `⚠️ просрочено на ${Math.abs(d.kmLeft)} км` : `осталось ${d.kmLeft} км (до ${Math.round(d.nextKm)} км)`);
        if (d.nextDate) parts.push(d.daysLeft <= 0 ? `⚠️ срок вышел ${ru(d.nextDate)}` : `до ${ru(d.nextDate)} (${d.daysLeft} дн.)`);
        return (d.first ? "Первая замена: " : "") + parts.join(" · ");
    }

    // Рабочие дни за последние 14 суток без записи пробега (от сегодняшнего к старым)
    function missingDays(days, mileageLog, today) {
        const have = new Set((mileageLog || []).map(e => String(e.date)));
        const out = [];
        for (let i = 0; i < 14; i++) {
            const ds = UI.date.add(today, -i), r = (days || {})[ds];
            if (r && ((+r.night || 0) + (+r.ap || 0) > 0 || +r.total > 0) && !have.has(ds)) out.push(ds);
        }
        return out;
    }

    global.Scooter = { MONTHS_RU, monthLabel, fuelSum, addMonths, recalcLast, kmInRange, fuelStats, calcDue, dueText, missingDays };
})(typeof window !== "undefined" ? window : globalThis);
