/**
 * selectors.js — единые расчёты для всех страниц (Calc).
 * Страницы ничего не считают сами: берут цифры отсюда, поэтому не расходятся.
 * Читает через State / AppStorage; пишет только setSalaryClosed.
 */
(function (global) {
    const num = v => Number(v) || 0;
    const sumBy = (a, f) => a.reduce((s, x) => s + f(x), 0);
    const catHas = (o, w) => String(o.cat || "").includes(w);

    // Операция журнала -> { date, kind: expense|income, cat, amount } или null (переводы, долги, цели и т.д. не считаются)
    function normOp(o) {
        if (!o || typeof o !== "object") return null;
        const date = String(o.data || o.date || "").slice(0, 10);
        const base = num(o.baz != null ? o.baz : o.summa);
        switch (o.tip) {
            case "Трата": return { date, kind: "expense", cat: o.kat, sub: o.pod || "", amount: base };
            case "Доход": return { date, kind: "income", cat: o.kat, sub: o.pod || "", amount: base };
            case "Кредитка":
                if (o.napr === "покупка") return { date, kind: "expense", cat: o.kat, sub: o.pod || "", amount: num(o.summa) };
                if (o.napr === "проценты") return { date, kind: "expense", cat: "💳 Проценты по кредиткам", amount: num(o.summa) };
                return null;
            case "Кредит":
            case "Ломбард":
                return o.napr === "платёж" && num(o.proc) > 0
                    ? { date, kind: "expense", cat: o.tip === "Кредит" ? "🏛 Проценты по кредитам" : "🥇 Проценты по ломбарду", amount: num(o.proc) }
                    : null;
            default: return null;
        }
    }
    const isExpense = o => !!o && o.kind === "expense";
    // Прочие доходы. «Зарплата» исключена: она учтена по дням, а получение — отдельная сущность (см. salary)
    // Взнос в общий котёл (план → «Зачислить в кошелёк котла») — это деньги котла, а не ваш доход: в сводки и «прочие доходы» он не входит.
    // Старое написание категории («комунальных») тоже учитывается.
    const POT_INCOME_RE = /^перевод для ком+унальных$/i;
    const isIncome = o => !!o && o.kind === "income" && !String(o.cat || "").includes("Зарплата") && !POT_INCOME_RE.test(String(o.cat || "").trim());
    const ops = () => State.getOps().map(normOp).filter(Boolean);

    // Зарплата за месяц. Платят дважды: период 1 = дни 1–15, период 2 = 16-е – конец месяца.
    // Сначала приходит карта, потом наличные; налог = недостающая разница (начислено − получено), когда период закрыт.
    // Получение = операция «Доход» с ref {t:"salary", ym, p, kind:"card"|"cash"}; старые записи без p распределяются по периодам по порядку.
    const salaryReceipts = ym => State.getOps()
        .filter(o => o.tip === "Доход" && o.ref && o.ref.t === "salary" && o.ref.ym === ym)
        .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const r2n = x => Math.round(x * 100) / 100;
    const pcKey = (ym, p) => ym + "-" + p;
    const salaryPeriodsClosed = () => AppStorage.get("salary_pc", {}) || {};
    function salary(ym) {
        const days = State.getDays() || {}, dim = UI.date.daysIn(ym), today = UI.date.local();
        const acc = [0, 0, 0];
        Object.keys(days).filter(k => k.startsWith(ym)).forEach(k => { acc[+k.slice(8, 10) <= 15 ? 1 : 2] += num(days[k].total); });
        const rec = salaryReceipts(ym), tagged = [0, 0, 0], card = [0, 0, 0], cash = [0, 0, 0];
        let legacy = 0;
        rec.forEach(o => {
            const p = +(o.ref && o.ref.p), s = num(o.summa);
            if (p === 1 || p === 2) {
                tagged[p] += s;
                if (o.ref.kind === "card") card[p] += s; else if (o.ref.kind === "cash") cash[p] += s;
            } else legacy += s;
        });
        // Старые получения без периода: сначала закрывают 1-й период, остаток идёт на 2-й
        const lg = [0, 0, 0], need1 = Math.max(0, acc[1] - tagged[1]);
        lg[1] = Math.min(legacy, need1); lg[2] = legacy - lg[1];
        const monthClosed = !!((AppStorage.get("salary_closed", {}) || {})[ym]), pc = salaryPeriodsClosed();
        const periods = [1, 2].map(p => {
            const accrued = r2n(acc[p]), received = r2n(tagged[p] + lg[p]);
            const closedMark = !!pc[pcKey(ym, p)], closed = closedMark || monthClosed;
            const to = p === 1 ? 15 : dim, end = ym + "-" + String(to).padStart(2, "0");
            return {
                p, from: p === 1 ? 1 : 16, to, accrued, received, card: r2n(card[p]), cash: r2n(cash[p]),
                closed, closedMark, ended: today > end,
                tax: closedMark ? Math.max(0, r2n(accrued - received)) : 0,   // удержано: то, что не досчитались при закрытии периода
                due: closed ? 0 : Math.max(0, r2n(accrued - received))
            };
        });
        const sum = f => r2n(periods.reduce((t, x) => t + f(x), 0));
        return { accrued: sum(x => x.accrued), received: sum(x => x.received), closed: monthClosed, due: sum(x => x.due), tax: sum(x => x.tax), periods };
    }
    function setSalaryClosed(ym, v) {
        const m = AppStorage.get("salary_closed", {}) || {};
        if (v) m[ym] = true; else delete m[ym];
        AppStorage.set("salary_closed", m);
    }
    // Закрыть период (остаток до начисленного считается налогом) или открыть снова
    function setSalaryPeriodClosed(ym, p, v) {
        const m = salaryPeriodsClosed(), k = pcKey(ym, p);
        if (v) m[k] = true; else delete m[k];
        AppStorage.set("salary_pc", m);
    }

    // Всё за месяц ym ("ГГГГ-ММ")
    function month(ym) {
        const days = State.getDays() || {};
        const dayKeys = Object.keys(days).filter(k => k.startsWith(ym)).sort();
        let sal = 0, orders = 0, workDays = 0, night = 0, ap = 0;
        dayKeys.forEach(k => {
            const r = days[k], n = num(r.night), a = num(r.ap), t = num(r.total);
            sal += t; night += n; ap += a; orders += n + a;
            if (n + a > 0 || t > 0) workDays++;
        });
        const mOps = ops().filter(o => o.date.startsWith(ym));
        const expenseOps = mOps.filter(isExpense);
        const incomeOps = mOps.filter(isIncome);
        const sumAbs = list => sumBy(list, o => Math.abs(num(o.amount)));
        const expenses = sumAbs(expenseOps), income = sumAbs(incomeOps);

        // Топливо берём из журнала заправок, если его нет — из расходов категории «Топливо»
        const fuels = State.getFuel().filter(f => String(f.date || "").startsWith(ym));
        const fuelFromLog = sumBy(fuels, f => num(f.total != null ? f.total : f.amount));
        const fuelCost = fuelFromLog > 0 ? fuelFromLog : sumAbs(expenseOps.filter(o => catHas(o, "Топливо")));
        // «Топливо (Скутер)» тоже содержит слово «Скутер» — исключаем, чтобы не считать дважды
        const scooterNonFuel = expenseOps.filter(o => catHas(o, "Скутер") && !catHas(o, "Топливо"));
        const maintCost = sumAbs(scooterNonFuel);
        const washCost = sumAbs(scooterNonFuel.filter(o => /мойк/i.test(String(o.cat || ""))));
        const parkCost = sumAbs(scooterNonFuel.filter(o => /парков/i.test(String(o.cat || ""))));
        const sr = salary(ym);
        return {
            ym, dayKeys, salary: sal, totalOrders: orders, workDays, nightSum: night, apSum: ap,
            expenseOps, incomeOps, expenses, income, net: sal + income - expenses,
            fuels, fuelCost, maintCost, washCost, parkCost, serviceCost: maintCost - washCost - parkCost,
            salaryReceived: sr.received, salaryDue: sr.due, salaryTax: sr.tax,
            netAfterTax: sal + income - expenses - sr.tax
        };
    }

    // Пройденные км по датам. Новые записи: trip; прежние: км за день (меньше стартового показания) или показание одометра.
    function kmDeltas() {
        const sc = State.getScooter() || {}, startKm = num(sc.startKm), out = [];
        const log = State.getMileageLog()
            .map(e => ({ date: String(e.date || ""), km: num(e.km), trip: e.trip != null ? num(e.trip) : null }))
            .filter(e => e.date);
        let odoL = startKm;
        log.filter(e => e.trip == null && e.km > 0).sort((a, b) => a.date.localeCompare(b.date)).forEach(e => {
            let d;
            if (e.km >= startKm) { d = Math.max(0, e.km - odoL); odoL = Math.max(odoL, e.km); }
            else { d = e.km; odoL += e.km; }
            out.push({ date: e.date, km: d });
        });
        log.filter(e => e.trip != null).forEach(e => out.push({ date: e.date, km: e.trip }));
        return out;
    }

    // Скутер за месяц: цена литра, пробег, расход, стоимость км. M — результат month(ym), если уже есть.
    function scooter(ym, M) {
        M = M || month(ym);
        const sc = State.getScooter() || {};
        const liters = sumBy(M.fuels, f => num(f.liters));
        const monthKm = sumBy(kmDeltas().filter(d => d.date.startsWith(ym)), d => d.km);
        const kmIsMonthly = monthKm > 0;
        return {
            liters,
            price: liters > 0 ? M.fuelCost / liters : 0,
            km: kmIsMonthly ? monthKm : Math.max(num(sc.currentKm) - num(sc.startKm), 0),
            kmIsMonthly,
            cons: kmIsMonthly ? liters / monthKm * 100 : 0,
            costKm: kmIsMonthly ? M.fuelCost / monthKm : 0
        };
    }


    // ===== Из «Плана»: общие функции (раньше жили в plan.html) =====
    const curYm = () => UI.date.month();
    const pnum = v => parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")) || 0;
    const isAuto = t => !!t.src && t.src !== "manual";
  // Приводим дату к YYYY-MM-DD (поддерживает и DD.MM.YYYY)
  function normDate(v) {
    const s = String(v || "").trim();
    const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    return s.slice(0, 10);
  }

  // ---- Факт из «Финансов» (поддерживает оба формата журнала) ----
  function planOps() {
    const conv = o => {
      const date = /^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm + "-01" : normDate(o.data || o.date); // pm = «в план этого месяца»
      if (o.tip) {
        const base = Math.abs(+(o.baz != null ? o.baz : o.summa) || 0), s = Math.abs(+o.summa || 0);
        if (o.tip === "Трата") return { date, type: "exp", cat: o.kat || "", note: o.zametka || "", s: base };
        if (o.tip === "Кредитка") {
          if (o.napr === "покупка") return { date, type: "exp", cat: o.kat || "", note: o.zametka || "", s };
          if (o.napr === "платёж") return { date, type: "card", name: o.kat || "", s };
          return null;
        }
        if (o.tip === "Кредит" && o.napr === "платёж") return { date, type: "credit", name: o.kat || "", s };
        if (o.tip === "Ломбард" && o.napr === "платёж") return { date, type: "lombard", s };
        if (o.tip === "Долг" && o.napr === "вернул я") return { date, type: "debt", cat: o.kat || "", s };
        if (o.tip === "Доход") return { date, type: "inc", cat: o.kat || "", note: o.zametka || "", s: base };
        return null;
      }
      return null;
    };
    // oid/pt/raw/tip — для привязки операций к задачам плана (pt = «ГГГГ-ММ|id задачи»)
    return State.getOps().map(o => {
      const r = conv(o);
      if (r) { r.oid = o.id; r.pt = /^\d{4}-\d{2}\|.+$/.test(String(o.pt || "")) && !/\|(null|undefined)$/.test(String(o.pt)) ? String(o.pt) : ""; r.raw = String(o.data || o.date || "").slice(0, 16); r.tip = o.tip; r.ref = o.ref || null; r.hasPm = /^\d{4}-\d{2}$/.test(o.pm || ""); }
      return r;
    }).filter(Boolean);
  }
  // taskId (необязательно): если к задаче привязаны конкретные операции — факт = их сумма (в любом месяце даты);
  // привязанные к задаче операции не попадают в расчёт других задач.
  function autoFact(src, ym, OPS, taskId) {
    src = src || "";
    if (taskId != null) {
      const key = ym + "|" + taskId, L = OPS.filter(o => o.pt === key);
      if (L.length) return L.reduce((a, o) => a + o.s, 0);
    }
    const inM = OPS.filter(o => o.date.startsWith(ym) && !o.pt);
    if (src === "lombard" || src === "credit" || src === "card") return inM.filter(o => o.type === src).reduce((a, o) => a + o.s, 0);
    if (src.startsWith("credit:") || src.startsWith("card:")) {
      const tp = src.split(":")[0], name = src.slice(tp.length + 1).toLowerCase();
      return inM.filter(o => o.type === tp && String(o.name || "").toLowerCase() === name).reduce((a, o) => a + o.s, 0);
    }
    if (src.startsWith("reg:")) {
      const name = src.slice(4).toLowerCase();
      return inM.filter(o => o.type === "exp" && String(o.note || "").toLowerCase() === name).reduce((a, o) => a + o.s, 0);
    }
    // «cat:электричество|ноябрь» — категория + слово, которое должно быть в заметке операции
    const nameKw = x => { const i = x.indexOf("|"); return i < 0 ? [x.toLowerCase().trim(), ""] : [x.slice(0, i).toLowerCase().trim(), x.slice(i + 1).toLowerCase().trim()]; };
    const hasKw = (o, kw) => !kw || String(o.note || "").toLowerCase().includes(kw);
    // Период плана начинается с первой выплаты зарплаты за ПРЕДЫДУЩИЙ месяц (получили зарплату — живём по новому плану),
    // а заканчивается началом следующего плана. Возвраты долгов в этот период идут в план автоматически.
    const addM = (y, k) => { const [a, b] = y.split("-").map(Number), d = new Date(a, b - 1 + k, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
    const periodStart = y => {
      const p = addM(y, -1);
      const t = OPS.filter(o => o.type === "inc" && o.ref && o.ref.t === "salary" && o.ref.ym === p).map(o => o.raw).sort();
      return t.length ? t[0] : y + "-01 00:00";
    };
    if (src.startsWith("debt:")) {
      const who = src.slice(5).toLowerCase(), from = periodStart(ym), to = periodStart(addM(ym, 1));
      return OPS.filter(o => o.type === "debt" && !o.pt && o.cat.toLowerCase().includes(who)
          && (o.hasPm ? o.date.startsWith(ym) : o.raw >= from && o.raw < to))
        .reduce((a, o) => a + o.s, 0);
    }
    if (src.startsWith("cat:")) {
      const [name, kw] = nameKw(src.slice(4));
      return inM.filter(o => o.type === "exp" && o.cat.toLowerCase().includes(name) && hasKw(o, kw)).reduce((a, o) => a + o.s, 0);
    }
    // «salary»: зарплата, заработанная в ПРЕДЫДУЩЕМ месяце (работаем в ноябре — живём на эти деньги в декабре).
    // Берутся выплаты из «Учёта» (ref.salary с месяцем начисления); без ref — по месяцу даты, как обычный доход «Зарплата».
    if (src === "salary") {
      const [yy, mm] = ym.split("-").map(Number), d0 = new Date(yy, mm - 2, 1);
      const prev = d0.getFullYear() + "-" + String(d0.getMonth() + 1).padStart(2, "0");
      return OPS.filter(o => o.type === "inc" && !o.pt && (o.ref && o.ref.t === "salary" ? o.ref.ym === prev : String(o.cat || "").includes("Зарплата") && o.date.startsWith(ym)))
        .reduce((a, o) => a + o.s, 0);
    }
    if (src.startsWith("inc:")) {
      const [name, kw] = nameKw(src.slice(4));
      return inM.filter(o => o.type === "inc" && o.cat.toLowerCase().includes(name) && hasKw(o, kw)).reduce((a, o) => a + o.s, 0);
    }
    return 0;
  }
  function finWanted() {
    const out = [];
    (AppStorage.get("kredity", []) || []).filter(k => +k.ostatok > 0).forEach(k => out.push({
      id: "fin_credit_" + k.id, title: "🏛 Кредит: " + k.nazvanie, plan: Math.round(+k.plat || 0),
      src: "credit:" + k.nazvanie, agg: "credit", name: k.nazvanie, note: k.den ? "Платёж до " + k.den + "-го" : ""
    }));
    (AppStorage.get("kartki", []) || []).filter(c => +c.dolg > 0).forEach(c => out.push({
      id: "fin_card_" + c.id, title: "💳 Карта: " + c.nazvanie,
      plan: Math.round(+c.min > 0 ? Math.min(+c.min, +c.dolg) : +c.dolg),
      src: "card:" + c.nazvanie, agg: "card", name: c.nazvanie,
      note: [c.den ? "Платёж до " + c.den + "-го" : "", +c.min > 0 ? "мин. " + UI.fmt(c.min) : ""].filter(Boolean).join(" · ")
    }));
    const lo = (AppStorage.get("lombard", []) || []).filter(b => +b.ostatok > 0.005);
    const info = AppStorage.get("lombard_info", {}) || {};
    const interest = Math.round(lo.reduce((a, b) => a + (+b.summa || 0), 0) * (+info.stavka || 0) / 100);
    if (lo.length && interest > 0) out.push({
      id: "fin_lombard", title: "🥇 Ломбард: проценты", plan: interest, src: "lombard", agg: "lombard",
      name: "ломбард", note: info.den ? "Платёж до " + info.den + "-го" : ""
    });
    (AppStorage.get("regulyarnye", []) || []).filter(r => r.tip === "Трата" && r.nazvanie).forEach(r => out.push({
      id: "fin_reg_" + r.nazvanie, title: "🔁 " + r.nazvanie, plan: Math.round(+r.summa || 0),
      src: "reg:" + r.nazvanie, agg: "", name: r.nazvanie, note: r.den ? r.den + "-го числа" : ""
    }));
    return out;
  }
  const SC_COMPONENTS = [
    { id: "oil", title: "🛢 Масло и расходники", interval: 2000, kw: ["масл"] },
    { id: "air_filter", title: "💨 Воздушный фильтр", interval: 3000, kw: ["фильтр"] },
    { id: "belt", title: "⚙ Ремень", interval: 10000, kw: ["ремен", "ремн"] },
    { id: "brakes", title: "🛑 Колодки", interval: 5000, kw: ["колодк"] }
  ];
  const SC_OFFICIALS = [
    { id: "tech", title: "🛠 Техосмотр", kw: ["техосмотр"] },
    { id: "tax", title: "💰 Налог на дорогу", kw: ["налог"] },
    { id: "insurance", title: "🛡 Страховка", kw: ["страхов"] }
  ];
  const SC_KM_SOON = 300; // за сколько км до замены предлагать задачу
  const SC_DAYS_SOON = 30; // за сколько дней до срока предлагать задачу
  const fmtD = ds => UI.date.ru(ds);
  const daysBetween = (a, b) => UI.date.diff(a, b);
  const addDaysStr = (ds, n) => UI.date.add(ds, n);
  function addMonthsStr(ds, n) {
    const [y, m, d] = ds.split("-").map(Number);
    const dt = new Date(y, m - 1 + n, 1);
    const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    dt.setDate(Math.min(d, last));
    return UI.date.local(dt);
  }
  function lastCost(hist) {
    const h = (hist || []).filter(x => +x.cost > 0).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return h.length ? Math.round(+h[h.length - 1].cost) : 0;
  }
  // Список деталей и документов и пороги «скоро» — для событий и сводки в cabinet.js
  function scDefs() {
    const cfg = AppStorage.get("plan_cfg", {}) || {};
    const pick = (v, d) => v != null && v !== "" ? +v : d;
    return { components: SC_COMPONENTS, officials: SC_OFFICIALS, kmSoon: pick(cfg.scKm, SC_KM_SOON) };
  }
  // Та же логика, что в «Скутере»: первая замена — от покупки, дальше — от последней замены
  function compDue(c, data, sc) {
    const hist = Array.isArray(data.history) ? data.history : [];
    const hasLast = hist.length > 0 || +data.lastKm > 0;
    const base = hasLast
      ? { km: +data.lastKm || 0, date: data.lastDate || "", ik: +data.intervalKm > 0 ? +data.intervalKm : c.interval, im: +data.intervalMonths || 0 }
      : { km: sc.startKm, date: sc.purchaseDate || "", ik: +data.firstKm || 0, im: +data.firstMonths || 0 };
    const nextKm = base.ik > 0 ? base.km + base.ik : null;
    return {
      kmLeft: nextKm != null ? Math.round(nextKm - sc.currentKm) : null,
      nextDate: base.im > 0 && base.date ? addMonthsStr(base.date, base.im) : null
    };
  }
  function scWanted(ym) {
    const raw = AppStorage.get("scooter", {}) || {};
    const sc = { currentKm: +raw.currentKm || 0, startKm: +raw.startKm || 0, purchaseDate: raw.purchaseDate || "" };
    if (!(sc.startKm > 0)) return [];
    const cfg = AppStorage.get("plan_cfg", {}) || {};
    const kmSoon = cfg.scKm != null && cfg.scKm !== "" ? +cfg.scKm : SC_KM_SOON;
    const daysSoon = cfg.scDays != null && cfg.scDays !== "" ? +cfg.scDays : SC_DAYS_SOON;
    const isCur = ym === curYm(), t0 = UI.date.local();
    const [y, m] = ym.split("-").map(Number);
    const eom = ym + "-" + String(new Date(y, m, 0).getDate()).padStart(2, "0");
    const soon = addDaysStr(t0, daysSoon);
    const limit = isCur && soon > eom ? soon : eom;
    const out = [];
    SC_COMPONENTS.forEach(c => {
      const data = AppStorage.get("comp_" + c.id, {}) || {};
      const d = compDue(c, data, sc);
      const byKm = isCur && d.kmLeft != null && d.kmLeft <= kmSoon;
      const byDate = !!d.nextDate && d.nextDate <= limit;
      if (!byKm && !byDate) return;
      const parts = [];
      if (d.kmLeft != null) parts.push(d.kmLeft <= 0 ? "просрочено на " + Math.abs(d.kmLeft) + " км" : "осталось " + d.kmLeft + " км");
      if (d.nextDate) parts.push("до " + fmtD(d.nextDate));
      out.push({ id: "sc_comp_" + c.id, title: c.title, plan: lastCost(data.history), src: "cat:Скутер: " + c.title, kw: c.kw, note: parts.join(" · ") });
    });
    SC_OFFICIALS.forEach(o => {
      const data = AppStorage.get("official_" + o.id, {}) || {};
      if (!data.nextDate || data.nextDate > limit) return;
      const left = daysBetween(t0, data.nextDate);
      out.push({
        id: "sc_off_" + o.id, title: o.title, plan: lastCost(data.history) || Math.round(+data.cost || 0),
        src: "cat:Скутер: " + o.title, kw: o.kw, note: (left < 0 ? "срок вышел " : "действует до ") + fmtD(data.nextDate)
      });
    });
    return out;
  }

    // Итоги плана месяца. «Осталось внести» — только по незакрытым задачам: закрытая задача
    // (галочка или факт не меньше плана) больше ничего не должна, даже если факт меньше плана.
    // Доход или расход? Блок доходов — по флагу income (true/false), а если флага нет (блок создан импортом списком или в старой
    // версии) — по названию («Доходы», «Зарплата», «Поступления»). Задача с источником «зарплата»/«доходы по категории»
    // — доход, даже если лежит в расходном блоке. Доходы в расходы плана никогда не входят.
    const INC_TITLE_RE = /^[^A-Za-zА-Яа-яЁё0-9]*(доход|зарплат|поступлен|приход|общий\s+кот[её]л|взнос)/i;   // «Общий котёл (10 000)» — это взносы В котёл, т.е. приход
    // Блок «Общий котёл (10 000)» / «Взносы» — взносы В котёл: доходный блок котла, даже если флаг pot не стоит
    const POT_FILL_RE = /^[^A-Za-zА-Яа-яЁё0-9]*(общий\s+кот[её]л|взнос)/i;
    function isPotSection(sec) {
        if (!sec) return false;
        if (sec.pot === true) return true;
        return isIncomeSection(sec) && POT_FILL_RE.test(String(sec.title || ""));
    }
    function isIncomeSection(sec) {
        if (!sec) return false;
        if (sec.income === true) return true;
        if (sec.income === false) return false;
        return INC_TITLE_RE.test(String(sec.title || ""));
    }
    // Блок «Фонд» (sec.mixed): направление выбирается у каждой задачи (dir: "in" — внесено, иначе — потрачено)
    function isIncomeTask(t, sec) {
        if (sec && sec.mixed) return !!t && t.dir === "in";
        const src = String((t && t.src) || "");
        return isIncomeSection(sec) || src === "salary" || src.startsWith("inc:");
    }

    // Расходы плана — задачи расходных блоков (в т.ч. «из фонда»); доходы и фонды не входят. Галочка = оплачено на сумму плана.
    const isExpenseSection = sec => !!sec && !sec.fund && !sec.mixed && !isIncomeSection(sec);
    function planSummary(ym) {
        const pl = (AppStorage.get("plans", {}) || {})[ym];
        if (!pl) return null;
        let plan = 0, fact = 0, covered = 0, count = 0;
        const open = [];
        (pl.sections || []).filter(isExpenseSection).forEach(sec => (sec.tasks || []).forEach(t => {
            const p = pnum(t.plan), done = !!t.done, f = done ? p : 0;
            plan += p; fact += f; covered += f; count++;
            if (!done) open.push({ id: t.id, title: t.title, sec: sec.title || "", src: t.src || "", fin: !!t.fin, sc: !!t.sc, bud: t.bud === "on" || t.bud === "off" ? t.bud : "", bm: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(t.bm || "")) ? t.bm : "", plan: p, fact: 0, left: p });
        }));
        return { plan, fact, count, covered, diff: fact - plan, left: open.reduce((a, t) => a + t.left, 0), open };
    }

    // Незакрытые расходные задачи ВСЕХ планов, которые относятся к бюджету месяца m.
    // Месяц бюджета задачи = её поле bm («Месяц бюджета»), а если оно не задано — месяц самого плана.
    // Пример: задача «Газ» лежит в плане декабря, но bm = 2027-01 → в бюджет декабря не попадает, в бюджет января — попадает.
    // Факт и «закрыто» считаются по месяцу плана, где задача лежит (там же платят), поэтому оплаченная задача не дублируется.
    const planStrict = pl => !!pl && (pl.strict === true || (pl.strict == null && String(pl.ym || "") >= "2027-01"));
    function planOpenForBudget(m) {
        const P = AppStorage.get("plans", {}) || {}, out = [];
        // «Строгий месяц» (по умолчанию с 2027-01): в бюджет месяца идут только задачи плана ЭТОГО месяца и только без чужого «месяца бюджета»
        if (planStrict(P[m])) {
            const PS = P[m] && Array.isArray(P[m].sections) ? planSummary(m) : null;
            if (PS) PS.open.forEach(t => { if (!t.bm || t.bm === m) out.push(Object.assign({}, t, { pm: m })); });
            return out;
        }
        Object.keys(P).forEach(pm => {
            const pl = P[pm];
            if (!pl || !Array.isArray(pl.sections)) return;
            const mine = pm === m || pl.sections.some(sec => (sec.tasks || []).some(t => t && t.bm === m && !isIncomeTask(t, sec)));
            if (!mine) return;
            const PS = planSummary(pm);
            if (PS) PS.open.forEach(t => { if ((t.bm || pm) === m) out.push(Object.assign({}, t, { pm })); });
        });
        return out;
    }

    // Ломбард: проценты за месяц ym и сколько уже оплачено. Переплата процентов переходит на следующие месяцы.
    // proc_ym / proc_sum в lombard_info = последний месяц, в котором платили, и сумма процентов, оплаченная к нему.
    function lombard(ym) {
        ym = ym || curYm();
        const lo = (AppStorage.get("lombard", []) || []).filter(b => +b.ostatok > 0.005);
        const info = AppStorage.get("lombard_info", {}) || {};
        const base = lo.reduce((a, b) => a + (+b.summa || 0), 0);
        const pm = Math.round(base * (+info.stavka || 0)) / 100;
        let m = String(info.proc_ym || ""), sum = m ? (+info.proc_sum || 0) : 0, n = 0;
        while (m && m < ym && n++ < 600) {
            sum = Math.max(0, Math.round((sum - pm) * 100) / 100);
            const p = m.split("-").map(Number), d = new Date(p[0], p[1], 1);
            m = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        }
        if (m > ym) sum = 0;
        const r2 = x => Math.round(x * 100) / 100;
        return { ym, hasLoan: lo.length > 0, base, rate: +info.stavka || 0, den: +info.den || 0, pm, paid: sum,
            due: Math.max(0, r2(pm - sum)), ahead: Math.max(0, r2(sum - pm)) };
    }

    // Платежи из «Финансов», которые пора внести (кредиты, карты, ломбард, регулярные траты)
    function paymentsDue() {
        const now = new Date(), ym = curYm(), dom = now.getDate(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const near = (den, lead) => den > 0 && dom >= Math.max(1, Math.min(den, dim) - lead);
        const late = den => dom > Math.min(den, dim);
        const out = [];
        // Задачи плана текущего месяца, отмеченные «выполнено», — по ним напоминание не нужно (платёж закрыт или относится к следующему месяцу)
        const closed = new Set();
        const pl = (AppStorage.get("plans", {}) || {})[ym];
        if (pl && Array.isArray(pl.sections)) pl.sections.forEach(sec => (sec.tasks || []).forEach(t => { if (t.done && t.src) closed.add(String(t.src)); }));
        (AppStorage.get("kredity", []) || []).filter(k => +k.ostatok > 0 && k.posl !== ym && near(+k.den, 5) && !closed.has("credit:" + k.nazvanie))
            .forEach(k => out.push({ icon: "🏛", title: k.nazvanie, sum: +k.plat || 0, den: +k.den, late: late(+k.den) }));
        (AppStorage.get("kartki", []) || []).filter(c => +c.dolg > 0 && c.posl !== ym && near(+c.den, 5) && !closed.has("card:" + c.nazvanie))
            .forEach(c => out.push({ icon: "💳", title: c.nazvanie, sum: +c.min > 0 ? Math.min(+c.min, +c.dolg) : +c.dolg, den: +c.den, late: late(+c.den) }));
        const lo = (AppStorage.get("lombard", []) || []).filter(b => +b.ostatok > 0.005);
        const info = AppStorage.get("lombard_info", {}) || {};
        const due = lombard(ym).due;
        if (lo.length && due > 0 && near(+info.den, 5) && !closed.has("lombard")) out.push({ icon: "🥇", title: "Ломбард: проценты", sum: due, den: +info.den, late: late(+info.den) });
        // Платёж, уже сделанный (в том числе заранее): трата той же категории и суммы, отнесённая к этому месяцу (по дате или «📋 В план месяца»)
        const opsAll = State.getOps() || [];
        const paidInMonth = r => opsAll.some(o => o && o.tip === "Трата" && o.kat === r.kat && Math.abs((+o.summa || 0) - (+r.summa || 0)) <= Math.max(1, (+r.summa || 0) * 0.02)
            && (/^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm === ym : String(o.data || o.date || "").startsWith(ym)));
        (AppStorage.get("regulyarnye", []) || []).filter(r => r.tip === "Трата" && r.posl !== ym && near(+r.den, 3) && !closed.has("reg:" + r.nazvanie) && !paidInMonth(r))
            .forEach(r => out.push({ icon: "🔁", title: r.nazvanie, sum: +r.summa || 0, den: +r.den, late: late(+r.den) }));
        return out.sort((a, b) => a.den - b.den);
    }

    // Список всех возможных автозадач скутера (для настроек плана)
    const scItems = () => SC_COMPONENTS.map(c => ({ id: "sc_comp_" + c.id, title: c.title })).concat(SC_OFFICIALS.map(o => ({ id: "sc_off_" + o.id, title: o.title })));

    // ===== Бюджет месяца (единый расчёт для «Бюджета» и «Сегодня») =====
  // Служебные «категории» процентов входят в платежи по кредитам/картам/ломбарду — лимитов на них не ставим
  const SYS_CATS = ["💳 Проценты по кредиткам", "🏛 Проценты по кредитам", "🥇 Проценты по ломбарду"];
  // Бюджеты хранятся ПО МЕСЯЦАМ: budgets_m = { "ГГГГ-ММ": { limits: {категория: сумма}, cfg: {salary, extra, save} } }.
  // Нет записи за месяц = «бюджет не создан»: лимиты и параметры других месяцев не подтягиваются.
  const budgetsAll = () => { const b = AppStorage.get("budgets_m", {}); return b && typeof b === "object" && !Array.isArray(b) ? b : {}; };
  const budgetEntry = m => { const e = budgetsAll()[m]; return e && typeof e === "object" ? e : null; };
  const budgetExists = m => !!budgetEntry(m || curYm());
  const budgetMonths = () => Object.keys(budgetsAll()).filter(k => budgetEntry(k)).sort();
  function budgetCfg(m) {
    const c = (budgetEntry(m || curYm()) || {}).cfg || {};
    return {
      salary: c.salary == null || c.salary === "" ? null : UI.num(c.salary), extra: UI.num(c.extra), save: UI.num(c.save),
      // salMode: "avg" — среднее/заданное (по умолчанию), "actual" — фактически начислено по дням
      extraNote: String(c.extraNote == null ? "" : c.extraNote).trim(),   // комментарий к прочим доходам
      salMode: c.salMode === "actual" ? "actual" : "avg",
      // extraMode: "auto" — больше из заданного и фактического (по умолчанию), "fact", "manual", "none"
      extraMode: ["fact", "manual", "none"].includes(c.extraMode) ? c.extraMode : "auto",
      // planTasks: учитывать незакрытые расходные задачи из «Плана» в обязательных платежах (по умолчанию выключено)
      planTasks: c.planTasks === true
    };
  }
  // Комментарии к лимитам: { категория: текст } (хранятся рядом с лимитами месяца, на расчёты не влияют)
  function budgetNotes(m) {
    const b = (budgetEntry(m || curYm()) || {}).notes || {}, o = {};
    Object.keys(b).forEach(k => { const t = String(b[k] == null ? "" : b[k]).trim(); if (t) o[k] = t; });
    return o;
  }
  function budgetLimits(m) {
    const b = (budgetEntry(m || curYm()) || {}).limits || {}, o = {};
    Object.keys(b).forEach(k => { if (UI.num(b[k]) > 0) o[k] = UI.num(b[k]); });
    return o;
  }
  // { "ГГГГ-ММ": { категория: сумма } } — по тем же правилам, что «Отчёты» (normOp)
  function expenseByMonth() {
    const out = {};
    ops().filter(isExpense).forEach(o => {
      const m = o.date.slice(0, 7); if (!m || !o.cat) return;
      const t = out[m] = out[m] || {};
      t[o.cat] = UI.r2((t[o.cat] || 0) + Math.abs(+o.amount || 0));
    });
    return out;
  }
  function expectedSalary(m, cfg) {
    const accrued = salary(m).accrued, cur = curYm();
    if (m < cur) return { v: accrued, src: "начислено по дням" };
    if (cfg.salMode === "actual") return { v: accrued, src: accrued > 0 ? "фактически начислено по дням" : "фактически: пока ничего не начислено" };
    if (cfg.salary != null) return { v: Math.max(cfg.salary, m === cur ? accrued : 0), src: "задано вручную" };
    const prev = [1, 2, 3, 4, 5, 6].map(i => salary(UI.date.shift(cur, -i)).accrued).filter(v => v > 0).slice(0, 3);
    const avg = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 0;
    if (m === cur && accrued > avg) return { v: accrued, src: "уже начислено" };
    return { v: Math.round(avg), src: prev.length ? "среднее за " + prev.length + " мес." : "нет данных — задайте вручную" };
  }
  // Почему задачу плана НЕ нужно добавлять в «Платежи» второй раз (пустая строка — добавлять нужно).
  // Ручное решение пользователя (bud: "on" — учитывать всегда, "off" — не учитывать) важнее всех правил.
  //  • автозадачи «Финансов» (кредиты, карты, ломбард, регулярные) — они уже в строках «Обязательные платежи»;
  //  • задачи с теми же источниками (credit / card / lombard / reg:…), даже созданные вручную;
  //  • задачи по категории, на которую в этом месяце стоит лимит (cat:…) — они внутри лимита.
  function planTaskSkipReason(t, limits, fixedCats) {
    if (t.bud === "on") return "";
    if (t.bud === "off") return "исключена вручную";
    const src = String(t.src || "");
    if (t.fin) return "уже в платежах из «Финансов»";
    if (/^(credit|card|lombard)(:|$)/.test(src)) return "источник — кредиты, карты или ломбард (уже в платежах)";
    if (src.startsWith("reg:")) return "регулярный платёж (уже учтён)";
    if (src.startsWith("cat:")) {
      const name = src.slice(4).split("|")[0].toLowerCase().trim();
      const k = name && Object.keys(limits).find(x => x.toLowerCase().includes(name));
      if (k) return (fixedCats && fixedCats.has(k) ? "внутри обязательной категории «" : "внутри лимита «") + k.replace(/^[^A-Za-zА-Яа-яЁё0-9]+/, "").trim() + "»";
    }
    return "";
  }


  // Запас («Откладываю»): сколько за месяц реально ушло в кошельки целей (копилку) и сколько снято оттуда.
  // Кошельки целей берутся из celi (поле koshel). Перевод в такой кошелёк и операция «Цель/in» — отложено;
  // перевод/трата из него и «Цель/out» — снято.
  function reserve(ym) {
    ym = ym || curYm();
    const goals = AppStorage.get("celi", {}) || {};
    const ws = new Set(Object.keys(goals).map(k => (goals[k] && goals[k].koshel) || k));
    let inn = 0, out = 0;
    (State.getOps() || []).forEach(o => {
      if (!o || typeof o !== "object" || !String(o.data || o.date || "").startsWith(ym)) return;
      const s = +o.summa || 0;
      if (o.tip === "Перевод") { if (ws.has(o.kuda) && !ws.has(o.koshel)) inn += s; if (ws.has(o.koshel) && !ws.has(o.kuda)) out += s; }
      else if (o.tip === "Цель") { if (o.napr === "in") inn += s; else if (o.napr === "out") out += s; }
      else if (o.tip === "Трата" && ws.has(o.koshel)) out += s;
    });
    return { in: UI.r2(inn), out: UI.r2(out), net: UI.r2(inn - out), wallets: Array.from(ws) };
  }

  // Траты БЮДЖЕТНОГО месяца m по категориям и подкатегориям: { категория: { sum, subs } }.
  // Месяц траты = «В план месяца» (pm), если он задан, иначе месяц даты. Так платёж, внесённый 28 декабря «в январь», попадает в январь,
  // а январская трата «в декабрь» в январский бюджет не попадает. Обязательные платежи и служебные проценты не входят.
  function spentTree(m, all) {
    m = m || curYm();
    const fixedCats = new Set(State.getFixedCats()), out = {};
    (State.getOps() || []).forEach(o => {
      if (!o || typeof o !== "object") return;
      let amt = 0;
      if (o.tip === "Трата") amt = Math.abs(num(o.baz != null ? o.baz : o.summa));
      else if (o.tip === "Кредитка" && o.napr === "покупка") amt = Math.abs(num(o.summa));
      else return;
      const bm = /^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm : normDate(o.data || o.date).slice(0, 7);
      const c = o.kat;
      if (bm !== m || !c || SYS_CATS.includes(c) || (!all && fixedCats.has(c))) return;
      const t = out[c] = out[c] || { sum: 0, subs: {} };
      t.sum = UI.r2(t.sum + amt);
      const sk = o.pod || ""; if (sk) t.subs[sk] = UI.r2((t.subs[sk] || 0) + amt);
    });
    return out;
  }
  // Платежи бюджетного месяца m по инструментам «Финансов»: [{ k, n, s }].
  // k: inc (доход по категории) · salary (получение зарплаты из «Учёта») · debt (вернул я) · card (платёж по карте) · credit · lombard (n пустое) · goal (пополнение). Месяц — как в spentTree (pm или дата).
  function instSpent(m) {
    m = m || curYm();
    const out = [];
    (State.getOps() || []).forEach(o => {
      if (!o || typeof o !== "object") return;
      let k = "";
      if (o.tip === "Кредитка" && o.napr === "платёж") k = "card";
      else if (o.tip === "Кредит" && o.napr === "платёж") k = "credit";
      else if (o.tip === "Ломбард" && o.napr === "платёж") k = "lombard";
      else if (o.tip === "Долг" && o.napr === "вернул я") k = "debt";
      else if (o.tip === "Цель" && o.napr === "in") k = "goal";
      else if (o.tip === "Доход") k = o.ref && o.ref.t === "salary" && /^\d{4}-\d{2}$/.test(o.ref.ym || "") ? "salary" : "inc";
      else return;
      let bm = /^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm : normDate(o.data || o.date).slice(0, 7);
      // зарплата — за ПРЕДЫДУЩИЙ месяц работы: выплата за октябрь идёт в бюджет ноября (если не задан pm)
      if (k === "salary" && !/^\d{4}-\d{2}$/.test(o.pm || "")) { const [y, mo] = o.ref.ym.split("-").map(Number), d = new Date(y, mo, 1); bm = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
      if (bm !== m) return;
      const sum = k === "inc" || k === "salary" ? Math.abs(num(o.baz != null ? o.baz : o.summa)) : Math.abs(num(o.summa));
      out.push({ k, n: k === "lombard" || k === "salary" ? "" : String(o.kat || ""), s: sum });
    });
    return out;
  }
  // Траты месяца по категориям без обязательных платежей и служебных процентов — для «Бюджета из плана»
  function spentByCat(m) {
    const fixedCats = new Set(State.getFixedCats()), src = expenseByMonth()[m || curYm()] || {}, out = {};
    Object.keys(src).forEach(k => { if (!SYS_CATS.includes(k) && !fixedCats.has(k)) out[k] = src[k]; });
    return out;
  }

  function budget(m) {
    m = m || curYm();
    const exists = budgetExists(m), cfg = budgetCfg(m), limits = budgetLimits(m), notes = budgetNotes(m), today = UI.date.local(), cur = curYm();
    // откуда можно скопировать: ближайший ПРЕДЫДУЩИЙ месяц с бюджетом, иначе ближайший следующий
    const fixedCats = new Set(State.getFixedCats());   // «Обязательные платежи»: категории трат, которые идут в «Платежи», а не в лимиты
    const bms = budgetMonths().filter(k => k !== m), copyFrom = bms.filter(k => k < m).pop() || bms.filter(k => k > m)[0] || null;
    const dim = UI.date.daysIn(m);
    const dom = m < cur ? dim : m > cur ? 0 : +today.slice(8, 10);
    const daysLeft = m < cur ? 0 : m > cur ? dim : dim - dom + 1;
    const frac = dom / dim;

    const byM = expenseByMonth(), spent = byM[m] || {};
    // траты месяца по подкатегориям: { категория: [{name, spent}] } (операции без подкатегории — «без подкатегории»)
    const subsBy = {};
    ops().filter(isExpense).forEach(o => {
      if (!o.cat || o.date.slice(0, 7) !== m) return;
      const t = subsBy[o.cat] = subsBy[o.cat] || {}, k = o.sub || "";
      t[k] = UI.r2((t[k] || 0) + Math.abs(+o.amount || 0));
    });
    const subsOf = k => Object.keys(subsBy[k] || {}).map(n => ({ name: n || "без подкатегории", spent: subsBy[k][n] })).sort((a, b) => b.spent - a.spent);
    const salP = salary(m).periods;
    const sal = expectedSalary(m, cfg);
    const factIncome = month(m).income;
    const otherIncome = cfg.extraMode === "fact" ? factIncome : cfg.extraMode === "manual" ? cfg.extra : cfg.extraMode === "none" ? 0 : Math.max(cfg.extra, factIncome);
    const otherSrc = { auto: "больше из заданного и фактического", fact: "только фактические за месяц", manual: "только заданная сумма", none: "не учитываются" }[cfg.extraMode];
    const income = sal.v + otherIncome;

    // обязательные платежи (кредиты / карты / ломбард): план и факт как в «Плане»
    const OPS = planOps();
    const fixed = finWanted().filter(w => w.agg).map(w => {
      const fact = Math.round(autoFact(w.src, m, OPS));
      return { title: w.title, note: w.note, plan: w.plan, fact, left: Math.max(0, w.plan - fact) };
    });
    // регулярные траты: если у категории есть лимит — они уже внутри лимита, иначе считаем отдельно
    // Часть регулярного платежа, которую платит общий котёл: расходная задача котла в Плане этого месяца с тем же названием
    // (первое слово названия платежа ≥4 букв). В бюджет идёт только ваша доля: платёж 580 − «Интернет» из котла 220 = 360.
    const potTasks = [];
    { const pl = (AppStorage.get("plans", {}) || {})[m]; ((pl && pl.sections) || []).forEach(sec => { if ((sec.payFrom && !sec.fund && !isIncomeSection(sec)) || (isPotSection(sec) && !isIncomeSection(sec) && !sec.fund)) (sec.tasks || []).forEach(t => { if (t && !t.offPot && !isIncomeTask(t, sec)) potTasks.push(t); }); }); }
    const nrm = x => String(x || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    const potShare = r => {
      const w = nrm(String(r.nazvanie).trim().split(/\s+/)[0]);
      if (w.length < 4) return 0;
      return potTasks.filter(t => nrm(t.title).includes(w)).reduce((a, t) => a + Math.round(UI.num(t.plan)), 0);
    };
    const regs = (AppStorage.get("regulyarnye", []) || []).filter(r => r.tip === "Трата" && r.nazvanie).map(r => {
      const full = Math.round(UI.num(r.summa)), share = Math.min(full, potShare(r));
      return { title: "🔁 " + r.nazvanie, note: (r.den ? r.den + "-го числа" : "") + (share > 0 ? (r.den ? " · " : "") + "из котла " + share + " из " + full : ""), plan: full - share, kat: r.kat, inLimit: limits[r.kat] != null };
    });
    // задачи из «Плана» (если включено в параметрах): к платежам добавляется остаток по незакрытым расходным задачам
    // (блоки доходов в план расходов не входят — так же считает planSummary); уже учтённые выше пропускаются
    const planItems = [], planSkipped = [];
    if (cfg.planTasks) {
      planOpenForBudget(m).forEach(t => {
        if (t.left <= 0) return;
        const why = planTaskSkipReason(t, limits, fixedCats), row = { id: t.id, pm: t.pm, bm: t.bm, title: t.title, sec: t.sec, plan: t.plan, fact: t.fact, left: t.left, forced: t.bud === "on" };
        if (why) planSkipped.push(Object.assign(row, { why, manual: t.bud === "off" })); else planItems.push(row);
      });
    }
    const planSum = planItems.reduce((a, x) => a + x.left, 0);
    // «Обязательные» категории: лимит = резерв на платёж (идёт в «Платежи», а не в «Лимиты»), траты по категории гасят этот резерв
    // и не уменьшают «Можно в день». Категория с тратами, но без лимита, тоже показывается (резерв 0, всё — перерасход).
    const mand = Object.keys(limits).concat(Object.keys(spent).filter(k => limits[k] == null)).filter(k => fixedCats.has(k) && !SYS_CATS.includes(k)).map(k => {
      const plan = limits[k] || 0, fact = spent[k] || 0;
      return { name: k, note: notes[k] || "", plan, fact, left: Math.max(0, UI.r2(plan - fact)), over: Math.max(0, UI.r2(fact - plan)) };
    });
    const mandPlan = mand.reduce((a, x) => a + x.plan, 0), mandCovered = mand.reduce((a, x) => a + Math.min(x.fact, x.plan), 0);
    const mandLeft = mand.reduce((a, x) => a + x.left, 0), mandFact = mand.reduce((a, x) => a + x.fact, 0);
    // Двойные платежи: задача Плана (учтена в «Платежах») совпадает по названию с другой строкой платежей
    // (кредит/карта/ломбард из «Финансов», обязательная категория или регулярный платёж). Для таких пар предлагаем исключить задачу.
    const dups = [];
    {
      const nk = x => String(x || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
      const others = [];
      fixed.forEach(x => { const w = String(x.title).split(/[:\s]+/).filter(z => nk(z).length >= 4 && !/^(кредит|карта|ломбард|проценты)$/i.test(nk(z))); others.push({ kind: "fin", title: x.title, amount: x.plan, keys: w.map(nk) }); });
      mand.forEach(x => others.push({ kind: "cat", title: x.name, amount: x.plan, keys: [nk(x.name)] }));
      regs.filter(x => !x.inLimit && x.plan > 0).forEach(x => others.push({ kind: "reg", title: x.title, amount: x.plan, keys: [nk(x.kat), nk(String(x.title).replace(/^\S+\s/, "").split(/\s+/)[0])] }));
      planItems.forEach(t => {
        const tt = nk(t.title);
        const hit = others.find(o => o.keys.some(k => k.length >= 4 && (tt.includes(k) || k.includes(tt))));
        if (hit) dups.push({ id: t.id, pm: t.pm, title: t.title, amount: t.left, with: hit.title, withAmount: hit.amount, kind: hit.kind });
      });
    }
    const fixedPlan = fixed.reduce((a, x) => a + x.plan, 0) + regs.filter(r => !r.inLimit).reduce((a, x) => a + x.plan, 0) + planSum + mandPlan;
    // сколько платежей ещё предстоит внести: кредиты/карты/ломбард (план − факт) + обязательные категории + задачи Плана (там уже остаток)
    const payLeft = UI.r2(fixed.reduce((a, x) => a + x.left, 0) + mandLeft + planSum);
    const limitsSum = Object.keys(limits).filter(k => !fixedCats.has(k)).reduce((a, k) => a + limits[k], 0);
    const free = UI.r2(income - fixedPlan - limitsSum - cfg.save);

    const cats = Object.keys(limits).filter(k => !fixedCats.has(k)).map(k => {
      const s = spent[k] || 0, l = limits[k], p = s / l;
      const proj = frac >= 0.15 && m === cur ? s / frac : null;
      let st = "g";
      if (s >= l) st = "r"; else if (p >= 0.8 || (proj != null && proj > l)) st = "o";
      return { name: k, subs: subsOf(k), spent: s, limit: l, note: notes[k] || "", pct: Math.round(p * 100), proj, st, left: Math.max(0, l - s) };
    }).sort((a, b) => b.pct - a.pct);
    const noLimit = Object.keys(spent).filter(k => limits[k] == null && !SYS_CATS.includes(k) && !fixedCats.has(k))
      .map(k => ({ name: k, subs: subsOf(k), spent: spent[k] })).sort((a, b) => b.spent - a.spent);
    const totalSpent = UI.r2(Object.keys(spent).reduce((a, k) => a + spent[k], 0));
    const varLeft = cats.reduce((a, c) => a + c.left, 0);
    // Дневной лимит. Обычно = остаток лимитов / дней. Если включён учёт задач Плана, он не может быть больше того,
    // что реально остаётся после платежей и откладывания (доход − платежи − откладываю − уже потрачено):
    // так лимиты на ЖКХ и долги не «раздувают» сумму на день. В бюджете без перебора ничего не меняется.
    // Траты по обязательным категориям в пределах резерва уже входят в fixedPlan — второй раз не вычитаем (перерасход вычитаем)
    const availLeft = UI.r2(income - fixedPlan - cfg.save - (totalSpent - mandCovered));
    const perDayBase = daysLeft > 0 ? varLeft / daysLeft : 0;
    const dayCapped = !!cfg.planTasks && daysLeft > 0 && availLeft < varLeft;
    const perDay = dayCapped ? Math.max(0, availLeft) / daysLeft : perDayBase;

    // предложение лимитов: среднее по 3 предыдущим месяцам +5%
    const hist = [1, 2, 3].map(i => byM[UI.date.shift(m, -i)]).filter(Boolean), suggest = {};
    if (hist.length) {
      const all = new Set(); hist.forEach(h => Object.keys(h).forEach(k => all.add(k)));
      all.forEach(k => {
        if (SYS_CATS.includes(k) || limits[k] != null) return;
        const v = Math.ceil(hist.reduce((a, h) => a + (h[k] || 0), 0) / hist.length * 1.05 / 10) * 10;
        if (v >= 10) suggest[k] = v;
      });
    }
    return { m, dups, salP, exists, copyFrom, cfg, limits, dim, dom, daysLeft, frac, sal, otherIncome, otherSrc, factIncome, income, fixed, regs, planItems, planSkipped, planSum, mand, mandPlan, mandFact, mandLeft, payLeft, fixedPlan, limitsSum, save: cfg.save, free,
      cats, noLimit, totalSpent, varLeft, perDay, perDayBase, dayCapped, availLeft, suggest, histN: hist.length, fixedCats: Array.from(fixedCats) };
  }

  global.Calc = { normOp, ops, isExpense, isIncome, salary, setSalaryClosed, setSalaryPeriodClosed, salaryReceipts, month, kmDeltas, scooter, scItems, lombard,
        planOps, autoFact, planSummary, planOpenForBudget, isIncomeSection, isPotSection, isIncomeTask, finWanted, scWanted, scDefs, paymentsDue, reserve, budget, spentByCat, spentTree, planStrict, instSpent, budgetCfg, budgetLimits, budgetNotes, budgetExists, budgetMonths };

    // Один разбор хранилища на весь расчёт
    Object.keys(global.Calc).forEach(k => {
        const f = global.Calc[k];
        if (typeof f === "function" && !/^set/.test(k)) global.Calc[k] = function () { return AppStorage.batch(() => f.apply(this, arguments)); };
    });


})(window);
