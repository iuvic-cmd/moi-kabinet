/**
 * data.js — импорт (CSV, XLSX, JSON), экспорт (CSV, XLSX, PDF, JSON), безопасность и копии.
 */
(function () {
    const P = Pages, esc = UI.esc, fmt = UI.fmt, D = UI.date;

    P.download = function (name, data, mime) {
        const url = URL.createObjectURL(new Blob([data], { type: mime })), a = document.createElement("a");
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    };

    /* ---------- Экспорт ---------- */
    function table() {
        const head = ["Дата", "Тип", "Сумма", "Валюта", "Счёт", "Куда", "Категория", "Подкатегория", "Комментарий"];
        return [head, ...State.getOps().slice().sort((a, b) => String(a.data).localeCompare(String(b.data)))
            .map(o => [o.data || "", o.tip, +o.summa || 0, Cab.walletCur(o.koshel), o.koshel || "", o.kuda || "", o.kat || "", o.pod || "", o.zametka || ""])];
    }
    function exportAs(fmtName) {
        const rows = table(), name = "operacii-" + D.local();
        if (rows.length < 2) return Notify.error("Операций пока нет");
        if (fmtName === "csv") P.download(name + ".csv", Cab.toCsv(rows), "text/csv;charset=utf-8");
        else if (fmtName === "xlsx") P.download(name + ".xlsx", Xlsx.write(rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        else P.download(name + ".json", JSON.stringify(rows.slice(1).map(r => Object.fromEntries(rows[0].map((k, i) => [k, r[i]]))), null, 2), "application/json");
    }

    /* ---------- Импорт ---------- */
    let imp = null; // {name, rows, map, wallet, affect, category, incomeCategory, items}
    const FIELDS = [["date", "Дата", /дата|date/i], ["amount", "Сумма (или расход)", /сумма|amount|расход|debit|списан/i], ["income", "Приход (если отдельная колонка)", /приход|зачисл|credit/i],
        ["type", "Тип (доход/расход)", /^тип|type/i], ["category", "Категория", /катег|category/i], ["note", "Комментарий", /коммент|назнач|опис|детал|note|desc/i]];

    async function readRows(file) {
        const buf = await file.arrayBuffer();
        if (/\.xlsx$/i.test(file.name)) return Xlsx.read(buf);
        if (/\.xls$/i.test(file.name)) throw new Error("Старый .xls не читается — сохраните как .xlsx или CSV");
        let text = new TextDecoder("utf-8").decode(buf);
        if (text.includes("\uFFFD")) text = new TextDecoder("windows-1251").decode(buf); // выписки банков часто в Windows-1251
        if (/\.json$/i.test(file.name) || /^\s*[\[{]/.test(text)) {
            let j = JSON.parse(text.replace(/^\uFEFF/, ""));
            if (!Array.isArray(j)) j = Array.isArray(j.operations) ? j.operations : Array.isArray(j.transactions) ? j.transactions : null;
            if (!j || !j.length || typeof j[0] !== "object") throw new Error("В JSON нужен список операций. Полную копию восстанавливайте в «Настройках»");
            const keys = [...new Set(j.flatMap(o => Object.keys(o || {})))];
            return [keys, ...j.map(o => keys.map(k => o && o[k] != null ? o[k] : ""))];
        }
        return Cab.parseCsv(text);
    }
    async function load(file) {
        if (file.size > 5 * 1024 * 1024) throw new Error("Файл больше 5 МБ — разделите его");
        const rows = await readRows(file);
        if (rows.length < 2) throw new Error("В файле нет строк с данными");
        const map = {};
        FIELDS.forEach(([k, , re]) => { const i = rows[0].findIndex((h, n) => re.test(String(h)) && !Object.values(map).includes(n)); if (i >= 0) map[k] = i; });
        const c = State.getCategories();
        imp = { name: file.name, rows, map, wallet: Object.keys(State.getWallets())[0], affect: false, category: c.expense.find(x => /проч/i.test(x)) || c.expense[0], incomeCategory: c.income.find(x => /проч/i.test(x)) || c.income[0], items: null };
    }
    function mapForm() {
        const cols = [["", "— нет —"], ...imp.rows[0].map((h, i) => [i, h || "Колонка " + (i + 1)])];
        P.form("Сопоставление колонок", [
            ...FIELDS.map(([k, label]) => ({ k, label, type: "select", opts: cols, value: imp.map[k] == null ? "" : imp.map[k] })),
            { k: "wallet", label: "Счёт", type: "select", opts: P.wallets(), value: imp.wallet },
            { k: "category", label: "Категория расходов по умолчанию", type: "select", opts: P.cats("expense"), value: imp.category },
            { k: "incomeCategory", label: "Категория доходов по умолчанию", type: "select", opts: P.cats("income"), value: imp.incomeCategory },
            { k: "affect", label: "Изменить остаток счёта (иначе — только в историю)", type: "check", value: imp.affect }
        ], v => {
            if (v.date === "" || (v.amount === "" && v.income === "")) throw new Error("Укажите колонки даты и суммы");
            FIELDS.forEach(([k]) => { imp.map[k] = v[k] === "" ? null : +v[k]; });
            Object.assign(imp, { wallet: v.wallet, affect: v.affect, category: v.category, incomeCategory: v.incomeCategory });
            imp.items = Cab.prepareImport(imp.rows.slice(1), imp.map, imp);
            imp.items.forEach(x => { x.take = !x.error && !x.dup; });
            return "Проверьте строки перед импортом";
        });
    }
    function preview() {
        const good = imp.items.filter(x => x.take), bad = imp.items.filter(x => x.error).length, dup = imp.items.filter(x => x.dup).length;
        return P.card("Предварительный просмотр: " + imp.name, `<div class="mut">Счёт «${esc(imp.wallet)}» · к импорту ${good.length} · дубликатов ${dup} · с ошибками ${bad}. Нажмите на строку, чтобы включить или исключить.</div>` +
            imp.items.slice(0, 200).map(x => x.error ? P.row("Строка " + x.line, x.error, "пропуск", null, "bad") :
                P.row((x.take ? "☑ " : "☐ ") + (x.note || x.category), `${P.date(x.date)} · ${x.category}${x.dup ? " · похоже на дубликат" : ""}`, (x.tip === "Трата" ? "−" : "+") + fmt(x.amount), () => { x.take = !x.take; P.render(); }, x.tip === "Доход" ? "ok" : "")).join("") +
            (imp.items.length > 200 ? `<div class="mut">Показаны первые 200 из ${imp.items.length}; остальные обрабатываются по тем же правилам.</div>` : "") +
            P.button(`✅ Импортировать ${good.length}`, () => {
                if (!good.length) return Notify.error("Нечего импортировать");
                if (!confirm(`Импортировать ${good.length} операций на «${imp.wallet}»?` + (imp.affect ? " Остаток счёта изменится." : " Остаток не изменится."))) return;
                if (!Backup.ensureSnapshot()) return;
                try { FinanceAPI.importOps(good, { wallet: imp.wallet, affect: imp.affect, source: imp.name }); imp = null; P.done("Импорт выполнен"); } catch (e) { P.fail(e); }
            }, "pri") + P.button("Изменить сопоставление", mapForm) + P.button("Отмена", () => { imp = null; P.render(); }));
    }
    P.add("data", el => {
        const done = Cab.list("cab_imports").slice().reverse();
        el.innerHTML = P.head("Импорт и экспорт", "Выписки банков: CSV или XLSX", "more") +
            (imp && imp.items ? preview() : P.card("Импорт", '<div class="mut" style="margin-bottom:6px">CSV, XLSX или JSON до 5 МБ. PDF-выписки не поддерживаются.</div><input class="field" type="file" id="impFile" accept=".csv,.xlsx,.json,.txt">')) +
            (done.length ? P.card("История импорта", done.map(i => P.row(i.source || "Файл", `${new Date(i.at).toLocaleString("ru-RU")} · ${i.wallet} · ${i.affect ? "с изменением остатка" : "только история"} · нажмите для отмены`, String(i.count), () => {
                if (!confirm("Отменить этот импорт? Операции будут удалены.")) return;
                try { FinanceAPI.undoImport(i.id); P.done("Импорт отменён"); } catch (e) { P.fail(e); }
            })).join("")) : "") +
            P.card("Экспорт всех операций", P.button("CSV", () => exportAs("csv")) + P.button("Excel (XLSX)", () => exportAs("xlsx")) + P.button("JSON", () => exportAs("json")) +
                P.button("PDF (через печать)", () => { location.hash = "print"; }));
        const f = document.getElementById("impFile");
        if (f) f.onchange = () => { if (f.files[0]) load(f.files[0]).then(mapForm).catch(P.fail); };
    });
    P.add("print", el => {
        const rows = table();
        el.innerHTML = `<div class="noprint"><a class="back" href="#data">← Назад</a>${P.button("🖨 Печать / сохранить в PDF", () => window.print(), "pri")}</div><h1>Операции на ${P.date(D.local())}</h1>` +
            `<div class="tbl"><table>${rows.map(r => `<tr>${[0, 1, 2, 3, 4, 6, 8].map(i => `<td>${esc(r[i])}</td>`).join("")}</tr>`).join("")}</table></div>`;
    });

    /* ---------- Безопасность ---------- */
    P.add("security", el => {
        const l = Lock.info(), on = !!(l && l.hash);
        const setPass = () => P.form(on ? "Сменить пароль" : "Включить пароль", [
            ...(on ? [{ k: "old", label: "Текущий пароль", type: "password" }] : []),
            { k: "a", label: "Новый пароль (от 6 символов)", type: "password" }, { k: "b", label: "Повторите пароль", type: "password" }
        ], async v => {
            if (on && !await Lock.check(v.old)) throw new Error("Неверный текущий пароль");
            if (v.a !== v.b) throw new Error("Пароли не совпадают");
            await Lock.setPassword(v.a, l && l.auto);
            return "Пароль сохранён";
        });
        const asPassword = (title, then) => P.form(title, [{ k: "p", label: "Пароль", type: "password" }], async v => { if (!await Lock.check(v.p)) throw new Error("Неверный пароль"); then(); });
        el.innerHTML = P.head("Безопасность и копии", "Приложение только для владельца", "more") +
            P.card("Вход", `<div class="mut">${on ? "Пароль включён" + (l.bio ? " · биометрия включена" : "") : "Пароль не задан"}. Забытый пароль восстановить нельзя.</div>` +
                P.button(on ? "Сменить пароль" : "🔐 Включить пароль", setPass, "pri") +
                (on ? (l.bio ? P.button("Выключить биометрию", () => asPassword("Выключить биометрию", () => Lock.disableBio())) :
                        P.button("👆 Включить биометрию", () => Lock.enableBio().then(() => P.done("Биометрия включена")).catch(e => Notify.error("Биометрия недоступна: " + e.message)))) +
                    P.button("Автоблокировка: " + (l.auto ? "через " + l.auto + " мин" : "выключена"), () => asPassword("Изменить автоблокировку", () => {
                        const next = [1, 5, 15, 30, 0]; Lock.setAuto(next[(next.indexOf(+l.auto) + 1) % next.length]);
                    })) + P.button("Заблокировать сейчас", () => Lock.now()) + P.button("Выключить пароль", () => asPassword("Выключить пароль", () => Lock.disable()), "del") : "")) +
            P.card("Зашифрованная копия", '<div class="mut">Все данные и файлы документов, AES-256. Без пароля копии открыть её нельзя.</div>' +
                P.button("⬇️ Создать копию", () => P.form("Зашифрованная копия", [{ k: "a", label: "Пароль копии (от 8 символов)", type: "password" }, { k: "b", label: "Повторите", type: "password" }], async v => {
                    if (v.a.length < 8) throw new Error("Пароль — не короче 8 символов");
                    if (v.a !== v.b) throw new Error("Пароли не совпадают");
                    P.download("moi-kabinet-" + D.local() + ".mycab", await Vault.backup(v.a), "application/octet-stream");
                    Backup.mark(); return "Копия скачана";
                }), "pri") +
                P.button("⬆️ Восстановить из копии", () => P.form("Восстановление", [{ k: "file", label: "Файл .mycab", type: "file", accept: ".mycab,application/octet-stream" }, { k: "p", label: "Пароль копии", type: "password" }], async v => {
                    if (!v.file) throw new Error("Выберите файл");
                    if (!confirm("Текущие данные будут заменены данными из копии. Документы из копии добавятся, имеющиеся останутся. Продолжить?")) return false;
                    if (!await Vault.restore(await v.file.text(), v.p)) return false;
                    location.hash = "home"; location.reload(); return false;
                }))) +
            '<div class="card mut">Пароль закрывает вход в приложение, но сама база в памяти браузера не зашифрована — защитите телефон своим кодом блокировки. Банковские пароли, PIN и CVV приложение не запрашивает: не вносите их в заметки.</div>';
    });
})();
