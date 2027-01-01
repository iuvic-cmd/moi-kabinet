/**
 * life.js — Календарь и задачи, работа, автомобиль, здоровье и привычки, имущество, документы, «Ещё».
 */
(function () {
    const P = Pages, esc = UI.esc, fmt = UI.fmt, num = UI.num, D = UI.date, M = P.money;
    const today = () => D.local();
    const photoField = { k: "file", label: "Фото или документ (PDF, JPG, PNG)", type: "file" };

    /* ---------- Ещё ---------- */
    // Разделы нижнего меню: Курьер, Финансы, Жизнь, Система
    const HUBS = {
        life: ["Жизнь", [["📅", "Календарь и задачи", "#calendar"], ["🎯", "Цели", "#goals"], ["📋", "План месяца", "plan.html"], ["🚗", "Транспорт", "#auto"], ["❤️", "Здоровье и привычки", "#health"], ["🧰", "Покупки и имущество", "#property"], ["🗂", "Документы", "#docs"]]],
    };
    P.add("money", () => location.replace("fin.html"));
    P.add("courier", () => location.replace("index.html"));
    P.add("more", () => location.replace("settings.html"));
    // «Жизнь»: сверху план месяца, ниже разделы плитками с короткой сводкой
    function lifeHub(el) {
        const ym = D.month(), plans = AppStorage.get("plans", {}) || {}, plan = plans[ym];
        const T = plan && Plan.totals(plan, Plan.fundCarry(plans, ym, "fact"));
        const pct = T && T.plan ? Math.min(100, Math.round(T.fact / T.plan * 100)) : 0;
        const hero = `<a class="hero" href="plan.html"><small>План: ${esc(Plan.monthLabel(ym).toLowerCase())}</small>` + (T && T.plan
            ? `<span>${T.left > 0 ? "Осталось заплатить" : "Всё оплачено"}</span><b class="${T.left > 0 ? "due" : "ok"}">${fmt(Math.round(T.left > 0 ? T.left : T.fact))} лей</b><div class="bar"><i style="width:${pct}%"></i></div><small>Оплачено ${fmt(Math.round(T.fact))} из ${fmt(Math.round(T.plan))}</small>`
            : `<b>Открыть план</b>`) + `</a>`;
        const open = Cab.list("cab_tasks").filter(t => t.status !== "Выполнена" && t.type !== "Заметка").length;
        const habits = Cab.list("cab_habits"), done = habits.filter(h => (h.days || {})[today()]).length;
        const count = (n, label, empty) => n ? `${label}: ${n}` : empty;
        const tiles = [
            ["📅", "Календарь и задачи", "#calendar", count(open, "Открытых дел", "Дел нет")],
            ["🎯", "Цели", "#goals", count(Cab.goals().length, "Целей", "Добавить цель")],
            ["🚗", "Транспорт", "#auto", count(Cab.list("cab_cars").length, "Машин", "Скутер и авто")],
            ["❤️", "Здоровье и привычки", "#health", habits.length ? `Сегодня ${done} из ${habits.length}` : "Добавить привычку"],
            ["🧰", "Покупки и имущество", "#property", count(Cab.list("cab_wishes").filter(w => !w.done).length, "Хочу купить", "Вещи и покупки")],
            ["🗂", "Документы", "#docs", "Фото и PDF"]
        ];
        el.innerHTML = P.head("Жизнь", "") + hero + `<div class="tiles">` + tiles.map(([i, t, h, s]) => `<a href="${h}"><span>${i}</span><b>${t}</b><small>${esc(s)}</small></a>`).join("") + `</div>`;
        // iOS: на коротком экране нижнее меню может «повиснуть» выше края — заставляем пересчитать положение
        const bar = document.querySelector(".tabbar");
        if (bar) setTimeout(() => { bar.style.display = "none"; void bar.offsetHeight; bar.style.display = ""; }, 250);
    }
    Object.keys(HUBS).forEach(key => P.add(key, el => {
        if (key === "life") return lifeHub(el);
        const [title, items] = HUBS[key];
        el.innerHTML = P.head(title, "") + P.card("", items.map(([i, t, h]) => `<a class="row" href="${h}"><span>${i} ${t}</span><b>›</b></a>`).join(""));
    }));

    /* ---------- Календарь и задачи ---------- */
    let month = today().slice(0, 7), sel = today(), filter = "open";
    const STATUS = ["Новая", "В процессе", "Выполнена", "Отложена"], REPEAT = [["", "Не повторять"], ["day", "Каждый день"], ["week", "Каждую неделю"], ["month", "Каждый месяц"], ["year", "Каждый год"]];
    P.taskForm = function (t) {
        t = t || {};
        P.form(t.id ? "Изменить" : "Новая запись", [
            { k: "type", label: "Что это", type: "select", value: t.type || "Задача", opts: ["Задача", "Важная дата", "Заметка"] }, { k: "title", label: "Название", value: t.title },
            { k: "date", label: "Дата", type: "date", value: t.id ? t.date : sel }, { k: "time", label: "Время", type: "time", value: t.time },
            { k: "priority", label: "Приоритет", type: "select", value: t.priority || "Средний", opts: ["Высокий", "Средний", "Низкий"] },
            { k: "status", label: "Статус", type: "select", value: t.status || "Новая", opts: STATUS }, { k: "repeat", label: "Повторение", type: "select", value: t.repeat, opts: REPEAT },
            { k: "note", label: "Заметка", type: "textarea", value: t.note }
        ], v => {
            if (!v.title) throw new Error("Укажите название");
            if (v.repeat && !v.date) throw new Error("Для повторения нужна дата");
            // Выполненная повторяющаяся задача переносится на следующий срок
            if (v.repeat && v.status === "Выполнена") { v.date = Cab.nextDate(v.date, v.repeat, t.anchor || +v.date.slice(8)); v.status = "Новая"; }
            v.anchor = t.date === v.date && t.anchor ? t.anchor : +(v.date || "").slice(8, 10);
            Cab.save("cab_tasks", Object.assign(v, { id: t.id }));
        }, t.id ? [P.remove("cab_tasks", t.id, "запись")] : []);
    };
    const taskRow = t => P.row((t.status === "Выполнена" ? "✅ " : t.type === "Заметка" ? "📝 " : t.type === "Важная дата" ? "⭐ " : "⬜ ") + t.title,
        [t.date ? P.date(t.date) + (t.time ? " " + t.time : "") : "", t.status, t.priority, t.repeat ? "повторяется" : "", t.note].filter(Boolean).join(" · "), "", () => P.taskForm(t));
    function ics() {
        const clean = s => String(s).replace(/[\\;,]/g, m => "\\" + m).replace(/\n/g, " ");
        const events = Cab.events(365), stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
        if (!events.length) return Notify.error("Нет событий для выгрузки");
        const body = events.map((e, i) => ["BEGIN:VEVENT", `UID:cab-${i}-${e.date}@mycabinet`, "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + e.date.replace(/-/g, ""),
            "SUMMARY:" + clean(e.title + (e.amount ? " — " + fmt(e.amount) + " лей" : "")), "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Напоминание", "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT"].join("\r\n"));
        P.download("moi-kabinet.ics", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Moi Kabinet//RU", ...body, "END:VCALENDAR"].join("\r\n"), "text/calendar");
    }
    P.add("calendar", el => {
        const events = Cab.events(400), by = {};
        events.forEach(e => (by[e.date] = by[e.date] || []).push(e));
        const [y, m] = month.split("-").map(Number), first = (new Date(y, m - 1, 1).getDay() + 6) % 7;
        let cells = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map(x => `<i>${x}</i>`).join("") + "<span></span>".repeat(first);
        // Цвет и подпись плитки — по самому важному событию дня: просрочка, платёж, дата, задача, прочее
        const look = list => {
            const pick = [[e => e.overdue, "late", "Долг"], [e => e.pay, "pay", "Платёж"], [e => e.kind.startsWith("⭐"), "date", "Дата"], [e => e.kind.startsWith("✅"), "task", "Задача"], [() => true, "other", ""]];
            for (const [test, cls, label] of pick) {
                const e = list.find(test);
                if (e) return [cls, cls === "late" ? "Просроч." : label || e.kind.replace(/^\S+\s/, "")];
            }
        };
        for (let d = 1; d <= D.daysIn(month); d++) {
            const ds = month + "-" + String(d).padStart(2, "0");
            const list = by[ds] || [], [cls, label] = list.length ? look(list) : ["", ""], pay = list.reduce((a, e) => a + (e.pay ? e.amount : 0), 0);
            cells += `<button class="${cls}${ds === sel ? " sel" : ""}${ds === today() ? " today" : ""}" ${P.on(() => { sel = ds; P.render(); })}><b>${d}</b><small>${esc(label)}</small><em>${pay ? fmt(Math.round(pay)) : list.length > 1 ? "+" + (list.length - 1) : "—"}</em></button>`;
        }
        const tasks = Cab.list("cab_tasks").filter(t => filter === "all" ? true : filter === "notes" ? t.type === "Заметка" : filter === "done" ? t.status === "Выполнена" : t.status !== "Выполнена" && t.type !== "Заметка")
            .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
        const shift = n => () => { month = D.shift(month, n); sel = month + "-01"; P.render(); };
        const overdue = events.filter(e => e.overdue);
        el.innerHTML = P.head("Календарь", "Дела, платежи и сроки") +
            P.card("", `<div class="cal-head"><button aria-label="Предыдущий месяц" ${P.on(shift(-1))}>◀</button><b>${UI.MONTHS[m - 1]} ${y}</b><button aria-label="Следующий месяц" ${P.on(shift(1))}>▶</button></div><div class="cal ev">${cells}</div>`) +
            (overdue.length ? P.card("Просрочено", overdue.map(P.eventRow).join("")) : "") +
            P.card(P.date(sel), P.rows((by[sel] || []).map(P.eventRow), "Событий нет")) +
            P.button("➕ Задача, дата или заметка", () => P.taskForm(), "pri") +
            P.chips([["open", "Активные"], ["done", "Выполненные"], ["notes", "Заметки"], ["all", "Все"]], filter, k => { filter = k; P.render(); }) +
            P.card("Список", P.rows(tasks.map(taskRow))) +
            P.button("📲 Напоминания в календарь телефона (.ics)", ics) +
            (window.Notification && Notification.permission === "default" ? P.button("🔔 Показывать уведомления при открытии", () => Notification.requestPermission().then(() => P.render())) : "");
    });

    /* ---------- Работа ---------- */
    let wp = "month";
    P.workForm = function (w) {
        w = w || {};
        const sources = [...new Set([Cab.MAIN_JOB, "Подработка", "Фриланс", ...Cab.list("cab_work").map(x => x.source)])];
        P.form(w.id ? "Смена" : "Новая смена", [
            { k: "date", label: "Дата", type: "date", value: w.date || today() }, { k: "source", label: "Источник заработка", type: "select", value: w.source, opts: sources },
            { k: "newSource", label: "…или новый источник" },
            { k: "orders", label: "Заказы (для «Курьер» берутся из «Учёта»)", type: "number", value: w.orders }, { k: "income", label: "Доход за смену (для «Курьер» — из «Учёта»)", type: "number", value: w.income },
            { k: "tips", label: "Чаевые и бонусы", type: "number", value: w.tips }, { k: "km", label: "Пробег, км (если нет в «Скутере»)", type: "number", value: w.km },
            { k: "fuelL", label: "Топливо, л (если нет в «Скутере»)", type: "number", value: w.fuelL }, { k: "fuelCost", label: "Топливо, лей (если нет в «Скутере»)", type: "number", value: w.fuelCost },
            { k: "expenses", label: "Прочие рабочие расходы, лей", type: "number", value: w.expenses }, { k: "note", label: "Комментарий", value: w.note }
        ], v => {
            if (!v.date) throw new Error("Укажите дату");
            if (v.newSource) v.source = v.newSource;
            delete v.newSource;
            ["orders", "income", "tips", "km", "fuelL", "fuelCost", "expenses"].forEach(k => { v[k] = UI.r2(num(v[k])); });
            Cab.save("cab_work", Object.assign(v, { id: w.id }));
        }, w.id ? [P.remove("cab_work", w.id, "смену")] : []);
    };
    // Расшифровка плитки «Работы»: по дням за выбранный период
    function explainWork(title, text, s, from, to) {
        const M = P.money, inR = d => d >= from && d <= to;
        const line = (name, value, sub) => P.row(name, sub || "", value);
        const head = (name, value) => `<div class="row"><b>${name}</b><b>${value}</b></div>`;
        const days = State.getDays() || {}, main = Object.keys(days).filter(inR).sort().reverse();
        const logs = Cab.list("cab_work").filter(x => inR(x.date)), other = logs.filter(x => x.source !== Cab.MAIN_JOB);
        const orders = d => num(days[d].night) + num(days[d].ap);
        const income = () => main.filter(d => num(days[d].total)).map(d => line(P.date(d), M(num(days[d].total)), orders(d) + " зак.")).join("") +
            other.filter(x => num(x.income)).map(x => line(P.date(x.date), M(x.income), x.source)).join("") + tips();
        const tips = () => Cab.tipsList(from, to).sort((a, b) => b.date.localeCompare(a.date)).map(x => line(P.date(x.date), M(x.amount), "чаевые · " + x.from)).join("");
        const ops = State.getOps().map(Calc.normOp).filter(o => o && o.kind === "expense" && inR(o.date));
        const fuels = State.getFuel().filter(f => inR(String(f.date)));
        const fuelDates = new Set(fuels.map(f => String(f.date))), fuelOps = ops.filter(o => /Топливо/.test(o.cat || ""));
        const kmAuto = Calc.kmDeltas().filter(d => inR(d.date));
        const manual = (field, taken, fmtValue) => logs.filter(x => num(x[field]) && !(x.source === Cab.MAIN_JOB && taken.has(x.date))).map(x => line(P.date(x.date), fmtValue(x[field]), "из смены")).join("");
        const costs = () => fuels.map(f => line(P.date(f.date), M(f.total != null ? f.total : f.amount), "заправка")).join("") +
            fuelOps.filter(o => !fuelDates.has(o.date)).map(o => line(P.date(o.date), M(o.amount), o.cat)).join("") +
            manual("fuelCost", new Set([...fuelDates, ...fuelOps.map(o => o.date)]), M) +
            ops.filter(o => /Скутер/.test(o.cat || "") && !/Топливо/.test(o.cat || "")).map(o => line(P.date(o.date), M(o.amount), o.cat)).join("") +
            logs.filter(x => num(x.expenses)).map(x => line(P.date(x.date), M(x.expenses), "прочие расходы")).join("");
        const body = {
            "Доход": income,
            "Чистая прибыль": () => head("Доход", M(s.income)) + head("Минус расходы", M(s.costs)) + costs(),
            "За заказ": () => head("Доход без чаевых", M(UI.r2(s.income - s.tips))) + head("Делим на заказы", fmt(s.orders)),
            "Заказы": () => main.filter(orders).map(d => line(P.date(d), orders(d) + " зак.", M(num(days[d].total)))).join("") +
                other.filter(x => num(x.orders)).map(x => line(P.date(x.date), x.orders + " зак.", x.source)).join(""),
            "Чаевые и бонусы": tips,
            "Расходы": costs,
            "Пробег, км": () => kmAuto.map(d => line(P.date(d.date), fmt(d.km) + " км")).join("") + manual("km", new Set(kmAuto.map(d => d.date)), v => fmt(v) + " км"),
            "Топливо, л": () => fuels.map(f => line(P.date(f.date), fmt(f.liters) + " л", M(f.total != null ? f.total : f.amount))).join("") + manual("fuelL", fuelDates, v => fmt(v) + " л")
        };
        P.form(title + ": " + text, [], null);
        document.getElementById("fx").innerHTML = body[title]() || '<div class="mut">Записей нет</div>';
    }
    P.add("work", el => {
        const [from, to] = Cab.period(wp), s = Cab.workStats(from, to), logs = Cab.list("cab_work").sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
        const tile = (label, value, cls) => P.stat(label, value, cls, () => explainWork(label, value, s, from, to));
        el.innerHTML = P.head("Работа", `${P.date(from)} — ${P.date(to)}`, "more") + P.chips([["day", "День"], ["week", "Неделя"], ["month", "Месяц"], ["year", "Год"]], wp, k => { wp = k; P.render(); }) +
            `<div class="grid">${tile("Доход", M(s.income), "ok")}${tile("Чистая прибыль", M(s.net))}${tile("За заказ", M(s.perOrder))}` +
            `${tile("Заказы", fmt(s.orders))}${tile("Чаевые и бонусы", M(s.tips))}${tile("Расходы", M(s.costs))}${tile("Пробег, км", fmt(s.km))}${tile("Топливо, л", fmt(s.fuelL))}</div>` +
            P.button("➕ Записать смену", () => P.workForm(), "pri") +
            P.card("Смены", P.rows(logs.map(w => P.row(P.date(w.date) + " · " + w.source, w.km ? fmt(w.km) + " км" : "", w.source === Cab.MAIN_JOB ? (w.tips ? "+" + fmt(w.tips) : "") : fmt(w.income + w.tips), () => P.workForm(w))), "Дополнительные смены и расходы ещё не записаны")) +
            `<div class="mut">Топливо, пробег и обслуживание берутся из «Скутера» автоматически, вводить их в смене не нужно. Статистика не меняет остатки счетов: полученные деньги записывайте доходом.</div><a class="bt" href="today.html">＋ Заказы за сегодня</a><a class="bt" href="index.html">График смен и зарплата</a>`;
    });

    /* ---------- Автомобиль ---------- */
    const SERVICE = ["Заправка", "Замена масла", "Фильтры", "Шины", "Тормозная система", "Ремонт", "Аккумулятор", "Техобслуживание", "Страховка", "Другое"];
    function carForm(c) {
        c = c || {};
        P.form(c.id ? c.name : "Новый автомобиль", [
            { k: "name", label: "Марка и модель", value: c.name }, { k: "year", label: "Год выпуска", type: "number", value: c.year }, { k: "plate", label: "Госномер", value: c.plate },
            { k: "km", label: "Пробег, км", type: "number", value: c.km }, { k: "bought", label: "Дата покупки", type: "date", value: c.bought }, { k: "price", label: "Стоимость покупки, лей", type: "number", value: c.price },
            { k: "value", label: "Оценка сейчас, лей (пусто = цена покупки)", type: "number", value: c.value }, { k: "fuel", label: "Топливо", type: "select", value: c.fuel, opts: ["Бензин", "Дизель", "Газ", "Гибрид", "Электро"] },
            { k: "insurance", label: "Страховка действует до", type: "date", value: c.insurance }, { k: "docs", label: "Документы / техосмотр до", type: "date", value: c.docs }, { k: "service", label: "Следующее ТО", type: "date", value: c.service }
        ], v => {
            if (!v.name) throw new Error("Укажите марку и модель");
            Cab.save("cab_cars", Object.assign(v, { id: c.id, km: num(v.km), price: num(v.price), value: v.value === "" ? "" : num(v.value) }));
        }, c.id ? [P.remove("cab_cars", c.id, "автомобиль")] : []);
    }
    function carLog(car, r) {
        r = r || {};
        P.form(r.id ? "Запись" : "Заправка или обслуживание", [
            { k: "type", label: "Тип", type: "select", value: r.type, opts: SERVICE }, { k: "date", label: "Дата", type: "date", value: r.date || today() }, { k: "km", label: "Пробег, км", type: "number", value: r.km },
            { k: "liters", label: "Литры (для заправки)", type: "number", value: r.liters }, { k: "cost", label: "Стоимость, лей", type: "number", value: r.cost }, { k: "note", label: "Что сделано", value: r.note },
            ...(r.id ? [] : [{ k: "wallet", label: "Списать расход со счёта", type: "select", opts: [["", "Не списывать"], ...P.wallets("MDL")] }])
        ], v => {
            const rec = { id: r.id, car: car.id, type: v.type, date: v.date || today(), km: num(v.km), liters: num(v.liters), cost: UI.r2(num(v.cost)), note: v.note };
            if (rec.cost < 0) throw new Error("Стоимость не может быть отрицательной");
            if (v.wallet) rec.opId = FinanceAPI.spend({ date: D.stamp(rec.date), wallet: v.wallet, amount: rec.cost, category: "🚗 Автомобиль", note: car.name + ": " + v.type, addCategory: true });
            Cab.save("cab_car_log", rec);
            if (rec.km > car.km) Cab.save("cab_cars", { id: car.id, km: rec.km });
        }, r.id ? [P.remove("cab_car_log", r.id, "запись (расход в «Финансах» останется)")] : []);
    }
    P.add("auto", el => {
        const cars = Cab.list("cab_cars"), s = Cab.scooter();
        const scooter = P.card("Скутер", (s.has ? `<div class="grid">${P.stat("Одометр, км", fmt(s.odo))}${P.stat("За 7 дней, км", fmt(s.week))}${P.stat("Расход, л/100 км", s.l100 ? s.l100.toFixed(2) : "—")}${P.stat("Топливо на 1 км", s.perKm ? M(UI.r2(s.perKm)) : "—")}</div>` +
            P.rows(s.due.map(P.eventRow), "Менять и оплачивать пока нечего") : '<div class="mut">Пока нет данных: задайте пробег при покупке.</div>') +
            `<a class="bt pri" href="cash.html#mileage">📏 Пробег за день</a><a class="bt" href="cash.html#fuel">⛽ Заправка</a>`, '<a href="cash.html">Открыть</a>');
        el.innerHTML = P.head("Транспорт", "Обслуживание, топливо и стоимость владения", "more") + scooter + cars.map(c => {
            const s = Cab.carStats(c);
            return P.card(`${c.name} ${c.plate || ""}`, `<div class="mut">${[c.year, c.fuel, fmt(s.km) + " км", c.bought ? "куплен " + P.date(c.bought) : "", c.insurance ? "страховка до " + P.date(c.insurance) : "", c.docs ? "документы до " + P.date(c.docs) : ""].filter(Boolean).map(esc).join(" · ")}</div>` +
                `<div class="grid" style="margin-top:8px">${P.stat("Расход, л/100 км", s.per100 || "—")}${P.stat("Стоимость км", s.perKm ? M(s.perKm) : "—")}${P.stat("Топливо", M(s.fuelCost))}${P.stat("Обслуживание", M(s.service))}${P.stat("Стоимость владения", M(s.ownership))}</div>` +
                P.button("➕ Заправка / обслуживание", () => carLog(c), "pri") + P.rows(s.log.slice(0, 15).map(r => P.row(r.type, `${P.date(r.date)}${r.km ? " · " + fmt(r.km) + " км" : ""}${r.note ? " · " + r.note : ""}`, fmt(r.cost), () => carLog(c, r))), "Записей нет"),
                `<a href="#auto" ${P.on(() => carForm(c))}>Изменить</a>`);
        }).join("") + P.button("➕ Добавить автомобиль", () => carForm());
    });

    /* ---------- Здоровье и привычки ---------- */
    function healthForm(h) {
        h = h || {};
        P.form("Самочувствие", [
            { k: "date", label: "Дата", type: "date", value: h.date || today() }, { k: "mood", label: "Самочувствие", type: "select", value: h.mood || "Хорошо", opts: ["Отлично", "Хорошо", "Нормально", "Плохо"] },
            { k: "weight", label: "Вес, кг", type: "number", value: h.weight }, { k: "sleep", label: "Сон, часов", type: "number", value: h.sleep }, { k: "activity", label: "Физическая активность, минут", type: "number", value: h.activity }, { k: "note", label: "Заметка", type: "textarea", value: h.note }
        ], v => { Cab.save("cab_health", Object.assign(v, { id: h.id, date: v.date || today() })); }, h.id ? [P.remove("cab_health", h.id)] : []);
    }
    function habitForm(h) {
        h = h || {};
        const done = Object.keys(h.days || {}).filter(d => d.slice(0, 7) === today().slice(0, 7));
        const [y, m] = today().split("-").map(Number), first = (new Date(y, m - 1, 1).getDay() + 6) % 7;
        P.form(h.id ? h.name : "Новая привычка", [{ k: "name", label: "Название", value: h.name, ph: "Вода, спорт, чтение, режим сна…" }],
            v => { if (!v.name) throw new Error("Укажите название"); Cab.save("cab_habits", { id: h.id, name: v.name, days: h.days || {} }); },
            h.id ? [P.remove("cab_habits", h.id, "привычку")] : []);
        if (!h.id) return;
        const grid = document.createElement("div");
        grid.innerHTML = `<div class="mut">${UI.MONTHS[m - 1]}: выполнено ${done.length} из ${+today().slice(8)} дн.</div><div class="cal">${"<span></span>".repeat(first)}${Array.from({ length: D.daysIn(today().slice(0, 7)) }, (_, i) => {
            const ds = today().slice(0, 8) + String(i + 1).padStart(2, "0");
            return `<button type="button" data-d="${ds}" class="${(h.days || {})[ds] ? "done" : ""}"${ds > today() ? " disabled" : ""}>${i + 1}</button>`;
        }).join("")}</div>`;
        grid.onclick = e => { const b = e.target.closest("[data-d]"); if (!b) return; Cab.toggleHabit(h.id, b.dataset.d); P.render(); habitForm(Cab.find("cab_habits", h.id)); };
        document.getElementById("fx").prepend(grid);
    }
    P.add("health", el => {
        const habits = Cab.list("cab_habits"), rec = Cab.list("cab_health").sort((a, b) => b.date.localeCompare(a.date)), ym = today().slice(0, 7);
        const med = UI.r2(State.getOps().map(Calc.normOp).filter(o => o && o.kind === "expense" && /здоров|аптек|медиц/i.test(o.cat || "") && o.date.startsWith(ym)).reduce((a, o) => a + o.amount, 0));
        const week = Array.from({ length: 7 }, (_, i) => D.add(today(), i - 6));
        el.innerHTML = P.head("Здоровье и привычки", "Медицинские расходы за месяц: " + M(med), "more") +
            P.card("Привычки: отметьте сегодня", P.rows(habits.map(h => `<div class="row"><span ${P.on(() => habitForm(h))} style="flex:1">${esc(h.name)}<small>${week.map(d => (h.days || {})[d] ? "●" : "○").join(" ")} · подряд: ${Cab.streak(h)}</small></span>` +
                `<button class="bt ${(h.days || {})[today()] ? "pri" : ""}" style="width:52px;margin:0" aria-label="Отметить ${esc(h.name)}" ${P.on(() => { Cab.toggleHabit(h.id, today()); P.render(); })}>✓</button></div>`), "Добавьте первую привычку")) +
            P.button("➕ Привычка", () => habitForm()) +
            P.card("Журнал", P.rows(rec.slice(0, 20).map(h => P.row(P.date(h.date) + " · " + h.mood, [h.weight ? "вес " + h.weight : "", h.sleep ? "сон " + h.sleep + " ч" : "", h.activity ? "активность " + h.activity + " мин" : "", h.note].filter(Boolean).join(" · "), "", () => healthForm(h))), "Записей нет")) +
            P.button("➕ Запись о самочувствии", () => healthForm(), "pri") +
            P.button("🩺 Приём специалиста (в календарь)", () => P.taskForm()) + `<div class="mut">Это личный дневник, а не медицинская оценка.</div>`;
    });

    /* ---------- Покупки и имущество ---------- */
    const THINGS = ["Электроника", "Телефоны", "Компьютеры", "Мебель", "Бытовая техника", "Одежда", "Инструменты", "Другое"];
    function thingForm(t) {
        t = t || {};
        const extra = t.id ? [["🗂 Фото и документы", async () => {
            const docs = (await Docs.all()).filter(d => d.link === "thing:" + t.id);
            if (!docs.length) return Notify.show("Файлов нет — добавьте через «Сохранить»");
            P.menu(t.name, docs.map(d => ["📄 " + d.name, () => Docs.view(d.id)]));
        }], P.remove("cab_things", t.id, "предмет")] : [];
        P.form(t.id ? t.name : "Новый предмет", [
            { k: "name", label: "Название", value: t.name }, { k: "cat", label: "Категория", type: "select", value: t.cat, opts: THINGS }, { k: "date", label: "Дата приобретения", type: "date", value: t.date },
            { k: "price", label: "Цена, лей", type: "number", value: t.price }, { k: "value", label: "Стоит сейчас, лей (пусто = цена)", type: "number", value: t.value },
            { k: "state", label: "Состояние", type: "select", value: t.state, opts: ["Новое", "Хорошее", "Среднее", "Требует ремонта"] }, { k: "warranty", label: "Гарантия до", type: "date", value: t.warranty },
            { k: "place", label: "Место хранения", value: t.place }, photoField
        ], async v => {
            if (!v.name) throw new Error("Укажите название");
            const file = v.file; delete v.file;
            const id = Cab.save("cab_things", Object.assign(v, { id: t.id, price: num(v.price), value: v.value === "" ? "" : num(v.value) }));
            if (file) await Docs.add(file, { name: v.name + " — " + file.name, category: "Покупки", link: "thing:" + id }).catch(e => Notify.error("Предмет сохранён, файл — нет: " + e.message));
        }, extra);
    }
    function wishForm(w) {
        w = w || {};
        P.form("Запланированная покупка", [{ k: "name", label: "Название", value: w.name }, { k: "budget", label: "Бюджет, лей", type: "number", value: w.budget },
            { k: "priority", label: "Приоритет", type: "select", value: w.priority || "Средний", opts: ["Высокий", "Средний", "Низкий"] }, { k: "date", label: "Когда", type: "date", value: w.date }, { k: "done", label: "Уже куплено", type: "check", value: w.done }],
            v => { if (!v.name) throw new Error("Укажите название"); Cab.save("cab_wishes", Object.assign(v, { id: w.id, budget: num(v.budget) })); }, w.id ? [P.remove("cab_wishes", w.id)] : []);
    }
    P.add("property", el => {
        const things = Cab.list("cab_things"), wishes = Cab.list("cab_wishes").sort((a, b) => ["Высокий", "Средний", "Низкий"].indexOf(a.priority) - ["Высокий", "Средний", "Низкий"].indexOf(b.priority));
        el.innerHTML = P.head("Покупки и имущество", "Оценка имущества: " + M(things.reduce((a, t) => a + num(t.value === "" ? t.price : t.value), 0)), "more") +
            P.card("Имущество", P.rows(things.map(t => P.row(t.name, [t.cat, t.state, t.place, t.warranty ? "гарантия до " + P.date(t.warranty) : ""].filter(Boolean).join(" · "), fmt(t.value === "" ? t.price : t.value), () => thingForm(t))), "Реестр пуст")) + P.button("➕ Предмет", () => thingForm(), "pri") +
            P.card("Запланированные покупки", P.rows(wishes.map(w => P.row((w.done ? "✅ " : "🛒 ") + w.name, w.priority + (w.date ? " · " + P.date(w.date) : ""), fmt(w.budget), () => wishForm(w))), "Список пуст")) + P.button("➕ В список покупок", () => wishForm());
    });

    /* ---------- Документы ---------- */
    const DOCCAT = ["Личные документы", "Автомобиль", "Банки", "Кредиты", "Страхование", "Покупки", "Гарантии", "Медицинские документы", "Договоры"];
    let dc = "";
    P.add("docs", el => {
        el.innerHTML = P.head("Документы", "Хранятся только на этом устройстве", "more") + '<div class="card mut">Загрузка…</div>';
        Docs.all().then(docs => {
            if (location.hash !== "#docs") return;
            const shown = docs.filter(d => !dc || d.category === dc).sort((a, b) => b.date.localeCompare(a.date));
            el.innerHTML = P.head("Документы", "Хранятся только на этом устройстве · PDF, JPG, PNG до 10 МБ", "more") +
                P.chips([["", "Все"], ...DOCCAT.map(c => [c, c])], dc, k => { dc = k; P.render(); }) +
                P.card("", P.rows(shown.map(d => P.row(d.name, `${d.category} · ${P.date(d.date)} · ${Math.ceil(d.size / 1024)} КБ${d.link.startsWith("op:") ? " · к операции" : d.link ? " · к имуществу" : ""}`, "", () => P.menu(d.name, [
                    ["👁 Открыть", () => Docs.view(d.id), "pri"],
                    ["🗑 Удалить", async () => { if (confirm("Удалить документ?")) { await Docs.remove(d.id); P.done("Удалено"); } }, "del"]]))), "Документов нет")) +
                P.button("➕ Добавить документ", () => P.form("Новый документ", [{ k: "name", label: "Название" }, { k: "category", label: "Категория", type: "select", value: dc, opts: DOCCAT }, photoField],
                    async v => { if (!v.file) throw new Error("Выберите файл"); await Docs.add(v.file, v); }), "pri") +
                '<div class="mut">Файлы входят только в зашифрованную копию («Безопасность и копии»).</div>';
        }).catch(e => { el.innerHTML = P.head("Документы", "", "more") + `<div class="card bad">Хранилище файлов недоступно: ${esc(e.message)}</div>`; });
    });
})();
