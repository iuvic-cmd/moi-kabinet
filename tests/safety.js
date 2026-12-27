// Регрессии на потерю данных
const assert = require("assert"), { load } = require("./env.js");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("  ✓ " + name); };
const plain = x => JSON.parse(JSON.stringify(x));

test("слияние: чужая операция с тем же номером не затирает свою, ссылки opId переносятся", () => {
    const B = load().win.Backup, remap = new Map();
    const cur = [{ id: 1, data: "2026-12-01 10:00", tip: "Трата", summa: 100, koshel: "Карта", created: "a" }];
    const inc = [{ id: 1, data: "2026-12-02 10:00", tip: "Долг", summa: 5000, koshel: "Карта", created: "b" }];
    const m = plain(B.mergeOps(cur, inc, remap));
    assert.deepStrictEqual(m.map(o => o.id + ":" + o.summa), ["1:100", "2:5000"]);
    assert.strictEqual(B.remapRefs({ history: [{ opId: 1 }] }, remap).history[0].opId, 2);
    assert.strictEqual(B.mergeOps(m, inc).length, 2);   // повторный импорт без дублей
});
test("слияние: изменённая операция (тот же id и дата создания) заменяется", () => {
    const B = load().win.Backup;
    const m = B.mergeOps([{ id: 1, summa: 1, data: "x", created: "a" }], [{ id: 1, summa: 2, data: "y", created: "a" }]);
    assert.strictEqual(m.length, 1); assert.strictEqual(m[0].summa, 2);
});
test("повреждённый журнал сохраняется отдельно до перезаписи", () => {
    const e = load(), S = e.win.AppStorage, broken = '[{"id":1,"tip":"Трата"';
    e.localStorage.setItem("cabinet.v1.ops", broken);
    S.set("ops", []);
    assert.strictEqual(e.localStorage.getItem("cabinet.v1.backup_corrupt_ops"), broken);
    assert.ok(S.hasCorrupt());
});
test("нет места для копии повреждённого — запись отменяется, оригинал цел", () => {
    const e = load(), S = e.win.AppStorage, set = e.localStorage.setItem;
    set("cabinet.v1.ops", "{oops");
    e.localStorage.setItem = () => { throw new Error("quota"); };
    assert.throws(() => S.set("ops", []), /повреждены/);
    assert.strictEqual(e.localStorage.getItem("cabinet.v1.ops"), "{oops");
});
test("импорт: разметка и код в номерах, датах и суммах вычищаются, обычные значения не меняются", () => {
    const e = load();
    const src = { "cabinet.v1.plans": [{ id: "fin_reg_200 Интернет (дом) + ТВ" }], "cabinet.v1.ops": [{ id: 7, zametka: "a < b", data: "2026-12-01 10:00" }, { id: "x');alert(1)//" }],
        "cabinet.v1.wallets": { "Карта": "<img>", "Наличные": 5 }, "cabinet.v1.mileage_log": [{ id: "\"><img src=x>", date: "<b>" }] };
    const d = e.win.Backup.parse(JSON.stringify(src)).data;
    assert.deepStrictEqual(d["cabinet.v1.plans"], src["cabinet.v1.plans"]);
    assert.deepStrictEqual(d["cabinet.v1.ops"][0], src["cabinet.v1.ops"][0]);
    assert.ok(!/[()'"<>]/.test(d["cabinet.v1.ops"][1].id + d["cabinet.v1.mileage_log"][0].id + d["cabinet.v1.mileage_log"][0].date));
    assert.deepStrictEqual(d["cabinet.v1.wallets"], { "Карта": 0, "Наличные": 5 });
});

console.log("\n" + passed + " passed");
