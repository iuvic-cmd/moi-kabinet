/**
 * ui.js — Утилиты (DOM, числа, даты).
 */
(function (global) {
    const UI = {
        // Быстрый поиск элемента
        $(id) { return document.getElementById(id); },
        
        // Безопасный текст (защита от XSS)
        esc(s) {
            return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
                "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
            }[c]));
        },

        // Надежный парсинг чисел (понимает запятые и пробелы)
        num(v) {
            if (typeof v === "number") return isFinite(v) ? v : 0;
            const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/[−–—]/g, "-").replace(",", "."));
            return isFinite(n) ? n : 0;
        },

        // Округление до копеек
        r2(x) { return Math.round(x * 100) / 100; },

        // Работа с датами
        date: {
            // YYYY-MM-DD (локальное время)
            local(d) {
                const date = d ? new Date(d) : new Date();
                return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().split("T")[0];
            },
            // Строка "дд.мм.гггг"
            ru(ds) {
                if (!ds) return "";
                return String(ds).split("-").reverse().join(".");
            },
            // YYYY-MM (текущий месяц)
            month() {
                const d = new Date();
                return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
            },
            // Сдвиг месяца: shift("2026-11", -1) -> "2026-10"
            shift(ym, n) {
                const [y, m] = String(ym).split("-").map(Number), t = new Date(y, m - 1 + n, 1);
                return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0");
            },
            // Сколько дней в месяце "ГГГГ-ММ"
            daysIn(ym) { const [y, m] = String(ym).split("-").map(Number); return new Date(y, m, 0).getDate(); },
            // Разница в днях между двумя датами ГГГГ-ММ-ДД
            diff(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000); },
            // Дата ГГГГ-ММ-ДД плюс n дней
            add(ds, n) { const d = new Date(ds + "T12:00:00"); d.setDate(d.getDate() + n); return UI.date.local(d); },
            // Дата из поля формы -> «ГГГГ-ММ-ДД ЧЧ:ММ» (время — текущее); для пустой и сегодняшней даты null
            stamp(d) {
                if (typeof d !== "string" || !d || d === UI.date.local()) return null;
                const n = new Date(), p = v => String(v).padStart(2, "0");
                return d + " " + p(n.getHours()) + ":" + p(n.getMinutes());
            },
            // Нормализация любой даты (ISO, timestamp, ru)
            norm(v) {
                if (v == null || v === "") return "";
                if (typeof v === "number") return this.local(v);
                const s = String(v).trim();
                let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (m) return m[0];
                m = s.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})/);
                if (m) return `${m[3]}-${String(m[2]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
                const d = new Date(s);
                return isNaN(d) ? "" : this.local(d);
            }
        },
        
        // ---- Лог заказов («Сегодня» и «Учёт») ----
        // Название записи: «Рейс N» по порядку рейсов за день; прочие добавления не нумеруются
        logName(day, e) {
            if (!e.trip) return "Добавление";
            return "Рейс " + (day.filter(x => x.trip).indexOf(e) + 1);
        },
        logTime(e) {
            const m = String(e.time || "").match(/(\d{1,2}:\d{2})(?::\d{2})?(\s?[AP]M)?/i);
            return m ? m[1] + (m[2] || "") : "";
        },
        // Текст для вопроса перед удалением: видно, какая именно запись пропадёт
        logAsk(day, e) {
            return `Удалить: ${UI.logName(day, e)} ${UI.logTime(e)} (🌙 ${e.addedNight || 0}, 📦 ${e.addedAp || 0})?`;
        },
        // day — все записи одной даты по порядку; del — имя функции удаления на странице
        logRows(day, del) {
            const cell = (v, icon) => `<span class="ol-num${v ? "" : " ol-zero"}">${icon} ${+v || 0}</span>`;
            return day.map(e => `<div class="ol-row"><span class="ol-name">${UI.logName(day, e)}<small>${UI.esc(UI.logTime(e))}</small></span>` +
                cell(e.addedNight, "🌙") + cell(e.addedAp, "📦") +
                `<button class="ol-del" aria-label="Удалить" data-id="${UI.esc(e.id)}" onclick="${del}(this.dataset.id)">🗑</button></div>`).join("");
        },
        // Кнопки удаления скрыты, пока не нажато «Изменить»
        logEditButton() { return `<button type="button" class="ol-edit" onclick="this.closest('.olog').classList.toggle('editing')"></button>`; },

        MONTHS: ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"],
        // Варианты «В план месяца» для формы операции: [значение, подпись]; extra — уже выбранный месяц (если вне диапазона)
        planMonthOptions(extra) {
            const d = new Date(), r = [];
            for (let k = -1; k <= 2; k++) r.push(UI.date.shift(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), k));
            if (extra && !r.includes(extra)) r.push(extra);
            return [["", "Авто (по дате операции)"]].concat(r.map(v => [v, v + " · " + UI.MONTHS[+v.slice(5, 7) - 1]]));
        },
        // Форматирование чисел для вывода
        fmt(x) {
            return (+x || 0).toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        }
    };

    global.UI = UI;

    // Офлайн-режим: регистрируем сервисный работник на любой странице
    // (start_url = today.html, раньше он ставился только при заходе на index.html)
    if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("./sw.js").catch(err => console.warn("SW:", err));
        });
    }
})(window);