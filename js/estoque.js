// Estoque de remédios e suprimentos (fraldas etc.): quanto tem, para quantos dias dá e quando comprar.
// Insulina de caneta é controlada por frasco: um em uso (com prazo depois de aberto) e os fechados por validade.
// Tiras, lancetas e agulhas podem sair do estoque sozinhas junto com o registro.
// Não depende do navegador, para poder ser testado com números (tools/teste-estoque.mjs).

const DIA = 86400000;

export const chaveMed = id => "med:" + id;
export const chaveSup = id => "sup:" + id;

const ms = t => (t && typeof t.toMillis === "function" ? t.toMillis() : typeof t === "number" ? t : 0);
const num = (v, pad) => (typeof v === "number" && isFinite(v) ? v : pad);

/** Junta os remédios com estoque controlado e os suprimentos numa lista só. */
export function listarItens(meds, supplies) {
  const out = [];
  for (const m of meds || []) {
    if (!m.stockOn) continue;
    out.push({
      key: chaveMed(m.id), tipo: "med", id: m.id, nome: m.name, raw: m,
      unidade: m.stockUnit || "unidades", qty: num(m.stockQty, 0), alertDays: num(m.alertDays, 7),
      pack: num(m.pack, 0), minQty: 0, perDay: 0, quando: ms(m.stockAt), por: m.stockBy || null
    });
    if (m.frOn) Object.assign(out[out.length - 1], { frasco: true, unidade: "frascos", qty: contarFechados(m.frLotes), pack: 0 });
  }
  for (const s of supplies || []) {
    if (s.active === false) continue;
    out.push({
      key: chaveSup(s.id), tipo: "sup", id: s.id, nome: s.name, raw: s,
      unidade: s.unit || "unidades", qty: num(s.stockQty, 0), alertDays: num(s.alertDays, 7),
      pack: num(s.pack, 0), minQty: num(s.minQty, 0), perDay: num(s.perDay, 0), quando: ms(s.stockAt), por: s.stockBy || null
    });
  }
  return out;
}

/** Quanto de um remédio sai por dia. perDay null = ainda não dá para saber. */
export function consumoMed(m, ctx) {
  if (m.active === false) return { perDay: 0, parado: "suspenso" };
  if (m.end && m.end < ctx.hoje) return { perDay: 0, parado: "encerrado" };
  const insulina = m.kind === "insulina";
  if (m.mode === "sos") return { perDay: null }; // só quando precisa: não há gasto previsto por dia
  const teste = m.frOn ? num(m.frTeste, 0) : 0; // unidades descartadas no teste da caneta, a cada aplicação
  if (m.mode === "glicemia") {
    const doses = (ctx.entries || []).filter(e => e.type === "dose" && e.medId === m.id && e.ms >= ctx.now - 14 * DIA);
    if (!doses.length) return { perDay: null };
    const primeira = Math.min(...doses.map(e => e.ms));
    const dias = Math.min(14, Math.max(3, Math.ceil((ctx.now - primeira) / DIA)));
    const soma = doses.reduce((s, e) => s + (Number(e.units) || 0) + teste, 0);
    return { perDay: soma / dias, estimado: true };
  }
  const por = insulina ? (Number(m.units) || 0) + teste : (m.perDose > 0 ? m.perDose : 1);
  return { perDay: (m.times || []).length * por };
}

/** Quanto de um suprimento sai por dia, pelo que os cuidadores anotaram nos últimos 14 dias. */
export function consumoSup(it, ctx) {
  if (it.raw && it.raw.auto) return consumoAuto(it, ctx);
  const mov = (ctx.log || []).filter(l => l.item === it.key && l.ms >= ctx.now - 14 * DIA);
  const saidas = mov.filter(l => l.type === "saida").reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const primeiro = mov.length ? Math.min(...mov.map(l => l.ms)) : ctx.now;
  const diasDados = (ctx.now - primeiro) / DIA;
  if (saidas > 0 && diasDados >= 3) return { perDay: saidas / Math.min(14, Math.ceil(diasDados)), estimado: true };
  if (it.perDay > 0) return { perDay: it.perDay, informado: true };
  if (saidas > 0) return { perDay: saidas / Math.max(1, diasDados), estimado: true, provisorio: true };
  return { perDay: null };
}

/**
 * Situação de um item.
 * nivel: "ok" | "atencao" (comprar em breve) | "urgente" (comprar já) | "zerado" | "parado" (remédio suspenso ou encerrado)
 */
