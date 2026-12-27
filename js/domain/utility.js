/**
 * utility.js — Коммуналка: счета за услуги, счётчики и показания. Без DOM.
 * Расход в «Финансах» создаётся только при оплате; отмена операции там же возвращает счёт в «к оплате».
 * Ключи начинаются с «cab_util_».
 */
(function (global) {
    const num = v => UI.num(v), r2 = v => UI.r2(v), today = () => UI.date.local();
    const r3 = v => Math.round(num(v) * 1000) / 1000;
    const K = { bills: "cab_util_bills", meters: "cab_util_meters", readings: "cab_util_readings", types: "cab_util_types", day: "cab_util_day" };
    const COMM = "💡 Коммуналка";
    // [id, значок, название, категория расхода, подкатегория]
    const TYPES = [["water", "💧", "Вода", COMM, "💧 Вода"], ["gas", "🔥", "Газ", COMM, "🔥 Отопление / Газ"], ["electricity", "⚡", "Электричество", COMM, "⚡ Электричество"],
        ["heating", "🌡️", "Отопление", COMM, "🔥 Отопление / Газ"], ["trash", "🗑️", "Вывоз мусора", COMM, ""], ["internet", "📶", "Интернет", COMM, "🌐 Интернет и ТВ"],
        ["mobile", "📱", "Мобильная связь", "📱 Связь", "📞 Мобильная связь"], ["other", "📄", "Прочее", COMM, ""]]
        .map(([id, emoji, label, category, sub]) => ({ id, emoji, label, category, sub }));
    const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/, DATE = /^\d{4}-\d{2}-\d{2}$/;

    const Util = {
        K, TYPES,
        types() { const v = Cab.list(K.types); return v.length ? v : TYPES.map(t => Object.assign({}, t)); },
        type(id) { const a = this.types(); return a.find(t => t.id === id) || a.find(t => t.id === "other") || TYPES[TYPES.length - 1]; },
        addType(label, emoji) {
            label = String(label || "").trim().slice(0, 30);
            if (!label) throw new Error("Укажите название");
            const a = this.types();
            if (a.some(t => t.label.toLowerCase() === label.toLowerCase())) throw new Error("Такая услуга уже есть");
            a.splice(a.length - 1, 0, { id: Cab.uid(), label, emoji: String(emoji || "").trim().slice(0, 4) || "📄", category: COMM, sub: "" });
            AppStorage.set(K.types, a);
        },
        removeType(id) { if (id !== "other") AppStorage.set(K.types, this.types().filter(t => t.id !== id)); },

        // ---- Счета ----
        // Оплачен, пока существует расход, которым он оплачен (отмена в «Финансах» возвращает долг)
        // Расход счёта ищется по метке util: номера удалённых операций достаются новым, по номеру искать нельзя.
        // Вторая ветка — оплаты без метки, записанные первой версией раздела.
        expense(b) {
            const note = this.type(b.type).label + " за " + b.period;
            return State.getOps().find(o => o.util ? o.util === b.id : b.opId != null && String(o.id) === String(b.opId) && o.zametka === note) || null;
        },
        isPaid(b) { return !!b.paid && (b.opId == null || !!this.expense(b)); },
        // Такой же счёт уже есть: та же услуга, месяц и лицевой счёт
        duplicate(v, list) { return (list || Cab.list(K.bills)).find(b => b.id !== v.id && b.type === (v.type || "other") && b.period === v.period && String(b.account || "") === String(v.account || "")) || null; },
        // Расходы с той же категорией и суммой в месяц оплаты, не привязанные к счетам (внесены вручную, через «Обязательства» и т.п.)
        similar(b, date) {
            const t = this.type(b.type), ym = String(date || today()).slice(0, 7);
            return State.getOps().filter(o => !o.util).map(o => ({ o, n: Calc.normOp(o) }))
                .filter(x => x.n && x.n.kind === "expense" && x.o.kat === t.category && (!t.sub || !x.o.pod || x.o.pod === t.sub) && r2(Math.abs(x.n.amount)) === r2(b.amount) && x.n.date.slice(0, 7) === ym)
                .map(x => x.n);
        },
        bills() { return Cab.list(K.bills).map(b => Object.assign({}, b, { isPaid: this.isPaid(b) })); },
        saveBill(v) {
            const amount = String(v.amount == null ? "" : v.amount).trim() === "" ? null : r2(num(v.amount));
            if (amount !== null && !(amount > 0)) throw new Error("Сумма должна быть больше нуля (или оставьте поле пустым)");
            if (!PERIOD.test(v.period)) throw new Error("Выберите месяц");
            const old = v.id ? Cab.find(K.bills, v.id) : null;
            if (old && old.opId != null && this.isPaid(old) && amount !== old.amount) throw new Error("Счёт оплачен. Чтобы изменить сумму, сначала отмените оплату");
            if (!v.force && this.duplicate(v)) throw new Error("Такой счёт за этот месяц уже есть");
            const rec = { id: v.id, type: v.type || "other", amount, period: v.period, account: v.account || "", note: v.note || "" };
            if (v.paid !== undefined) {
                if (v.paid && amount === null) throw new Error("Чтобы отметить счёт оплаченным, укажите сумму");
                Object.assign(rec, { paid: !!v.paid, paidAt: v.paid ? today() : "", opId: null });
            }
            return Cab.save(K.bills, rec);
        },
        pay(id, { wallet, date, noExpense }) {
            const b = this.bills().find(x => x.id === id);
            if (!b) throw new Error("Счёт не найден");
            if (b.isPaid) throw new Error("Уже оплачено");
            if (!(b.amount > 0)) throw new Error("Сначала укажите сумму счёта");
            const t = this.type(b.type), d = date || today();
            if (!noExpense && Cab.walletCur(wallet) !== "MDL") throw new Error("Выберите счёт в леях");
            const opId = noExpense ? null : FinanceAPI.spend({ date: UI.date.stamp(d), wallet, amount: b.amount, category: t.category || COMM, sub: t.sub, note: t.label + " за " + b.period, addCategory: true, util: b.id });
            Cab.save(K.bills, { id, paid: true, paidAt: d, opId });
            return opId;
        },
        unpay(id) {
            const b = Cab.find(K.bills, id);
            if (!b) return;
            const op = b.opId != null && this.expense(b);
            if (op) FinanceAPI.undo(op.id);
            Cab.save(K.bills, { id, paid: false, paidAt: "", opId: null });
        },
        // Неоплаченные счета с суммой: срок — конец месяца счёта, прошедший срок показывается сегодняшним днём
        due() {
            const now = today();
            return this.bills().filter(b => !b.isPaid && b.amount > 0).map(b => {
                const end = Cab.dayIn(b.period, 31), t = this.type(b.type);
                return { id: b.id, title: t.label + " за " + b.period.slice(5) + "." + b.period.slice(0, 4), emoji: t.emoji, amount: b.amount, date: end < now ? now : end, late: end < now };
            });
        },

        // ---- Счётчики ----
        readingDay() { const n = num(AppStorage.get(K.day, 15)); return n >= 1 && n <= 28 ? n : 15; },
        setReadingDay(n) { n = num(n); if (!(n >= 1 && n <= 28 && n % 1 === 0)) throw new Error("Число месяца от 1 до 28"); AppStorage.set(K.day, n); },
        readings(meterId) {
            const a = Cab.list(K.readings).filter(r => r.meterId === meterId).sort((x, y) => x.date.localeCompare(y.date) || String(x.created || "").localeCompare(String(y.created || "")));
            return a.map((r, i) => Object.assign({}, r, { delta: i && !r.reset ? r3(r.value - a[i - 1].value) : null }));
        },
        saveReading({ id, meterId, value, date, note, reset }) {
            if (!Cab.find(K.meters, meterId)) throw new Error("Счётчик не найден");
            if (String(value).trim() === "" || !(num(value) >= 0)) throw new Error("Укажите показание");
            if (!DATE.test(date)) throw new Error("Укажите дату");
            const v = r3(value), others = this.readings(meterId).filter(r => r.id !== id);
            const prev = others.filter(r => r.date <= date).pop(), next = others.find(r => r.date > date);
            if (!reset && prev && v < prev.value) throw new Error("Меньше предыдущего (" + prev.value + "). Если счётчик заменили, отметьте «Замена счётчика»");
            if (next && !next.reset && v > next.value) throw new Error("Больше следующего показания (" + next.value + ")");
            Cab.save(K.readings, { id, meterId, value: v, date, note: note || "", reset: !!reset });
        },
        removeMeter(id) { Cab.remove(K.meters, id); AppStorage.set(K.readings, Cab.list(K.readings).filter(r => r.meterId !== id)); },
        // Счётчики без показания в этом месяце, начиная с выбранного числа
        metersDue() {
            const now = today();
            if (+now.slice(8) < this.readingDay()) return [];
            return Cab.list(K.meters).filter(m => !this.readings(m.id).some(r => r.date.slice(0, 7) === now.slice(0, 7)));
        },

        // ---- Перенос из приложения «Коммуналка» ----
        // Добавляет только отсутствующие записи; расходы в «Финансах» не создаются.
        importData(src) {
            if (global.Backup) src = Backup.clean(src, "");
            if (Array.isArray(src)) src = { payments: src };
            if (!src || !["payments", "meters", "readings"].some(k => Array.isArray(src[k]))) throw new Error("Это не копия «Коммуналки»");
            const arr = k => Array.isArray(src[k]) ? src[k].filter(x => x && typeof x === "object") : [];
            const types = this.types();
            arr("types").forEach(t => { if (t.id && t.label && !types.some(x => x.id === t.id)) types.splice(types.length - 1, 0, { id: String(t.id), label: String(t.label).slice(0, 30), emoji: t.emoji || "📄", category: COMM, sub: "" }); });
            AppStorage.set(K.types, types);
            const count = { bills: 0, meters: 0, readings: 0 };
            const merge = (key, name, rows) => {
                const a = Cab.list(key), ids = new Set(a.map(x => x.id));
                const had = a.slice();
                rows.forEach(r => { if (r && !ids.has(r.id) && !(name === "bills" && this.duplicate(r, had))) { ids.add(r.id); a.push(r); count[name]++; } });
                AppStorage.set(key, a);
                return ids;
            };
            merge(K.bills, "bills", arr("payments").map((p, i) => {
                const created = String(p.createdAt || p.date || new Date().toISOString());
                const amount = p.amount === null || p.amount === undefined || p.amount === "" ? null : Number(p.amount);
                if (amount !== null && !Number.isFinite(amount)) return null;
                const paid = !!p.isPaid;
                return { id: String(p.id || "k" + created + i), type: types.some(t => t.id === p.type) ? p.type : "other", amount, period: PERIOD.test(p.period) ? p.period : created.slice(0, 7),
                    account: String(p.account || ""), note: String(p.note || ""), paid, paidAt: paid ? String(p.paidAt || created).slice(0, 10) : "", opId: null, created };
            }));
            const ids = merge(K.meters, "meters", arr("meters").filter(m => m.id && m.name).map(m => ({ id: String(m.id), name: String(m.name).slice(0, 30), emoji: m.emoji || "🔢", unit: m.unit || "ед.", tariff: Number(m.tariff) > 0 ? Number(m.tariff) : "", number: String(m.number || "") })));
            merge(K.readings, "readings", arr("readings").filter(r => r.id && ids.has(String(r.meterId)) && DATE.test(r.date) && r.value !== "" && r.value !== null && Number(r.value) >= 0)
                .map(r => ({ id: String(r.id), meterId: String(r.meterId), value: Number(r.value), date: r.date, note: String(r.note || ""), reset: !!r.reset, created: r.createdAt || "" })));
            if (src.readingDay >= 1 && src.readingDay <= 28) AppStorage.set(K.day, Math.floor(src.readingDay));
            return count;
        },
        // Данные старого приложения, если оно открывалось на этом же адресе
        oldData() {
            const read = k => { try { return JSON.parse(global.localStorage.getItem("kommunalka_" + k)); } catch (e) { return null; } };
            const src = { payments: read("payments") || [], meters: read("meters") || [], readings: read("readings") || [], types: read("types") || [], readingDay: Number(read("reading_day")) };
            return src.payments.length || src.meters.length ? src : null;
        }
    };
    global.Util = Util;
})(window);
