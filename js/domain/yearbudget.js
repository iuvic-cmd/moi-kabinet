/* Годовой бюджет 2027 («финансовый ориентир»): расчёт «сколько можно потратить сегодня».
   Хранится в budget_own["2027-MM"] (блоки in/out/live/save), поэтому правится в «Конструкторе бюджета».
   Лимит дня считается по блоку «Траты на жизнь» (кроме строк с fx — они оплачиваются отдельно). */
(function (g) {
  const YEAR = 2027;
  const ymOf = i => YEAR + "-" + String(i + 1).padStart(2, "0");
  const load = () => { const d = AppStorage.get("budget_own", {}); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; };
  const isYb = ym => { const d = load()[ym]; return !!(d && d.blocks && d.blocks.some(b => b.type === "live")); };
  const sum = (b, f) => b.items.reduce((s, it) => s + (f && !f(it) ? 0 : (+it.plan || 0)), 0);
  // Подушка по плану с января: копим строки «save», в дефицитные месяцы берём d.take (не больше, чем накоплено)
  function cushion(all, ym) {
    const r = { saved: 0, used: 0, taken: 0, bal: 0 };
    Object.keys(all).filter(k => k.slice(0, 4) === ym.slice(0, 4) && k <= ym && all[k] && all[k].blocks).sort().forEach(k => {
      const s = all[k].blocks.filter(b => b.type === "save").reduce((a, b) => a + sum(b), 0);
      r.saved += s; r.bal += s;
      const u = Math.min(Math.max(0, +all[k].take || 0), r.bal);
      r.bal = Math.round((r.bal - u) * 100) / 100; r.taken += u;
      if (k === ym) r.used = u;
    });
    return r;
  }
  // Строка «Зарплата» в доходах берётся из «Учёта», а не вводится руками: сколько за прошлый месяц
  // приходит в этом месяце = ещё не получено + получено с 1-го числа (без налога и того, что пришло раньше).
  // Только наступившие месяцы, за которые есть смены. Возвращает копию: сохранённый бюджет не меняется.
  // Доля налога — по последнему закрытому месяцу до prev (налог удержан, к получению 0). Нет такого — 0.
  function taxRate(prev) {
    for (let i = 1; i <= 6; i++) {
      const s = Calc.salary(UI.date.shift(prev + "-01", -i).slice(0, 7));
      if (s.accrued > 0 && s.tax > 0 && !(s.due > 0)) return s.tax / s.accrued;
    }
    return 0;
  }
  function view(ym, blocks) {
    if (ym > UI.date.month()) return blocks;
    const prev = UI.date.shift(ym + "-01", -1).slice(0, 7), sal = Calc.salary(prev);
    if (!(sal.accrued > 0)) return blocks;
    const r2 = v => Math.round(v * 100) / 100;
    const got = r2(Calc.salaryReceipts(prev).filter(o => String(o.data || o.date || "").slice(0, 10) >= ym + "-01").reduce((a, o) => a + (+o.summa || 0), 0));
    // Ещё не удержанный ожидаемый налог вычитается из остатка к получению
    const rate = taxRate(prev), left = r2(Math.max(0, sal.due - Math.max(0, sal.accrued * rate - (sal.tax || 0))));
    const note = rate ? "из «Учёта», минус налог ≈" + UI.fmt(Math.round(rate * 1000) / 10) + "%" : "из «Учёта»";
    let first = true;
    return blocks.map(b => b.type !== "in" ? b : Object.assign({}, b, { items: b.items.map(it => {
      if (!/зарплат/i.test(it.title)) return it;
      const plan = first ? r2(left + got) : 0, fact = first ? got : 0; first = false;
      return Object.assign({}, it, { plan, fact: fact || "", done: plan > 0 && fact >= plan, work: note });
    }) }));
  }
  function totals(ym) {
    const d = load()[ym]; if (!d) return null;
    const t = { in: 0, out: 0, live: 0, save: 0, liveCap: 0 };
    view(ym, d.blocks).forEach(b => { t[b.type] += sum(b); if (b.type === "live") t.liveCap += sum(b, it => !it.fx); });
    t.take = cushion(load(), ym).used;
    t.free = t.in - t.out - t.live - t.save + t.take;
    return t;
  }
  // Какие категории трат относятся к строке «жизни»: по названию строки и категории.
  // Порядок важен: «Бензин Scenic» не должен попасть в бензин мопеда. «Категория» в конструкторе главнее.
  const LINES = [
    [/продукт/, /продукт/], [/scenic|сч[её]?ник/, /scenic|сч[её]?ник/], [/бензин мопед/, /топливо|^🏍️?скутер$/],
    [/парковк|мойк/, /скутер.*(мойка|парковка)/], [/мопед.*(то|расход)/, /скутер:/], [/личн|обед|кофе|стрижк/, /обед|кофе|кафе|стрижк|карманн/],
    [/транспорт/, /транспорт/], [/питом/, /питом/], [/хими|дом/, /хими|жиль/], [/здоров/, /здоров/], [/родн/, /мэмика|родн/]
  ];
  const PRAISE = ["Так держать, кошелёк дышит 😌", "Молодец! Бюджет тобой гордится 👏", "Вот это дисциплина. Хоть в учебник 📘", "Экономия — твой талант 💪"];
  const SCOLD = ["Эй! Мы же договорились 😠", "Ну и куда это годится? 🤨", "Кошелёк плачет, а ты где-то гуляешь 😤", "Бюджет — не рекомендация, а закон! 👮"];
  // Реакция на лимиты: ругает за перебор по строке, предупреждает, когда строка почти кончилась, иначе хвалит
  function mood(list, over, day) {
    const f = v => UI.fmt(Math.round(v)), k = (+day.slice(8, 10) + list.length) % 4;
    if (over.length) return { lvl: "bad", msg: SCOLD[k] + " Перебор: " + over.map(r => r.title + " на " + f(-r.left)).join(", ") + "." };
    // строка, потраченная ровно в ноль разовым платежом в прошлые дни, каждый день не напоминает
    const near = list.filter(r => r.plan > 0 && r.spent >= r.plan * 0.8 && (r.left > 0 || r.today > 0));
    if (near.length) return { lvl: "warn", msg: "⚠️ Притормози: " + near.map(r => r.title + " — осталось " + f(r.left)).join(", ") + "." };
    return { lvl: "good", msg: PRAISE[k] };
  }
  // Лимиты месяца по строкам «жизни»: сколько заложено, потрачено и осталось.
  // Строки с галочкой «платится отдельно» (fx) и обязательные категории сюда не входят.
  function limits(ym, day) {
    ym = ym || UI.date.month(); day = day || UI.date.local();
    if (!isYb(ym)) return null;
    const items = view(ym, load()[ym].blocks).filter(b => b.type === "live").flatMap(b => b.items).filter(it => !it.fx);
    const rows = items.map(it => ({ it, title: it.title, plan: +it.plan || 0, spent: 0, today: 0 }));
    const other = { title: "Вне строк", plan: 0, spent: 0, today: 0 };
    const key = s => String(s || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    const find = o => {
      const linked = rows.find(r => (r.it.op != null && r.it.op === o.id) || (r.it.cat && key(r.it.cat) === key(o.kat)));
      if (linked) return linked;
      const kat = String(o.kat).toLowerCase();
      for (const [title, cat] of LINES) if (cat.test(kat)) { const r = rows.find(x => title.test(x.title.toLowerCase())); if (r) return r; }
      return other;
    };
    const fixed = new Set(State.getFixedCats()), sys = ["💳 Проценты по кредиткам", "🏛 Проценты по кредитам", "🥇 Проценты по ломбарду"];
    (State.getOps() || []).forEach(o => {
      if (!o || typeof o !== "object") return;
      let a = 0;
      if (o.tip === "Трата") a = Math.abs(+(o.baz != null ? o.baz : o.summa) || 0);
      else if (o.tip === "Кредитка" && o.napr === "покупка") a = Math.abs(+o.summa || 0);
      else return;
      const ds = String(o.data || o.date || "").trim().replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4}).*/, (_, d, m, y) => y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0")).slice(0, 10);
      const bm = /^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm : ds.slice(0, 7);
      if (bm !== ym || !o.kat || sys.includes(o.kat) || fixed.has(o.kat)) return;
      const r = find(o); r.spent += a; if (ds === day) r.today += a;
    });
    const r2 = v => Math.round(v * 100) / 100;
    const list = rows.concat(other).filter(r => r.plan > 0 || r.spent > 0)
      .map(r => ({ title: r.title, plan: r2(r.plan), spent: r2(r.spent), today: r2(r.today), left: r2(r.plan - r.spent) }));
    const sum = k => r2(list.reduce((a, r) => a + r[k], 0)), over = list.filter(r => r.left < -0.005);
    return { list, cap: sum("plan"), spent: sum("spent"), today: sum("today"), left: sum("left"), over, ...mood(list, over, day) };
  }
  // Карточка лимитов — одна и та же на «Сегодня» и в «Бюджете»
  function limitsRows(L) {
    const f = v => UI.fmt(Math.round(v));
    const rows = L.list.map(r => {
      const over = r.left < -0.005, pct = r.plan > 0 ? Math.min(100, Math.round(r.spent / r.plan * 100)) : 100;
      const col = over ? "var(--red)" : pct >= 80 ? "var(--orange)" : "var(--green)";
      return `<div style="padding:7px 0;border-top:1px solid var(--border)"><div style="display:flex;justify-content:space-between;gap:10px;font-size:14px"><span>${UI.esc(r.title)}</span><b style="white-space:nowrap${over ? ";color:var(--red)" : ""}">${over ? "перебор " + f(-r.left) : "осталось " + f(r.left)}</b></div>
        <div style="height:5px;border-radius:3px;background:var(--border);overflow:hidden;margin:4px 0"><div style="height:100%;width:${pct}%;background:${col}"></div></div>
        <div style="color:var(--text-dim);font-size:12px">потрачено ${f(r.spent)} из ${f(r.plan)}${r.today ? " · сегодня " + f(r.today) : ""}</div></div>`;
    }).join("");
    const mc = L.lvl === "bad" ? "var(--red)" : L.lvl === "warn" ? "var(--orange)" : "var(--green)";
    return `<div style="padding:9px 12px;margin:0 0 8px;border-radius:12px;background:var(--bg);border:1px solid ${mc};font-size:14px;line-height:1.4">${UI.esc(L.msg)}</div>` + rows + `<div style="padding-top:8px;border-top:1px solid var(--border);font-size:13px;color:var(--text-dim)">Всего потрачено ${f(L.spent)} из ${f(L.cap)} · сегодня ${f(L.today)}</div>`;
  }
  // ЕДИНОЕ ПРАВИЛО для всех экранов: ещё придёт − ещё не оплачено − ещё на жизнь = останется / не хватает.
  // Строка считается по остатку (план − факт), с галочкой — 0. Зарплата — не сумма из бюджета, а то,
  // что по «Учёту» ещё не получено за прошлый месяц. Деньги на счетах не учитываются.
  // auto — строки, оплаченные в других разделах (Plan.mirror).
  function balance(ym, auto) {
    const d = load()[ym]; if (!d || !d.blocks) return null;
    auto = auto || new Set();
    const r2 = v => Math.round(v * 100) / 100, n = v => +v || 0;
    const spent = Calc.spentTree(ym, true) || {}, key = s => String(s).toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    // Частичные платежи по долгу / кредиту / карте: берём из привязки той же строки в плане месяца
    const paid = {}, P = (AppStorage.get("plans", {}) || {})[ym];
    if (P && g.Plan) {
      const V = Plan.budgetView(P, Calc.spentTree(ym, true) || {}, Calc.instSpent(ym));
      P.sections.forEach(s => s.tasks.forEach(t => {
        const r = t.bid && V.pay.find(x => x.id === t.id);
        if (r && r.links.some(l => l.k)) paid[t.bid] = r.spent;
      }));
    }
    const due = [], lifeList = [], otherList = []; let living = 0, other = 0, salary = 0, fromWork = "";
    view(ym, d.blocks).forEach(b => b.items.forEach(it => {
      if (it.work) fromWork = it.work;
      if (b.type === "save" || it.done || auto.has(it.id)) return;
      const k = it.cat && b.type !== "in" && Object.keys(spent).find(c => key(c) === key(it.cat));
      const rest = r2(Math.max(0, n(it.plan) - Math.max(k ? n(spent[k].sum) : n(it.fact), b.type === "out" ? n(paid[it.id]) : 0)));
      if (!rest) return;
      if (it.work) salary = r2(salary + rest);
      else if (b.type === "in") { other += rest; otherList.push({ title: it.title, sum: rest }); }
      else if (b.type === "out" || it.fx) due.push({ title: it.title, sum: rest });
      else { living += rest; lifeList.push({ title: it.title, sum: rest }); }
    }));
    const unpaid = r2(due.reduce((a, x) => a + x.sum, 0)), income = r2(salary + other);
    const prev = UI.date.shift(ym + "-01", -1).slice(0, 7), S = Calc.salary(prev);
    return { lifeList, otherList, sal: { accrued: S.accrued, received: S.received, withheld: S.tax || 0, due: S.due }, due, unpaid, living: r2(living), salary, fromWork, other: r2(other), income, gap: r2(income - unpaid - living) };
  }
  // Одинаковые строки итога для главной, «Бюджета» и конструктора
  // Каждая строка раскрывается по нажатию и показывает, из чего сложилась сумма.
  // Раскрывающаяся строка для «Плана месяца»: items — [название, значение]
  function fold(title, value, items, cls, sub) {
    const rows = items.map(([t, v]) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0 5px 12px;font-size:13px"><span class="mut">${UI.esc(t)}</span><span style="white-space:nowrap">${v}</span></div>`).join("");
    return `<style>.bal>summary::-webkit-details-marker{display:none}</style><details class="bal" style="border-top:1px solid var(--border)"><summary class="row" style="border:0;cursor:pointer;list-style:none"><div>${title} <span class="mut">▾</span>${sub ? `<div class="mut">${sub}</div>` : ""}</div><b class="${cls || ""}">${value}</b></summary><div style="padding-bottom:8px">${rows || '<div class="mut" style="padding-left:12px">Пусто</div>'}</div></details>`;
  }
  function balanceRows(B) {
    const esc = UI.esc, f = v => UI.fmt(Math.round(v * 100) / 100), bad = B.gap < 0;
    const item = (t, v) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0 5px 12px;font-size:13px"><span class="mut">${t}</span><span style="white-space:nowrap">${v}</span></div>`;
    const list = a => a.length ? a.map(x => item(esc(x.title), f(x.sum))).join("") : item("Пусто", "");
    const line = (t, sub, v, body) => `<details class="bal" style="border-top:1px solid var(--border)"><summary class="row" style="border:0;cursor:pointer;list-style:none"><div>${t} <span class="mut">▾</span>${sub ? `<div class="mut">${sub}</div>` : ""}</div><b>${v}</b></summary><div style="padding-bottom:8px">${body}</div></details>`;
    const S = B.sal, tax = B.fromWork ? Math.max(0, S.due - B.salary) : 0;
    const income = (B.fromWork ? item("Начислено за прошлый месяц", f(S.accrued)) + item("Уже получено", "−" + f(S.received)) +
      (S.withheld ? item("Налог удержан", "−" + f(S.withheld)) : "") + (tax ? item("Ожидаемый налог (оценка)", "−" + f(tax)) : "") +
      item("Зарплата ещё придёт", f(B.salary)) : "") + list(B.otherList);
    return `<style>.bal>summary::-webkit-details-marker{display:none}</style>` +
      line("Не оплачено", "", f(B.unpaid), list(B.due)) +
      line("Ещё на жизнь", "", f(B.living), list(B.lifeList)) +
      line("Ещё придёт", B.fromWork ? `зарплата ${f(B.salary)} + прочее ${f(B.other)}` : "по бюджету", f(B.income), income) +
      line(`<b>${bad ? "Не хватает" : "Останется"}</b>`, "без денег на счетах", `<span style="color:var(${bad ? "--red" : "--green"})">${f(Math.abs(B.gap))}</span>`,
        item("Ещё придёт", f(B.income)) + item("Не оплачено", "−" + f(B.unpaid)) + item("Ещё на жизнь", "−" + f(B.living)) + item("Итого", (bad ? "−" : "") + f(Math.abs(B.gap))));
  }
  g.YB = { fold, view, balance, balanceRows, YEAR, isYb, totals, cushion, limits, limitsRows, ymOf };
})(window);