export function situacao(it, ctx) {
  if (it.frasco) return situacaoFrasco(it, ctx);
  const bruto = it.qty;
  const q = Math.max(0, bruto);
  const c = it.tipo === "med" ? consumoMed(it.raw, ctx) : consumoSup(it, ctx);
  const perDay = c.perDay;
  const dias = perDay > 0 ? q / perDay : null;
  const r = {
    qty: q, negativo: bruto < 0, perDay, dias, estimado: !!c.estimado, provisorio: !!c.provisorio, informado: !!c.informado,
    acabaEm: dias != null ? ctx.now + dias * DIA : null, nivel: "ok", cobreAteFim: false
  };
  if (c.parado) { r.nivel = "parado"; r.parado = c.parado; return r; }
  if (it.tipo === "med" && it.raw.mode === "sos") {
    // sem horário: o aviso é por número de doses que ainda restam (o campo alertDays guarda esse número)
    r.doses = Math.floor(q / (it.raw.perDose > 0 ? it.raw.perDose : 1) + 1e-9);
    if (q <= 0) r.nivel = "zerado";
    else if (r.doses <= Math.min(2, it.alertDays)) r.nivel = "urgente";
    else if (r.doses <= it.alertDays) r.nivel = "atencao";
    return r;
  }
  if (q <= 0) { r.nivel = "zerado"; return r; }
  if (dias != null) {
    const fim = it.tipo === "med" ? it.raw.end : null;
    if (fim) {
      const restam = Math.max(0, Math.round((new Date(fim + "T00:00") - new Date(ctx.hoje + "T00:00")) / DIA) + 1);
      if (q >= perDay * restam) r.cobreAteFim = true;
    }
    if (!r.cobreAteFim) {
      if (dias <= Math.min(3, it.alertDays)) r.nivel = "urgente";
      else if (dias <= it.alertDays) r.nivel = "atencao";
    }
  }
  if (r.nivel === "ok" && it.minQty > 0 && q <= it.minQty) r.nivel = "atencao";
  return r;
}

const PESO = { zerado: 0, urgente: 1, atencao: 2, ok: 3, parado: 4 };
/** Itens que precisam de compra, do mais urgente para o menos. */
export function precisaComprar(itens, ctx) {
  return itens
    .map(it => ({ it, s: situacao(it, ctx) }))
    .filter(x => x.s.nivel === "zerado" || x.s.nivel === "urgente" || x.s.nivel === "atencao")
    .sort((a, b) => PESO[a.s.nivel] - PESO[b.s.nivel] || (a.s.dias == null) - (b.s.dias == null) || (a.s.dias || 0) - (b.s.dias || 0));
}

export const ROTULO_NIVEL = { zerado: "Acabou", urgente: "Comprar já", atencao: "Comprar em breve", ok: "Em dia", parado: "Sem uso agora" };

export const fraseDoses = n => (n < 1 ? "menos de 1 dose" : n === 1 ? "1 dose" : n + " doses");

export function fraseDias(dias) {
  if (dias == null) return "";
  if (dias < 1) return "menos de 1 dia";
  if (dias < 2) return "cerca de 1 dia";
  if (dias >= 60) return "mais de " + Math.floor(dias / 30) + " meses";
  return "cerca de " + Math.floor(dias) + " dias";
}

/* ---------- frascos de insulina ---------- */
const meioDia = dia => Date.parse(dia + "T12:00:00Z");
/** Quantos dias vão de "de" até "ate" (datas "AAAA-MM-DD"). */
export const diasEntre = (de, ate) => Math.round((meioDia(ate) - meioDia(de)) / DIA);
export const somarDias = (dia, n) => new Date(meioDia(dia) + n * DIA).toISOString().slice(0, 10);
export const contarFechados = lotes => (lotes || []).reduce((s, l) => s + (num(l.n, 0) > 0 ? l.n : 0), 0);

