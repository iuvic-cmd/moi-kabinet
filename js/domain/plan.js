/**
 * plan.js — логика страницы «План»: итоги месяца, фонды (кошельки), % от дохода, создание месяца.
 * Чистые функции: данные передаются параметрами; DOM и хранилище не трогаются.
 *
 * Модель:
 *   План: { v:2, ym, month, goal, checkpoint, sections:[Блок] }
 *   Блок: { key, title, tasks:[Задача], income?:true  — блок доходов
 *                                      fund?:true    — фонд (кошелёк): взносы плюсуются, траты вычитаются
 *                                      payFrom?:key  — расходный блок платится из этого фонда (иначе из кармана)
 *                                      rec?:true     — задачи блока повторяются каждый месяц }
 *   Задача: { id, title, note, plan, done, pct?, pctBase?:"fact", kind?:"in"|"out", who?:"other" }
 *     kind/who — только у задач фонда: «взнос» / «трата»; who:"other" — взнос внёс другой человек (мой карман не трогает).
 * Правило одно: галочка = оплачено (факт = сумма плана), без галочки факт 0.
 */
(function (global) {
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const num = v => parseFloat(String(v || "").replace(/\s/g, "").replace(",", ".")) || 0;
    const addMonth = (ym, n) => {
        const [y, m] = ym.split("-").map(Number), d = new Date(y, m - 1 + n, 1);
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    };
    const monthLabel = ym => MONTHS[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
    const blankPlan = ym => ({ v: 2, ym, month: monthLabel(ym), goal: "", checkpoint: "", sections: [] });

    const isIncSec = s => !!s && !!s.income && !s.fund;
    const isFundSec = s => !!s && !!s.fund;
    const isExpSec = s => !!s && !s.fund && !s.income;
    const isDone = t => !!(t && t.done);
    const taskKind = t => t && t.kind === "out" ? "out" : "in";
    // Фонд, из которого платится расходный блок ("" — из кармана или фонда уже нет)
    function secPayFrom(P, sec) {
        if (!sec || !isExpSec(sec) || !sec.payFrom || !P) return "";
        return P.sections.some(f => f.fund && f.key === sec.payFrom) ? sec.payFrom : "";
    }

    // ---- % от дохода: сумма задачи = % × доходы месяца. mode: "plan" — запланированные, "fact" — полученные ----
    function pctBase(P, mode) {
        return P.sections.filter(isIncSec).flatMap(s => s.tasks)
            .reduce((a, t) => a + (mode === "fact" ? (isDone(t) ? num(t.plan) : 0) : num(t.plan)), 0);
    }
    // Пересчитывает суммы задач с процентом; true — если что-то изменилось
    function applyPct(P) {
        let changed = false;
        P.sections.forEach(s => s.tasks.forEach(t => {
            if (!(t.pct > 0)) return;
            const v = Math.round(pctBase(P, t.pctBase === "fact" ? "fact" : "plan") * t.pct / 100);
            if (num(t.plan) !== v) { t.plan = v; changed = true; }
        }));
        return changed;
    }

    // ---- Фонды: внесено (взносы) − потрачено (траты фонда + оплаченные задачи блоков «из фонда») ----
    // Чистое движение фонда за месяц: взносы − траты (и платежи блоков «из фонда»). mode "fact" — только оплаченное, "plan" — всё по плану.
    function fundNet(P, key, mode) {
        const s = P.sections.find(x => x.key === key && isFundSec(x));
        if (!s) return null;
        const use = t => mode === "plan" || isDone(t);
        let inn = 0, outv = 0;
        s.tasks.forEach(t => { if (!use(t)) return; const v = num(t.plan); if (taskKind(t) === "in") inn += v; else outv += v; });
        P.sections.forEach(r => { if (secPayFrom(P, r) === key) r.tasks.forEach(t => { if (use(t)) outv += num(t.plan); }); });
        return inn - outv;
    }
    // Остаток фондов, пришедший из прошлых месяцев: { ключ_фонда: сумма }. Фонд — общий кошелёк, его остаток живёт дальше месяца.
    function fundCarry(plans, ym, mode) {
        const out = {};
        Object.keys(plans || {}).filter(k => k < ym).sort().forEach(k => {
            (plans[k].sections || []).forEach(sec => {
                if (!isFundSec(sec)) return;
                const v = fundNet(plans[k], sec.key, mode);
                if (v != null) out[sec.key] = (out[sec.key] || 0) + v;
            });
        });
        return out;
    }
    // carry (необязательно) — остаток с прошлых месяцев: bal = open + внесено − потрачено
    function fundList(P, carry) {
        const out = [];
        P.sections.forEach(s => {
            if (!isFundSec(s)) return;
            let inn = 0, outv = 0;
            s.tasks.forEach(t => { if (!isDone(t)) return; const v = num(t.plan); if (taskKind(t) === "in") inn += v; else outv += v; });
            P.sections.forEach(r => { if (secPayFrom(P, r) === s.key) r.tasks.forEach(t => { if (isDone(t)) outv += num(t.plan); }); });
            const open = carry && num(carry[s.key]) || 0;
            out.push({ key: s.key, title: s.title, open, inn, out: outv, bal: open + inn - outv });
        });
        return out;
    }

    // ---- Итоги плана ----
    // Расходы — только задачи расходных блоков (в т.ч. из фондов). Доходы и фонды в расходы не входят.
    // «Мои»: полученные доходы − то, что я заплатил из кармана − то, что я внёс в фонды сам.
    // balance (прогноз «останется»): доходы по плану − платежи из кармана по плану − мои взносы в фонды по плану − то, что фонд не покрывает (добирается из кармана).
    // Платежи из фонда сюда не входят — их покрывают взносы в этот фонд (иначе одни и те же деньги считались бы дважды).
    function totals(P, carry) {
        let plan = 0, fact = 0, left = 0, incPlan = 0, incFact = 0, hasInc = false, hasFund = false, saved = 0, pocketOut = 0, savedPlan = 0, pocketPlan = 0;
        P.sections.forEach(sec => {
            const inc = isIncSec(sec), fund = isFundSec(sec), pf = secPayFrom(P, sec);
            if (inc) hasInc = true;
            if (fund) hasFund = true;
            sec.tasks.forEach(t => {
                const p = num(t.plan), f = isDone(t) ? p : 0;
                if (inc) { incPlan += p; incFact += f; return; }
                if (fund) { if (taskKind(t) === "in" && t.who !== "other") { saved += f; savedPlan += p; } return; }
                plan += p; fact += f;
                if (!isDone(t)) left += p;
                if (!pf) { pocketOut += f; pocketPlan += p; }
            });
        });
        return { plan, fact, left, hasInc, hasFund, incPlan, incFact, balance: incPlan - pocketPlan - savedPlan - fundShortfall(P).sum,
            mine: { in: incFact, out: pocketOut, saved }, funds: fundList(P, carry) };
    }

    // Фонд, из которого платят больше, чем в него внесли (взносы своих и чужих), добирает недостающее из моего кармана.
    // Пример: «Долги людям» — фонд без взносов, а платёж Петров 2 640 — значит 2 640 уходят из кармана.
    function fundShortfall(P) {
        let sum = 0;
        const rows = [];
        P.sections.filter(isFundSec).forEach(f => {
            let inn = 0, outv = 0;
            f.tasks.forEach(t => { const v = num(t.plan); if (taskKind(t) === "in") inn += v; else outv += v; });
            P.sections.forEach(r => { if (secPayFrom(P, r) === f.key) r.tasks.forEach(t => { outv += num(t.plan); }); });
            const sh = Math.max(0, outv - inn);
            if (sh > 0) { sum += sh; rows.push({ key: f.key, title: f.title, short: sh }); }
        });
        return { sum, rows };
    }

    // ---- Бюджет из плана ----
    // Блок «Траты на жизнь»: sec.living === true или в названии есть «жизн».
    const isLivingSec = s => !!s && isExpSec(s) && (s.living === true || /жизн/i.test(String(s.title || "")));
    const nk = x => String(x || "").toLowerCase().replace(/[^a-zа-яё0-9]+/g, "");
    // «Строгий месяц»: бюджет месяца считает ТОЛЬКО задачи этого месяца. Задача с «месяцем бюджета» bm другого месяца в него не входит.
    // P.strict: true/false — вручную; не задано — строго для месяцев с 2027-01 (старые месяцы считаются как раньше).
    const STRICT_FROM = "2027-01";
    const isStrict = P => !!P && (P.strict === true || (P.strict == null && String(P.ym || "") >= STRICT_FROM));
    const goodBm = t => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(t && t.bm || ""));
    // Жёсткая привязка: t.link = [{ c: "категория", s: "подкатегория" | "" }]. Категория сравнивается без эмодзи и регистра.
    // Привязка к другим инструментам «Финансов»: { k: "debt"|"card"|"credit"|"lombard"|"goal", n: "название" } (у ломбарда n пустое).
    // Факт такой задачи = платежи по этому инструменту в бюджетном месяце (долг: «вернул я», карта/кредит/ломбард: платёж, цель: пополнение).
    // Для доходов: inc — категория дохода, salary — зарплата из «Учёта» (за прошлый месяц работы, как в бюджете).
    const INST_KINDS = ["debt", "card", "credit", "lombard", "goal", "inc", "salary"];
    const linksOf = t => (Array.isArray(t && t.link) ? t.link : [])
        .filter(l => l && (l.c || INST_KINDS.includes(l.k)))
        .map(l => INST_KINDS.includes(l.k) ? { k: String(l.k), n: l.k === "lombard" || l.k === "salary" ? "" : String(l.n || "") } : { c: String(l.c), s: String(l.s || "") });
    // spentByCat: { категория: число } или { категория: { sum, subs: { подкатегория: число } } }
    // inst (необязательно): [{ k, n, s }] — платежи месяца по долгам/картам/кредитам/ломбарду/целям (Calc.instSpent)
    function budgetView(P, spentByCat, inst) {
        const strict = isStrict(P);
        const rem = {};   // остаток трат, которые ещё никто не «забрал»
        Object.keys(spentByCat || {}).forEach(c => {
            const v = spentByCat[c], sum = typeof v === "number" ? v : num(v && v.sum), subs = {};
            if (v && typeof v === "object") Object.keys(v.subs || {}).forEach(s => { subs[s] = num(v.subs[s]); });
            rem[c] = { sum, subs };
        });
        let incPlan = 0, incFact = 0, payPlan = 0, payFact = 0, savedPlan = 0, savedFact = 0, skippedBm = 0;
        const living = [], pay = [], incRows = [];
        P.sections.forEach(sec => {
            const pf = secPayFrom(P, sec);
            sec.tasks.forEach(t => {
                if (strict && goodBm(t) && t.bm !== P.ym) { skippedBm++; return; }
                const p = num(t.plan), f = isDone(t) ? p : 0;
                const row = { id: t.id, title: t.title, plan: p, done: isDone(t), src: String(t.src || ""), links: linksOf(t), spent: 0 };
                if (isIncSec(sec)) { incPlan += p; incFact += f; if (row.links.length) incRows.push(row); return; }
                if (isFundSec(sec)) {
                    if (taskKind(t) === "in" && t.who !== "other") { savedPlan += p; savedFact += f; }
                    if (row.links.length) pay.push(row);   // задача фонда с привязкой тоже показывает факт (в план платежей не входит)
                    return;
                }
                if (!pf) {
                    if (isLivingSec(sec)) living.push(row); else { payPlan += p; payFact += f; if (row.links.length) pay.push(row); }
                } else if (row.links.length) pay.push(row);
            });
        });
        // 1) жёсткие привязки: сначала «категория → подкатегория», потом «вся категория» (забирает то, что осталось)
        const claim = (t, l) => {
            const key = Object.keys(rem).find(c => nk(c) === nk(l.c));
            if (!key) return;
            const r = rem[key];
            if (l.s) {
                const sk = Object.keys(r.subs).find(s => nk(s) === nk(l.s));
                if (!sk) return;
                const v = r.subs[sk]; r.subs[sk] = 0; r.sum = Math.max(0, r.sum - v); t.spent += v;
            } else { t.spent += r.sum; r.sum = 0; Object.keys(r.subs).forEach(s => { r.subs[s] = 0; }); }
        };
        const all = living.concat(pay, incRows);
        all.forEach(t => t.links.filter(l => l.c && l.s).forEach(l => claim(t, l)));
        all.forEach(t => t.links.filter(l => l.c && !l.s).forEach(l => claim(t, l)));
        // 1б) привязки к долгам, картам, кредитам, ломбарду, целям. Если на один инструмент смотрят несколько задач
        // («первая половина», «вторая половина»), платежи делятся по порядку: каждая берёт не больше своего плана, последняя — остаток.
        const instRem = {}, instName = {}, instTasks = {};
        (inst || []).forEach(o => {
            if (!INST_KINDS.includes(o && o.k)) return;
            const key = o.k + "|" + nk(o.n);
            instRem[key] = (instRem[key] || 0) + num(o.s); instName[key] = instName[key] || { k: o.k, name: String(o.n || "") };
        });
        all.forEach(t => t.links.filter(l => l.k).forEach(l => {
            const key = l.k + "|" + nk(l.n), arr = instTasks[key] = instTasks[key] || [];
            if (!arr.includes(t)) arr.push(t);
        }));
        Object.keys(instTasks).forEach(key => {
            let r = instRem[key] || 0;
            instTasks[key].forEach((t, i) => {
                const take = i === instTasks[key].length - 1 ? r : Math.min(r, Math.max(0, t.plan));
                t.spent += take; r -= take;
            });
            instRem[key] = 0;
        });
        // 2) задачи без привязки — как раньше, по совпадению названия (только с тем, что осталось)
        const used = new Set();
        living.filter(t => !t.links.length).forEach(t => {
            const stem = nk(t.title).slice(0, 5), srcName = t.src.startsWith("cat:") ? nk(t.src.slice(4).split("|")[0]) : "";
            Object.keys(rem).forEach(c => {
                if (used.has(c) || rem[c].sum <= 0.005) return;
                const k = nk(c);
                if ((srcName && k.includes(srcName)) || (stem.length >= 4 && k.includes(stem))) { used.add(c); t.spent += rem[c].sum; rem[c].sum = 0; }
            });
        });
        living.forEach(t => { t.spent = Math.round(t.spent * 100) / 100; t.left = t.plan - t.spent; });
        pay.concat(incRows).forEach(t => { t.spent = Math.round(t.spent * 100) / 100; });
        const other = Object.keys(rem).filter(c => rem[c].sum > 0.005).map(c => ({ name: c, spent: Math.round(rem[c].sum * 100) / 100 })).sort((a, b) => b.spent - a.spent);
        const otherSum = other.reduce((a, x) => a + x.spent, 0);
        const livingPlan = living.reduce((a, t) => a + t.plan, 0);
        const livingSpent = living.reduce((a, t) => a + t.spent, 0) + otherSum;
        const otherInst = Object.keys(instRem).filter(k => instRem[k] > 0.005 && instName[k].k !== "inc" && instName[k].k !== "salary")
            .map(k => ({ k: instName[k].k, n: instName[k].name, spent: Math.round(instRem[k] * 100) / 100 }));
        const sf = fundShortfall(P);
        const free = incPlan - payPlan - savedPlan - sf.sum - livingPlan;   // сколько остаётся после ВСЕГО по плану (в минусе — не хватает)
        return { hasLiving: living.length > 0, incPlan, incFact, payPlan, payFact, savedPlan, savedFact, shortfall: sf, living, pay, other, otherSum,
            livingPlan, livingSpent, livingLeft: livingPlan - livingSpent, free, strict, skippedBm, otherInst, incRows,
            unlinked: living.filter(t => !t.links.length).map(t => t.title) };
    }

    // ---- Перенос месяца из «Конструктора бюджета» в план ----
    // Общий фонд и платежи из него не трогаются; личные блоки собираются заново из конструктора.
    // Совпавшие по названию задачи сохраняют id, галочку, привязки и заметку; оплаченные не удаляются.
    // M — месяц конструктора, base — план этого месяца, inst: { card:[], credit:[], debt:[] } — названия из «Финансов».
    function fromBudget(M, base, newId, inst) {
        const P = JSON.parse(JSON.stringify(base));
        const shared = s => (isFundSec(s) && P.sections.some(r => r.payFrom === s.key)) || !!secPayFrom(P, s);
        const mine = P.sections.filter(s => !shared(s)), kept = P.sections.filter(shared);
        const pool = mine.flatMap(s => s.tasks), used = new Set(), keys = new Set();
        const myShare = kept.filter(isFundSec).flatMap(s => s.tasks).find(t => taskKind(t) === "in" && t.who !== "other");
        const dict = (inst && inst.dict) || [];
        // одна статья справочника = одно название, как бы она ни называлась в плане и конструкторе
        const entry = title => dict.find(e => [e.title].concat(e.also || []).some(n => nk(n) === nk(title)));
        const canon = title => { const e = entry(title); return nk(e ? e.title : title); };
        const autoLink = title => {
            const x = nk(title), e = entry(title);
            if (e && e.link) return e.link;
            if (/досроч/.test(x) && /,/.test(title)) return [];
            if (/ломбард/.test(x) && /процент/.test(x)) return [{ k: "lombard", n: "" }];
            if (/кредитка/.test(x)) return ((inst && inst.card) || []).slice(0, 1).map(n => ({ k: "card", n }));
            const credit = ((inst && inst.credit) || []).find(n => x.includes(nk(n).replace("кредит", "")));
            if (credit) return [{ k: "credit", n: credit }];
            return ((inst && inst.debt) || []).filter(n => x.includes(nk(n))).slice(0, 1).map(n => ({ k: "debt", n }));
        };
        const out = [], byType = {};
        let count = 0;
        const section = (type, title) => {
            if (byType[type + nk(title)]) return byType[type + nk(title)];
            const fits = s => !keys.has(s.key) && (type === "in" ? isIncSec(s) : type === "save" ? isFundSec(s)
                : isExpSec(s) && isLivingSec(s) === (type === "live"));
            const old = mine.find(s => fits(s) && nk(s.title) === nk(title)) || mine.find(fits);
            const s = { key: old ? old.key : "own_" + type + "_" + out.length, title, income: type === "in", fund: type === "save", rec: old ? !!old.rec : true, tasks: [] };
            if (type === "live") s.living = true;
            keys.add(s.key); out.push(s);
            return byType[type + nk(title)] = s;
        };
        const add = (type, blockTitle, it) => {
            const p = num(it.plan);
            if (p <= 0) return;
            if (type === "out" && myShare && /взнос.*кот[её]л/i.test(it.title)) { myShare.plan = p; count++; return; }
            // долг в котёл — это мой взнос в фонд, а не второй платёж рядом с ним
            if (type === "out" && /долг.*кот[её]л/i.test(it.title)) {
                const due = kept.filter(isFundSec).flatMap(s => s.tasks).find(t => taskKind(t) === "in" && t.who !== "other" && /долг|задолж/i.test(t.title));
                if (due) { due.plan = p; if (it.done) due.done = true; count++; return; }
            }
            const old = pool.find(t => !used.has(t) && canon(t.title) === canon(it.title));
            if (old) used.add(old);
            const t = Object.assign({ id: newId(), note: "", src: "manual" }, old, { title: it.title, plan: p, done: !!(it.done || (old && old.done && !old.paid)) });
            if (type !== "save") { t.bid = it.id; t.paid = !!it.done; } // paid — отмечено бюджетом, в плане не снимается
            delete t.pct; delete t.pctBase; delete t.bm;
            if (type === "save") t.kind = "in"; else delete t.kind;
            if (!(t.link && t.link.length)) {
                const e = entry(it.title), cat = it.cat || (e && e.cat);
                const l = type === "in" ? (e && e.link) || [] : cat ? [{ c: cat, s: "" }] : autoLink(it.title);
                if (l.length) t.link = l;
            }
            section(type, blockTitle).tasks.push(t); count++;
        };
        M.blocks.forEach(b => (b.items || []).forEach(it => {
            if (b.type === "live" && it.fx) add("out", "Платежи", it); else add(b.type, b.title, it);
        }));
        if (num(M.take) > 0) add("in", "Доходы", { title: "Из накоплений", plan: M.take });
        const removed = [];
        const hasSalary = M.blocks.some(b => b.type === "in" && (b.items || []).some(it => /зарплат/i.test(it.title) && num(it.plan) > 0));
        mine.forEach(s => {
            // старые ручные строки зарплаты задваивают строку из бюджета
            const dup = t => hasSalary && isIncSec(s) && !t.bid && !isDone(t) && /^\s*зарплат/i.test(t.title);
            s.tasks.filter(t => !used.has(t) && dup(t)).forEach(t => removed.push(t.title));
            const rest = s.tasks.filter(t => !used.has(t) && !dup(t)), paid = rest.filter(isDone);
            // при автообновлении ручные задачи плана не трогаем: уходят только строки, удалённые в бюджете
            const auto = !!(inst && inst.auto), stay = auto ? rest.filter(t => !t.bid || (isDone(t) && !t.paid)) : paid;
            rest.filter(t => !stay.includes(t) && !isDone(t)).forEach(t => removed.push(t.title));
            if (!stay.length && !(auto && !s.tasks.length)) return;
            const to = out.find(x => x.key === s.key);
            if (to) to.tasks.push(...stay); else out.push(Object.assign({}, s, { tasks: stay }));
        });
        P.sections = kept.concat(out);
        return { plan: P, count, removed };
    }

    // План — зеркало бюджета: обновляет уже созданный план месяца из конструктора. Прошлые месяцы не трогает.
    // Возвращает id строк бюджета, оплаченных в других разделах (долг, кредит, категория): по ним галочка ставится сама.
    function mirror(ym) {
        const autoPaid = new Set();
        const M = (AppStorage.get("budget_own", {}) || {})[ym], plans = AppStorage.get("plans", {}) || {};
        if (!M || !Array.isArray(M.blocks) || !plans[ym] || ym < UI.date.month()) return autoPaid;
        const names = key => (AppStorage.get(key, []) || []).map(x => x.nazvanie).filter(Boolean);
        const debt = [...new Set((AppStorage.get("dolgi", []) || []).map(d => d.kto).filter(Boolean))];
        const before = JSON.stringify(plans[ym]);
        let n = 0;
        const id = () => "b" + Date.now().toString(36) + (n++) + Math.random().toString(36).slice(2, 6);
        const src = typeof YB !== "undefined" ? { blocks: YB.view(ym, M.blocks), take: M.take } : M;   // зарплата — из «Учёта»
        const P = fromBudget(src, plans[ym], id, { card: names("kartki"), credit: names("kredity"), debt, dict: typeof Dict !== "undefined" ? Dict.list() : [], auto: true }).plan;
        const V = budgetView(P, Calc.spentTree(ym, true) || {}, Calc.instSpent ? Calc.instSpent(ym) : []);
        const rows = V.living.concat(V.pay);
        P.sections.forEach(s => s.tasks.forEach(t => {
            const r = t.bid && rows.find(x => x.id === t.id);
            if (!r || isDone(t) || !r.links.length || !(r.plan > 0) || r.spent < r.plan - 0.5) return;
            t.done = true; t.paid = true; autoPaid.add(t.bid);
        }));
        if (JSON.stringify(P) !== before) { plans[ym] = P; AppStorage.set("plans", plans); }
        return autoPaid;
    }

    // Кратко по плану (для списка месяцев): n задач, d сделано, p/f — расходы (план/оплачено)
    function stats(pl) {
        let n = 0, d = 0, p = 0, f = 0;
        (pl.sections || []).forEach(s => (s.tasks || []).forEach(t => {
            n++;
            if (isDone(t)) d++;
            if (isExpSec(s)) { const pp = num(t.plan); p += pp; if (isDone(t)) f += pp; }
        }));
        return { n, d, p, f };
    }

    // ---- Новый месяц ----
    // carry: true — перенести невыполненное; false — только блоки без задач; "clean" — чистый лист.
    // Повторяющиеся блоки (rec) приносят все задачи заново (не оплачены); фонды остаются всегда.
    // Основа — ближайший более ранний месяц из plans. plans не меняется: возвращается новый план.
    function buildMonth(plans, ym, carry, newId) {
        const P0 = blankPlan(ym);
        const prevKeys = Object.keys(plans || {}).filter(k => k < ym).sort();
        if (!prevKeys.length || carry === "clean") return P0;
        const prev = plans[prevKeys[prevKeys.length - 1]];
        prev.sections.forEach(s => {
            const keep = s.rec ? s.tasks : (carry ? s.tasks.filter(t => !isDone(t)) : []);
            const tasks = keep.map(t => {
                const o = { id: newId(), title: t.title, note: t.note || "", plan: num(t.plan), done: false };
                if (t.kind) o.kind = t.kind;
                if (t.who) o.who = t.who;
                if (t.pct > 0) { o.pct = t.pct; if (t.pctBase === "fact") o.pctBase = "fact"; }
                if (carry && !s.rec) o.from = prev.ym;
                return o;
            });
            if (tasks.length || s.rec || s.fund || carry === false) {
                const ns = { key: s.key, title: s.title, income: !!s.income, fund: !!s.fund, rec: !!s.rec, tasks };
                if (s.payFrom) ns.payFrom = s.payFrom;
                P0.sections.push(ns);
            }
        });
        return P0;
    }

    global.Plan = { MONTHS, num, addMonth, monthLabel, blankPlan, isIncSec, isFundSec, isExpSec, isDone, taskKind, secPayFrom,
        pctBase, applyPct, fundList, fundNet, fundCarry, fundShortfall, isLivingSec, isStrict, linksOf, INST_KINDS, budgetView, totals, stats, buildMonth, fromBudget, mirror };
})(typeof window !== "undefined" ? window : globalThis);
