/**
 * schedule.js — график смен: 2 через 2, ротация пар «помощи», автогенерация типов дней.
 * Чистые функции: конфиги передаются параметрами, глобальных данных модуль не читает.
 *   shift = { firstWorkDay:"ГГГГ-ММ-ДД", myNumber, offset }
 *   help  = { lastMyHelpDate, lastOtherHelpDate }
 */
(function (global) {
    const PAIRS = [[1, 2], [3, 4], [5, 6], [7, 1], [2, 3], [4, 5], [6, 7]];
    const pad = n => String(n).padStart(2, "0");
    const dateStr = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    const parse = ds => new Date(ds + "T12:00:00");
    const mod = (a, n) => ((a % n) + n) % n;

    const dayDiff = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
    // В цикле 4 дня: 2 рабочих, 2 выходных
    const isWorkDay = (ds, first) => { const p = mod(dayDiff(first, ds), 4); return p === 0 || p === 1; };
    function workDayIndex(ds, first) {
        const diff = dayDiff(first, ds), pos = mod(diff, 4);
        if (pos >= 2) return null;
        return (diff >= 0 ? Math.floor(diff / 4) : Math.ceil((diff - 3) / 4)) * 2 + pos;
    }
    const pairForWorkDay = (wdi, offset) => { const idx = mod(wdi + (+offset || 0), 7); return { index: idx, pair: PAIRS[idx] }; };
    const hasShift = s => !!(s && s.firstWorkDay);
    function isMyShortDay(ds, shift) {
        if (!hasShift(shift) || !shift.myNumber) return false;
        const wdi = workDayIndex(ds, shift.firstWorkDay);
        return wdi !== null && pairForWorkDay(wdi, shift.offset).pair.includes(+shift.myNumber);
    }
    // Первый рабочий день второй смены — через 2 дня после нашего
    function otherFirstWorkDay(shift) {
        if (!hasShift(shift)) return null;
        const d = parse(shift.firstWorkDay); d.setDate(d.getDate() + 2); return dateStr(d);
    }
    // Сколько будних нерабочих дней в (start, target]
    function countNonWorkWeekdays(start, target, firstRef) {
        if (!firstRef) return -1;
        const s = parse(start), t = parse(target);
        if (t <= s) return -1;
        let count = 0; const d = new Date(s); d.setDate(d.getDate() + 1);
        while (d <= t) {
            const dow = d.getDay();
            if (dow !== 0 && dow !== 6 && !isWorkDay(dateStr(d), firstRef)) count++;
            d.setDate(d.getDate() + 1);
        }
        return count;
    }
    const isWeekend = ds => { const w = parse(ds).getDay(); return w === 0 || w === 6; };
    function helpPosition(ds, shift, help) {
        if (!help || !help.lastMyHelpDate || !hasShift(shift) || !shift.myNumber) return null;
        if (isWeekend(ds) || isWorkDay(ds, shift.firstWorkDay)) return null;
        const anchor = help.lastMyHelpDate, my = +shift.myNumber;
        if (ds === anchor) return my;
        const count = countNonWorkWeekdays(anchor, ds, shift.firstWorkDay);
        return count < 0 ? null : mod(my - 1 + count, 7) + 1;
    }
    function helpPositionOther(ds, shift, help) {
        if (!help || !help.lastOtherHelpDate) return null;
        const of = otherFirstWorkDay(shift);
        if (!of || isWeekend(ds) || isWorkDay(ds, of)) return null;
        const anchor = help.lastOtherHelpDate;
        if (ds === anchor) return 1;
        const count = countNonWorkWeekdays(anchor, ds, of);
        return count < 0 ? null : count % 7 + 1;
    }
    const isMyHelpDay = (ds, shift, help) => !!(help && shift && shift.myNumber && helpPosition(ds, shift, help) === +shift.myNumber);
    function shortPairOtherShift(ds, shift) {
        const of = otherFirstWorkDay(shift);
        if (!of || !shift) return null;
        const wdi = workDayIndex(ds, of);
        return wdi === null ? null : pairForWorkDay(wdi, shift.offset).pair;
    }
    const autoType = (ds, shift, help) =>
        isWorkDay(ds, shift.firstWorkDay) ? (isMyShortDay(ds, shift) ? "short" : "work")
            : (!isWeekend(ds) && isMyHelpDay(ds, shift, help) ? "help" : "weekend");

    const GEN_BACK = 2, GEN_FWD = 12, AUTO_TYPES = ["help", "short", "work", "weekend"];
    // Пересобирает автодни: пустые автосгенерированные записи выбрасываются и создаются заново на [-2; +12] месяцев
    // от now; записи с заказами, суммой, заметкой или ручным типом не трогаются.
    function generate(history, shift, help, now) {
        const h = (history || []).filter(d => !(d.generated !== false && AUTO_TYPES.includes(d.dayType) && !d.nightOrders && !d.apOrders && !d.total && !d.note));
        if (!hasShift(shift)) return h;
        const idx = new Map(h.map((d, i) => [d.date, i]));
        for (let mo = -GEN_BACK; mo <= GEN_FWD; mo++) {
            const dt = new Date(now.getFullYear(), now.getMonth() + mo, 1), y = dt.getFullYear(), m = dt.getMonth() + 1, last = new Date(y, m, 0).getDate();
            for (let d = 1; d <= last; d++) {
                const ds = y + "-" + pad(m) + "-" + pad(d), type = autoType(ds, shift, help), i = idx.get(ds);
                if (i !== undefined) { if (h[i].generated) h[i].dayType = type; }
                else { idx.set(ds, h.length); h.push({ date: ds, dayType: type, nightOrders: 0, apOrders: 0, total: 0, generated: true }); }
            }
        }
        return h;
    }

    global.Schedule = { PAIRS, GEN_BACK, GEN_FWD, dayDiff, isWorkDay, workDayIndex, pairForWorkDay, isMyShortDay, otherFirstWorkDay, countNonWorkWeekdays,
        isWeekend, helpPosition, helpPositionOther, isMyHelpDay, shortPairOtherShift, autoType, generate };
})(typeof window !== "undefined" ? window : globalThis);
