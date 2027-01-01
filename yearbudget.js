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
  function totals(ym) {
    const d = load()[ym]; if (!d) return null;
    const t = { in: 0, out: 0, live: 0, save: 0, liveCap: 0 };
    d.blocks.forEach(b => { t[b.type] += sum(b); if (b.type === "live") t.liveCap += sum(b, it => !it.fx); });
    t.take = cushion(load(), ym).used;
    t.free = t.in - t.out - t.live - t.save + t.take;
    return t;
  }
  // траты месяца «на жизнь» (без фиксированных платежей) и за конкретный день
  function spentOps(ym, day) {
    const fixed = new Set(State.getFixedCats()), sys = ["💳 Проценты по кредиткам", "🏛 Проценты по кредитам", "🥇 Проценты по ломбарду"];
    let tot = 0, today = 0;
    (State.getOps() || []).forEach(o => {
      if (!o || typeof o !== "object") return;
      let a = 0;
      if (o.tip === "Трата") a = Math.abs(+(o.baz != null ? o.baz : o.summa) || 0);
      else if (o.tip === "Кредитка" && o.napr === "покупка") a = Math.abs(+o.summa || 0);
      else return;
      const ds = String(o.data || o.date || "").trim().replace(/^(\d{1,2})\.(\d{1,2})\.(\d{4}).*/, (_, d, m, y) => y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0")).slice(0, 10);
      const bm = /^\d{4}-\d{2}$/.test(o.pm || "") ? o.pm : ds.slice(0, 7);
      if (bm !== ym || !o.kat || sys.includes(o.kat) || fixed.has(o.kat)) return;
      tot += a; if (ds === day && !o.yb) today += a;
    });
    return { tot: Math.round(tot * 100) / 100, today: Math.round(today * 100) / 100 };
  }
  const PRAISE = ["Так держать, кошелёк дышит 😌", "Молодец! Бюджет тобой гордится 👏", "Вот это дисциплина. Хоть в учебник 📘", "Экономия — твой талант 💪"];
  const OKAY = ["В рамках. Но не расслабляйся 😉", "Норма выполнена, дальше без фокусов 🙂", "Укладываешься. Продолжай в том же духе 👌"];
  const SCOLD = ["Эй! Мы же договорились 😠", "Ну и куда это годится? 🤨", "Кошелёк плачет, а ты где-то гуляешь 😤", "Бюджет — не рекомендация, а закон! 👮"];
  // Итог для карточки «Сегодня»
  function today(ym, day) {
    ym = ym || UI.date.month(); day = day || UI.date.local();
    if (!isYb(ym)) return null;
    const T = totals(ym); if (!T || T.liveCap <= 0) return null;
    const dim = UI.date.daysIn(ym), dd = +day.slice(8, 10), left = dim - dd + 1;
    const S = spentOps(ym, day), before = S.tot - S.today;
    const allow = Math.max(0, Math.floor((T.liveCap - before) / left));
    const monthLeft = T.liveCap - S.tot, pace = T.liveCap / dim * dd;
    const k = (dd + Math.round(S.tot)) % 4;
    let lvl, msg;
    if (monthLeft < 0) { lvl = "bad"; msg = "🚨 Бюджет месяца пробит на " + Math.round(-monthLeft) + " лей! " + SCOLD[k] + " До конца месяца — ни лея сверх."; }
    else if (S.today > allow && allow >= 0 && S.today > 0) { lvl = "bad"; msg = SCOLD[k] + " Сегодня сверх нормы " + Math.round(S.today - allow) + " лей. Завтра затягиваем пояс."; }
    else if (S.tot > pace * 1.15 && dd > 3) { lvl = "warn"; msg = "⚠️ Темп трат выше плана на " + Math.round(S.tot - pace) + " лей. Притормози, пока не поздно 😬"; }
    else if (S.today > allow * 0.8 && S.today > 0) { lvl = "ok"; msg = OKAY[k % 3]; }
    else { lvl = "good"; msg = PRAISE[k]; }
    return { allow, spentToday: S.today, rest: Math.max(0, allow - S.today), cap: T.liveCap, spent: S.tot, monthLeft, left, lvl, msg };
  }
  g.YB = { YEAR, isYb, totals, cushion, today, spentOps, ymOf };
})(window);
