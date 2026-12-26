/**
 * state.js — Единый доступ ко всем данным приложения.
 * Только этот файл знает точные ключи (кроме настроек).
 */
(function (global) {
    // Стандартный набор категорий и подкатегорий (2 уровня). Используется на «чистой» установке и по кнопке
    // «Стандартный набор» в «Финансы → Разделы → Категории» (добавляет недостающее, ничего не удаляет).
    const DEFAULT_TREE = {
        expense: {
            "🛒 Продукты": ["🥦 Овощи и фрукты", "🥩 Мясо и рыба", "🥛 Молочные продукты", "🍞 Хлеб и выпечка"],
            "🚌 Транспорт": ["⛽ Бензин", "🚕 Такси", "🎫 Проездной / Билеты", "🔧 Ремонт и обслуживание авто"],
            "🎉 Развлечения": ["🎬 Кино и театры", "🎮 Игры и подписки", "🍻 Встречи с друзьями", "🎨 Хобби"],
            "🏠 Жильё": ["🏡 Аренда квартиры", "🛠️ Ремонт и мебель", "🧴 Бытовые товары"],
            "🧴 Химия": [],
            "🐶 Питомцы": [],
            "👛 Карманные": [],
            "💡 Коммуналка": ["💧 Вода", "⚡ Электричество", "🔥 Отопление / Газ", "🌐 Интернет и ТВ"],
            "📱 Связь": ["📞 Мобильная связь", "💳 Пополнение счета"],
            "🩺 Здоровье": ["💊 Аптека (Лекарства)", "🏥 Врачи и анализы", "🦷 Стоматология", "🏋️ Спорт и фитнес"],
            "👕 Одежда": ["👚 Верхняя одежда", "👖 Джинсы и брюки", "👟 Обувь", "👜 Аксессуары"],
            "☕ Кафе": ["🍔 Фастфуд", "🍱 Бизнес-ланчи", "🍰 Кофе и десерты"],
            "📦 Прочее": ["🎁 Подарки", "🐾 Домашние животные", "🧾 Комиссии и штрафы"]
        },
        income: {
            "💼 Зарплата": ["💰 Основная зарплата", "💵 Аванс", "🏆 Премия / Бонус"],
            "🎁 Подарки": ["💸 Денежные подарки", "📦 Материальные подарки"],
            "🪙 Прочее": ["📈 Инвестиции (Дивиденды)", "🏦 Проценты по вкладам", "💼 Фриланс / Подработка"]
        }
    };
    const defaultCategories = () => {
        const out = { expense: Object.keys(DEFAULT_TREE.expense), income: Object.keys(DEFAULT_TREE.income), sub: { expense: {}, income: {} } };
        ["expense", "income"].forEach(k => Object.keys(DEFAULT_TREE[k]).forEach(c => { out.sub[k][c] = DEFAULT_TREE[k][c].slice(); }));
        return out;
    };
    // Дата создания и изменения каждой операции + журнал правок и удалений
    const sig = o => JSON.stringify(Object.assign({}, o, { created: undefined, updated: undefined }));
    function trackOps(before, after) {
        if (!Array.isArray(after) || !Array.isArray(before) || before === after) return after;
        const now = new Date().toISOString(), old = new Map(), log = [];
        before.forEach(o => { if (o && o.id != null) old.set(String(o.id), o); });
        after.forEach(o => {
            if (!o || o.id == null) return;
            const p = old.get(String(o.id));
            if (!p) { if (!o.created) o.created = now; return; }
            old.delete(String(o.id));
            if (p.created && !o.created) o.created = p.created;
            if (sig(p) !== sig(o)) { o.updated = now; log.push({ at: now, act: "изменена", id: o.id, was: p, now: Object.assign({}, o) }); }
        });
        old.forEach(p => log.push({ at: now, act: "удалена", id: p.id, was: p }));
        // Массовые замены (импорт копии, переименование категории) журнал не засоряют
        if (log.length && log.length <= 20) AppStorage.set("cab_audit", AppStorage.get("cab_audit", []).concat(log).slice(-500));
        return after;
    }
    const State = {
        DEFAULT_TREE,
        defaultCategories,
        // Настройки и профиль
        getSettings() { return AppStorage.get("settings", {}); },
        setSettings(s) { AppStorage.set("settings", s); },
        
        // Курьерские дни (объект вида { "2026-11-13": { type, night, ap, total, note } })
        getDays() { return AppStorage.get("days", {}); },
        setDays(d) { AppStorage.set("days", d); },
        
        // Смены и напарники
        getShift() { return AppStorage.get("shift", null); },
        setShift(s) { AppStorage.set("shift", s); },
        
        getRoster() { return AppStorage.get("roster", { A: {}, B: {} }); },
        setRoster(r) { AppStorage.set("roster", r); },
        
        // Тарифы (массив истории: [{ from, night, ap }])
        getTariff() { return AppStorage.get("tariff", [{ from: "2024-01-01", night: 74, ap: 54 }]); },
        setTariff(t) { AppStorage.set("tariff", t); },
        
        // Единый финансовый журнал (все операции: доходы, траты, переводы, долги)
        getOps() { return AppStorage.get("ops", []); },
        setOps(ops) { AppStorage.set("ops", trackOps(AppStorage.get("ops", []), ops)); },
        // История изменений операций (последние 500 записей)
        getAudit() { return AppStorage.get("cab_audit", []); },
        
        // Кошельки (наличные, карта)
        getWallets() { return AppStorage.get("wallets", { "Наличные": 0, "Карта": 0 }); },
        setWallets(w) { AppStorage.set("wallets", w); },
        
        // Категории (трат и доходов)
        getCategories() { return AppStorage.get("categories", defaultCategories()); },
        // Если вызывающий код не передал поле fixed (например, fin.html сохраняет только {expense, income}),
        // отметки «Обязательный платёж» не теряются.
        setCategories(c) {
            c = c || {};
            const old = AppStorage.get("categories", null);
            if (!Array.isArray(c.fixed) && old && Array.isArray(old.fixed) && old.fixed.length) c = Object.assign({}, c, { fixed: old.fixed });
            if (!(c.sub && typeof c.sub === "object") && old && old.sub && typeof old.sub === "object") c = Object.assign({}, c, { sub: old.sub });
            AppStorage.set("categories", c);
        },

        // Подкатегории (второй уровень): categories.sub = { expense: { "Еда": ["Продукты", "Кафе"] }, income: { … } }.
        // Операция хранит категорию в kat, а подкатегорию в pod. Глубже второго уровня вложенности нет.
        getSubCats(kind) {
            const c = this.getCategories(), m = c && c.sub && c.sub[kind], out = {};
            if (m && typeof m === "object") Object.keys(m).forEach(k => {
                if (Array.isArray(m[k])) { const a = m[k].filter(x => typeof x === "string" && x); if (a.length) out[k] = a; }
            });
            return out;
        },
        setSubCats(kind, map) {
            const c = Object.assign({}, this.getCategories()), sub = Object.assign({}, c.sub || {});
            const clean = {};
            Object.keys(map || {}).forEach(k => { const a = Array.from(new Set((map[k] || []).filter(x => typeof x === "string" && x))); if (a.length) clean[k] = a; });
            if (Object.keys(clean).length) sub[kind] = clean; else delete sub[kind];
            if (Object.keys(sub).length) c.sub = sub; else delete c.sub;
            AppStorage.set("categories", c);
        },

        // «Обязательные платежи»: имена категорий трат (коммуналка, связь…), траты по которым не уменьшают «Можно в день»,
        // а учитываются в строке «Платежи» бюджета. Хранятся в categories.fixed = ["Коммуналка", ...].
        getFixedCats() {
            const c = AppStorage.get("categories", null);
            return c && Array.isArray(c.fixed) ? c.fixed.filter(x => typeof x === "string" && x) : [];
        },
        setFixedCats(list) {
            const c = Object.assign({}, this.getCategories());
            const uniq = Array.from(new Set((list || []).filter(x => typeof x === "string" && x)));
            if (uniq.length) c.fixed = uniq; else delete c.fixed;
            AppStorage.set("categories", c);
        },
        
        // Долги и цели
        

        // --- Скутер ---
        
        // Пробег (текущий и начальный)
        getScooter() { return AppStorage.get("scooter", { currentKm: 0, startKm: 0 }); },
        setScooter(s) { AppStorage.set("scooter", s); },
        
        // История обновлений пробега
        getMileageLog() { return AppStorage.get("mileage_log", []); },
        setMileageLog(l) { AppStorage.set("mileage_log", l); },
        
        // Заправки скутера
        getFuel() { return AppStorage.get("scooter_fuel", []); },
        setFuel(f) { AppStorage.set("scooter_fuel", f); },
        
        // Общие расходы на мойку/сервис (если понадобятся)
        getScooterExpenses() { return AppStorage.get("scooter_expenses", []); },
        setScooterExpenses(e) { AppStorage.set("scooter_expenses", e); },
        
        // Компоненты ТО (масло, фильтр и т.д.)
        getComponent(id) { return AppStorage.get("comp_" + id, { lastKm: 0, lastDate: "", intervalKm: 0, history: [] }); },
        setComponent(id, data) { AppStorage.set("comp_" + id, data); },
        
        // Официальные документы (техосмотр, налоги, страховка)
        getOfficial(id) { return AppStorage.get("official_" + id, { lastDate: "", nextDate: "", cost: 0, history: [] }); },
        setOfficial(id, data) { AppStorage.set("official_" + id, data); }
    };

    global.State = State;
})(window);