// Проверки разделов «Мой кабинет»
const assert = require("assert");
const { load } = require("./env");
let ok = 0, fail = 0;
const test = (name, fn) => { try { fn(); ok++; console.log("  ✓ " + name); } catch (e) { fail++; console.log("  ✗ " + name + "\n    " + e.message); } };
const env = () => { const e = load(); e.run(`State.setWallets({"Наличные":1000,"Карта":5000})`); return e; };
const json = (e, code) => JSON.parse(e.run(`JSON.stringify(${code})`));

test("кредитный лимит не входит в активы, долг вычитается", () => {
    const e = env(); e.run(`AppStorage.set("kartki",[{id:1,nazvanie:"К",limit:20000,dolg:1500,den:10}])`);
    const n = json(e, "Cab.netWorth()");
    assert.strictEqual(n.assets, 6000); assert.strictEqual(n.debtTotal, 1500); assert.strictEqual(n.net, 4500);
});
test("перевод с комиссией: в расходы идёт только комиссия", () => {
    const e = env(); e.run(`FinanceAPI.transferFull({fromWallet:"Карта",toWallet:"Наличные",amount:1000,fee:10})`);
    assert.deepStrictEqual(json(e, "State.getWallets()"), { "Наличные": 2000, "Карта": 3990 });
    const r = json(e, `Cab.report("2026-12-01","2026-12-31")`);
    assert.strictEqual(r.income, 0); assert.strictEqual(r.expense, 10);
});
test("обязательство не создаёт расход до подтверждения; оплата переносит срок", () => {
    const e = env(); e.run(`Cab.save("cab_oblig",{id:"a",name:"Аренда",amount:500,wallet:"Карта",category:"Жильё",next:"2026-01-31",freq:"month",anchor:31})`);
    e.run("Cab.events(30)"); assert.strictEqual(e.run("State.getOps().length"), 0);
    e.run(`Cab.payObligation("a",{wallet:"Карта",amount:500})`);
    assert.strictEqual(e.run("State.getOps().length"), 1);
    assert.strictEqual(e.run(`Cab.find("cab_oblig","a").next`), "2026-02-28");
    assert.strictEqual(e.run(`Cab.nextDate("2026-02-28","month",31)`), "2026-03-31");
});
test("инвестиция — не доход и не расход; капитал не меняется; отмена возвращает", () => {
    const e = env(); e.run(`Cab.save("cab_invest",{id:"i",name:"ETF",cur:"MDL",cost:0,value:""})`);
    e.run(`Cab.investMove("i",{type:"Пополнение",amount:2000,wallet:"Карта"})`);
    assert.strictEqual(e.run("Cab.netWorth().net"), 6000);
    assert.strictEqual(json(e, `Cab.report("2026-12-01","2026-12-31")`).expense, 0);
    assert.strictEqual(e.run("Integrity.check().issues.filter(i=>i.code==='wallet'&&/Карта/.test(i.title)).length"), 1); // стартовый остаток задан без операции
    e.run("FinanceAPI.undo(1)");
    assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 5000);
    assert.strictEqual(e.run(`Cab.find("cab_invest","i").moves.length`), 0);
});
test("импорт: разбор, дубликаты, только история не меняет остаток", () => {
    const e = env();
    e.run(`var rows = Cab.parseCsv('Дата;Сумма;Описание\\n05.12.2026;-1 234,50;"Маркет; центр"\\n06.12.2026;300;Возврат')`);
    e.run(`var it = Cab.prepareImport(rows.slice(1),{date:0,amount:1,note:2},{wallet:"Карта",category:"Прочее",incomeCategory:"Прочее"})`);
    assert.deepStrictEqual(json(e, "it.map(x=>[x.date,x.tip,x.amount])"), [["2026-12-05", "Трата", 1234.5], ["2026-12-06", "Доход", 300]]);
    e.run(`var b = FinanceAPI.importOps(it,{wallet:"Карта",affect:false})`);
    assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 5000);
    assert.strictEqual(e.run(`Cab.prepareImport(rows.slice(1),{date:0,amount:1,note:2},{wallet:"Карта"}).filter(x=>x.dup).length`), 2);
    e.run("FinanceAPI.undo(1)"); assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 5000);
    e.run("FinanceAPI.undoImport(b)"); assert.strictEqual(e.run("State.getOps().length"), 0);
});
test("импорт с изменением остатка и его отмена", () => {
    const e = env(); e.run(`var b = FinanceAPI.importOps([{date:"2026-12-05",tip:"Трата",amount:100,category:"Прочее"}],{wallet:"Карта",affect:true})`);
    assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 4900);
    e.run("FinanceAPI.undoImport(b)"); assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 5000);
});
test("CSV не даёт формулы; неверные даты отклоняются", () => {
    const e = env();
    assert.ok(e.run(`Cab.toCsv([["=1+1",-5]])`).includes("'=1+1;-5"));
    assert.strictEqual(e.run(`Cab.importDate("31.02.2026")`), "");
    assert.strictEqual(e.run(`Cab.importAmount("1.234,56")`), 1234.56);
});
test("дата создания, изменения и журнал правок операции", () => {
    const e = env(); e.run(`FinanceAPI.spend({wallet:"Карта",amount:10,category:"Прочее"})`);
    assert.ok(e.run("State.getOps()[0].created"));
    e.run(`FinanceAPI.opEdit({id:1,category:"Прочее",amount:20,wallet:"Карта",date:"2026-12-01"})`);
    assert.ok(e.run("State.getOps()[0].updated"));
    e.run("FinanceAPI.undo(1)");
    assert.deepStrictEqual(json(e, "State.getAudit().map(a=>a.act)"), ["изменена", "удалена"]);
});
test("цели: прогресс и платёж в месяц; работа: часы через полночь", () => {
    const e = env(); e.run(`Cab.goalAdd({name:"Отпуск",target:1200,cur:"EUR",current:300,end:"2027-03-01"})`);
    const g = json(e, "Cab.goals()[0]"); assert.strictEqual(g.pct, 25); assert.strictEqual(g.perMonth, 300);
    assert.strictEqual(e.run(`Cab.hoursBetween("22:00","02:30")`), 4.5);
});
test("переводы из выгрузки не импортируются как доход", () => {
    const e = env();
    const r = json(e, `Cab.prepareImport([["2026-12-01","Перевод","100"],["2026-12-01","Долг","5"],["2026-12-01","Трата","7"]],{date:0,type:1,amount:2},{wallet:"Карта"})`);
    assert.deepStrictEqual(r.map(x => !!x.error), [true, true, false]);
});
test("JSON-копия старого «Учёта» открывается в новой версии", () => {
    const e = env();
    assert.deepStrictEqual(json(e, `Object.keys(Backup.parse('{"uchot.v2.wallets":{"A":1}}').data)`), ["cabinet.v1.wallets"]);
});
test("скутер: сроки попадают в события и свободные деньги", () => {
    const e = env();
    e.run(`State.setScooter({startKm:1000,currentKm:2900}); State.setComponent("oil",{lastKm:1000,history:[{date:"2026-10-01",km:1000,cost:200}]});
        State.setOfficial("insurance",{nextDate:"2026-12-20",cost:900,history:[]})`);
    const ev = json(e, `Cab.events(30).filter(x=>x.link.startsWith("cash.html")).map(x=>[x.link,x.date,x.pay,x.overdue])`);
    assert.deepStrictEqual(ev, [["cash.html#acc_oil", "2026-12-01", false, false], ["cash.html#acc_off_insurance", "2026-12-20", true, false]]);
    assert.strictEqual(e.run("Cab.freeMoney().due"), 900);
    assert.strictEqual(e.run("State.getOps().length"), 0);
});
test("работа берёт топливо и пробег из «Скутера» без двойного счёта", () => {
    const e = env();
    e.run(`State.setFuel([{id:"f",date:"2026-12-01",total:100,liters:4}]); State.setMileageLog([{id:"m",date:"2026-12-01",trip:50,km:50}]);
        Cab.save("cab_work",{date:"2026-12-01",source:"Курьер",fuelCost:100,fuelL:4,km:50,expenses:10});
        Cab.save("cab_work",{date:"2026-12-02",source:"Курьер",fuelCost:30,km:20});
        FinanceAPI.spend({wallet:"Карта",amount:25,category:"Скутер: Мойка",addCategory:true})`);
    const s = json(e, `Cab.workStats("2026-12-01","2026-12-31")`);
    assert.deepStrictEqual([s.fuelCost, s.fuelL, s.km, s.costs], [130, 4, 70, 165]);
});
test("срочные платежи смены включают обязательства кабинета", () => {
    const e = env(); e.run(`Cab.save("cab_oblig",{name:"Интернет",amount:200,wallet:"Карта",next:"2026-12-03"}); Cab.save("cab_oblig",{name:"Потом",amount:1,wallet:"Карта",next:"2026-12-20"})`);
    assert.deepStrictEqual(json(e, "Cab.dueNow().map(x=>x.title)"), ["Интернет"]);
});
test("коммуналка: оплата пишет расход один раз; отмена в «Финансах» возвращает долг", () => {
    const e = env(); e.run(`var id = Util.saveBill({type:"water",amount:"120,5",period:"2026-12"})`);
    assert.strictEqual(e.run("Cab.events(62).filter(x=>x.link==='#utility'&&x.pay).length"), 1);
    assert.strictEqual(e.run("Cab.freeMoney().free"), 5879.5);
    e.run(`var op = Util.pay(id,{wallet:"Карта"})`);
    assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 4879.5);
    assert.strictEqual(e.run("Cab.freeMoney().free"), 5879.5);
    assert.throws(() => e.run(`Util.pay(id,{wallet:"Карта"})`));
    e.run("FinanceAPI.undo(op)");
    assert.strictEqual(e.run("Util.bills()[0].isPaid"), false);
    e.run(`Util.pay(id,{wallet:"Карта"}); Util.unpay(id)`);
    assert.strictEqual(e.run(`State.getWallets()["Карта"]`), 5000);
});
test("коммуналка: перенос копии без расходов и без дублей; показания не убывают", () => {
    const e = env(); e.run(`var src = {payments:[{id:"p",type:"gas",amount:300,period:"2026-11",isPaid:true,paidAt:"2026-11-20T10:00:00Z"}],meters:[{id:"m",name:"Газ",unit:"м³"}],readings:[{id:"r",meterId:"m",value:10,date:"2026-11-15"}]}`);
    assert.deepStrictEqual(json(e, "Util.importData(src)"), { bills: 1, meters: 1, readings: 1 });
    assert.deepStrictEqual(json(e, "Util.importData(src)"), { bills: 0, meters: 0, readings: 0 });
    assert.strictEqual(e.run("State.getOps().length"), 0);
    assert.throws(() => e.run(`Util.saveReading({meterId:"m",value:"5",date:"2026-12-01"})`));
    e.run(`Util.saveReading({meterId:"m",value:"14,5",date:"2026-12-01"})`);
    assert.strictEqual(e.run(`Util.readings("m")[1].delta`), 4.5);
});


test("коммуналка: нет двойного платежа и удаления чужой операции", () => {
    const e = env(); e.run(`var a = Util.saveBill({type:"water",amount:100,period:"2026-12"}); var op = Util.pay(a,{wallet:"Карта"})`);
    assert.throws(() => e.run(`Util.saveBill({type:"water",amount:100,period:"2026-12"})`));
    assert.throws(() => e.run(`Util.saveBill({id:a,type:"water",amount:150,period:"2026-12"})`));
    e.run(`FinanceAPI.undo(op); FinanceAPI.spend({wallet:"Карта",amount:7,category:"Прочее",addCategory:true})`);
    assert.strictEqual(e.run("Util.bills()[0].isPaid"), false);
    e.run("Util.unpay(a)");
    assert.strictEqual(e.run("State.getOps().length"), 1);
    e.run(`FinanceAPI.spend({wallet:"Карта",amount:100,category:"💡 Коммуналка",addCategory:true})`);
    assert.strictEqual(e.run(`Util.similar(Util.bills()[0]).length`), 1);
    assert.strictEqual(e.run(`Util.importData({payments:[{id:"z",type:"water",amount:100,period:"2026-12"}]}).bills`), 0);
});


console.log(`\n${ok} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