/** Monta a validade a partir de dia (opcional), mês e ano. Sem dia, vale até o fim do mês. Devolve null se não existir. */
export function validadeDe(dia, mes, ano) {
  const m = Number(mes), a = Number(ano), semDia = dia === "" || dia == null;
  if (!(m >= 1 && m <= 12) || !(a >= 2000 && a <= 2100)) return null;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const d = semDia ? ultimo : Number(dia);
  if (!Number.isInteger(d) || d < 1 || d > ultimo) return null;
  const p = n => String(n).padStart(2, "0");
  return { val: a + "-" + p(m) + "-" + p(d), mes: semDia };
}
export function textoValidade(val, soMes) {
  if (!val) return "sem validade anotada";
  const [a, m, d] = val.split("-");
  return soMes ? m + "/" + a : d + "/" + m + "/" + a;
}
/** Junta frascos que chegaram aos lotes guardados (mesma validade soma), do que vence primeiro ao último. */
export function somarLote(lotes, validade, n) {
  const out = (lotes || []).map(l => Object.assign({}, l));
  const igual = out.find(l => l.val === validade.val);
  if (igual) igual.n += n; else out.push({ val: validade.val, mes: !!validade.mes, n });
  return out.filter(l => l.n > 0).sort((a, b) => a.val.localeCompare(b.val));
}
/** Posição do lote que deve ser aberto: o que vence primeiro e ainda não venceu. -1 se não houver. */
export function loteSugerido(lotes, hoje) {
  let melhor = -1;
  (lotes || []).forEach((l, i) => {
    if (l.n > 0 && l.val >= hoje && (melhor < 0 || l.val < lotes[melhor].val)) melhor = i;
  });
  return melhor;
}
/** Último dia de uso do frasco aberto: o que vier antes, o prazo depois de aberto ou a validade. */
export function descarteFrasco(m) {
  if (!m.frEm) return null;
  const prazo = somarDias(m.frEm, num(m.frDias, 0));
  return m.frVal && m.frVal < prazo ? m.frVal : prazo;
}
/**
 * Troca do frasco da caneta. "indice" é o lote de onde saiu o novo (-1 = não estava anotado).
 * A sobra do anterior é descartada; se a conta tinha ficado negativa (trocaram antes de anotar), a falta passa para o novo.
 */
export function trocarFrasco(m, indice, dia) {
  const lotes = (m.frLotes || []).map(l => Object.assign({}, l));
  const lote = indice >= 0 ? lotes[indice] : null;
  if (lote) lote.n -= 1;
  const antes = num(m.frQty, 0);
  return {
    dados: { frLotes: lotes.filter(l => l.n > 0), frEm: dia, frVal: lote ? lote.val : null, frQty: num(m.frCap, 0) + (m.frEm ? Math.min(0, antes) : 0) },
    sobra: m.frEm ? Math.max(0, Math.round(antes * 10) / 10) : 0
  };
}
/**
 * Para quantos dias dão o frasco em uso e os fechados, gastando "porDia" unidades.
 * Cada frasco aberto dura no máximo o prazo depois de aberto; fechado que vence antes da vez é perdido.
 */
export function simularFrascos(m, porDia, hoje) {
  let t = 0, vencidos = 0, perdidos = 0, bons = 0;
  const descarte = descarteFrasco(m);
  const qty = Math.max(0, num(m.frQty, 0));
  const diasAberto = descarte ? diasEntre(hoje, descarte) + 1 : 0;
  const abertoServe = qty > 0 && diasAberto > 0;
  if (abertoServe) t = porDia > 0 ? Math.min(qty / porDia, diasAberto) : 0;
  const lotes = (m.frLotes || []).slice().sort((a, b) => a.val.localeCompare(b.val));
  for (const l of lotes) {
    for (let i = 0; i < num(l.n, 0); i++) {
      const ate = diasEntre(hoje, l.val) + 1;
      if (ate <= 0) { vencidos++; continue; }
      bons++;
      if (!(porDia > 0)) continue;
      if (t >= ate) perdidos++;
      else t += Math.min(num(m.frCap, 0) / porDia, num(m.frDias, 0), ate - t);
    }
  }
  return { dias: porDia > 0 ? t : null, vencidos, perdidos, bons, abertoServe, descarte };
}
function situacaoFrasco(it, ctx) {
  const m = it.raw, c = consumoMed(m, ctx), perDay = c.perDay;
  const sim = simularFrascos(m, perDay, ctx.hoje);
  const r = {
    qty: sim.bons, negativo: false, perDay, dias: sim.dias, estimado: !!c.estimado, provisorio: false, informado: false,
    acabaEm: sim.dias != null ? ctx.now + sim.dias * DIA : null, nivel: "ok", cobreAteFim: false, frasco: sim
  };
  if (c.parado) { r.nivel = "parado"; r.parado = c.parado; return r; }
  if (!sim.abertoServe && !sim.bons) { r.nivel = "zerado"; return r; }
  if (sim.dias == null) { if (!sim.bons) r.nivel = "atencao"; return r; }
  if (m.end && sim.dias >= Math.max(0, diasEntre(ctx.hoje, m.end) + 1)) r.cobreAteFim = true;
  else if (sim.dias <= Math.min(3, it.alertDays)) r.nivel = "urgente";
  else if (sim.dias <= it.alertDays) r.nivel = "atencao";
  return r;
}
/** Avisos sobre os frascos de uma insulina. nivel "bad" (agir agora) ou "warn"; o tipo "sobra" só interessa à tela do estoque. */
export function alertasFrasco(m, ctx) {
  const c = consumoMed(m, ctx);
  if (!m.stockOn || !m.frOn || c.parado) return [];
  const sim = simularFrascos(m, c.perDay, ctx.hoje);
  const out = [], add = (nivel, tipo, texto) => out.push({ nivel, tipo, texto });
  const curta = d => d.slice(8, 10) + "/" + d.slice(5, 7);
  const qty = num(m.frQty, 0);
  if (!m.frEm) add("warn", "sem", "Nenhum frasco em uso anotado.");
  else if (ctx.hoje > sim.descarte) add("bad", "prazo", "O frasco em uso passou do prazo (era até " + curta(sim.descarte) + "). Troque o frasco.");
  else {
    const proxima = (Number(m.units) || 10) + num(m.frTeste, 0);
    const faltam = diasEntre(ctx.hoje, sim.descarte);
    if (qty <= 0) add("bad", "fim", "Pela conta, o frasco em uso acabou. Trocou o frasco?");
    else if (qty < proxima) add("warn", "fim", "Frasco no fim: restam cerca de " + Math.floor(qty) + " UI. Trocou o frasco?");
    if (faltam <= 2) add("warn", "prazo", faltam === 0 ? "Hoje é o último dia do frasco em uso." : "O prazo do frasco em uso acaba em " + curta(sim.descarte) + ".");
  }
  if (sim.vencidos) add("bad", "vencido", sim.vencidos === 1 ? "1 frasco fechado está vencido: não use." : sim.vencidos + " frascos fechados estão vencidos: não use.");
  if (sim.perdidos) add("warn", "sobra", sim.perdidos === 1 ? "No ritmo atual, 1 frasco fechado vence antes de ser usado." : "No ritmo atual, " + sim.perdidos + " frascos fechados vencem antes de serem usados.");
  return out;
}

