/**
 * cabinet.js — расчёты и операции разделов «Мой кабинет»: капитал, обязательства, цели, работа,
 * автомобиль, инвестиции, привычки, аналитика, импорт. Без DOM — проверяется в tests/.
 * Все новые ключи начинаются с «cab_».
 */
(function (global) {
    const num = v => UI.num(v), r2 = v => UI.r2(v), today = () => UI.date.local();
    const list = k => { const v = AppStorage.get(k, []); return Array.isArray(v) ? v : []; };
    const obj = k => { const v = AppStorage.get(k, {}); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
    const sum = (a, f) => r2(a.reduce((s, x) => s + num(f(x)), 0));
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

    const Cab = {
        list, obj, uid,
        // ---- Коллекции ----
        save(key, rec) {
            const a = list(key), now = new Date().toISOString();
            const i = rec.id ? a.findIndex(x => x.id === rec.id) : -1;
            if (i >= 0) a[i] = Object.assign({}, a[i], rec, { updated: now });
            else { rec = Object.assign({}, rec, { id: rec.id || uid(), created: now, updated: now }); a.push(rec); }
            AppStorage.set(key, a);
            return rec.id;
        },
        remove(key, id) { AppStorage.set(key, list(key).filter(x => x.id !== id)); },
        find(key, id) { return list(key).find(x => x.id === id) || null; },

        // ---- Валюты ----
        rate(cur) { return !cur || cur === "MDL" ? 1 : num(obj("kursy")[cur]); },
        toMdl(amount, cur) { return r2(num(amount) * this.rate(cur)); },
        walletCur(w) { return obj("valyuty")[w] || "MDL"; },
        accMeta(w) { return Object.assign({ type: /налич/i.test(w) ? "Наличные" : /карт/i.test(w) ? "Дебетовая карта" : "Банковский счёт", bank: "", initial: "", checked: "" }, obj("cab_acc")[w]); },

        // ---- Капитал ----
        netWorth() {
            const ws = State.getWallets(), by = { cash: 0, bank: 0, cards: 0 };
            let noRate = [];
            Object.keys(ws).forEach(w => {
                const c = this.walletCur(w);
                if (!this.rate(c) && ws[w]) noRate.push(c);
                const v = this.toMdl(ws[w], c), t = this.accMeta(w).type;
                if (t === "Наличные") by.cash = r2(by.cash + v);
                else if (t === "Дебетовая карта") by.cards = r2(by.cards + v);
                else by.bank = r2(by.bank + v);
            });
            const money = r2(by.cash + by.bank + by.cards);
            const goals = sum(Object.values(obj("celi")), g => g.nakopleno);
            const invest = sum(list("cab_invest"), a => this.toMdl(this.investStats(a).value, a.cur));
            const property = r2(sum(list("cab_things"), t => t.value === "" || t.value == null ? t.price : t.value)
                + sum(list("cab_cars"), c => c.value === "" || c.value == null ? c.price : c.value)
                + sum(list("aktivy"), a => a.ocenka));
            const debts = list("dolgi").filter(d => d.ostatok > 0);
            const owedToMe = sum(debts.filter(d => d.napr !== "Я должен"), d => this.toMdl(d.ostatok, d.val));
            const liab = {
                cards: sum(list("kartki"), c => c.dolg),
                loans: sum(list("kredity"), k => k.ostatok),
                lombard: sum(list("lombard"), b => b.ostatok),
                debts: sum(debts.filter(d => d.napr === "Я должен"), d => this.toMdl(d.ostatok, d.val))
            };
            const debtTotal = r2(liab.cards + liab.loans + liab.lombard + liab.debts);
            const assets = r2(money + goals + invest + property + owedToMe);
            return { money, cash: by.cash, bank: by.bank, cards: by.cards, goals, invest, property, owedToMe, assets, liab, debtTotal, net: r2(assets - debtTotal), noRate: [...new Set(noRate)] };
        },
        // Свободные деньги: всё, что в кошельках (кроме сберегательных), минус неоплаченное до конца месяца
        freeMoney() {
            const ws = State.getWallets();
            const liquid = sum(Object.keys(ws).filter(w => this.accMeta(w).type !== "Сберегательный счёт"), w => this.toMdl(ws[w], this.walletCur(w)));
            const ym = today().slice(0, 7), end = ym + "-" + String(UI.date.daysIn(ym)).padStart(2, "0");
            const ev = this.events(62).filter(e => e.pay && e.date <= end);
            // Есть бюджет месяца — «не оплачено» то же, что в «Бюджете», плюс коммуналка и свои обязательства
            const B = global.YB && YB.isYb(ym) ? YB.balance(ym) : null;
            const due = B ? r2(B.unpaid + sum(ev.filter(e => e.link === "#utility" || e.link === "#oblig"), e => e.amount)) : sum(ev, e => e.amount);
            return { liquid, due, free: r2(liquid - due) };
        },
        snapshotWorth() {
            const n = this.netWorth(), h = list("cab_nw").filter(x => x.d !== today());
            h.push({ d: today(), net: n.net, assets: n.assets, debt: n.debtTotal, money: r2(n.money + n.goals) });
            h.sort((a, b) => a.d.localeCompare(b.d));
            AppStorage.set("cab_nw", h.slice(-800));
        },

        // ---- Даты повторения ----
        nextDate(date, freq, anchor) {
            if (freq === "week") return UI.date.add(date, 7);
            if (freq === "day") return UI.date.add(date, 1);
            if (freq !== "month" && freq !== "year") return "";
            const [y, m] = date.split("-").map(Number), t = new Date(y, m - 1 + (freq === "year" ? 12 : 1), 1);
            const ym = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0");
            const d = Math.min(anchor || +date.slice(8, 10), UI.date.daysIn(ym));
            return ym + "-" + String(d).padStart(2, "0");
        },
        dayIn(ym, d) { return ym + "-" + String(Math.min(Math.max(1, d), UI.date.daysIn(ym))).padStart(2, "0"); },

        // ---- Обязательства ----
        // Оплата создаёт расход только здесь, по подтверждению пользователя.
        payObligation(id, { wallet, amount, date, noExpense }) {
            const o = this.find("cab_oblig", id);
            if (!o) throw new Error("Обязательство не найдено");
            if (o.done) throw new Error("Уже оплачено");
            const s = r2(num(amount));
            if (!(s > 0)) throw new Error("Сумма должна быть больше нуля");
            const d = date || today();
            const opId = noExpense ? null : FinanceAPI.spend({ date: UI.date.stamp(d), wallet, amount: s, category: o.category || "📦 Прочее", note: o.name, addCategory: true });
            const history = (o.history || []).concat({ date: d, due: o.next, amount: s, wallet: noExpense ? "" : wallet, opId });
            const next = this.nextDate(o.next, o.freq, o.anchor);
            this.save("cab_oblig", { id, history, next: next || o.next, done: !next });
            return opId;
        },

        // ---- Ближайшие события и календарь ----
        // -> [{date, title, amount (в леях), pay, kind, link, overdue}], просроченные тоже входят
        events(days = 30) {
            const now = today(), end = UI.date.add(now, days), ym = now.slice(0, 7), out = [];
            const add = (date, title, kind, link, amount, pay) => {
                if (!date || date > end) return;
                out.push({ date, title, kind, link, amount: amount ? r2(amount) : 0, pay: !!pay, overdue: date < now });
            };
            // Ежемесячный платёж по дню месяца: если за этот месяц оплачено — следующий месяц
            const monthly = (day, paid) => this.dayIn(paid ? UI.date.shift(ym, 1) : ym, day);
            list("cab_oblig").forEach(o => { if (!o.done) add(o.next, o.name, "🧾 " + (o.type || "Платёж"), "#oblig", this.toMdl(o.amount, this.walletCur(o.wallet)), true); });
            list("regulyarnye").forEach(r => { if (r.tip === "Трата" && r.den) add(monthly(r.den, r.posl >= ym), r.nazvanie, "🔁 Регулярный", "fin.html", this.toMdl(r.summa, this.walletCur(r.koshel)), true); });
            list("kartki").forEach(c => { if (c.dolg > 0 && c.den) add(monthly(c.den, c.posl >= ym), "Карта " + c.nazvanie, "💳 Погашение", "#credits", Math.min(c.min || c.dolg, c.dolg), true); });
            list("kredity").forEach(k => { if (k.ostatok > 0 && k.den) add(monthly(k.den, k.posl >= ym), k.nazvanie, "🏛 Кредит", "#credits", Math.min(num(k.plat), k.ostatok * (1 + num(k.stavka) / 1200)), true); });
            const lomb = list("lombard").filter(b => b.ostatok > 0);
            if (lomb.length) {
                const I = obj("lombard_info"), due = Calc.lombard(ym).due;
                add(monthly(I.den || 25, !(due > 0)), "Проценты ломбарду", "🥇 Ломбард", "#credits", due > 0 ? due : sum(lomb, b => b.ostatok) * num(I.stavka) / 100, true);
            }
            if (global.Util) {
                Util.due().forEach(b => { add(b.date, b.title, "🏠 Коммуналка", "#utility", b.amount, true); });
                const m = Util.metersDue();
                if (m.length) add(now, "Передать показания: " + m.map(x => x.name).join(", "), "🔢 Счётчики", "#utility");
            }
            const dueMap = obj("cab_debt_due");
            list("dolgi").forEach(d => { if (d.ostatok > 0 && dueMap[d.id]) add(dueMap[d.id], (d.napr === "Я должен" ? "Вернуть: " : "Должен вернуть: ") + d.kto, "🤝 Долг", "#credits", this.toMdl(d.ostatok, d.val), d.napr === "Я должен"); });
            list("cab_tasks").forEach(t => {
                if (t.type === "Заметка" || t.status === "Выполнена" || !t.date) return;
                add(t.date, (t.time ? t.time + " " : "") + t.title, t.type === "Важная дата" ? "⭐ Дата" : "✅ Задача", "#calendar");
            });
            list("cab_cars").forEach(c => {
                add(c.insurance, "Страховка: " + c.name, "🚗 Авто", "#auto");
                add(c.docs, "Документы: " + c.name, "🚗 Авто", "#auto");
                add(c.service, "Техобслуживание: " + c.name, "🚗 Авто", "#auto");
            });
            this.scooterDue().forEach(s => {
                add(s.date, "Скутер: " + s.title + (s.note ? " — " + s.note : ""), "🛵 Скутер", "cash.html#" + s.anchor, s.amount, s.pay);
                if (s.overdue && out.length && out[out.length - 1].link === "cash.html#" + s.anchor) out[out.length - 1].overdue = true;
            });
            list("cab_wishes").forEach(w => { if (!w.done) add(w.date, w.name, "🛒 Покупка", "#property", w.budget); });
            list("cab_things").forEach(t => { if (t.warranty >= now) add(t.warranty, "Конец гарантии: " + t.name, "🧰 Имущество", "#property"); });
            this.goals().forEach(g => { if (g.end && g.pct < 100) add(g.end, "Срок цели: " + g.name, "🎯 Цель", "#goals"); });
            return out.sort((a, b) => a.date.localeCompare(b.date));
        },

        // ---- Скутер (данные ведутся в cash.html, здесь только чтение) ----
        // Сроки: документы — по дате окончания; детали — по месяцам или когда по километрам осталось мало.
        scooterDue() {
            if (!global.Scooter) return [];
            const now = today(), sc = State.getScooter() || {}, defs = Calc.scDefs(), out = [];
            const pos = { currentKm: num(sc.currentKm), startKm: num(sc.startKm), purchaseDate: sc.purchaseDate || "" };
            const lastCost = h => { const p = (h || []).filter(x => num(x.cost) > 0).sort((a, b) => String(a.date).localeCompare(String(b.date))); return p.length ? num(p[p.length - 1].cost) : 0; };
            if (pos.startKm > 0) defs.components.forEach(c => {
                const d = Scooter.calcDue(c, State.getComponent(c.id) || {}, pos, now);
                const byKm = d.kmLeft != null && d.kmLeft <= defs.kmSoon;
                if (!byKm && !d.nextDate) return;
                const overdue = (byKm && d.kmLeft <= 0) || (!!d.nextDate && d.nextDate < now);
                // Замена по пробегу не имеет даты — показываем её на сегодня
                out.push({ anchor: "acc_" + c.id, title: c.title, date: byKm && !(d.nextDate && d.nextDate < now) ? now : d.nextDate,
                    note: byKm ? (d.kmLeft <= 0 ? "просрочено на " + Math.abs(d.kmLeft) + " км" : "осталось " + d.kmLeft + " км") : "",
                    amount: lastCost((State.getComponent(c.id) || {}).history), pay: false, overdue });
            });
            defs.officials.forEach(o => {
                const data = State.getOfficial(o.id) || {};
                if (data.nextDate) out.push({ anchor: "acc_off_" + o.id, title: o.title, date: data.nextDate, note: "",
                    amount: lastCost(data.history) || num(data.cost), pay: true, overdue: data.nextDate < now });
            });
            return out;
        },
        scooter() {
            const sc = State.getScooter() || {}, log = State.getMileageLog(), fuels = State.getFuel(), now = today();
            const pos = { currentKm: num(sc.currentKm), startKm: num(sc.startKm), raw: sc };
            const fs = global.Scooter ? Scooter.fuelStats(pos, fuels, Calc.kmDeltas(), now) : { l100: 0, perKm: 0 };
            const weekFrom = UI.date.add(now, -6);
            const day = (State.getDays() || {})[now];
            const worked = !!day && num(day.night) + num(day.ap) > 0;
            return {
                has: pos.startKm > 0 || pos.currentKm > 0 || log.length > 0 || fuels.length > 0,
                odo: pos.currentKm, week: sum(Calc.kmDeltas().filter(d => d.date >= weekFrom && d.date <= now), d => d.km),
                l100: fs.l100, perKm: fs.perKm,
                // Сегодня были заказы, а пробег ещё не записан
                needMileage: pos.startKm > 0 && worked && !log.some(e => String(e.date) === now),
                due: this.events(14).filter(e => e.link.startsWith("cash.html"))
            };
        },

        // ---- Срочные платежи для экрана смены: кредиты/карты/регулярные + обязательства кабинета ----
        dueNow() {
            const soon = UI.date.add(today(), 3);
            const extra = list("cab_oblig").filter(o => !o.done && o.next && o.next <= soon).map(o => ({
                icon: "🧾", title: o.name, sum: this.toMdl(o.amount, this.walletCur(o.wallet)), date: o.next, late: o.next < today(), link: "app.html#oblig"
            }));
            if (global.Util) Util.due().filter(b => b.date <= soon).forEach(b => extra.push({ icon: b.emoji, title: b.title, sum: b.amount, date: b.date, late: b.late, link: "app.html#utility" }));
            return Calc.paymentsDue().map(p => Object.assign({ link: "fin.html" }, p)).concat(extra);
        },

        // ---- Цели ----
        goals() {
            const meta = obj("cab_goal_meta"), now = today();
            const money = Object.entries(obj("celi")).map(([name, g]) => Object.assign({ name, target: num(g.cel), current: num(g.nakopleno), cur: "MDL", wallet: g.koshel, linked: true }, meta[name]));
            const manual = list("cab_goals").map(g => Object.assign({}, g, { target: num(g.target), current: num(g.current), linked: false }));
            return money.concat(manual).map(g => {
                g.pct = g.target > 0 ? Math.min(100, Math.floor(g.current / g.target * 100)) : 0;
                g.left = Math.max(0, r2(g.target - g.current));
                let months = 0;
                if (g.end) { const [y1, m1] = now.split("-").map(Number), [y2, m2] = g.end.split("-").map(Number); months = Math.max(1, (y2 - y1) * 12 + m2 - m1); }
                g.months = months;
                g.perMonth = g.left && months ? Math.ceil(g.left / months) : 0;
                return g;
            }).sort((a, b) => (num(a.priority) || 2) - (num(b.priority) || 2));
        },
        goalAdd({ name, target, cur, wallet, kind, start, end, priority, current }) {
            name = String(name || "").trim();
            if (!name) throw new Error("Укажите название");
            const t = r2(num(target));
            if (!(t > 0)) throw new Error("Укажите нужную сумму");
            if (this.goals().some(g => g.name === name)) throw new Error("Такая цель уже есть");
            const extra = { kind, start: start || today(), end: end || "", priority: num(priority) || 2 };
            if (cur === "MDL" && wallet) {
                const celi = obj("celi"); celi[name] = { cel: t, nakopleno: 0, koshel: wallet }; AppStorage.set("celi", celi);
                const meta = obj("cab_goal_meta"); meta[name] = extra; AppStorage.set("cab_goal_meta", meta);
            } else this.save("cab_goals", Object.assign({ name, target: t, current: r2(num(current)), cur: cur || "MDL" }, extra));
        },
        goalRemove(g) {
            if (!g.linked) return this.remove("cab_goals", g.id);
            if (g.current > 0) throw new Error("Сначала снимите накопленное из цели");
            const celi = obj("celi"); delete celi[g.name]; AppStorage.set("celi", celi);
            const meta = obj("cab_goal_meta"); delete meta[g.name]; AppStorage.set("cab_goal_meta", meta);
        },

        // ---- Работа ----
        MAIN_JOB: "Курьер",
        DAY_TYPES: { work: "🏢 Рабочий", help: "🤝 Подмога", short: "⚡ Короткий", replace: "🔄 Замена", short_replace: "⚡🔄 Короткая замена", weekend: "🏖 Выходной" },
        // Чаевые: доходы «Финансов» со словом «чаев…» в категории, подкатегории или заметке плюс записи из смен.
        // Если за день есть доход в «Финансах», чаевые из смены курьера за этот день не считаются (без двойного счёта).
        tipsList(from, to) {
            const inR = d => d >= from && d <= to;
            const fin = State.getOps().map(o => ({ o, n: Calc.normOp(o) }))
                .filter(x => x.n && x.n.kind === "income" && inR(x.n.date) && /чаев/i.test([x.n.cat, x.n.sub, x.o.zametka].join(" ")))
                .map(x => ({ date: x.n.date, amount: Math.abs(x.n.amount), from: "из «Финансов»" }));
            const taken = new Set(fin.map(x => x.date));
            return fin.concat(list("cab_work").filter(x => inR(x.date) && num(x.tips) && !(x.source === this.MAIN_JOB && taken.has(x.date)))
                .map(x => ({ date: x.date, amount: num(x.tips), from: "из смены" })));
        },
        workStats(from, to) {
            const days = State.getDays() || {}, logs = list("cab_work").filter(x => x.date >= from && x.date <= to);
            const main = Object.keys(days).filter(d => d >= from && d <= to);
            const mainIncome = sum(main, d => days[d].total), mainOrders = sum(main, d => num(days[d].night) + num(days[d].ap));
            const tips = sum(this.tipsList(from, to), x => x.amount), other = sum(logs.filter(x => x.source !== this.MAIN_JOB), x => x.income);
            const orders = r2(mainOrders + sum(logs.filter(x => x.source !== this.MAIN_JOB), x => x.orders));
            const income = r2(mainIncome + other + tips), hours = sum(logs, x => x.hours);
            // Топливо и пробег: если за день есть запись в «Скутере», она заменяет введённое вручную в смене курьера (без двойного счёта).
            // Обслуживание скутера (ТО, мойка, парковка) берётся из журнала операций, как в «Отчётах».
            const inRange = d => d >= from && d <= to;
            const fuels = State.getFuel().filter(f => inRange(String(f.date)));
            const km = Calc.kmDeltas().filter(d => inRange(d.date));
            const spent = State.getOps().map(Calc.normOp).filter(o => o && o.kind === "expense" && inRange(o.date));
            const maint = sum(spent.filter(o => /Скутер/.test(o.cat || "") && !/Топливо/.test(o.cat || "")), o => o.amount);
            // Топливо, записанное только расходом в «Финансах» (без заправки в «Скутере»)
            const fuelOps = spent.filter(o => /Топливо/.test(o.cat || ""));
            const fuelDates = new Set(fuels.map(f => String(f.date))), opDates = new Set(fuelOps.map(o => o.date)), kmDates = new Set(km.map(d => d.date));
            const extraOps = fuelOps.filter(o => !fuelDates.has(o.date));
            const manual = (field, taken) => sum(logs.filter(x => !(x.source === this.MAIN_JOB && taken.has(x.date))), x => x[field]);
            const fuelCost = r2(sum(fuels, f => f.total != null ? f.total : f.amount) + sum(extraOps, o => o.amount) + manual("fuelCost", new Set([...fuelDates, ...opDates])));
            const costs = r2(fuelCost + maint + sum(logs, x => x.expenses));
            // Доход в час — только по дням, где часы записаны, иначе цифра завышается
            const hd = new Set(logs.filter(x => num(x.hours) > 0).map(x => x.date));
            const hIncome = sum(main.filter(d => hd.has(d)), d => days[d].total) + sum(logs.filter(x => hd.has(x.date)), x => num(x.tips) + (x.source !== this.MAIN_JOB ? num(x.income) : 0));
            return { income, tips, orders, hours, costs, net: r2(income - costs), fuelCost, maint, km: r2(sum(km, d => d.km) + manual("km", kmDates)), fuelL: r2(sum(fuels, f => f.liters) + manual("fuelL", fuelDates)),
                perHour: hours ? r2(hIncome / hours) : 0, perOrder: orders ? r2((income - tips) / orders) : 0 };
        },
        hoursBetween(start, end) {
            const p = s => { const m = String(s || "").match(/^(\d{1,2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : null; };
            const a = p(start), b = p(end);
            if (a == null || b == null) return 0;
            return r2(((b - a + 1440) % 1440) / 60);
        },

        // ---- Автомобиль ----
        carStats(car) {
            const log = list("cab_car_log").filter(x => x.car === car.id), fuel = log.filter(x => x.type === "Заправка");
            const fuelCost = sum(fuel, x => x.cost), service = sum(log.filter(x => x.type !== "Заправка"), x => x.cost);
            const kms = log.map(x => num(x.km)).filter(x => x > 0), maxKm = Math.max(num(car.km), ...kms);
            const minKm = kms.length ? Math.min(...kms) : maxKm, dist = maxKm - minKm;
            // Расход по полным бакам: литры всех заправок после первой / пройденный путь между ними
            const f = fuel.filter(x => num(x.km) > 0).sort((a, b) => num(a.km) - num(b.km));
            const fd = f.length > 1 ? num(f[f.length - 1].km) - num(f[0].km) : 0;
            const value = car.value === "" || car.value == null ? num(car.price) : num(car.value);
            return { log: log.sort((a, b) => b.date.localeCompare(a.date)), fuelCost, service, km: maxKm, dist,
                per100: fd ? r2(sum(f.slice(1), x => x.liters) / fd * 100) : 0,
                perKm: dist ? r2((fuelCost + service) / dist) : 0,
                ownership: r2(fuelCost + service + Math.max(0, num(car.price) - value)) };
        },

        // ---- Инвестиции ----
        investStats(a) {
            const m = a.moves || [], s = t => sum(m.filter(x => x.type === t), x => x.amount);
            const invested = r2(num(a.cost) + s("Пополнение")), sold = s("Вывод");
            const value = a.value === "" || a.value == null ? r2(invested - sold) : num(a.value);
            const income = r2(s("Дивиденды") + s("Проценты") + s("Аренда"));
            const profit = r2(value + sold + income - invested - num(a.fees));
            return { invested, sold, value, income, profit, yield: invested ? r2(profit / invested * 100) : 0 };
        },
        // Пополнение и вывод — перемещение своих денег (не доход и не расход); дивиденды и проценты — доход.
        investMove(id, { type, amount, wallet, date, record }) {
            const a = this.find("cab_invest", id);
            if (!a) throw new Error("Актив не найден");
            const s = r2(num(amount));
            if (!(s > 0)) throw new Error("Сумма должна быть больше нуля");
            const cur = a.cur || "MDL", d = date || today();
            if (wallet && this.walletCur(wallet) !== cur) throw new Error("Выберите кошелёк в валюте актива (" + cur + ")");
            let opId = null;
            if (wallet) {
                if (type === "Пополнение" || type === "Вывод") opId = FinanceAPI.investOp({ wallet, amount: s, date: d, name: a.name, out: type === "Вывод" });
                else opId = FinanceAPI.receive({ date: UI.date.stamp(d), wallet, amount: s, category: "📈 Инвестиции", note: a.name + ": " + type.toLowerCase(), addCategory: true });
            }
            const patch = { id, moves: (a.moves || []).concat({ type, amount: s, date: d, wallet: wallet || "", opId }) };
            // Оценка растёт вместе с пополнением, если задана вручную
            if (a.value !== "" && a.value != null && !record) {
                if (type === "Пополнение") patch.value = r2(num(a.value) + s);
                if (type === "Вывод") patch.value = Math.max(0, r2(num(a.value) - s));
            }
            this.save("cab_invest", patch);
        },

        // ---- Привычки ----
        streak(h) {
            const done = h.days || {};
            let d = done[today()] ? today() : UI.date.add(today(), -1), n = 0;
            while (done[d]) { n++; d = UI.date.add(d, -1); }
            return n;
        },
        toggleHabit(id, date) {
            const h = this.find("cab_habits", id); if (!h) return;
            const days = Object.assign({}, h.days);
            if (days[date]) delete days[date]; else days[date] = 1;
            this.save("cab_habits", { id, days });
        },

        // ---- Аналитика ----
        period(kind, ref, from, to) {
            const d = ref || today(), y = +d.slice(0, 4), m = +d.slice(5, 7), ym = d.slice(0, 7);
            if (kind === "day") return [d, d];
            if (kind === "week") { const wd = (new Date(d + "T12:00:00").getDay() + 6) % 7, s = UI.date.add(d, -wd); return [s, UI.date.add(s, 6)]; }
            if (kind === "month") return [ym + "-01", this.dayIn(ym, 31)];
            if (kind === "quarter") { const q = Math.floor((m - 1) / 3) * 3 + 1, a = y + "-" + String(q).padStart(2, "0"); return [a + "-01", this.dayIn(UI.date.shift(a, 2), 31)]; }
            if (kind === "year") return [y + "-01-01", y + "-12-31"];
            return [from || ym + "-01", to || d];
        },
        report(from, to) {
            let income = 0, expense = 0; const cats = {}, months = {};
            const add = (date, kind, cat, amount) => {
                if (date < from || date > to) return;
                const m = months[date.slice(0, 7)] = months[date.slice(0, 7)] || { income: 0, expense: 0 };
                if (kind === "income") { income = r2(income + amount); m.income = r2(m.income + amount); }
                else { expense = r2(expense + amount); m.expense = r2(m.expense + amount); cats[cat || "Без категории"] = r2((cats[cat || "Без категории"] || 0) + amount); }
            };
            // Зарплата из «Учёта» в Calc.ops исключена (считается по дням) — здесь показываем фактически полученные деньги
            State.getOps().forEach(o => {
                const n = Calc.normOp(o);
                if (n) add(n.date, n.kind, n.cat, Math.abs(n.amount));
            });
            const nw = this.netWorth();
            // Финансовая нагрузка: ежемесячные обязательные платежи по долгам / средний доход за 3 месяца
            const debtPay = r2(sum(list("kredity").filter(k => k.ostatok > 0), k => k.plat) + sum(list("kartki").filter(c => c.dolg > 0), c => c.min));
            const start = UI.date.shift(today().slice(0, 7), -3) + "-01", end = this.dayIn(UI.date.shift(today().slice(0, 7), -1), 31);
            const past = State.getOps().map(o => Calc.normOp(o)).filter(n => n && n.kind === "income" && n.date >= start && n.date <= end);
            const monthsWith = new Set(past.map(n => n.date.slice(0, 7))).size;
            const avgIncome = monthsWith ? r2(sum(past, n => n.amount) / monthsWith) : 0;
            const inv = list("cab_invest").map(a => this.investStats(a));
            return { income, expense, flow: r2(income - expense), cats: Object.entries(cats).sort((a, b) => b[1] - a[1]), months,
                net: nw.net, debt: nw.debtTotal, debtPay, load: avgIncome ? Math.round(debtPay / avgIncome * 100) : null,
                invProfit: sum(inv, x => x.profit), invYield: sum(inv, x => x.invested) ? r2(sum(inv, x => x.profit) / sum(inv, x => x.invested) * 100) : 0 };
        },

        // ---- Импорт ----
        parseCsv(text) {
            text = String(text).replace(/^\uFEFF/, "");
            const head = text.split(/\r?\n/)[0] || "";
            const sep = [";", "\t", ","].map(s => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
            const rows = []; let row = [], v = "", q = false;
            for (let i = 0; i < text.length; i++) {
                const c = text[i];
                if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; }
                else if (c === '"' && !v) q = true;
                else if (c === sep) { row.push(v); v = ""; }
                else if (c === "\n") { row.push(v.replace(/\r$/, "")); rows.push(row); row = []; v = ""; }
                else v += c;
            }
            if (v || row.length) { row.push(v.replace(/\r$/, "")); rows.push(row); }
            return rows.filter(r => r.some(x => String(x).trim()));
        },
        toCsv(rows) {
            // Ячейки, начинающиеся с = + - @, Excel выполнил бы как формулу
            const cell = x => { let s = String(x == null ? "" : x); if (typeof x !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
            return "\uFEFF" + rows.map(r => r.map(cell).join(";")).join("\r\n");
        },
        importDate(v) {
            const n = Number(v);
            if (n > 30000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
            const d = UI.date.norm(String(v || "").trim());
            return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && +d.slice(8) <= UI.date.daysIn(d.slice(0, 7)) ? d : "";
        },
        importAmount(v) {
            if (typeof v === "number") return r2(v);
            let s = String(v || "").replace(/[\s\u00a0]|MDL|lei|лей|EUR|USD/gi, "").replace(/[−–—]/g, "-");
            if (/^\(.*\)$/.test(s)) s = "-" + s.slice(1, -1);
            // «1,234.56» и «1.234,56»: дробный разделитель — тот, что правее
            if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "") : s.replace(/,/g, "");
            return /^[+-]?\d+([.,]\d+)?$/.test(s) ? r2(parseFloat(s.replace(",", "."))) : NaN;
        },
        // map: номера колонок {date, amount, income, type, category, note}; rows — без строки заголовков
        prepareImport(rows, map, { wallet, category, incomeCategory }) {
            const key = (d, t, s, n) => [d, t, s.toFixed(2), String(n || "").trim().toLowerCase()].join("|");
            const have = {};
            State.getOps().forEach(o => { if (o.koshel === wallet) { const k = key(String(o.data).slice(0, 10), o.tip, Math.abs(num(o.summa)), o.zametka); have[k] = (have[k] || 0) + 1; } });
            return rows.map((r, i) => {
                const cell = k => map[k] == null || map[k] === "" ? "" : r[+map[k]];
                const date = this.importDate(cell("date"));
                let a = cell("amount") === "" ? NaN : this.importAmount(cell("amount")), tip;
                const inc = cell("income") === "" ? NaN : this.importAmount(cell("income"));
                if (inc > 0) { a = inc; tip = "Доход"; }
                else if (map.income != null && map.income !== "") { a = Math.abs(a); tip = "Трата"; }
                else {
                    const t = String(cell("type")).toLowerCase();
                    // Переводы, долги, цели и т.п. из выгрузки — не доход и не расход
                    if (/перевод|transfer|конвертац|долг|цель|кредит$|кредитка|ломбард|инвестиц|корректиров/.test(t.trim())) return { line: i + 2, error: "не доход и не расход: " + cell("type") };
                    tip = /доход|income|приход|credit|зачисл/.test(t) ? "Доход" : /расход|трата|expense|debit|списан/.test(t) ? "Трата" : a < 0 ? "Трата" : "Доход";
                }
                const amount = Math.abs(a);
                if (!date || !(amount > 0)) return { line: i + 2, error: !date ? "нет даты" : "нет суммы" };
                const note = String(cell("note") || "").trim().slice(0, 200);
                const k = key(date, tip, amount, note), dup = have[k] > 0;
                if (dup) have[k]--;
                return { line: i + 2, date, tip, amount, note, category: String(cell("category") || "").trim() || (tip === "Доход" ? incomeCategory : category), dup };
            });
        }
    };

    // ---- Дополнения к FinanceAPI ----
    Object.assign(FinanceAPI, {
        investOp({ wallet, amount, date, name, out }) {
            const s = this._pos(amount), ws = this._wallets(wallet);
            if (!out && ws[wallet] < s) throw new Error("Недостаточно средств");
            ws[wallet] = r2(ws[wallet] + (out ? s : -s)); State.setWallets(ws);
            return this._addOp({ data: UI.date.stamp(date) || UI.date.local() + " " + new Date().toTimeString().slice(0, 5), tip: "Инвестиция", summa: s, koshel: wallet, kat: name, napr: out ? "out" : "in" });
        },
        // Перевод с комиссией и/или конвертацией: комиссия — отдельный расход, сам перевод не доход и не расход
        transferFull({ date, fromWallet, toWallet, amount, received, fee, note }) {
            const s = this._pos(amount), f = r2(num(fee)), ws = this._wallets(fromWallet);
            this._wallets(toWallet);
            if (f < 0) throw new Error("Комиссия не может быть отрицательной");
            if (ws[fromWallet] < r2(s + f)) throw new Error("Недостаточно средств с учётом комиссии");
            const same = Cab.walletCur(fromWallet) === Cab.walletCur(toWallet);
            if (same) this.transfer({ date, fromWallet, toWallet, amount: s, note });
            else this.convert({ date, fromWallet, toWallet, amount: s, received, note });
            if (f) this.spend({ date, wallet: fromWallet, amount: f, category: "🧾 Комиссии", note: "Комиссия за перевод", addCategory: true });
        },
        // Импорт выписки. affect=false — только история: остатки кошелька не меняются (nobal).
        importOps(rows, { wallet, affect, source }) {
            const ws = this._wallets(wallet), ops = State.getOps(), batch = uid(), cur = Cab.walletCur(wallet), rate = Cab.rate(cur);
            let id = ops.reduce((m, o) => Math.max(m, +o.id || 0), 0), bal = ws[wallet];
            const cats = State.getCategories();
            rows.forEach(r => {
                const o = { id: ++id, data: r.date + " 12:00", tip: r.tip, summa: r.amount, koshel: wallet, kat: r.category, imp: batch };
                if (r.note) o.zametka = r.note;
                if (cur !== "MDL" && rate) o.baz = r2(r.amount * rate);
                if (!affect) o.nobal = true; else bal = r2(bal + (r.tip === "Доход" ? r.amount : -r.amount));
                const kind = r.tip === "Доход" ? "income" : "expense";
                if (r.category && !(cats[kind] || []).includes(r.category)) (cats[kind] = cats[kind] || []).push(r.category);
                ops.push(o);
            });
            if (affect && bal < 0) throw new Error("После импорта остаток стал бы отрицательным (" + UI.fmt(bal) + "). Выберите «только в историю» или сначала поправьте остаток.");
            if (affect) { ws[wallet] = bal; State.setWallets(ws); }
            State.setOps(ops); State.setCategories(cats);
            AppStorage.set("cab_imports", list("cab_imports").concat({ id: batch, at: new Date().toISOString(), source: source || "", wallet, count: rows.length, affect: !!affect }));
            return batch;
        },
        undoImport(batch) {
            const ops = State.getOps(), mine = ops.filter(o => o.imp === batch), ws = State.getWallets();
            mine.forEach(o => { if (!o.nobal && o.koshel in ws) ws[o.koshel] = r2(ws[o.koshel] + (o.tip === "Доход" ? -o.summa : o.summa)); });
            if (Object.values(ws).some(v => v < 0)) throw new Error("Отмена сделала бы остаток отрицательным — деньги уже потрачены");
            State.setWallets(ws); State.setOps(ops.filter(o => o.imp !== batch));
            AppStorage.set("cab_imports", list("cab_imports").filter(x => x.id !== batch));
            return mine.length;
        }
    });

    // Старый undo не знает новых видов операций
    const baseUndo = FinanceAPI.undo;
    FinanceAPI.undo = function (opId) {
        const ops = State.getOps(), z = ops.find(o => String(o.id) === String(opId));
        if (z && (z.nobal || z.tip === "Инвестиция")) {
            if (!z.nobal) {
                const ws = this._wallets(z.koshel), d = z.napr === "out" ? -z.summa : z.summa;
                if (ws[z.koshel] + d < 0) throw new Error("На кошельке уже меньше этой суммы");
                ws[z.koshel] = r2(ws[z.koshel] + d); State.setWallets(ws);
            }
            State.setOps(ops.filter(o => o !== z));
        } else if (!baseUndo.call(this, opId)) return false;
        // Связь с активом: убрать движение, чтобы доходность не считала отменённое
        list("cab_invest").forEach(a => {
            const m = (a.moves || []).find(x => x.opId != null && String(x.opId) === String(opId));
            if (!m) return;
            const patch = { id: a.id, moves: a.moves.filter(x => x !== m) };
            if (a.value !== "" && a.value != null) {
                if (m.type === "Пополнение") patch.value = Math.max(0, r2(num(a.value) - m.amount));
                if (m.type === "Вывод") patch.value = r2(num(a.value) + m.amount);
            }
            Cab.save("cab_invest", patch);
        });
        return true;
    };

    global.Cab = Cab;
})(window);
