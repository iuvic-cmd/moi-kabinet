/* Справочник статей бюджета и плана. Сами названия лежат только на устройстве (budget_dict)
   и загружаются из файла — в коде их нет.
   Запись: { type: "in"|"out"|"live"|"save", title, also?: [другие названия], cat?: "категория расходов", link?: [...] } */
(function (g) {
    const KEY = "budget_dict", TYPES = ["in", "out", "live", "save"];
    const nk = x => String(x || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    const names = e => [e.title].concat(e.also || []).map(nk);
    const list = () => { const d = AppStorage.get(KEY, []); return Array.isArray(d) ? d : []; };
    const findIn = (arr, title) => arr.find(e => names(e).includes(nk(title)));
    // Добавляет записи; уже известные дополняет пустыми полями и новыми названиями
    function merge(base, add) {
        const out = JSON.parse(JSON.stringify(base));
        (add || []).forEach(e => {
            if (!e || !nk(e.title) || !TYPES.includes(e.type)) return;
            const old = out.find(o => names(o).some(n => names(e).includes(n)));
            if (!old) { out.push(JSON.parse(JSON.stringify(e))); return; }
            const also = [e.title].concat(e.also || []).filter(n => !names(old).includes(nk(n)));
            if (also.length) old.also = (old.also || []).concat(also);
            if (!old.cat && e.cat) old.cat = e.cat;
            if (!old.link && e.link) old.link = e.link;
        });
        return out;
    }
    // Все названия из конструктора и планов этого устройства
    function collect() {
        const found = [];
        Object.values(AppStorage.get("budget_own", {}) || {}).forEach(m => ((m && m.blocks) || []).forEach(b =>
            (b.items || []).forEach(it => found.push({ type: b.type, title: it.title, cat: it.cat || undefined }))));
        Object.values(AppStorage.get("plans", {}) || {}).forEach(p => ((p && p.sections) || []).forEach(s =>
            (s.tasks || []).forEach(t => found.push({ type: s.income ? "in" : s.fund ? "save" : s.living || /жизн/i.test(s.title) ? "live" : "out", title: t.title, link: t.link }))));
        return found;
    }
    // <option> для выбора: сначала статьи нужного типа; value — название
    function options(type) {
        const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
        return '<option value="">— выбрать из справочника —</option>' + list().slice()
            .sort((a, b) => (b.type === type) - (a.type === type) || a.title.localeCompare(b.title, "ru"))
            .map(e => `<option value="${esc(e.title)}">${esc(e.title)}</option>`).join("");
    }
    function load(file, done) {
        file.text().then(text => {
            const d = JSON.parse(text);
            const items = d && (d["cabinet.v1." + KEY] || d.items);
            if (!Array.isArray(items)) throw new Error("Это не файл справочника");
            AppStorage.set(KEY, merge(list(), items)); done(list().length);
        }).catch(e => alert("Не удалось загрузить: " + e.message));
    }
    function download() {
        const blob = new Blob([JSON.stringify({ _part: "plan", ["cabinet.v1." + KEY]: merge(list(), collect()) }, null, 1)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "spravochnik.json"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    g.Dict = { list, merge, collect, find: title => findIn(list(), title), findIn, options, load, download };
})(typeof window !== "undefined" ? window : globalThis);
