/**
 * utility.js — раздел «Коммуналка» (app.html#utility).
 */
(function () {
    const P = Pages, esc = UI.esc, fmt = UI.fmt, D = UI.date, M = P.money;
    const today = () => D.local(), K = Util.K;
    let tab = "bills", filter = "all", year = today().slice(0, 4);
    const monthName = p => UI.MONTHS[+p.slice(5, 7) - 1] + " " + p.slice(0, 4);

    function billForm(b) {
        b = b || {};
        const types = Util.types(), type = b.type || types[0].id;
        const last = Util.bills().filter(x => x.type === type && x.account).pop();
        P.form(b.id ? "Изменить счёт" : "Новый счёт", [
            { k: "type", label: "Услуга", type: "select", value: type, opts: types.map(t => [t.id, t.emoji + " " + t.label]) },
            { k: "amount", label: "Сумма, лей (можно указать позже)", type: "number", value: b.amount },
            { k: "period", label: "За какой месяц", type: "month", value: b.period || today().slice(0, 7) },
            { k: "account", label: "Лицевой счёт", value: b.id ? b.account : last && last.account }, { k: "note", label: "Примечание", value: b.note }
        ].concat(b.id ? [] : [{ k: "paid", label: "Уже оплачен (расход не записывать)", type: "check" }]),
            v => {
                Object.assign(v, { id: b.id });
                if (Util.duplicate(v)) { if (!confirm("Счёт за эту услугу и месяц уже есть. Добавить ещё один?")) return false; v.force = true; }
                Util.saveBill(v);
            }, b.id ? [P.remove(K.bills, b.id, "счёт (расход в истории останется)")] : []);
    }
    function payForm(b) {
        P.form("Оплата: " + Util.type(b.type).label + " · " + M(b.amount), [
            { k: "wallet", label: "Счёт", type: "select", opts: P.wallets("MDL") }, { k: "date", label: "Дата оплаты", type: "date", value: today() },
            { k: "noExpense", label: "Расход уже записан — только отметить", type: "check" }
        ], v => {
            const same = v.noExpense ? [] : Util.similar(b, v.date);
            if (same.length && !confirm("Расход на " + M(b.amount) + " уже записан " + P.date(same[0].date) + ". Списать ещё раз?\n\nЕсли это тот же платёж, нажмите «Отмена» и отметьте «Расход уже записан».")) return false;
            Util.pay(b.id, v); return "Оплата отмечена";
        });
    }
    function billMenu(b) {
        P.menu(Util.type(b.type).label + " · " + monthName(b.period), (b.isPaid
            ? [["↩️ Отменить оплату", () => { if (confirm("Отменить оплату? Записанный расход вернётся на счёт.")) { Util.unpay(b.id); P.done("Оплата отменена"); } }]]
            : [[b.amount ? "✅ Оплатить" : "✏️ Указать сумму", () => b.amount ? payForm(b) : billForm(b), "pri"]]).concat([["✏️ Изменить", () => billForm(b)]]));
    }
    function billRow(b) {
        const t = Util.type(b.type);
        return P.row(t.emoji + " " + t.label, [monthName(b.period), b.account && "л/с " + b.account, b.note, b.isPaid ? "оплачено " + P.date(b.paidAt) : "к оплате"].filter(Boolean).join(" · "),
            b.amount ? fmt(b.amount) : "без суммы", () => billMenu(b), b.isPaid ? "ok" : "");
    }

    function meterForm(m) {
        m = m || {};
        P.form(m.id ? "Счётчик" : "Новый счётчик", [
            { k: "name", label: "Название", value: m.name, ph: "Холодная вода" }, { k: "emoji", label: "Значок", value: m.emoji || "💧" },
            { k: "unit", label: "Единица", type: "select", value: m.unit || "м³", opts: [...new Set(["м³", "кВт·ч", "Гкал", "ед.", m.unit].filter(Boolean))] },
            { k: "tariff", label: "Тариф за единицу, лей (необязательно)", type: "number", value: m.tariff }, { k: "number", label: "Номер счётчика", value: m.number }
        ], v => {
            if (!v.name) throw new Error("Укажите название");
            Cab.save(K.meters, Object.assign(v, { id: m.id, tariff: UI.num(v.tariff) > 0 ? UI.num(v.tariff) : "" }));
        }, m.id ? [["🗑 Удалить", () => { if (confirm("Удалить счётчик и все его показания?")) { Util.removeMeter(m.id); P.done("Удалено"); } }, "del"]] : []);
    }
    function readingForm(m, r) {
        r = r || {};
        const last = Util.readings(m.id).pop();
        P.form(m.name + (last ? " · было " + fmt(last.value) : ""), [
            { k: "value", label: "Показание, " + m.unit, type: "number", value: r.value }, { k: "date", label: "Дата", type: "date", value: r.date || today() },
            { k: "note", label: "Примечание", value: r.note }, { k: "reset", label: "Замена счётчика", type: "check", value: r.reset }
        ], v => { Util.saveReading(Object.assign(v, { id: r.id, meterId: m.id })); }, r.id ? [P.remove(K.readings, r.id, "показание")] : []);
    }
    function meterCard(m) {
        const a = Util.readings(m.id);
        const rows = a.slice(-6).reverse().map(r => {
            const cost = r.delta > 0 && m.tariff ? " · ≈ " + M(UI.r2(r.delta * m.tariff)) : "";
            return P.row(P.date(r.date), r.reset ? "Замена счётчика" : r.delta === null ? "Первое показание" : "расход " + fmt(r.delta) + " " + m.unit + cost, fmt(r.value), () => readingForm(m, r));
        });
        return P.card(m.emoji + " " + m.name, P.rows(rows, "Показаний пока нет") + P.button("Внести показание", () => readingForm(m), "pri"),
            `<a href="#" ${P.on(() => meterForm(m))}>Изменить</a>`);
    }

    function typesMenu() {
        P.menu("Список услуг", [["➕ Добавить услугу", () => P.form("Новая услуга", [{ k: "label", label: "Название" }, { k: "emoji", label: "Значок", value: "📄" }], v => { Util.addType(v.label, v.emoji); }), "pri"]]
            .concat(Util.types().filter(t => t.id !== "other").map(t => ["🗑 " + t.emoji + " " + t.label, () => { if (confirm("Убрать услугу «" + t.label + "» из списка? Её счета станут «Прочее».")) { Util.removeType(t.id); P.done("Удалено"); } }])));
    }
    function importFile() {
        P.form("Копия из «Коммуналки»", [{ k: "file", label: "Файл kommunalka-….json", type: "file", accept: "application/json,.json" }], async v => {
            if (!v.file) throw new Error("Выберите файл");
            let data;
            try { data = JSON.parse(await v.file.text()); } catch (e) { throw new Error("Файл не читается"); }
            const n = Util.importData(data);
            return `Добавлено: счетов ${n.bills}, счётчиков ${n.meters}, показаний ${n.readings}`;
        });
    }
    function exportCsv() {
        const rows = [["Услуга", "Месяц", "Сумма", "Статус", "Дата оплаты", "Лицевой счёт", "Примечание"]]
            .concat(Util.bills().map(b => [Util.type(b.type).label, b.period, b.amount == null ? "" : b.amount, b.isPaid ? "Оплачено" : "К оплате", b.isPaid ? b.paidAt : "", b.account, b.note]))
            .concat([[], ["Счётчик", "Дата", "Показание", "Расход", "Единица"]]);
        Cab.list(K.meters).forEach(m => Util.readings(m.id).forEach(r => rows.push([m.name, r.date, r.value, r.delta == null ? "" : r.delta, m.unit])));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([Cab.toCsv(rows)], { type: "text/csv;charset=utf-8" }));
        a.download = "kommunalka-" + today() + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    const VIEWS = {
        bills() {
            const all = Util.bills().sort((a, b) => b.period.localeCompare(a.period));
            const unpaid = all.filter(b => !b.isPaid), paid = all.filter(b => b.isPaid).sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt)));
            const debt = UI.r2(unpaid.reduce((s, b) => s + (b.amount || 0), 0)), old = !all.length && !Cab.list(K.meters).length && Util.oldData();
            const twin = Cab.list("cab_oblig").filter(o => !o.done && (o.type === "Коммунальные услуги" || o.category === "💡 Коммуналка"));
            return (twin.length ? P.card("Возможен двойной платёж", `<div class="mut">В «Обязательствах» есть: ${esc(twin.map(o => o.name).join(", "))}. Если это те же счета, удалите их там.</div>`, '<a href="#oblig">Открыть</a>') : "") +
                (old ? P.card("Найдены данные «Коммуналки»", P.button("Перенести сюда", () => { Util.importData(old); P.done("Перенесено"); }, "pri")) : "") +
                P.card("К оплате", `<div class="big">${M(debt)}</div><div class="mut">Счетов: ${unpaid.length}</div>`) +
                P.button("➕ Добавить счёт", () => billForm(), "pri") +
                (unpaid.length ? P.card("Не оплачены", unpaid.map(billRow).join("")) : "") +
                P.card("Оплаченные", P.rows(paid.slice(0, 5).map(billRow), "Пока пусто"));
        },
        meters() {
            const due = Util.metersDue();
            return (due.length ? P.card("Пора передать показания", `<div class="mut">${esc(due.map(m => m.name).join(", "))}</div>`) : "") +
                Cab.list(K.meters).map(meterCard).join("") + P.button("➕ Добавить счётчик", () => meterForm(), "pri") +
                P.button("Напоминать с " + Util.readingDay() + " числа", () => P.form("Напоминание", [{ k: "day", label: "Число месяца (1–28)", type: "number", value: Util.readingDay() }], v => { Util.setReadingDay(v.day); }));
        },
        history() {
            const types = Util.types(), all = Util.bills().filter(b => filter === "all" || b.type === filter).sort((a, b) => b.period.localeCompare(a.period));
            const periods = [...new Set(all.map(b => b.period))];
            return P.chips([["all", "Все"]].concat(types.map(t => [t.id, t.emoji + " " + t.label])), filter, k => { filter = k; P.render(); }) +
                (periods.length ? periods.map(p => {
                    const g = all.filter(b => b.period === p);
                    return P.card(monthName(p) + " · " + M(UI.r2(g.reduce((s, b) => s + (b.amount || 0), 0))), g.map(billRow).join(""));
                }).join("") : P.card("", '<div class="mut">Счетов нет</div>'));
        },
        stats() {
            const bills = Util.bills(), years = [...new Set(bills.map(b => b.period.slice(0, 4)).concat(today().slice(0, 4)))].sort().reverse();
            const inYear = bills.filter(b => b.period.startsWith(year)), sum = a => UI.r2(a.reduce((s, b) => s + (b.amount || 0), 0));
            const bar = (label, v, max) => `<div class="row"><span style="flex:1">${esc(label)}<div class="bar"><i style="width:${max ? v / max * 100 : 0}%"></i></div></span><b>${fmt(v)}</b></div>`;
            const months = UI.MONTHS.map((n, i) => [n, sum(inYear.filter(b => +b.period.slice(5) === i + 1))]).filter(x => x[1]);
            const by = Util.types().map(t => [t.emoji + " " + t.label, sum(inYear.filter(b => Util.type(b.type).id === t.id))]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
            return P.chips(years.map(y => [y, y]), year, k => { year = k; P.render(); }) +
                `<div class="grid">${P.stat("Оплачено", M(sum(inYear.filter(b => b.isPaid))), "ok")}${P.stat("Не оплачено", M(sum(inYear.filter(b => !b.isPaid))))}</div>` +
                P.card("По месяцам", P.rows(months.map(x => bar(x[0], x[1], Math.max(...months.map(y => y[1])))), "Нет данных")) +
                P.card("По услугам", P.rows(by.map(x => bar(x[0], x[1], by[0][1])), "Нет данных")) +
                P.button("Список услуг", typesMenu) + P.button("Перенести копию из «Коммуналки»", importFile) + P.button("Выгрузить в CSV", exportCsv);
        }
    };

    P.add("utility", el => {
        el.innerHTML = P.head("Коммуналка", "Счета и счётчики", "more") +
            P.chips([["bills", "Счета"], ["meters", "Счётчики"], ["history", "История"], ["stats", "Итоги"]], tab, k => { tab = k; P.render(); }) + VIEWS[tab]();
    });
})();
