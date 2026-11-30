// Testes do cálculo de estoque. Uso: node tools/teste-estoque.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const fonte = readFileSync(new URL("../js/estoque.js", import.meta.url), "utf8");
const E = await import("data:text/javascript;base64," + Buffer.from(fonte).toString("base64"));
const DIA = 86400000, now = Date.parse("2026-11-21T12:00:00"), hoje = "2026-11-21";
const ctx = (extra) => Object.assign({ now, hoje, entries: [], log: [] }, extra);
const med = (o) => Object.assign({ id: "m1", name: "Losartana", kind: "comprimido", mode: "fixo", times: ["08:00", "20:00"], active: true, stockOn: true, stockQty: 40, perDose: 1, stockUnit: "comprimidos", alertDays: 7 }, o);
const sit = (m, c) => E.situacao(E.listarItens([m], [])[0], c || ctx());

// 1) remédio de horário fixo: 2 por dia, 40 comprimidos = 20 dias
let s = sit(med({}));
assert.equal(s.perDay, 2); assert.equal(s.dias, 20); assert.equal(s.nivel, "ok");
// 2) 12 comprimidos = 6 dias: comprar em breve; 6 = 3 dias: urgente
assert.equal(sit(med({ stockQty: 12 })).nivel, "atencao");
assert.equal(sit(med({ stockQty: 6 })).nivel, "urgente");
assert.equal(sit(med({ stockQty: 0 })).nivel, "zerado");
// 3) meio comprimido: perDose 0,5 → 1/dia
assert.equal(sit(med({ perDose: 0.5 })).perDay, 1);
// 4) quantidade negativa (esqueceram de lançar a compra): aparece 0, marcado
s = sit(med({ stockQty: -4 })); assert.equal(s.qty, 0); assert.equal(s.negativo, true); assert.equal(s.nivel, "zerado");
// 5) tratamento com data final já coberto: não pede compra
s = sit(med({ stockQty: 10, end: "2026-11-25" })); // 5 dias × 2 = 10
assert.equal(s.cobreAteFim, true); assert.equal(s.nivel, "ok");
s = sit(med({ stockQty: 9, end: "2026-11-25" })); assert.notEqual(s.nivel, "ok");
// 6) suspenso/encerrado não alerta
assert.equal(sit(med({ stockQty: 0, active: false })).nivel, "parado");
assert.equal(sit(med({ stockQty: 0, end: "2026-11-01" })).nivel, "parado");
// 7) insulina fixa: 10 UI × 2 vezes = 20 UI/dia; 300 UI = 15 dias
s = sit(med({ kind: "insulina", units: 10, stockQty: 300, stockUnit: "UI" })); assert.equal(s.perDay, 20); assert.equal(s.dias, 15);
// 8) insulina conforme a glicemia: média dos últimos 14 dias
const doses = [0, 1, 2, 3, 4, 5, 6].map(i => ({ type: "dose", medId: "m1", units: 6, ms: now - i * DIA - 3600000 }));
s = sit(med({ kind: "insulina", mode: "glicemia", times: [], stockQty: 100 }), ctx({ entries: doses }));
assert.ok(s.estimado); assert.ok(Math.abs(s.perDay - 42 / 7) < 0.01, "média " + s.perDay); // 42 UI em 7 dias
s = sit(med({ kind: "insulina", mode: "glicemia", times: [], stockQty: 100 }), ctx());
assert.equal(s.perDay, null); assert.equal(s.nivel, "ok");
// 9) suprimento sem histórico e sem estimativa: só avisa pelo mínimo
const sup = (o) => Object.assign({ id: "s1", name: "Fraldas G", unit: "fraldas", stockQty: 30, alertDays: 7, active: true }, o);
const sits = (o, c) => E.situacao(E.listarItens([], [sup(o)])[0], c || ctx());
s = sits({}); assert.equal(s.perDay, null); assert.equal(s.nivel, "ok");
assert.equal(sits({ stockQty: 8, minQty: 10 }).nivel, "atencao");
// 10) estimativa informada: 5 por dia, 30 fraldas = 6 dias → comprar em breve
s = sits({ perDay: 5 }); assert.equal(s.dias, 6); assert.equal(s.nivel, "atencao"); assert.ok(s.informado);
// 11) consumo real anotado (10 dias, 60 fraldas usadas = 6/dia) vale mais que a estimativa informada
const log = [];
for (let i = 1; i <= 10; i++) log.push({ item: "sup:s1", type: "saida", qty: 6, ms: now - i * DIA });
s = sits({ perDay: 3, stockQty: 60 }, ctx({ log }));
assert.ok(Math.abs(s.perDay - 6) < 0.7, "perDay " + s.perDay); assert.equal(s.estimado, true);
// 12) poucos dias de dados: usa a estimativa informada, ou o provisório
s = sits({ perDay: 4 }, ctx({ log: [{ item: "sup:s1", type: "saida", qty: 5, ms: now - 3600000 }] })); assert.equal(s.perDay, 4);
s = sits({}, ctx({ log: [{ item: "sup:s1", type: "saida", qty: 5, ms: now - 3600000 }] })); assert.ok(s.provisorio);
// 13) lista de compras: zerado antes de urgente antes de atenção
const lista = E.precisaComprar(E.listarItens([med({ id: "a", name: "A", stockQty: 12 }), med({ id: "b", name: "B", stockQty: 0 }), med({ id: "c", name: "C", stockQty: 6 }), med({ id: "d", name: "D", stockQty: 100 })], []), ctx());
assert.deepEqual(lista.map(x => x.it.nome), ["B", "C", "A"]);
// 14) remédio sem controle de estoque não entra
assert.equal(E.listarItens([med({ stockOn: false })], []).length, 0);
// 15) frases
assert.equal(E.fraseDias(0.4), "menos de 1 dia"); assert.equal(E.fraseDias(1.5), "cerca de 1 dia"); assert.equal(E.fraseDias(9.9), "cerca de 9 dias"); assert.equal(E.fraseDias(95), "mais de 3 meses");

