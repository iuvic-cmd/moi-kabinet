// Регрессии по аудиту 02.01.2027
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const { load, ROOT } = require("./env");
let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log("  ✓ " + name); }
    catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}
function env() {
    const e = load("2027-01-02");
    ["js/domain/yearbudget.js", "js/domain/dict.js", "js/domain/debtsim.js"].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), e.ctx));
    return e;
}
const json = (e, c) => JSON.parse(e.run(`JSON.stringify(${c})`));

test("дата: объект Date и чужой формат не попадают в журнал", () => {
    const e = env();
    e.run(`State.setWallets({ "Наличные": 100 }); FinanceAPI.spend({ date: UI.date.stamp(new Date()), wallet: "Наличные", amount: 1, category: "x" });
           FinanceAPI.spend({ date: "Sat Jan 02 2027 11:00:01 GMT+0200", wallet: "Наличные", amount: 1, category: "x" })`);
    json(e, `State.getOps()`).forEach(o => assert.match(o.data, /^2027-01-02 \d\d:\d\d$/));
});
test("v9: испорченная дата восстанавливается, рассрочка становится кредитом, повторный запуск ничего не меняет", () => {
    const e = env();
    e.run(`State.setOps([{ id: 1, data: "  01 2027 21:53:49 T+0200", created: "2027-01-01T19:53:49Z", tip: "Трата", summa: 5, koshel: "a" }]);
           AppStorage.set("rassrochki", [{ id: 1, nazvanie: "iPhone", summa: 32448, plat: 2516, den: 28, ostatok: 2516, posl: "2026-12" }]);
           AppStorage.set("plans", { "2027-01": { goal: "По «Бюджету». Остаток за месяц: -529", sections: [{ tasks: [{ link: [{ k: "installment", n: "iPhone" }] }] }] } });
           Schema.run(); Schema.run()`);
    assert.match(json(e, `State.getOps()[0].data`), /^2027-01-01 \d\d:53$/);
    const k = json(e, `AppStorage.get("kredity")`);
    assert.strictEqual(k.length, 1); assert.strictEqual(k[0].ostatok, 2516); assert.strictEqual(k[0].stavka, 0);
    const p = json(e, `AppStorage.get("plans")["2027-01"]`);
    assert.strictEqual(p.goal, ""); assert.deepStrictEqual(p.sections[0].tasks[0].link, [{ k: "credit", n: "Рассрочка iPhone" }]);
});
function budget(e) {
    e.run(`AppStorage.set("budget_own", { "2027-01": { blocks: [
              { type: "in", title: "Доходы", items: [{ id: "s", title: "Зарплата (после налога)", plan: 18600 }] },
              { type: "out", title: "Платежи", items: [{ id: "d", title: "Сырбу", plan: 2150 }, { id: "k", title: "Долг в котел", plan: 1062 }] }, { type: "live", title: "Жизнь", items: [] }] } });
           State.setDays({ "2026-12-05": { total: 1000, night: 0, ap: 0 } });
           AppStorage.set("dolgi", [{ id: 1, kto: "Сырбу", napr: "Я должен", summa: 4300, ostatok: 4100 }]);
           State.setOps([{ id: 1, data: "2027-01-01 10:00", tip: "Долг", napr: "вернул я", kat: "Сырбу", summa: 200, koshel: "a" }]);
           AppStorage.set("plans", { "2027-01": { v: 2, ym: "2027-01", sections: [
              { key: "f", title: "Котёл", fund: true, tasks: [{ id: "a", title: "Внесение Ювик", plan: 2400, kind: "in" }, { id: "b", title: "Внести задолженность", plan: 1062, kind: "in" }] },
              { key: "c", title: "Комунальные", payFrom: "f", tasks: [] },
              { key: "i", title: "Доходы", income: true, tasks: [{ id: "m1", title: "Зарплата (ещё налог)", plan: 6294 }, { id: "m2", title: "подзаработок", plan: 4000 }] }] } });
           Plan.mirror("2027-01")`);
}
test("план: зарплата из «Учёта», без задвоения зарплаты и долга в котёл", () => {
    const e = env(); budget(e);
    const t = json(e, `AppStorage.get("plans")["2027-01"].sections.flatMap(s => s.tasks)`);
    assert.strictEqual(t.find(x => x.bid === "s").plan, 1000);
    assert.ok(!t.some(x => x.id === "m1")); assert.ok(t.some(x => x.id === "m2"));
    assert.strictEqual(t.filter(x => x.plan === 1062).length, 1);
});
test("бюджет: частичный возврат долга уменьшает «Не оплачено», «К оплате» совпадает", () => {
    const e = env(); budget(e);
    assert.strictEqual(e.run(`YB.balance("2027-01").unpaid`), 3012);
    assert.strictEqual(e.run(`Cab.freeMoney().due`), 3012);
});
test("симулятор долгов: различает общий бюджет и отдельные месяцы", () => {
    const e = env();
    const r = json(e, `DebtSim.simulate([{ id: 1, name: "К", bal: 1000, mr: 0, min: 100 }], { budget: 200, budgets: [50], strategy: "avalanche" })`);
    assert.ok(r.short && !r.shortBase); assert.strictEqual(r.shortMonths, 1);
});
console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
