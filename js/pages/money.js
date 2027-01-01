/**
 * money.js — Главная, история операций, счета, обязательства, кредиты и долги, цели, инвестиции, аналитика.
 */
(function () {
    const P = Pages, esc = UI.esc, fmt = UI.fmt, num = UI.num, D = UI.date;
    const M = P.money, today = () => D.local();
    const FREQ = [["month", "Ежемесячно"], ["week", "Еженедельно"], ["year", "Ежегодно"], ["once", "Один раз"]];
    const fileField = { k: "file", label: "Чек или документ (PDF, JPG, PNG)", type: "file" };

    /* ---------- Быстрые операции ---------- */
    function opForm(kind) {
        const exp = kind === "Трата", cats = P.cats(exp ? "expense" : "income");
        const sub = State.getSubCats(exp ? "expense" : "income");
        const catOpts = [];
        cats.forEach(c => { catOpts.push([c, c]); (sub[c] || []).forEach(s => catOpts.push([c + "\u0001" + s, c + " › " + s])); });
        P.form(exp ? "Расход" : "Доход", [
            { k: "title", label: "Название" }, { k: "amount", label: "Сумма", type: "number" },
            { k: "wallet", label: exp ? "Счёт списания (валюта — по счёту)" : "Счёт поступления (валюта — по счёту)", type: "select", opts: P.wallets() },
            { k: "cat", label: "Категория", type: "select", opts: catOpts }, { k: "date", label: "Дата", type: "date", value: today() },
            ...(exp ? [] : [{ k: "source", label: "Источник дохода", ph: "Например, работодатель или заказ" }]),
            { k: "note", label: "Комментарий" }, fileField
        ], async v => {
            const [category, s] = v.cat.split("\u0001");
            const note = [v.title, v.source, v.note].filter(Boolean).join(" · ");
            const id = FinanceAPI[exp ? "spend" : "receive"]({ date: D.stamp(v.date), wallet: v.wallet, amount: v.amount, category, sub: s, note, addCategory: true });
            if (v.file) await Docs.add(v.file, { name: v.title || v.file.name, category: "Покупки", link: "op:" + id }).catch(e => Notify.error("Операция записана, но файл не сохранён: " + e.message));
        });
    }
    function transferForm() {
        const ws = P.wallets();
        const cards = Cab.list("kartki"), to = ws.concat(cards.map(c => ["card:" + c.id, "💳 " + c.nazvanie]));
        if (!ws.length || to.length < 2) return Notify.error("Нужно хотя бы два счёта");
        P.form("Перевод между своими счетами", [
            { k: "from", label: "Откуда", type: "select", opts: ws }, { k: "to", label: "Куда", type: "select", opts: to, value: (to[1] || to[0])[0] },
            { k: "amount", label: "Сумма списания", type: "number" }, { k: "received", label: "Зачислено (только если валюты разные)", type: "number" },
            { k: "fee", label: "Комиссия (спишется отдельным расходом)", type: "number" }, { k: "date", label: "Дата", type: "date", value: today() }, { k: "note", label: "Комментарий" }
        ], v => {
            if (String(v.to).startsWith("card:")) {
                if (UI.num(v.fee) > 0) throw new Error("Комиссию при переводе на кредитку запишите отдельным расходом");
                FinanceAPI.payCard({ date: D.stamp(v.date), wallet: v.from, cardId: +v.to.slice(5), amount: v.amount, note: v.note });
                return;
            }
            FinanceAPI.transferFull({ date: D.stamp(v.date), fromWallet: v.from, toWallet: v.to, amount: v.amount, received: v.received, fee: v.fee, note: v.note }); });
    }
    function debtForm() {
        P.form("Новый личный долг", [
            { k: "dir", label: "Направление", type: "select", opts: ["Я должен", "Мне должны"] }, { k: "person", label: "Человек" },
            { k: "amount", label: "Сумма", type: "number" }, { k: "wallet", label: "Счёт (валюта долга — по счёту)", type: "select", opts: P.wallets() },
            { k: "date", label: "Дата", type: "date", value: today() }, { k: "due", label: "Срок возврата", type: "date" }, { k: "note", label: "Комментарий" }
        ], v => {
            FinanceAPI.debtNew({ date: D.stamp(v.date), borrowed: v.dir === "Я должен", person: v.person, wallet: v.wallet, amount: v.amount, note: v.note });
            if (v.due) { const list = Cab.list("dolgi"), map = Cab.obj("cab_debt_due"); map[list[list.length - 1].id] = v.due; AppStorage.set("cab_debt_due", map); }
        });
    }

    /* ---------- Обязательства ---------- */
    function obligForm(o) {
        o = o || {};
        P.form(o.id ? "Обязательство" : "Новый платёж", [
            { k: "name", label: "Название", value: o.name }, { k: "type", label: "Тип", type: "select", value: o.type, opts: ["Аренда", "Коммунальные услуги", "Интернет", "Мобильная связь", "Кредит", "Кредитная карта", "Страхование", "Подписка", "Налоги", "Другое"] },
            { k: "amount", label: "Сумма", type: "number", value: o.amount }, { k: "wallet", label: "Обычно платить со счёта", type: "select", value: o.wallet, opts: P.wallets() },
            { k: "category", label: "Категория расхода", type: "select", value: o.category, opts: P.cats("expense") },
            { k: "next", label: "Ближайший срок", type: "date", value: o.next || today() }, { k: "freq", label: "Повторение", type: "select", value: o.freq || "month", opts: FREQ }
        ], v => {
            if (!v.name) throw new Error("Укажите название");
            if (!(num(v.amount) > 0)) throw new Error("Укажите сумму");
            if (!v.next) throw new Error("Укажите срок");
            Cab.save("cab_oblig", Object.assign(v, { id: o.id, amount: UI.r2(num(v.amount)), anchor: +v.next.slice(8, 10), done: false }));
        }, o.id ? [P.remove("cab_oblig", o.id, "обязательство (расходы в истории останутся)")] : []);
    }
    function obligMenu(o) {
        P.menu(o.name, [
            ["✅ Отметить оплату", () => P.form("Оплата: " + o.name, [
                { k: "amount", label: "Фактическая сумма", type: "number", value: o.amount }, { k: "wallet", label: "Счёт", type: "select", value: o.wallet, opts: P.wallets() },
                { k: "date", label: "Дата оплаты", type: "date", value: today() }, { k: "noExpense", label: "Расход уже записан — только отметить", type: "check" }
            ], v => { Cab.payObligation(o.id, v); return "Оплата отмечена"; }), "pri"],
            ["✏️ Изменить", () => obligForm(o)],
            ["📜 История платежей", () => P.menu("История: " + o.name, (o.history || []).slice().reverse().map(h => [`${P.date(h.date)} · ${fmt(h.amount)} · срок ${P.date(h.due)}`, () => {}]))]
        ]);
    }
    P.add("oblig", el => {
        const all = Cab.list("cab_oblig").slice().sort((a, b) => a.next.localeCompare(b.next)), now = today();
        const row = o => P.row(o.name, `${o.type} · ${o.done ? "оплачено" : (o.next < now ? "просрочено с " : "срок ") + P.date(o.next)} · ${(FREQ.find(f => f[0] === o.freq) || ["", ""])[1]}`,
            fmt(o.amount) + " " + P.sign(o.wallet), () => obligMenu(o), !o.done && o.next < now ? "bad" : "");
        const other = Cab.events(45).filter(e => e.pay && e.link !== "#oblig");
        el.innerHTML = P.head("Обязательства", "Расход записывается только после подтверждения оплаты", "more") +
            P.card("Платежи", P.rows(all.filter(o => !o.done).map(row), "Добавьте аренду, интернет, подписки…")) + P.button("➕ Добавить платёж", () => obligForm(), "pri") +
            (other.length ? P.card("Из кредитов, карт и регулярных", other.map(e => `<a class="row" href="${e.link}"><span>${esc(e.title)}<small>${P.date(e.date)}</small></span><b class="${e.overdue ? "bad" : ""}">${fmt(e.amount)}</b></a>`).join("")) : "") +
            (all.some(o => o.done) ? P.card("Разовые оплаченные", all.filter(o => o.done).map(row).join("")) : "");
    });

    /* ---------- Главная ---------- */
    function eventRow(e) {
        const href = e.link.startsWith("#") ? "app.html" + e.link : e.link;
        return `<a class="row" href="${href}"><span>${esc(e.title)}<small>${esc(e.kind)} · ${e.overdue ? "просрочено, " : ""}${P.date(e.date)}</small></span><b class="${e.overdue ? "bad" : ""}">${e.amount ? fmt(e.amount) : ""}</b></a>`;
    }
    P.eventRow = eventRow;
    // «Ближайшие события» на Главной: неоплаченные обязательства из бюджета текущего месяца (бюджет главный, план — черновик).
    // Это блоки «Платежи» и фиксированные строки «Жизни» (fx). Оплаченное в других разделах тоже считается оплаченным, как в бюджете.
    // Задачи и даты календаря (не платежи) остаются; без бюджета на месяц — обычный список событий.
    function monthCard() {
        const ym = D.month(), budget = (AppStorage.get("budget_own", {}) || {})[ym], events = Cab.events(30);
        if (!budget || !budget.blocks) return P.card("Ближайшие события", P.rows(events.slice(0, 8).map(eventRow), "На 30 дней ничего не запланировано"), '<a href="#calendar">Календарь</a>');
        let auto = new Set();
        try { auto = Plan.mirror(ym); } catch (e) { console.error(e); }
        const due = [];
        budget.blocks.forEach(b => b.items.forEach(it => {
            if (!(b.type === "out" || (b.type === "live" && it.fx)) || it.done || auto.has(it.id)) return;
            const sum = UI.r2(num(it.plan) - num(it.fact));
            if (!(sum > 0)) return;
            const e = events.find(x => x.pay && x.title === it.title && x.date.startsWith(ym));
            due.push({ title: it.title, sum, date: e ? e.date : "" });
        }));
        due.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
        const rows = due.map(d => `<a class="row" href="budget-year.html"><span>${esc(d.title)}${d.date ? `<small>${P.date(d.date)}</small>` : ""}</span><b>${fmt(d.sum)}</b></a>`);
        if (due.length) rows.push(`<div class="row"><span><b>Итого не оплачено</b></span><b>${fmt(UI.r2(due.reduce((a, d) => a + d.sum, 0)))}</b></div>`);
        rows.push(...events.filter(e => !e.pay && (e.overdue || e.date.startsWith(ym))).map(eventRow));
        return P.card("Ближайшие события", P.rows(rows, "В этом месяце всё оплачено"), '<a href="budget-year.html">Бюджет</a>');
    }
    // Смена и скутер на Главной: только показ, записываются они в today.html и cash.html
    function courierCard() {
        const day = (State.getDays() || {})[today()], month = Calc.month(today().slice(0, 7)), s = Cab.scooter();
        const link = (href, title, sub, right) => `<a class="row" href="${href}"><span>${esc(title)}<small>${esc(sub)}</small></span><b>${esc(right)}</b></a>`;
        return P.card("Смена сегодня",
            link("today.html", day ? Cab.DAY_TYPES[day.type] || day.type : "День не задан",
                `${day ? num(day.night) + num(day.ap) : 0} зак. сегодня · за месяц ${month.totalOrders} зак. / ${fmt(month.salary)} лей`, M(day ? num(day.total) : 0)) +
            (s.has ? link(s.needMileage ? "cash.html#mileage" : "cash.html", s.needMileage ? "📏 Запишите пробег за смену" : "🛵 Скутер",
                `одометр ${fmt(s.odo)} км · за 7 дней ${fmt(s.week)} км${s.due.length ? " · требует внимания: " + s.due.length : ""}`, "›") : ""),
            '<a href="today.html">Открыть</a>');
    }
    const sumLine = (name, sum, sub) => P.row(name, sub || "", M(sum));
    const sumHead = (name, text) => `<div class="row"><b>${esc(name)}</b><b>${esc(text)}</b></div>`;
    function opsLines(kind, from, to) {
        const a = State.getOps().map(o => ({ o, n: Calc.normOp(o) })).filter(x => x.n && x.n.kind === kind && x.n.date >= from && x.n.date <= to)
            .sort((x, y) => y.n.date.localeCompare(x.n.date));
        if (!a.length) return "";
        const cats = {};
        a.forEach(x => { const c = x.n.cat || "Без категории"; cats[c] = (cats[c] || 0) + Math.abs(x.n.amount); });
        return "<p><b>По категориям</b></p>" + Object.keys(cats).sort((x, y) => cats[y] - cats[x]).map(c => sumLine(c, cats[c])).join("") +
            "<p><b>Все операции</b></p>" + a.map(x => sumLine(x.n.cat || "Без категории", Math.abs(x.n.amount), [P.date(x.n.date), x.o.koshel, x.o.zametka].filter(Boolean).join(" · "))).join("");
    }
    function debtLines() {
        const L = k => Cab.list(k) || [];
        return L("kartki").filter(c => c.dolg > 0).map(c => sumLine("Карта " + c.nazvanie, c.dolg)).join("") +
            L("kredity").filter(k => k.ostatok > 0).map(k => sumLine(k.nazvanie, k.ostatok, "Кредит")).join("") +
            L("lombard").filter(b => b.ostatok > 0).map(b => sumLine(b.nazvanie || b.name || "Залог", b.ostatok, "Ломбард")).join("") +
            L("dolgi").filter(d => d.ostatok > 0 && d.napr === "Я должен").map(d => sumLine(d.kto, Cab.toMdl(d.ostatok, d.val), "Долг")).join("");
    }
    // Активы по частям: сначала составляющие (с предметами имущества), в конце итог
    function assetLines(n) {
        const val = x => x.value === "" || x.value == null ? x.price : x.value;
        const items = Cab.list("cab_things").map(t => sumLine(t.name, val(t), "↳ имущество"))
            .concat(Cab.list("cab_cars").map(c => sumLine(c.name, val(c), "↳ авто")))
            .concat(Cab.list("aktivy").map(a => sumLine(a.nazvanie || a.name || "Актив", a.ocenka, "↳ актив из «Финансов»"))).join("");
        const part = (name, v) => sumLine(name, v);
        return part("Деньги на счетах", n.money) + part("Накоплено на цели", n.goals) + part("Инвестиции", n.invest) +
            part("Имущество (всего)", n.property) + items + part("Должны мне", n.owedToMe) + sumHead("Итого активы", M(n.assets));
    }
    function sheet(title, text, html) {
        P.form(title + ": " + text, [], null);
        document.getElementById("fx").innerHTML = html || '<div class="mut">Записей нет</div>';
    }
    function explainReport(title, text, r, from, to) {
        const head = (name, v) => sumHead(name, M(v));
        const assets = () => Cab.list("cab_invest").map(a => { const x = Cab.investStats(a); return sumLine(a.name, x.profit, `вложено ${fmt(x.invested)} · стоимость ${fmt(x.value)} · доход ${fmt(x.income)}`); }).join("");
        const body = {
            "Доходы": () => opsLines("income", from, to),
            "Расходы": () => opsLines("expense", from, to),
            "Денежный поток": () => head("Доходы", r.income) + head("Минус расходы", r.expense),
            "Чистый капитал (сейчас)": () => { const n = Cab.netWorth(); return assetLines(n) + sumHead("Минус долги", M(n.debtTotal)) + debtLines(); },
            "Задолженность": debtLines,
            "Нагрузка по долгам": () => `<div class="mut">Платежи по кредитам и картам в месяц ÷ средний доход за 3 прошлых месяца. Ломбард и личные долги не входят.</div>` +
                head("Платежи в месяц", r.debtPay) +
                Cab.list("kredity").filter(k => k.ostatok > 0).map(k => sumLine(k.nazvanie, k.plat)).join("") +
                Cab.list("kartki").filter(c => c.dolg > 0).map(c => sumLine("Карта " + c.nazvanie, c.min, "минимальный платёж")).join("") +
                (r.load ? head("Средний доход (примерно)", Math.round(r.debtPay / r.load * 100)) : ""),
            "Прибыль активов": assets,
            "Доходность активов": assets
        };
        sheet(title, text, body[title]());
    }
    // Расшифровка плитки: из чего сложилась сумма
    function explain(title) {
        const M = P.money, ws = State.getWallets(), n = Cab.netWorth(), ym = today().slice(0, 7), end = Cab.dayIn(ym, 31);
        const L = k => Cab.list(k) || [];
        const line = (name, sum, sub) => P.row(name, sub || "", M(sum));
        const head = (name, sum) => sumHead(name, M(sum));
        const wallets = test => Object.keys(ws).filter(w => test(Cab.accMeta(w).type)).map(w => {
            const c = Cab.walletCur(w);
            return line(w, Cab.toMdl(ws[w], c), Cab.accMeta(w).type + (c === "MDL" ? "" : " · " + fmt(ws[w]) + " " + P.sign(w)));
        }).join("");
        const due = () => Cab.events(62).filter(e => e.pay && e.date <= end).map(e => line(e.title, e.amount, e.kind + " · " + P.date(e.date) + (e.overdue ? " · просрочено" : ""))).join("");
        const ops = kind => opsLines(kind, ym + "-01", end);
        const body = {
            "Чистый капитал": () => assetLines(n) + sumHead("Минус долги", M(n.debtTotal)) + debtLines(),
            "Денежные средства": () => wallets(() => true),
            "Свободные деньги": () => { const f = Cab.freeMoney(); return head("На счетах (без сберегательных)", f.liquid) + wallets(t => t !== "Сберегательный счёт") + head("Минус к оплате до конца месяца", f.due) + due(); },
            "Наличные": () => wallets(t => t === "Наличные"),
            "Банковские счета": () => wallets(t => t !== "Наличные" && t !== "Дебетовая карта"),
            "Карты": () => wallets(t => t === "Дебетовая карта"),
            "Задолженность": debtLines,
            "Доходы за месяц": () => ops("income"),
            "Расходы за месяц": () => ops("expense"),
            "Активы": () => assetLines(n),
            "К оплате до конца месяца": due
        };
        const total = { "Чистый капитал": n.net, "Денежные средства": n.money, "Свободные деньги": Cab.freeMoney().free, "Наличные": n.cash, "Банковские счета": n.bank, "Карты": n.cards, "Задолженность": n.debtTotal, "Активы": n.assets, "К оплате до конца месяца": Cab.freeMoney().due };
        if (!(title in total)) { const r = Cab.report(ym + "-01", end); total[title] = title === "Доходы за месяц" ? r.income : r.expense; }
        P.form(title + ": " + M(total[title]), [], null);
        document.getElementById("fx").innerHTML = body[title]() || '<div class="mut">Записей нет</div>';
    }
    P.add("home", el => {
        const tile = (label, value, cls) => P.stat(label, value, cls, () => explain(label));
        Cab.snapshotWorth();
        const n = Cab.netWorth(), free = Cab.freeMoney(), ym = today().slice(0, 7);
        const r = Cab.report(ym + "-01", Cab.dayIn(ym, 31)), goals = Cab.goals().slice(0, 3);
        const quick = [["➕", "Доход", () => opForm("Доход")], ["➖", "Расход", () => opForm("Трата")], ["🔄", "Перевод", transferForm], ["🤝", "Долг", debtForm],
            ["🧾", "Платёж", () => obligForm()], ["✅", "Задача", () => P.taskForm()], ["🎯", "Цель", () => P.goalForm()], ["🛵", "Смена", () => { location.href = "today.html"; }]];
        const wallets = State.getWallets();
        el.innerHTML = P.head("Мой кабинет", new Date().toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" })) +
            `<div ${P.on(() => explain("Чистый капитал"))} role="button" style="cursor:pointer">` + P.card("Чистый капитал", `<div class="big ${n.net < 0 ? "bad" : ""}">${M(n.net)}</div><div class="mut">Активы ${fmt(n.assets)} − обязательства ${fmt(n.debtTotal)}</div>` +
                (n.noRate.length ? `<div class="bad">Нет курса для ${esc(n.noRate.join(", "))} — суммы в этой валюте не учтены</div>` : "")) + `</div>` +
            `<div class="quick">${quick.map(([i, t, fn]) => `<button ${P.on(fn)}><span>${i}</span>${t}</button>`).join("")}</div>` +
            courierCard() +
            `<div class="grid">${tile("Денежные средства", M(n.money))}${tile("Свободные деньги", M(free.free), free.free < 0 ? "bad" : "ok")}` +
            `${tile("Наличные", M(n.cash))}${tile("Банковские счета", M(n.bank))}${tile("Карты", M(n.cards))}${tile("Задолженность", M(n.debtTotal), n.debtTotal ? "bad" : "")}` +
            `${tile("Доходы за месяц", M(r.income), "ok")}${tile("Расходы за месяц", M(r.expense))}${tile("Активы", M(n.assets))}${tile("К оплате до конца месяца", M(free.due))}</div>` +
            P.card("Счета", P.rows(Object.keys(wallets).map(w => P.row(w, Cab.accMeta(w).type, fmt(wallets[w]) + " " + P.sign(w), () => { location.hash = "accounts"; }))), '<a href="#accounts">Управлять</a>') +
            monthCard() +
            P.card("Финансовые цели", P.rows(goals.map(g => `<a class="row" href="app.html#goals"><span style="flex:1">${esc(g.name)}<div class="bar"><i style="width:${g.pct}%"></i></div></span><b>${g.pct}%</b></a>`), "Целей пока нет"), '<a href="#goals">Все</a>');
    });

    /* ---------- История ---------- */
    const flt = { from: "", to: "", cat: "", tip: "", wallet: "", cur: "", min: "", max: "", q: "" };
    let limit = 40;
    function filtered() {
        const t = flt.q.toLowerCase(), min = flt.min === "" ? null : num(flt.min), max = flt.max === "" ? null : num(flt.max);
        return State.getOps().filter(o => {
            const d = String(o.data || "").slice(0, 10), s = Math.abs(num(o.summa));
            return (!flt.from || d >= flt.from) && (!flt.to || d <= flt.to) && (!flt.cat || o.kat === flt.cat) && (!flt.tip || o.tip === flt.tip) &&
                (!flt.wallet || o.koshel === flt.wallet || o.kuda === flt.wallet) && (!flt.cur || Cab.walletCur(o.koshel) === flt.cur) &&
                (min === null || s >= min) && (max === null || s <= max) && (!t || [o.kat, o.pod, o.zametka, o.koshel, o.kuda].join(" ").toLowerCase().includes(t));
        }).sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.id - a.id);
    }
    P.filtered = filtered;
    function opSheet(o) {
        const items = [];
        if ((o.tip === "Трата" || o.tip === "Доход") && !o.ref) items.push(["✏️ Изменить", () => P.form("Изменить операцию", [
            { k: "amount", label: "Сумма", type: "number", value: o.summa }, { k: "wallet", label: "Счёт", type: "select", value: o.koshel, opts: P.wallets() },
            { k: "category", label: "Категория", type: "select", value: o.kat, opts: [...new Set([o.kat, ...P.cats(o.tip === "Трата" ? "expense" : "income")])] },
            { k: "date", label: "Дата", type: "date", value: String(o.data).slice(0, 10) }, { k: "note", label: "Комментарий", value: o.zametka }
        ], v => { FinanceAPI.opEdit(Object.assign({ id: o.id }, v)); })]);
        items.push(["📎 Прикрепить документ", () => P.form("Документ к операции", [fileField], async v => { if (!v.file) throw new Error("Выберите файл"); await Docs.add(v.file, { category: "Покупки", link: "op:" + o.id }); })]);
        items.push(["🗂 Прикреплённые файлы", async () => {
            const docs = (await Docs.all()).filter(d => d.link === "op:" + o.id);
            if (!docs.length) return Notify.show("Файлов нет");
            P.menu("Файлы операции", docs.map(d => ["📄 " + d.name, () => Docs.view(d.id)]));
        }]);
        items.push(["🕘 История изменений", () => {
            const log = State.getAudit().filter(a => String(a.id) === String(o.id)).reverse();
            P.menu(`Создана: ${o.created ? new Date(o.created).toLocaleString("ru-RU") : "до обновления"}`, log.map(a => [`${new Date(a.at).toLocaleString("ru-RU")}: ${a.act}, было ${fmt(a.was.summa)} · ${a.was.kat || a.was.tip}`, () => {}]));
        }]);
        items.push(["↩️ Удалить операцию (вернуть деньги)", () => { if (confirm("Удалить операцию? Остатки пересчитаются.")) { if (!FinanceAPI.undo(o.id)) throw new Error("Не найдена"); P.done("Удалено"); } }, "del"]);
        P.menu(`${o.tip} · ${fmt(o.summa)} ${P.sign(o.koshel)} · ${o.kat || ""}`, items);
    }
    P.add("history", el => {
        const ops = State.getOps(), uniq = k => [...new Set(ops.map(o => o[k]).filter(Boolean))].sort();
        const sel = (k, label, list) => `<select data-f="${k}" aria-label="${label}"><option value="">${label}: все</option>${list.map(x => `<option${flt[k] === x ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
        const inp = (k, label, type) => `<input data-f="${k}" type="${type}" aria-label="${label}" placeholder="${label}" value="${esc(flt[k])}">`;
        const rows = filtered();
        const audit = State.getAudit().filter(a => a.act === "удалена").slice(-5).reverse();
        el.innerHTML = P.head("История операций", "Найдено: " + rows.length, "more") +
            `<div class="flt">${inp("from", "С даты", "date")}${inp("to", "По дату", "date")}${sel("cat", "Категория", uniq("kat"))}${sel("tip", "Тип", uniq("tip"))}` +
            `${sel("wallet", "Счёт", Object.keys(State.getWallets()))}${sel("cur", "Валюта", [...new Set(Object.keys(State.getWallets()).map(w => Cab.walletCur(w)))])}${inp("min", "Сумма от", "number")}${inp("max", "Сумма до", "number")}</div>` +
            inp("q", "Поиск по тексту", "search").replace("<input", '<input class="field"') +
            P.card("", P.rows(rows.slice(0, limit).map(o => P.row(o.kat || (o.kuda ? o.koshel + " → " + o.kuda : o.tip), `${o.tip} · ${String(o.data).slice(0, 16)} · ${o.koshel || ""}${o.zametka ? " · " + o.zametka : ""}`,
                (o.tip === "Трата" ? "−" : o.tip === "Доход" ? "+" : "") + fmt(o.summa) + " " + P.sign(o.koshel), () => opSheet(o), o.tip === "Доход" ? "ok" : "")), "Ничего не найдено")) +
            (rows.length > limit ? P.button("Показать ещё", () => { limit += 40; P.render(); }) : "") +
            (audit.length ? P.card("Недавно удалённые", audit.map(a => P.row(a.was.kat || a.was.tip, "удалена " + new Date(a.at).toLocaleString("ru-RU"), fmt(a.was.summa))).join("")) : "");
        el.querySelectorAll("[data-f]").forEach(i => i.onchange = () => { flt[i.dataset.f] = i.value; limit = 40; P.render(); });
    });

    /* ---------- Счета ---------- */
    const ACC = ["Наличные", "Банковский счёт", "Дебетовая карта", "Электронный кошелёк", "Сберегательный счёт", "Другое"];
    const CURS = ["MDL", "EUR", "USD", "RON", "UAH", "RUB", "GBP", "CHF"];
    function setMeta(name, patch) { const m = Cab.obj("cab_acc"); m[name] = Object.assign(Cab.accMeta(name), patch); AppStorage.set("cab_acc", m); }
    function newAccount() {
        P.form("Новый счёт", [
            { k: "name", label: "Название" }, { k: "type", label: "Тип", type: "select", opts: ACC }, { k: "bank", label: "Банк или организация" },
            { k: "cur", label: "Валюта", type: "select", opts: CURS }, { k: "rate", label: "Курс к лею (для другой валюты)", type: "number" }, { k: "initial", label: "Начальный остаток", type: "number" }
        ], v => {
            const initial = UI.r2(num(v.initial));
            if (initial < 0) throw new Error("Остаток не может быть отрицательным");
            const name = FinanceAPI.walletAdd({ name: v.name, currency: v.cur, rate: v.rate });
            if (initial) FinanceAPI.adjust({ wallet: name, actual: initial, note: "Начальный остаток" });
            setMeta(name, { type: v.type, bank: v.bank, initial });
        });
    }
    function accMenu(w) {
        const m = Cab.accMeta(w), bal = State.getWallets()[w];
        P.menu(`${w} · ${fmt(bal)} ${P.sign(w)}`, [
            ["✅ Сверить остаток", () => P.form("Сверка: " + w, [{ k: "actual", label: "Реальный остаток", type: "number", value: bal }], v => {
                if (v.actual === "") throw new Error("Укажите остаток");
                if (UI.r2(num(v.actual)) !== bal) FinanceAPI.adjust({ wallet: w, actual: v.actual, note: "Сверка" });
                setMeta(w, { checked: today() });
            }), "pri"],
            ["✏️ Тип и банк", () => P.form(w, [{ k: "type", label: "Тип", type: "select", value: m.type, opts: ACC }, { k: "bank", label: "Банк или организация", value: m.bank },
                { k: "initial", label: "Начальный остаток (справочно)", type: "number", value: m.initial }], v => { setMeta(w, v); })],
            ["📜 История операций", () => { Object.assign(flt, { from: "", to: "", cat: "", tip: "", cur: "", min: "", max: "", q: "", wallet: w }); P.close(); location.hash = "history"; }],
            ["🗑 Удалить счёт", () => { if (confirm("Удалить счёт «" + w + "»?")) { FinanceAPI.walletRemove(w); P.done("Удалено"); } }, "del"]
        ]);
    }
    P.add("accounts", el => {
        const ws = State.getWallets();
        el.innerHTML = P.head("Счета и наличные", "Всего: " + M(Cab.netWorth().money), "more") +
            P.card("", Object.keys(ws).map(w => { const m = Cab.accMeta(w); return P.row(w, [m.type, m.bank, m.checked ? "сверен " + P.date(m.checked) : "не сверялся"].filter(Boolean).join(" · "), fmt(ws[w]) + " " + P.sign(w), () => accMenu(w)); }).join("")) +
            P.button("➕ Новый счёт", newAccount, "pri") + P.button("🔄 Перевод", transferForm) + `<a class="bt" href="fin.html">Курсы и категории — в «Финансах»</a>`;
    });

    /* ---------- Кредиты, карты, долги ---------- */
    function patch(key, id, v) { const a = Cab.list(key); Object.assign(a.find(x => x.id === id), v); AppStorage.set(key, a); }
    function payForm(title, amount, onlyCur, fn) {
        const ws = P.wallets(onlyCur);
        if (!ws.length) return Notify.error("Нет счёта в нужной валюте");
        P.form(title, [{ k: "amount", label: "Сумма", type: "number", value: amount }, { k: "wallet", label: "Счёт", type: "select", opts: ws }, { k: "date", label: "Дата", type: "date", value: today() }],
            v => { fn({ amount: v.amount, wallet: v.wallet, date: D.stamp(v.date) }); return "Платёж записан"; });
    }
    const history = test => State.getOps().filter(test).slice(-30).reverse().map(o => [`${P.date(o.data)} · ${o.napr} · ${fmt(o.summa)}`, () => {}]);
    // График погашения по остатку, платежу и ставке
    function schedule(k) {
        const out = []; let rest = k.ostatok, ym = today().slice(0, 7);
        if (k.posl >= ym) ym = D.shift(ym, 1);
        while (rest > 0.005 && out.length < 360) {
            const pr = UI.r2(rest * num(k.stavka) / 1200), pay = Math.min(num(k.plat), UI.r2(rest + pr));
            if (!(pay > pr)) break;
            rest = UI.r2(rest - (pay - pr)); out.push({ date: Cab.dayIn(ym, k.den), pay, pr, rest }); ym = D.shift(ym, 1);
        }
        return out;
    }
    function cardForm(c) {
        const isNew = !c; c = c || {};
        P.form(isNew ? "Новая кредитная карта" : c.nazvanie, [
            ...(isNew ? [{ k: "nazvanie", label: "Название карты" }, { k: "dolg", label: "Текущая задолженность", type: "number", value: 0 }] : []),
            { k: "bank", label: "Банк", value: c.bank }, { k: "limit", label: "Кредитный лимит, лей", type: "number", value: c.limit }, { k: "stavka", label: "Ставка, % годовых", type: "number", value: c.stavka },
            { k: "min", label: "Минимальный платёж", type: "number", value: c.min }, { k: "vypiska", label: "День формирования выписки (1–31)", type: "number", value: c.vypiska },
            { k: "den", label: "Крайний день платежа (1–31)", type: "number", value: c.den }, { k: "grace", label: "Льготный период, дней", type: "number", value: c.grace }
        ], v => {
            const rec = { bank: v.bank, limit: UI.r2(num(v.limit)), stavka: num(v.stavka), min: UI.r2(num(v.min)), vypiska: Math.round(num(v.vypiska)), den: Math.round(num(v.den)), grace: Math.round(num(v.grace)) };
            if (!(rec.limit > 0)) throw new Error("Укажите лимит");
            if ([rec.den, rec.vypiska].some(d => d < 0 || d > 31)) throw new Error("День — от 1 до 31");
            if (!isNew) return patch("kartki", c.id, rec);
            const a = Cab.list("kartki"), name = v.nazvanie;
            if (!name || a.some(x => x.nazvanie === name)) throw new Error("Укажите уникальное название");
            AppStorage.set("kartki", a.concat(Object.assign(rec, { id: Math.max(0, ...a.map(x => x.id || 0)) + 1, nazvanie: name, dolg: Math.abs(UI.r2(num(v.dolg))), posl: "" })));
        });
    }
    function loanForm(k) {
        const isNew = !k; k = k || {};
        P.form(isNew ? "Новый кредит" : k.nazvanie, [
            ...(isNew ? [{ k: "nazvanie", label: "Название" }] : []),
            { k: "vid", label: "Вид", type: "select", value: k.vid, opts: ["Потребительский", "Автокредит", "Рассрочка", "Другой заём"] },
            { k: "summa", label: "Первоначальная сумма", type: "number", value: k.summa }, { k: "ostatok", label: "Остаток долга, лей", type: "number", value: k.ostatok },
            { k: "stavka", label: "Ставка, % годовых", type: "number", value: k.stavka }, { k: "plat", label: "Ежемесячный платёж", type: "number", value: k.plat },
            { k: "den", label: "День платежа (1–31)", type: "number", value: k.den }, { k: "end", label: "Срок окончания", type: "date", value: k.end },
            ...(k.zachisleno ? [] : [{ k: "wallet", label: "Зачислить деньги кредита на счёт (один раз)", type: "select", opts: [["", "— не зачислять —"], ...P.wallets("MDL")] }]),
            { k: "first", label: "Дата первого платежа (если ещё впереди)", type: "date" }
        ], v => {
            const rec = { vid: v.vid, summa: UI.r2(num(v.summa)), ostatok: UI.r2(num(v.ostatok)), stavka: num(v.stavka), plat: UI.r2(num(v.plat)), den: Math.round(num(v.den)), end: v.end };
            if (!(rec.plat > 0) || rec.ostatok < 0 || !(rec.den >= 1 && rec.den <= 31)) throw new Error("Проверьте остаток, платёж и день");
            const a = Cab.list("kredity"), name = isNew ? v.nazvanie : k.nazvanie;
            if (!name) throw new Error("Укажите название");
            // Месяцы до первого платежа считаются закрытыми
            const fm = (v.first || "").slice(0, 7);
            if (fm > today().slice(0, 7)) rec.posl = D.shift(fm + "-01", -1).slice(0, 7);
            // Деньги кредита — не доход: записываем корректировкой баланса
            if (v.wallet) {
                if (!(rec.summa > 0)) throw new Error("Укажите первоначальную сумму");
                FinanceAPI.adjust({ wallet: v.wallet, actual: UI.r2(State.getWallets()[v.wallet] + rec.summa), note: "Выдача кредита: " + name });
                rec.zachisleno = true;
            }
            if (!isNew) return patch("kredity", k.id, rec);
            AppStorage.set("kredity", a.concat(Object.assign(rec, { id: Math.max(0, ...a.map(x => x.id || 0)) + 1, nazvanie: name, posl: rec.posl || "" })));
        });
    }
    P.add("credits", el => {
        const cards = Cab.list("kartki"), loans = Cab.list("kredity"), debts = Cab.list("dolgi").filter(d => d.ostatok > 0), due = Cab.obj("cab_debt_due"), n = Cab.netWorth();
        const cardRow = c => P.row(c.nazvanie, [c.bank, `лимит ${fmt(c.limit)} · использовано ${fmt(Math.max(0, c.dolg))} · доступно ${fmt(Math.max(0, UI.r2(c.limit - c.dolg)))}`, c.stavka ? c.stavka + "%" : "", c.min ? "мин. " + fmt(c.min) : "", c.vypiska ? "выписка " + c.vypiska + "-го" : "", c.den ? "платёж до " + c.den + "-го" : "", c.grace ? "льгота " + c.grace + " дн." : ""].filter(Boolean).join(" · "), fmt(Math.max(0, c.dolg)),
            () => P.menu(c.nazvanie, [
                ["💸 Погасить", () => payForm("Пополнение: " + c.nazvanie, c.dolg > 0 ? c.min || c.dolg : "", "MDL", v => FinanceAPI.payCard(Object.assign({ cardId: c.id }, v))), "pri"],
                ["✏️ Реквизиты", () => cardForm(c)], ["📜 История", () => P.menu("История: " + c.nazvanie, history(o => o.tip === "Кредитка" && o.cid === c.id))]]), c.dolg > 0 ? "bad" : "ok");
        const loanRow = k => P.row(k.nazvanie, `${k.vid || "Кредит"} · платёж ${fmt(k.plat)} · ${k.den}-го · ${k.stavka || 0}%${k.summa ? " · из " + fmt(k.summa) : ""}${k.end ? " · до " + P.date(k.end) : ""}`, fmt(k.ostatok),
            () => P.menu(k.nazvanie, [
                ["💸 Внести платёж", () => payForm("Платёж: " + k.nazvanie, k.plat, "MDL", v => FinanceAPI.payCredit(Object.assign({ creditId: k.id }, v))), "pri"],
                ["✏️ Изменить", () => loanForm(k)],
                ["🗓 График платежей", () => P.menu("График: " + k.nazvanie, schedule(k).map(s => [`${P.date(s.date)} · ${fmt(s.pay)} (%: ${fmt(s.pr)}) → остаток ${fmt(s.rest)}`, () => {}]))],
                ["📜 История погашений", () => P.menu("История: " + k.nazvanie, history(o => o.tip === "Кредит" && o.cid === k.id))],
                P.remove("kredity", k.id, "кредит «" + k.nazvanie + "»")]));
        const debtRow = d => P.row(d.kto, `с ${P.date(d.data)}${due[d.id] ? " · вернуть до " + P.date(due[d.id]) : ""} · из ${fmt(d.summa)}`, fmt(d.ostatok) + " " + (P.SIGN[d.val || "MDL"]),
            () => P.menu(d.kto, [
                ["💸 Записать погашение", () => payForm("Погашение: " + d.kto, d.ostatok, d.val || "MDL", v => FinanceAPI.debtPay(Object.assign({ debtId: d.id }, v))), "pri"],
                ["🗓 Срок возврата", () => P.form(d.kto, [{ k: "due", label: "Срок", type: "date", value: due[d.id] }], v => { due[d.id] = v.due; AppStorage.set("cab_debt_due", due); })],
                ["📜 История", () => P.menu("История: " + d.kto, history(o => o.tip === "Долг" && o.did === d.id))]]));
        el.innerHTML = P.head("Кредиты и долги", "Общая задолженность: " + M(n.debtTotal), "more") +
            P.card("Кредитные карты", P.rows(cards.map(cardRow), "Карт нет")) + P.button("➕ Кредитная карта", () => cardForm()) +
            P.card("Кредиты и рассрочки", P.rows(loans.filter(k => k.ostatok > 0).map(loanRow), "Кредитов нет")) + P.button("➕ Кредит или рассрочка", () => loanForm()) +
            P.card("Я должен", P.rows(debts.filter(d => d.napr === "Я должен").map(debtRow), "Долгов нет")) +
            P.card("Мне должны", P.rows(debts.filter(d => d.napr !== "Я должен").map(debtRow), "Никто не должен")) + P.button("➕ Личный долг", debtForm, "pri") +
            `<a class="bt" href="debts.html">🧮 Симулятор выхода из долгов</a><a class="bt" href="fin.html">Ломбард и покупки по картам — в «Финансах»</a>`;
    });

    /* ---------- Цели ---------- */
    P.goalForm = function () {
        P.form("Новая цель", [
            { k: "name", label: "Название", ph: "Финансовая подушка" }, { k: "kind", label: "Тип", type: "select", opts: ["Финансовая", "Личная"] },
            { k: "target", label: "Необходимая сумма", type: "number" }, { k: "cur", label: "Валюта", type: "select", opts: CURS },
            { k: "wallet", label: "Откуда откладывать (для целей в леях)", type: "select", opts: [["", "Не связывать — веду вручную"], ...P.wallets("MDL")] },
            { k: "current", label: "Уже накоплено (для ручной цели)", type: "number" }, { k: "start", label: "Начало", type: "date", value: today() },
            { k: "end", label: "Плановая дата завершения", type: "date" }, { k: "priority", label: "Приоритет", type: "select", value: 2, opts: [[1, "Высокий"], [2, "Средний"], [3, "Низкий"]] }
        ], v => { Cab.goalAdd(v); });
    };
    function goalMenu(g) {
        const move = inn => P.form((inn ? "Пополнить: " : "Снять: ") + g.name, [{ k: "amount", label: "Сумма", type: "number", value: inn ? g.perMonth || "" : "" }, { k: "wallet", label: "Счёт", type: "select", value: g.wallet, opts: P.wallets("MDL") }],
            v => { FinanceAPI.goalMove({ goal: g.name, inn, wallet: v.wallet, amount: v.amount }); });
        const items = g.linked ? [["➕ Пополнить", () => move(true), "pri"], ["➖ Снять", () => move(false)]] :
            [["✏️ Текущая сумма", () => P.form(g.name, [{ k: "current", label: "Накоплено", type: "number", value: g.current }], v => { Cab.save("cab_goals", { id: g.id, current: UI.r2(num(v.current)) }); }), "pri"]];
        items.push(["🗓 Сроки и приоритет", () => P.form(g.name, [{ k: "end", label: "Плановая дата", type: "date", value: g.end }, { k: "priority", label: "Приоритет", type: "select", value: g.priority || 2, opts: [[1, "Высокий"], [2, "Средний"], [3, "Низкий"]] }], v => {
            if (!g.linked) return void Cab.save("cab_goals", Object.assign({ id: g.id }, v));
            const meta = Cab.obj("cab_goal_meta"); meta[g.name] = Object.assign({}, meta[g.name], v); AppStorage.set("cab_goal_meta", meta);
        })]);
        items.push(["🗑 Удалить цель", () => { if (confirm("Удалить цель «" + g.name + "»?")) { Cab.goalRemove(g); P.done("Удалено"); } }, "del"]);
        P.menu(g.name, items);
    }
    P.add("goals", el => {
        const goals = Cab.goals();
        el.innerHTML = P.head("Мои цели", goals.length ? "Нажмите на цель, чтобы пополнить или изменить" : "") +
            goals.map(g => `<div class="card" ${P.on(() => goalMenu(g))} style="cursor:pointer"><h2><span>${["", "🔴", "🟡", "🟢"][+g.priority || 2]} ${esc(g.name)}</span><span>${g.pct}%</span></h2>` +
                `<div class="big">${fmt(g.current)} <span class="mut">из ${fmt(g.target)} ${esc(g.cur)}</span></div><div class="bar"><i style="width:${g.pct}%"></i></div>` +
                `<div class="mut">${g.pct >= 100 ? "✅ Достигнута" : "Осталось " + fmt(g.left) + (g.end ? ` · до ${P.date(g.end)} · откладывать ${fmt(g.perMonth)} в месяц` : " · укажите дату, чтобы рассчитать план")}</div></div>`).join("") +
            P.button("➕ Новая цель", P.goalForm, "pri");
    });

    /* ---------- Инвестиции ---------- */
    const INV = ["Депозит", "Акции", "Облигации", "ETF", "Арендный объект", "Другой актив"];
    function investForm(a) {
        a = a || {};
        P.form(a.id ? a.name : "Новый актив", [
            { k: "name", label: "Название", value: a.name }, { k: "type", label: "Категория", type: "select", value: a.type, opts: INV }, { k: "cur", label: "Валюта", type: "select", value: a.cur, opts: CURS },
            { k: "qty", label: "Количество", type: "number", value: a.qty }, { k: "buyPrice", label: "Цена покупки за единицу", type: "number", value: a.buyPrice },
            { k: "cost", label: "Всего вложено при создании (пусто = количество × цена)", type: "number", value: a.cost }, { k: "value", label: "Текущая оценочная стоимость", type: "number", value: a.value },
            { k: "date", label: "Дата приобретения", type: "date", value: a.date || today() }, { k: "fees", label: "Комиссии", type: "number", value: a.fees }
        ], v => {
            if (!v.name) throw new Error("Укажите название");
            const rec = Object.assign(v, { id: a.id, qty: num(v.qty), buyPrice: num(v.buyPrice), fees: num(v.fees), value: v.value === "" ? "" : UI.r2(num(v.value)) });
            rec.cost = v.cost === "" ? UI.r2(rec.qty * rec.buyPrice) : UI.r2(num(v.cost));
            Cab.save("cab_invest", rec);
        }, a.id ? [P.remove("cab_invest", a.id, "актив (операции в истории останутся)")] : []);
    }
    function investMenu(a) {
        const move = type => P.form(type + ": " + a.name, [{ k: "amount", label: "Сумма, " + (a.cur || "MDL"), type: "number" }, { k: "wallet", label: "Счёт", type: "select", opts: [["", "Без движения по счетам"], ...P.wallets(a.cur || "MDL")] }, { k: "date", label: "Дата", type: "date", value: today() }],
            v => { Cab.investMove(a.id, Object.assign({ type }, v)); });
        P.menu(a.name, [["➕ Пополнение", () => move("Пополнение"), "pri"], ["💵 Дивиденды", () => move("Дивиденды")], ["％ Проценты", () => move("Проценты")], ["🏠 Арендный доход", () => move("Аренда")], ["↩️ Вывод денег", () => move("Вывод")],
            ["✏️ Изменить / переоценить", () => investForm(a)], ["📜 История", () => P.menu("История: " + a.name, (a.moves || []).slice().reverse().map(m => [`${P.date(m.date)} · ${m.type} · ${fmt(m.amount)}`, () => {}]))]]);
    }
    P.add("invest", el => {
        const a = Cab.list("cab_invest");
        el.innerHTML = P.head("Инвестиции и пассивный доход", "Стоимость портфеля: " + M(Cab.netWorth().invest), "more") +
            P.card("", P.rows(a.map(x => { const s = Cab.investStats(x); return P.row(x.name, `${x.type} · вложено ${fmt(s.invested)} · доход ${fmt(s.income)} · прибыль ${fmt(s.profit)} (${s.yield}%)`, fmt(s.value) + " " + (P.SIGN[x.cur || "MDL"]), () => investMenu(x), s.profit < 0 ? "bad" : "ok"); }), "Активов нет")) +
            P.button("➕ Добавить актив", () => investForm(), "pri");
    });

    /* ---------- Аналитика ---------- */
    const per = { kind: "month", from: "", to: "" };
    function line(points) {
        if (points.length < 2) return '<div class="mut">График появится, когда накопится история хотя бы за два дня.</div>';
        const v = points.map(p => p.v), min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
        const xy = points.map((p, i) => `${(i / (points.length - 1) * 300).toFixed(1)},${(90 - (p.v - min) / span * 80).toFixed(1)}`).join(" ");
        return `<svg viewBox="0 0 300 100" style="width:100%;height:110px" role="img" aria-label="Динамика"><polyline points="${xy}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>` +
            `<div class="mut" style="display:flex;justify-content:space-between"><span>${P.date(points[0].d)}: ${fmt(points[0].v)}</span><span>${P.date(points[points.length - 1].d)}: ${fmt(points[points.length - 1].v)}</span></div>`;
    }
    P.add("analytics", el => {
        const [from, to] = Cab.period(per.kind, "", per.from, per.to), r = Cab.report(from, to), max = r.cats.length ? r.cats[0][1] : 1;
        const hist = Cab.list("cab_nw").filter(x => x.d >= from && x.d <= to);
        const months = Object.entries(r.months).sort();
        const tile = (label, value, cls) => P.stat(label, value, cls, () => explainReport(label, value, r, from, to));
        el.innerHTML = P.head("Аналитика", `${P.date(from)} — ${P.date(to)}`, "more") +
            P.chips([["day", "День"], ["week", "Неделя"], ["month", "Месяц"], ["quarter", "Квартал"], ["year", "Год"], ["custom", "Период"]], per.kind, k => {
                per.kind = k;
                if (k !== "custom") return P.render();
                P.form("Произвольный период", [{ k: "from", label: "С", type: "date", value: from }, { k: "to", label: "По", type: "date", value: to }], v => { per.from = v.from; per.to = v.to; return "Период выбран"; });
            }) +
            `<div class="grid">${tile("Доходы", M(r.income), "ok")}${tile("Расходы", M(r.expense))}${tile("Денежный поток", M(r.flow), r.flow < 0 ? "bad" : "ok")}${tile("Чистый капитал (сейчас)", M(r.net))}` +
            `${tile("Задолженность", M(r.debt))}${tile("Нагрузка по долгам", r.load === null ? "нет данных" : r.load + "%", r.load > 40 ? "bad" : "")}${tile("Прибыль активов", M(r.invProfit))}${tile("Доходность активов", r.invYield + "%")}</div>` +
            P.card("Расходы по категориям", P.rows(r.cats.map(([c, v]) => `<div class="row" style="cursor:default"><span style="flex:1">${esc(c)}<div class="bar"><i style="width:${Math.max(2, v / max * 100)}%"></i></div></span><b>${fmt(v)}</b></div>`), "Расходов за период нет")) +
            (months.length > 1 ? P.card("По месяцам", months.map(([m, x]) => P.row(m, "доход " + fmt(x.income) + " · расход " + fmt(x.expense), fmt(UI.r2(x.income - x.expense)), null, x.income < x.expense ? "bad" : "ok")).join("")) : "") +
            P.card("Динамика накоплений (деньги и цели)", line(hist.map(x => ({ d: x.d, v: x.money })))) +
            P.card("Динамика чистого капитала", line(hist.map(x => ({ d: x.d, v: x.net })))) +
            P.button("🖨 Печать / сохранить в PDF", () => window.print()) + `<a class="bt" href="stats.html">📈 Отчёты по работе и скутеру</a>`;
    });
})();