/* ---------- material que sai sozinho ---------- */
export const ROTULO_AUTO = { glicemia: "a cada medição de glicose", agulha: "na 1ª aplicação do dia de cada insulina" };
export const itensAuto = (supplies, auto) => (supplies || []).filter(s => s.active !== false && s.auto === auto).sort((a, b) => a.name.localeCompare(b.name));
/** O que vem preenchido na hora do registro: 1 de cada item ligado àquela ação ("usar" falso = vem zerado). */
export function materialPadrao(supplies, auto, usar) {
  return itensAuto(supplies, auto).map(s => ({ id: s.id, nome: s.name, un: s.unit || "unidades", tem: Math.max(0, num(s.stockQty, 0)), qty: usar ? 1 : 0 }));
}
const diaLocal = t => { const d = new Date(t), p = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); };
/** Última aplicação deste remédio no dia de hoje (a agulha dela é reaproveitada). */
export function aplicacaoDeHoje(entries, medId, now) {
  const hoje = diaLocal(now);
  return (entries || []).filter(e => e.type === "dose" && e.medId === medId && diaLocal(e.ms) === hoje).sort((a, b) => b.ms - a.ms)[0] || null;
}
function consumoAuto(it, ctx) {
  const ini = ctx.now - 14 * DIA;
  const recentes = (ctx.entries || []).filter(e => e.ms >= ini && e.ms <= ctx.now);
  let eventos;
  if (it.raw.auto === "agulha") {
    const porDia = new Map();
    recentes.filter(e => e.type === "dose" && e.kind === "insulina").forEach(e => {
      const k = e.medId + "|" + diaLocal(e.ms);
      if (!porDia.has(k) || e.ms < porDia.get(k)) porDia.set(k, e.ms);
    });
    eventos = [...porDia.values()];
  } else eventos = recentes.filter(e => e.type === "medicao" && e.glic != null).map(e => e.ms);
  const manuais = (ctx.log || []).filter(l => l.item === it.key && l.type === "saida" && l.ms >= ini);
  const total = eventos.length + manuais.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const quando = eventos.concat(manuais.map(l => l.ms));
  const dias = quando.length ? (ctx.now - Math.min(...quando)) / DIA : 0;
  if (eventos.length && dias >= 3) return { perDay: total / Math.min(14, Math.ceil(dias)), estimado: true };
  if (it.raw.auto === "agulha") {
    const insulinas = (ctx.meds || []).filter(m => m.kind === "insulina" && m.active !== false && (!m.end || m.end >= ctx.hoje)).length;
    if (insulinas) return { perDay: insulinas, informado: true };
  }
  if (it.perDay > 0) return { perDay: it.perDay, informado: true };
  if (total > 0) return { perDay: total / Math.max(1, dias), estimado: true, provisorio: true };
  return { perDay: null };
}