// 16) validade: sem dia vale até o fim do mês; datas impossíveis são recusadas
assert.deepEqual(E.validadeDe("", 3, 2027), { val: "2027-03-31", mes: true });
assert.deepEqual(E.validadeDe("15", "2", "2028"), { val: "2028-02-15", mes: false });
assert.equal(E.validadeDe("30", 2, 2027), null); assert.equal(E.validadeDe("", "", 2027), null);
assert.equal(E.textoValidade("2027-03-31", true), "03/2027"); assert.equal(E.textoValidade("2027-03-15", false), "15/03/2027");
assert.equal(E.somarDias("2026-11-20", 28), "2026-12-18"); assert.equal(E.diasEntre("2026-11-21", "2026-12-18"), 27);
// 17) lotes: mesma validade soma, ordem do que vence primeiro; sugerido ignora vencidos
let lotes = E.somarLote([], { val: "2027-08-31", mes: true }, 2);
lotes = E.somarLote(lotes, { val: "2027-03-31", mes: true }, 3);
lotes = E.somarLote(lotes, { val: "2027-08-31", mes: true }, 1);
assert.deepEqual(lotes.map(l => [l.val, l.n]), [["2027-03-31", 3], ["2027-08-31", 3]]);
assert.equal(E.contarFechados(lotes), 6);
assert.equal(E.loteSugerido([{ val: "2026-10-31", n: 2 }, { val: "2027-08-31", n: 1 }, { val: "2027-03-31", n: 1 }], hoje), 2);
assert.equal(E.loteSugerido([{ val: "2026-10-31", n: 2 }], hoje), -1);
// 18) prazo: o que vier antes, depois de aberto ou a validade
const ins = o => med(Object.assign({ kind: "insulina", name: "Insulina NPH", units: 18, times: ["08:00"], frOn: true, frCap: 300, frTeste: 3, frDias: 28, frQty: 300, frEm: "2026-11-20", frVal: "2027-03-31", frLotes: [{ val: "2027-03-31", mes: true, n: 4 }], stockUnit: "UI" }, o));
assert.equal(E.descarteFrasco(ins()), "2026-12-18");
assert.equal(E.descarteFrasco(ins({ frVal: "2026-11-30" })), "2026-11-30");
// 19) consumo inclui o teste da caneta: 18 + 3 = 21 UI por dia
assert.equal(E.consumoMed(ins(), ctx()).perDay, 21);
// glicemia: soma das doses + teste de cada aplicação
const dosesG = [1, 2, 3, 4, 5, 6, 7].map(i => ({ type: "dose", medId: "m1", units: 4, ms: now - i * DIA }));
assert.ok(Math.abs(E.consumoMed(ins({ mode: "glicemia", times: [] }), ctx({ entries: dosesG })).perDay - 7) < 0.01);
// 20) dias: o frasco aberto dá 14,3 dias; cada fechado, 300/21 = 14,3 dias (menos que o prazo de 28)
s = sit(ins()); assert.equal(s.qty, 4); assert.ok(Math.abs(s.dias - 5 * 300 / 21) < 0.01, "dias " + s.dias); assert.equal(s.nivel, "ok");
// consumo baixo: cada frasco só dura o prazo depois de aberto (28 dias), a sobra é descartada
s = sit(ins({ units: 2, frLotes: [{ val: "2027-08-31", n: 4 }] })); assert.ok(Math.abs(s.dias - (28 + 4 * 28)) < 0.01, "dias " + s.dias);
// e nunca passa da validade do último fechado (131 dias até 31/03/2027)
s = sit(ins({ units: 2 })); assert.equal(Math.round(s.dias), 131);
// fechado que vence antes da vez é perdido
let sim = E.simularFrascos(ins({ frLotes: [{ val: "2026-11-25", n: 3 }] }), 21, hoje);
assert.equal(sim.perdidos, 3); assert.equal(sim.bons, 3); // o frasco em uso ainda dura 14 dias
// 21) níveis: só o frasco em uso no fim → comprar; nada que sirva → acabou
assert.equal(sit(ins({ frQty: 120, frLotes: [] })).nivel, "atencao");
assert.equal(sit(ins({ frQty: 30, frLotes: [] })).nivel, "urgente");
assert.equal(sit(ins({ frQty: 0, frLotes: [] })).nivel, "zerado");
assert.equal(sit(ins({ frEm: "2026-10-01", frLotes: [] })).nivel, "zerado"); // passou do prazo
assert.equal(sit(ins({ frQty: 0, frLotes: [{ val: "2026-10-31", n: 2 }] })).nivel, "zerado"); // só vencidos
// 22) troca: sobra descartada, lote diminui; se a conta ficou negativa, a falta passa para o novo
let t = E.trocarFrasco(ins({ frQty: 40 }), 0, hoje);
assert.equal(t.sobra, 40); assert.equal(t.dados.frQty, 300); assert.equal(t.dados.frLotes[0].n, 3); assert.equal(t.dados.frEm, hoje); assert.equal(t.dados.frVal, "2027-03-31");
t = E.trocarFrasco(ins({ frQty: -15, frLotes: [{ val: "2027-03-31", n: 1 }] }), 0, hoje);
assert.equal(t.sobra, 0); assert.equal(t.dados.frQty, 285); assert.deepEqual(t.dados.frLotes, []);
t = E.trocarFrasco(ins({ frEm: null, frQty: 0 }), -1, hoje); assert.equal(t.dados.frQty, 300); assert.equal(t.dados.frVal, null); assert.equal(t.dados.frLotes[0].n, 4);
// 23) avisos
const tipos = m => E.alertasFrasco(m, ctx()).map(a => a.nivel + ":" + a.tipo);
assert.deepEqual(tipos(ins()), []);
assert.deepEqual(tipos(ins({ frEm: "2026-10-01" })), ["bad:prazo"]);
assert.deepEqual(tipos(ins({ frQty: 15 })), ["warn:fim"]);
assert.deepEqual(tipos(ins({ frQty: -5 })), ["bad:fim"]);
assert.deepEqual(tipos(ins({ frEm: "2026-10-25" })), ["warn:prazo"]); // até 22/11
assert.deepEqual(tipos(ins({ frEm: null })), ["warn:sem"]);
assert.deepEqual(tipos(ins({ frLotes: [{ val: "2026-10-31", n: 1 }] })), ["bad:vencido"]);
assert.deepEqual(tipos(ins({ frLotes: [{ val: "2026-11-25", n: 3 }] })), ["warn:sobra"]);
assert.deepEqual(tipos(ins({ active: false, frEm: "2026-10-01" })), []);
assert.equal(E.listarItens([ins()], [])[0].qty, 4);
// 24) material: 1 de cada item ligado à ação
const mats = [sup({ id: "t", name: "Tiras", auto: "glicemia" }), sup({ id: "l", name: "Lancetas", auto: "glicemia" }), sup({ id: "a", name: "Agulhas", auto: "agulha" }), sup({ id: "f" })];
assert.deepEqual(E.materialPadrao(mats, "glicemia", true).map(x => [x.id, x.qty]), [["l", 1], ["t", 1]]);
assert.deepEqual(E.materialPadrao(mats, "agulha", false).map(x => [x.id, x.qty]), [["a", 0]]);
const doseHoje = { type: "dose", medId: "m2", kind: "insulina", ms: now - 3600000 };
assert.equal(E.aplicacaoDeHoje([doseHoje], "m2", now), doseHoje);
assert.equal(E.aplicacaoDeHoje([doseHoje], "m3", now), null);
assert.equal(E.aplicacaoDeHoje([Object.assign({}, doseHoje, { ms: now - DIA })], "m2", now), null);
// 25) previsão do material automático
const sitM = (o, c) => E.situacao(E.listarItens([], [sup(o)])[0], c);
const glis = []; for (let d = 0; d < 7; d++) for (let k = 0; k < 3; k++) glis.push({ type: "medicao", glic: 100, ms: now - d * DIA - k * 3600000 - 1000 });
s = sitM({ auto: "glicemia", stockQty: 30 }, ctx({ entries: glis })); assert.ok(Math.abs(s.perDay - 3) < 0.01, "tiras/dia " + s.perDay); assert.equal(s.dias, 10);
// agulha: 1 por dia de cada insulina, mesmo com duas aplicações
const ap = []; for (let d = 0; d < 5; d++) for (const id of ["a", "b"]) for (let k = 0; k < 2; k++) ap.push({ type: "dose", kind: "insulina", medId: id, ms: now - d * DIA - k * 3600000 - 1000 });
s = sitM({ auto: "agulha", stockQty: 20 }, ctx({ entries: ap })); assert.ok(Math.abs(s.perDay - 2) < 0.01, "agulhas/dia " + s.perDay);
// sem histórico, agulha usa o número de insulinas cadastradas
s = sitM({ auto: "agulha", stockQty: 20 }, ctx({ meds: [ins({ id: "a" }), ins({ id: "b" })] })); assert.equal(s.perDay, 2);
// 26) remédio só quando precisar: sem gasto por dia, aviso pelo número de doses que restam
const sos = o => med(Object.assign({ mode: "sos", times: [], perDose: 2, alertDays: 5 }, o));
s = sit(sos({ stockQty: 40 })); assert.equal(s.perDay, null); assert.equal(s.dias, null); assert.equal(s.doses, 20); assert.equal(s.nivel, "ok");
assert.equal(sit(sos({ stockQty: 10 })).nivel, "atencao");
assert.equal(sit(sos({ stockQty: 4 })).nivel, "urgente");
s = sit(sos({ stockQty: 1 })); assert.equal(s.doses, 0); assert.equal(s.nivel, "urgente");
assert.equal(sit(sos({ stockQty: 0 })).nivel, "zerado");
assert.equal(sit(sos({ stockQty: 0, active: false })).nivel, "parado");
assert.equal(E.fraseDoses(0), "menos de 1 dose"); assert.equal(E.fraseDoses(1), "1 dose"); assert.equal(E.fraseDoses(7), "7 doses");
console.log("ok: todos os testes de estoque");
