import {
  configurado, auth, db, vapidKey, obterMessaging,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, deleteUser,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot,
  query, where, orderBy, limit, serverTimestamp, Timestamp, writeBatch, increment, getToken, deleteToken, onMessage
} from "./fb.js";
import {
  $, esc, p2, dayStr, hm, dm, dmy, dmHm, longDay, shortDay, MIN, DIA,
  MOMENTOS, LOCAIS, RODIZIO, INSULINAS, TIPOS, normUser, emailDe, fmtNum,
  slotsDoDia, mapaDoses, ehIOS, emModoApp, VERSAO_APP
} from "./util.js";
import * as EST from "./estoque.js";
import * as REL from "./relatorio.js";

const S = {
  view: "auth", authMode: "entrar", authMsg: "",
  uid: null, name: "", isAdmin: false,
  cfg: { patientName: "Maria José Pimenta", tz: "" },
  caregivers: {}, meds: [], entries: [], supplies: [], log: [], codigos: {}, leitorOk: false, unsubs: [], busyEst: false,
  tab: "hoje", hist: "med", range: 3, fim: "", ponto: null, rolagem: {}, mapaPts: {}, more: 60,
  base0: 0, olderIni: 0, older: [], semMais: false, carregandoAntigos: false,
  confirm: null, confirmT: null,
  sig: "", lastMinute: "",
  err: null, authBusy: false, pushState: "default", msgOuvindo: false,
  relDias: 15, relDe: "", relAte: "", relBusy: false, relMsg: "", relArq: null, relCache: null, relAberto: {},
  installEvt: null
};

/* ---------- utilidades de tela ---------- */
const nomeDe = uid => (S.caregivers[uid] && S.caregivers[uid].name) || "Alguém";
let sheetOnClose = null;

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3400);
}
function openSheet(html, opts) {
  opts = opts || {};
  const ov = $("#ov"), p = $("#panel");
  p.oninput = p.onclick = p.onchange = null; // nada do painel anterior continua valendo
  p.innerHTML = html; ov.hidden = false;
  sheetOnClose = opts.onClose || null;
  setTimeout(() => { const f = p.querySelector("[autofocus]"); if (f) f.focus(); }, 30);
  tickStamp();
}
function closeSheet() {
  $("#ov").hidden = true; $("#panel").innerHTML = "";
  if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
}
function tickStamp() {
  const d = new Date();
  document.querySelectorAll("[data-stamp]").forEach(el => { el.textContent = dmHm(d); });
}
const setErr = m => { const e = $("#f-err"); if (e) e.textContent = m || ""; };
const numVal = id => { const el = $("#" + id); const v = el && el.value.trim().replace(",", "."); return v === "" || v == null ? NaN : Number(v); };
const radio = nome => { const r = document.querySelector('input[name="' + nome + '"]:checked'); return r ? r.value : ""; };

async function guardado(fn, okMsg) {
  const b = $("#save"); if (b) b.disabled = true;
  try {
    await fn();
    closeSheet();
    if (okMsg) toast(okMsg);
  } catch (e) {
    if (b) b.disabled = false;
    if (e && e.code === "permission-denied") setErr("Não foi permitido. Se este registro já existe ou seu acesso foi alterado, fale com o administrador.");
    else setErr("Não foi possível salvar. Verifique a conexão e tente de novo.");
  }
}

/* ---------- login ---------- */
function authMsg(e) {
  const c = (e && e.code) || "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return "Usuário ou senha incorretos.";
  if (c.includes("email-already-in-use")) return "Esse usuário já existe. Escolha outro nome de usuário ou use Entrar.";
  if (c.includes("weak-password")) return "A senha precisa ter pelo menos 6 caracteres.";
  if (c.includes("network")) return "Sem internet. Tente de novo.";
  if (c.includes("too-many")) return "Muitas tentativas. Aguarde alguns minutos.";
  if (c.includes("operation-not-allowed")) return "Falta ativar o login por e-mail e senha no Firebase. Veja o passo 2 do COMO_CONFIGURAR.";
  return "Não foi possível continuar (" + (c || "erro") + ").";
}

function bannerIOS() {
  if (ehIOS() && !emModoApp()) {
    return '<div class="notice info"><b>iPhone:</b> para receber os avisos de remédio, toque em Compartilhar no Safari, depois em <b>Adicionar à Tela de Início</b>, e abra o app pelo ícone novo. Precisa do iOS 16.4 ou mais novo.</div>';
  }
  return "";
}

function renderAuth() {
  S.view = "auth";
  $("#top").hidden = true; $("#tabs").hidden = true;
  const m = S.authMode;
  const campos = {
    entrar: '<label class="fld">Usuário<input id="a-user" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" autofocus></label>' +
            '<label class="fld">Senha<input id="a-pass" type="password" autocomplete="current-password"></label>',
    novo: '<label class="fld">Seu nome<span class="u">como os outros cuidadores vão ver você</span><input id="a-nome" type="text" maxlength="40" autocomplete="name" placeholder="Ex.: Maria (filha)" autofocus></label>' +
          '<label class="fld">Código da família<span class="u">quem administra o app passa para você</span><input id="a-code" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>' +
          '<label class="fld">Usuário para entrar<span class="u">letras e números, sem espaços</span><input id="a-user" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"></label>' +
          '<label class="fld">Crie uma senha<span class="u">mínimo de 6 caracteres</span><input id="a-pass" type="password" autocomplete="new-password"></label>',
    admin: '<label class="fld">Chave de instalação<span class="u">a que você colocou nas regras do Firestore</span><input id="a-key" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus></label>' +
           '<label class="fld">Nome da paciente<input id="a-pac" type="text" maxlength="80" value="' + esc(S.cfg.patientName) + '"></label>' +
           '<label class="fld">Seu nome<input id="a-nome" type="text" maxlength="40" autocomplete="name" placeholder="Ex.: Caio"></label>' +
           '<label class="fld">Seu usuário<input id="a-user" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"></label>' +
           '<label class="fld">Sua senha<span class="u">mínimo de 6 caracteres</span><input id="a-pass" type="password" autocomplete="new-password"></label>' +
           '<label class="fld">Código da família<span class="u">os cuidadores digitam este código uma vez, para criar o acesso deles</span><input id="a-code" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>'
  };
  const rotulo = { entrar: "Entrar", novo: "Criar meu acesso", admin: "Instalar como administrador" };
  $("#main").innerHTML =
    '<div class="auth"><img class="logo" src="icons/icon-192.png" alt=""><div><h1>Cuidados da Vó</h1><p class="muted" style="margin:4px 0 0">Pressão, glicemia e remédios, compartilhados entre quem cuida.</p></div>' +
    bannerIOS() +
    (m === "admin" ? '<div class="notice info">Use esta opção só uma vez, na primeira instalação.</div>' :
      '<div class="seg" role="group"><button type="button" data-auth="entrar" aria-pressed="' + (m === "entrar") + '">Entrar</button><button type="button" data-auth="novo" aria-pressed="' + (m === "novo") + '">Primeiro acesso</button></div>') +
    (S.authMsg ? '<div class="notice bad">' + esc(S.authMsg) + "</div>" : "") +
    '<form id="f-auth" class="card stack" novalidate>' + campos[m] +
    '<label style="display:flex;gap:10px;align-items:center;font-size:.9rem"><input type="checkbox" id="a-show" style="width:22px;height:22px"> Mostrar a senha</label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<button class="btn primary block" id="a-go" type="submit">' + rotulo[m] + "</button></form>" +
    (m === "admin" ? '<button class="linkbtn" type="button" data-auth="entrar">Voltar</button>' :
      '<button class="linkbtn" type="button" data-auth="admin">Sou o administrador e vou instalar o app</button>') + "</div>";
}

async function enviarAuth() {
  const m = S.authMode;
  const usuario = normUser($("#a-user").value), senha = $("#a-pass").value;
  S.authMsg = ""; setErr("");
  if (usuario.length < 3) return setErr("O usuário precisa ter pelo menos 3 letras ou números, sem espaços.");
  if (senha.length < 6) return setErr("A senha precisa ter pelo menos 6 caracteres.");
  let nome = "", code = "", chave = "", pac = "";
  if (m !== "entrar") {
    nome = $("#a-nome").value.trim(); code = $("#a-code").value.trim().toUpperCase();
    if (!nome) return setErr("Escreva seu nome.");
    if (code.length < 4) return setErr("Informe o código da família (mínimo de 4 caracteres).");
  }
  if (m === "admin") {
    chave = $("#a-key").value.trim(); pac = $("#a-pac").value.trim();
    if (!chave) return setErr("Informe a chave de instalação.");
    if (!pac) return setErr("Informe o nome da paciente.");
  }
  const btn = $("#a-go"); btn.disabled = true;
  try {
    if (m === "entrar") {
      await signInWithEmailAndPassword(auth, emailDe(usuario), senha);
      return;
    }
    S.authBusy = true;
    const cred = await createUserWithEmailAndPassword(auth, emailDe(usuario), senha);
    try {
      if (m === "novo") {
        await setDoc(doc(db, "caregivers", cred.user.uid), { name: nome, username: usuario, joinCode: code, createdAt: serverTimestamp() });
      } else {
        const b = writeBatch(db);
        b.set(doc(db, "admins", cred.user.uid), { setupKey: chave, createdAt: serverTimestamp() });
        b.set(doc(db, "config", "app"), { patientName: pac, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo", createdAt: serverTimestamp() });
        b.set(doc(db, "config", "secret"), { joinCode: code });
        b.set(doc(db, "caregivers", cred.user.uid), { name: nome, username: usuario, createdAt: serverTimestamp() });
        await b.commit();
      }
    } catch (e) {
      try { await deleteUser(cred.user); } catch (x) { /* segue */ }
      if (e && e.code === "permission-denied") {
        throw Object.assign(new Error("negado"), { code: m === "novo" ? "x-codigo" : "x-chave" });
      }
      throw e;
    }
    S.authBusy = false;
    await entrar(cred.user);
  } catch (e) {
    S.authBusy = false;
    btn.disabled = false;
    if (e.code === "x-codigo") setErr("Código da família incorreto.");
    else if (e.code === "x-chave") setErr("Chave incorreta, ou o app já foi instalado por alguém. Veja o COMO_CONFIGURAR.");
    else setErr(authMsg(e));
  }
}

/* ---------- sessão ---------- */
function pararDados() {
  S.unsubs.forEach(u => { try { u(); } catch (e) { /* segue */ } });
  S.unsubs = [];
  S.caregivers = {}; S.meds = []; S.entries = []; S.supplies = []; S.log = []; S.codigos = {}; S.leitorOk = false; S.relCache = null; S.ponto = null; S.err = null;
}

async function entrar(user) {
  S.uid = user.uid;
  try {
    const cg = await getDoc(doc(db, "caregivers", user.uid));
    if (!cg.exists()) {
      await signOut(auth);
      S.authMsg = "Seu acesso não está liberado. Use Primeiro acesso com o código da família.";
      S.authMode = "novo";
      renderAuth();
      return;
    }
    S.name = cg.data().name;
    const ad = await getDoc(doc(db, "admins", user.uid));
    S.isAdmin = ad.exists();
  } catch (e) {
    S.view = "auth";
    $("#main").innerHTML = '<div class="notice bad">Não foi possível abrir seus dados. Verifique a internet e <button class="linkbtn" type="button" data-act="recarregar">tente de novo</button>.</div>';
    return;
  }
  S.view = "app";
  $("#top").hidden = false; $("#tabs").hidden = false;
  iniciarDados();
  atualizarPush();
  render();
}

function iniciarDados() {
  pararDados();
  S.base0 = Date.now() - 60 * DIA;
  S.olderIni = S.base0; S.older = []; S.semMais = false;
  const falha = e => { S.err = (e && e.code) || "erro"; render(); };
  const lerDoc = d => {
    const x = d.data({ serverTimestamps: "estimate" });
    return Object.assign({}, x, { id: d.id, ms: x.ts && x.ts.toMillis ? x.ts.toMillis() : Date.now() });
  };
  S.unsubs.push(onSnapshot(collection(db, "caregivers"), s => {
    S.caregivers = {}; s.docs.forEach(d => { S.caregivers[d.id] = d.data(); });
    if (S.caregivers[S.uid]) S.name = S.caregivers[S.uid].name;
    render();
  }, falha));
  S.unsubs.push(onSnapshot(collection(db, "meds"), s => {
    S.meds = s.docs.map(d => Object.assign({}, d.data({ serverTimestamps: "estimate" }), { id: d.id }));
    render();
  }, falha));
  S.unsubs.push(onSnapshot(collection(db, "supplies"), s => {
    S.supplies = s.docs.map(d => Object.assign({}, d.data({ serverTimestamps: "estimate" }), { id: d.id }));
    render();
  }, falha));
  S.unsubs.push(onSnapshot(
    query(collection(db, "stockLog"), where("ts", ">=", Timestamp.fromMillis(Date.now() - 21 * DIA)), orderBy("ts", "desc"), limit(400)),
    s => { S.log = s.docs.map(lerDoc); render(); }, falha));
  S.unsubs.push(onSnapshot(
    query(collection(db, "entries"), where("ts", ">=", Timestamp.fromMillis(S.base0)), orderBy("ts", "desc"), limit(2500)),
    s => { S.entries = s.docs.map(lerDoc); render(); }, falha));
  // Códigos de barras já ligados a um item. O botão do leitor só aparece se o banco permitir esta parte
  // (regras do Firestore atualizadas); um problema aqui não atrapalha o resto do app.
  S.unsubs.push(onSnapshot(collection(db, "barcodes"), s => {
    S.codigos = {}; s.docs.forEach(d => { S.codigos[d.id] = d.data(); });
    if (!S.leitorOk) { S.leitorOk = true; render(); }
  }, () => { S.leitorOk = false; render(); }));
  S.unsubs.push(onSnapshot(doc(db, "config", "app"), s => {
    if (s.exists()) S.cfg = Object.assign({}, S.cfg, s.data());
    render();
  }, falha));
}

/* ---------- dados derivados ---------- */
const ultimo = filtro => S.entries.find(filtro);
/** Registros recentes (ao vivo) mais os antigos carregados sob demanda. */
const entradas = () => (S.older && S.older.length ? S.entries.concat(S.older) : S.entries);
const autorDe = e => (e.importado ? "histórico importado" : nomeDe(e.by));

async function carregarAntigos(ateMs) {
  if (S.carregandoAntigos || (S.semMais && !ateMs)) return;
  S.carregandoAntigos = true; render();
  try {
    const ini = ateMs ? Math.min(S.olderIni - 180 * DIA, ateMs - DIA) : S.olderIni - 180 * DIA;
    const snap = await getDocs(query(collection(db, "entries"),
      where("ts", ">=", Timestamp.fromMillis(ini)), where("ts", "<", Timestamp.fromMillis(S.olderIni)), orderBy("ts", "desc"), limit(4000)));
    const novos = snap.docs.map(d => {
      const x = d.data({ serverTimestamps: "estimate" });
      return Object.assign({}, x, { id: d.id, ms: x.ts && x.ts.toMillis ? x.ts.toMillis() : 0 });
    });
    S.olderIni = ini;
    // Só o botão "Carregar mais antigo" conclui que acabou: ao pular para uma data, pode haver registros antes dela.
    if (!novos.length && !ateMs) S.semMais = true;
    const ids = new Set(S.older.map(e => e.id));
    S.older = S.older.concat(novos.filter(e => !ids.has(e.id))).sort((a, b) => b.ms - a.ms);
    if (novos.length) toast(novos.length + " registros mais antigos carregados");
    else if (!ateMs) toast("Não há registros mais antigos");
    // se a pessoa pulou para uma data ainda mais antiga enquanto carregava, busca o resto
    setTimeout(() => { if (S.tab === "hist") garantirPeriodo(); }, 0);
  } catch (e) {
    toast("Não foi possível carregar o histórico antigo. Tente de novo.");
  }
  S.carregandoAntigos = false; render();
}
function rel(ms) {
  const m = Math.round((Date.now() - ms) / MIN);
  if (m < 1) return "agora mesmo";
  if (m < 60) return "há " + m + " min";
  const h = Math.floor(m / 60);
  if (h < 24) return "há " + h + " h";
  return dm(new Date(ms));
}
function slotsComStatus(ds) {
  const dadas = mapaDoses(S.entries);
  const agora = Date.now();
  return slotsDoDia(S.meds, ds).map(s => {
    const g = dadas[s.med.id + "|" + s.sched];
    let st = "futuro";
    if (g) st = "dado";
    else if (s.when.getTime() <= agora) st = agora - s.when.getTime() > 60 * MIN ? "atrasado" : "agora";
    return Object.assign({}, s, { key: s.med.id + "|" + s.sched, given: g, st });
  });
}
const CEDO = 90 * MIN;            // acima disso antes do horário, o app só pede uma confirmação mais clara
const ATRASO_ONTEM = 4 * 60 * MIN; // dose de ontem à noite continua visível por este tempo
const ANTECIPA_AMANHA = 2 * 60 * MIN; // dose do começo de amanhã já aparece para ser registrada
/** Horários da tela Hoje: os de hoje, os de ontem ainda sem registro e os de amanhã que estão chegando. */
function slotsDaHora() {
  const agora = Date.now();
  const ontem = slotsComStatus(dayStr(new Date(agora - DIA))).filter(s => !s.given && agora - s.when.getTime() <= ATRASO_ONTEM).map(s => Object.assign(s, { outroDia: "ontem" }));
  const amanha = slotsComStatus(dayStr(new Date(agora + DIA))).filter(s => s.when.getTime() - agora <= ANTECIPA_AMANHA).map(s => Object.assign(s, { outroDia: "amanhã" }));
  return ontem.concat(slotsComStatus(dayStr(new Date())), amanha);
}
const acharSlot = key => slotsDaHora().find(s => s.key === key);
const pendentes = () => slotsDaHora().filter(s => s.st === "agora" || s.st === "atrasado");
function faltaTxt(quando) {
  const m = Math.max(1, Math.round((quando.getTime() - Date.now()) / MIN));
  if (m < 60) return "daqui a " + m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  return "daqui a " + h + " h" + (r ? " " + r + " min" : "");
}
const ehInsulina = m => m.kind === "insulina";
/** Etiqueta de cor que diferencia as insulinas (a mesma colada na caneta). */
const CORES = { verde: "Verde", laranja: "Laranja" };
const corDe = m => (m && m.kind === "insulina" && CORES[m.cor] ? m.cor : "");
const etiqueta = m => { const c = corDe(m); return c ? '<span class="etiqueta ' + c + '">' + CORES[c] + "</span> " : ""; };
const faixa = m => { const c = corDe(m); return c ? " faixa " + c : ""; };
const emTratamento = m => m.active !== false && (!m.end || m.end >= dayStr(new Date()));
/** Em uso hoje: já começou e não acabou. */
const emUsoHoje = m => emTratamento(m) && (!m.start || m.start <= dayStr(new Date()));
const ehSos = m => m.mode === "sos";
function textoDoseMed(m) {
  if (ehInsulina(m)) return m.mode === "glicemia" ? "dose conforme a glicemia" : fmtNum(m.units) + " UI";
  return m.dose || "";
}

/* ---------- telas ---------- */
function bloco(label, valor, unidade, sub) {
  return '<div class="read"><span class="lbl">' + label + '</span><span class="val">' + valor + "<small>" + unidade + "</small></span>" + sub + "</div>";
}
function cardUltima() {
  const pa = ultimo(e => e.type === "medicao" && e.sys != null);
  const gl = ultimo(e => e.type === "medicao" && e.glic != null);
  const c1 = pa
    ? bloco("Pressão", pa.sys + "/" + pa.dia, "mmHg", '<span class="when">' + rel(pa.ms) + " · " + hm(new Date(pa.ms)) + "<br>" + (pa.pulse != null ? "pulso " + pa.pulse + " · " : "") + (pa.importado ? "" : "por ") + esc(autorDe(pa)) + "</span>")
    : bloco("Pressão", "-", "", '<span class="when">Ainda sem registro</span>');
  const c2 = gl
    ? bloco("Glicemia", gl.glic, "mg/dL", '<span class="when">' + rel(gl.ms) + " · " + hm(new Date(gl.ms)) + "<br>" + esc(MOMENTOS[gl.momento] || "") + " · " + (gl.importado ? "" : "por ") + esc(autorDe(gl)) + "</span>")
    : bloco("Glicemia", "-", "", '<span class="when">Ainda sem registro</span>');
  return '<div class="card reads">' + c1 + c2 + "</div>";
}
function botaoDose(s, grande) {
  const ins = ehInsulina(s.med);
  const futuro = s.st === "futuro";
  const cedo = futuro && s.when.getTime() - Date.now() > CEDO;
  const ask = !ins && S.confirm === s.key;
  const rot = ins ? "Aplicar" : ask ? (cedo ? "Ainda é cedo. Confirmar?" : "Confirmar: já dei") : futuro ? "Já dei" : "Dei agora";
  const cls = ask ? "warn" : futuro ? "" : "primary";
  return '<button class="btn ' + (grande ? "" : "sm ") + cls + '" data-act="' + (ins ? "dose-ins" : "dose") + '" data-key="' + esc(s.key) + '">' + rot + "</button>";
}
function slotRow(s) {
  const m = s.med;
  const direita = s.st === "dado" ? '<span class="chip ok">Dado ' + hm(new Date(s.given.ms)) + "</span>" : botaoDose(s, false);
  let sub = esc(textoDoseMed(m));
  if (s.st === "dado") {
    if (s.given.units != null && ehInsulina(m)) sub = esc(fmtNum(s.given.units) + " UI") + (s.given.site ? " · " + esc(LOCAIS[s.given.site] || "") : "");
    sub += " · por " + esc(nomeDe(s.given.by));
  }
  if (m.note && s.st !== "dado") sub += " · " + esc(m.note);
  if (s.st === "futuro") sub += " · " + faltaTxt(s.when);
  if (s.st === "atrasado") sub += ' · <b style="color:var(--bad)">atrasado</b>';
  return '<li class="slot ' + (s.st === "dado" ? "done" : "") + faixa(m) + '"><span class="tm">' + esc(s.time) + (s.outroDia ? "<small>" + s.outroDia + "</small>" : "") + '</span><div class="nm">' + etiqueta(m) + "<b>" + esc(m.name) + "</b><span>" + sub + "</span></div><div>" + direita + "</div></li>";
}
function cardsInsulinaLivre(hoje) {
  const livres = S.meds.filter(m => m.active !== false && m.mode === "glicemia" && (!m.start || m.start <= hoje) && (!m.end || m.end >= hoje));
  return livres.map(m => {
    const doHoje = S.entries.filter(e => e.type === "dose" && e.medId === m.id && dayStr(new Date(e.ms)) === hoje).sort((a, b) => a.ms - b.ms);
    return '<div class="card stack' + faixa(m) + '" style="gap:10px"><div>' + etiqueta(m) + '<b style="font-size:1.1rem">' + esc(m.name) + '</b><div class="muted small">Dose conforme a glicemia' + (m.note ? " · " + esc(m.note) : "") + "</div></div>" +
      (doHoje.length ? '<ul class="slots">' + doHoje.map(e => '<li class="slot"><span class="tm">' + hm(new Date(e.ms)) + '</span><div class="nm"><b>' + esc(fmtNum(e.units)) + ' UI</b><span>' + esc(LOCAIS[e.site] || "") + (e.glicBefore != null ? " · glicemia " + e.glicBefore : "") + " · por " + esc(nomeDe(e.by)) + "</span></div><span></span></li>").join("") + "</ul>" : '<div class="muted small">Nenhuma aplicação hoje.</div>') +
      '<button class="btn primary" data-act="dose-livre" data-id="' + esc(m.id) + '">Registrar aplicação</button></div>';
  }).join("");
}

/* ---------- remédio só quando precisar ---------- */
const dosesDe = medId => entradas().filter(e => e.type === "dose" && e.medId === medId).sort((a, b) => b.ms - a.ms);
function quandoFoi(ms) {
  const d = new Date(ms), k = dayStr(d);
  return (k === dayStr(new Date()) ? "hoje" : k === dayStr(new Date(Date.now() - DIA)) ? "ontem" : dm(d)) + " às " + hm(d);
}
function textoUltima(m) {
  const doses = dosesDe(m.id), e = doses[0];
  if (!e) return "Nenhum registro nos últimos 60 dias.";
  const hoje = doses.filter(x => dayStr(new Date(x.ms)) === dayStr(new Date())).length;
  return "Última: " + quandoFoi(e.ms) + (Date.now() - e.ms < DIA ? " (" + rel(e.ms) + ")" : "") + " por " + nomeDe(e.by) + (hoje > 1 ? " · " + hoje + " doses hoje" : "");
}
function cardSos() {
  const lista = S.meds.filter(m => ehSos(m) && emUsoHoje(m)).sort((a, b) => a.name.localeCompare(b.name));
  if (!lista.length) return "";
  return '<div class="sec-title"><h2>Quando precisar</h2></div><div class="card"><ul class="slots">' + lista.map(m =>
    '<li class="slot sem-hora"><div class="nm"><b>' + esc(m.name) + "</b><span>" + esc([m.dose, m.note].filter(Boolean).join(" · ")) + '</span><span class="ult">' + esc(textoUltima(m)) + '</span></div><button class="btn sm" data-act="dose-sos" data-id="' + esc(m.id) + '">Registrar</button></li>').join("") + "</ul></div>";
}
function sheetDoseSos(med) {
  const ultima = dosesDe(med.id)[0];
  const unidade = med.stockUnit || "unidades";
  openSheet("<h2>Registrar dose</h2>" +
    '<p class="muted" style="margin:0">' + esc([med.name, med.dose, "só quando precisar"].filter(Boolean).join(" · ")) + "</p>" +
    (med.note ? '<p class="hint">' + esc(med.note) + "</p>" : "") +
    '<div class="notice' + (ultima && Date.now() - ultima.ms < DIA ? " atencao" : "") + '" id="ultima">' + esc(textoUltima(med)) + "</div>" +
    '<div class="stamp">Será registrada em <b data-stamp></b> (hora deste aparelho)</div>' +
    (med.stockOn ? '<label class="fld">Quanto foi dado<span class="u">' + esc(unidade) + ' · sai do estoque</span><input class="big" id="f-qt" type="number" inputmode="decimal" min="0.1" step="0.5" value="' + esc(med.perDose > 0 ? med.perDose : 1) + '"></label>' : "") +
    '<label class="fld">Motivo (opcional)<input id="f-note" type="text" maxlength="140" placeholder="Ex.: dor de cabeça, febre"></label>' +
    '<p class="err" id="f-err" role="alert"></p><p class="hint">Depois de salvo, só o administrador consegue corrigir.</p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Confirmar: já dei</button></div>');
  let vista = ultima ? ultima.id : "";
  $("#save").onclick = () => {
    const atual = S.meds.find(x => x.id === med.id) || med;
    const extra = { sos: true };
    if ($("#f-qt")) {
      const qt = numVal("f-qt");
      if (!(qt > 0 && qt <= 1000)) return setErr("Informe quanto foi dado.");
      extra.qtd = qt;
      extra.doseText = [atual.dose, fmtNum(qt) + " " + unidade].filter(Boolean).join(" · ");
    }
    const nota = $("#f-note").value.trim(); if (nota) extra.note = nota;
    // outra pessoa registrou enquanto esta tela estava aberta: avisa antes de dobrar a dose
    const nova = dosesDe(med.id)[0];
    if (nova && nova.id !== vista) {
      vista = nova.id;
      $("#ultima").textContent = textoUltima(atual);
      return setErr(nomeDe(nova.by) + " registrou uma dose deste remédio às " + hm(new Date(nova.ms)) + ". Toque de novo só se for outra dose.");
    }
    const resto = restamApos(atual, extra);
    guardado(() => registrarDose(atual, null, extra), "Dose registrada" + resto);
  };
}

function viewHoje() {
  const hoje = dayStr(new Date());
  const slots = slotsDaHora();
  const deHoje = slots.filter(s => !s.outroDia);
  const pend = slots.filter(s => s.st === "agora" || s.st === "atrasado");
  let h = "";
  if (pend.length) {
    h += '<section class="alert" aria-label="Remédios na hora"><h2>Hora do remédio</h2>' + pend.map(s =>
      '<div class="it' + faixa(s.med) + '"><div class="nm">' + etiqueta(s.med) + "<b>" + esc(s.med.name) + "</b><span>" + esc(textoDoseMed(s.med)) + " · marcado para " + esc(s.time) + (s.outroDia ? " de " + s.outroDia : "") + (s.st === "atrasado" ? " · <b>atrasado</b>" : "") + "</span></div>" + botaoDose(s, true) + "</div>").join("") + "</section>";
  }
  h += avisoFrascos();
  h += avisoCompras();
  h += '<div class="actions"><button class="btn primary" data-act="nova-medicao">Nova medição<small>pressão e glicemia, com data e hora automáticas</small></button></div>';
  h += '<div class="sec-title"><h2>Última medição</h2></div>' + cardUltima();
  h += '<div class="sec-title"><h2>Remédios de hoje</h2><span class="small muted">' + deHoje.filter(s => s.st === "dado").length + " de " + deHoje.length + " dados</span></div>";
  h += slots.length
    ? '<div class="card"><ul class="slots">' + slots.map(slotRow).join("") + "</ul></div>"
    : '<div class="card empty"><b>Nenhum remédio com horário hoje</b>Cadastre os remédios na aba Remédios para receber os avisos.</div>';
  h += cardsInsulinaLivre(hoje);
  h += cardSos();
  if (S.pushState === "default" || S.pushState === "ios-install") {
    h += '<button class="btn" data-act="ajustes">Ativar avisos de remédio neste aparelho</button>';
  }
  h += '<p class="hint">Pode registrar antes do horário marcado: fica anotada a hora em que foi dada. Quando alguém marca uma dose, todos veem na hora.</p>';
  return h;
}

function escala(vals) {
  let lo = Math.min(...vals) - 8, hi = Math.max(...vals) + 8;
  const vao = hi - lo, passo = vao <= 110 ? 20 : vao <= 260 ? 50 : 100;
  return { lo: Math.floor(lo / passo) * passo, hi: Math.ceil(hi / passo) * passo, passo };
}
/** Gráfico proporcional ao tempo. Com "g", um toque seleciona a aferição mais próxima. */
function chartSvg(series, desde, ate, g) {
  const W = 360, H = 190, L = 36, R = 14, T = 12, B = 26;
  const vals = []; series.forEach(s => s.pts.forEach(p => vals.push(p.v)));
  if (!vals.length) return '<div class="empty">Sem medições neste período.</div>';
  const { lo, hi, passo } = escala(vals);
  const X = t => L + (t - desde) / (ate - desde) * (W - L - R);
  const Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let o = "";
  for (let v = lo; v <= hi; v += passo) o += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text class="ax" x="' + (L - 6) + '" y="' + (Y(v) + 3) + '" text-anchor="end">' + v + "</text>";
  const dias = Math.max(1, Math.round((ate - desde) / DIA)), nt = dias <= 7 ? dias : 4;
  for (let i = 0; i <= nt; i++) {
    const q = desde + (ate - desde) * i / nt;
    o += '<text class="ax" x="' + X(q) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? "start" : i === nt ? "end" : "middle") + '">' + dm(new Date(q)) + "</text>";
  }
  if (g) {
    S.mapaPts[g] = series[0].pts.map(p => ({ x: X(p.t), id: p.id }));
    const sel = S.ponto && S.ponto.g === g && series[0].pts.find(p => p.id === S.ponto.id);
    if (sel) o += '<line class="sel" x1="' + X(sel.t) + '" x2="' + X(sel.t) + '" y1="' + T + '" y2="' + (H - B) + '"/>';
  }
  series.forEach(s => {
    const pts = s.pts.slice().sort((a, b) => a.t - b.t);
    if (pts.length > 1) o += '<polyline fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" points="' + pts.map(p => X(p.t).toFixed(1) + "," + Y(p.v).toFixed(1)).join(" ") + '"/>';
    pts.forEach(p => {
      const sel = g && S.ponto && S.ponto.g === g && S.ponto.id === p.id;
      o += '<circle cx="' + X(p.t).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="' + (sel ? 6 : pts.length > 60 ? 2.2 : 3.5) + '" fill="' + s.color + '" stroke="var(--surface)" stroke-width="' + (pts.length > 60 ? 0.6 : 1.5) + '"/>';
    });
  });
  return '<svg class="chart' + (g ? ' toque" data-g="' + g : "") + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Gráfico das medições">' + o + "</svg>";
}
/** Gráfico detalhado: uma coluna por aferição, com horário e valores, rolando de lado. */
function chartDetalhe(g, lista, series, chaveRolagem) {
  const pts = lista.slice().sort((a, b) => a.ms - b.ms);
  if (!pts.length) return '<div class="empty">Sem medições neste período.</div>';
  const vals = []; pts.forEach(e => series.forEach(s => vals.push(s.val(e))));
  const { lo, hi, passo } = escala(vals);
  const H = 228, T = 24, B = 44, AX = 32, n = pts.length;
  // largura visível dentro do cartão; com muitas aferições o gráfico passa disso e rola de lado
  const visivel = Math.max(240, ($("#main").clientWidth || 343) - 66);
  const W = Math.max(visivel, n * 46), col = W / n;
  const X = i => col * i + col / 2;
  const Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let eixo = "", o = "";
  for (let v = lo; v <= hi; v += passo) {
    eixo += '<text class="ax" x="' + (AX - 5) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + "</text>";
    o += '<line class="gl" x1="0" x2="' + W + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>';
  }
  const iSel = S.ponto && S.ponto.g === g ? pts.findIndex(e => e.id === S.ponto.id) : -1;
  if (iSel >= 0) o += '<rect class="marca" x="' + (col * iSel + 2) + '" y="2" width="' + (col - 4) + '" height="' + (H - 18) + '" rx="8"/>';
  // separadores e nome de cada dia
  const grupos = [];
  pts.forEach((e, i) => { const k = dayStr(new Date(e.ms)); const u = grupos[grupos.length - 1]; if (u && u.k === k) u.n++; else grupos.push({ k, i, n: 1, d: new Date(e.ms) }); });
  grupos.forEach((q, j) => {
    const x = col * q.i;
    if (j) o += '<line class="dia" x1="' + x + '" x2="' + x + '" y1="4" y2="' + (H - 2) + '"/>';
    o += '<text class="dt" x="' + (x + col * q.n / 2) + '" y="' + (H - 5) + '" text-anchor="middle">' + (col * q.n >= 90 ? esc(shortDay(q.d).split(",")[0].replace(".", "")) + " " : "") + dm(q.d) + "</text>";
  });
  series.forEach((s, k) => {
    if (n > 1) o += '<polyline fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" points="' + pts.map((e, i) => X(i).toFixed(1) + "," + Y(s.val(e)).toFixed(1)).join(" ") + '"/>';
    pts.forEach((e, i) => {
      const y = Y(s.val(e));
      o += '<circle cx="' + X(i).toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (i === iSel ? 6.5 : 4.5) + '" fill="' + s.color + '" stroke="var(--surface)" stroke-width="1.5"/>' +
        '<text class="vl" x="' + X(i).toFixed(1) + '" y="' + (k === 0 ? y - 9 : y + 18).toFixed(1) + '" text-anchor="middle">' + s.val(e) + "</text>";
    });
  });
  pts.forEach((e, i) => {
    const d = new Date(e.ms);
    const desc = dm(d) + " às " + hm(d) + ": " + series.map(s => s.val(e)).join(" por ");
    o += '<text class="hr" x="' + X(i).toFixed(1) + '" y="' + (H - 23) + '" text-anchor="middle">' + hm(d) + "</text>" +
      '<rect class="alvo" x="' + (col * i) + '" y="0" width="' + col + '" height="' + H + '" data-act="ponto" data-g="' + g + '" data-id="' + esc(e.id) + '" tabindex="0" role="button" aria-label="' + esc(desc) + '"/>';
  });
  return '<div class="plot"><svg class="eixo" width="' + AX + '" height="' + H + '" aria-hidden="true">' + eixo + "</svg>" +
    '<div class="chartscroll" data-key="' + esc(g + "|" + chaveRolagem) + '"><svg class="chart det" width="' + W + '" height="' + H + '">' + o + "</svg></div></div>";
}

function botaoCorrigir(e) {
  return S.isAdmin ? '<button class="btn sm" data-act="edit-entry" data-id="' + esc(e.id) + '">Corrigir</button>' : "";
}
function rodape(e) {
  let by = '<span class="by">' + (e.importado ? "" : "por ") + esc(autorDe(e)) + (e.editedAt ? " · corrigido pelo administrador" : "") + "</span>";
  if (e.note) by += '<span class="by">“' + esc(e.note) + "”</span>";
  return by;
}
function linhaMedicao(e) {
  const d = new Date(e.ms);
  let main = '<div class="l">';
  if (e.sys != null) main += "<b>" + e.sys + "/" + e.dia + ' <span class="muted small">mmHg' + (e.pulse != null ? " · pulso " + e.pulse : "") + "</span></b>";
  if (e.glic != null) main += "<b>" + e.glic + ' <span class="muted small">mg/dL · ' + esc((MOMENTOS[e.momento] || "").toLowerCase()) + "</span></b>";
  main += "</div>";
  return '<li class="row"><span class="tm">' + hm(d) + '</span><div class="mn">' + main + rodape(e) + '</div><div class="sd">' + botaoCorrigir(e) + "</div></li>";
}
function linhaDose(e) {
  const d = new Date(e.ms);
  let sub = esc(e.doseText || "");
  if (e.kind === "insulina") sub = esc(fmtNum(e.units) + " UI") + (e.site ? " · " + esc(LOCAIS[e.site] || "") : "") + (e.glicBefore != null ? " · glicemia antes: " + e.glicBefore : "");
  if (e.sched) sub += " · marcado para " + esc(e.sched.split("T")[1]);
  if (e.sos) sub += " · quando precisou";
  const med = S.meds.find(m => m.id === e.medId);
  return '<li class="row' + faixa(med) + '"><span class="tm">' + hm(d) + '</span><div class="mn">' + etiqueta(med) + "<b>" + esc(e.medName) + '</b><span class="by">' + sub + "</span>" + rodape(e) + '</div><div class="sd"><span class="chip ok">Dado</span>' + botaoCorrigir(e) + "</div></li>";
}

/** Período mostrado no histórico: "range" dias terminando em S.fim (vazio = hoje). */
function janelaHist(lista) {
  const hoje = dayStr(new Date());
  if (S.range === "all") {
    const agora = Date.now();
    return { tudo: true, hoje, desde: lista ? Math.min(agora - 7 * DIA, ...lista.map(e => e.ms)) : S.olderIni, ate: agora };
  }
  const fim = S.fim && S.fim < hoje ? S.fim : hoje;
  const de = new Date(fim + "T00:00"); de.setDate(de.getDate() - (S.range - 1));
  return { hoje, fim, desde: de.getTime(), ate: new Date(fim + "T23:59:59.999").getTime() };
}
/** Busca registros antigos quando o período escolhido começa antes do que já foi carregado. */
function garantirPeriodo() {
  if (S.range === "all") return;
  const j = janelaHist();
  if (j.desde < S.olderIni) carregarAntigos(j.desde);
}
function moverJanela(sentido) {
  const j = janelaHist();
  const d = new Date(j.fim + "T00:00"); d.setDate(d.getDate() + sentido * S.range);
  const novo = dayStr(d);
  S.fim = novo >= j.hoje ? "" : novo;
  S.ponto = null; S.more = 60;
  render(); garantirPeriodo();
}
function selecionarPonto(g, id) {
  S.ponto = S.ponto && S.ponto.g === g && S.ponto.id === id ? null : { g, id };
  render();
}
function cartaoPonto(g) {
  if (!S.ponto || S.ponto.g !== g) return "";
  const e = entradas().find(x => x.id === S.ponto.id);
  if (!e) return "";
  const d = new Date(e.ms);
  const item = (r, v) => '<div class="v"><span>' + r + "</span><b>" + v + "</b></div>";
  return '<div class="ponto" role="status"><div class="hd"><b>' + esc(shortDay(d)) + " às " + hm(d) + '</b><button class="btn sm" data-act="ponto-fechar">Fechar</button></div><div class="vals">' +
    (e.sys != null ? item("Pressão", e.sys + "/" + e.dia + " <small>mmHg</small>") : "") +
    (e.pulse != null ? item("Pulso", e.pulse + " <small>bpm</small>") : "") +
    (e.glic != null ? item("Glicemia", e.glic + " <small>mg/dL</small>") : "") + "</div>" +
    (e.glic != null && e.momento && e.momento !== "outro" ? '<div class="small muted">' + esc(MOMENTOS[e.momento] || "") + "</div>" : "") +
    '<div class="small muted">' + rodape(e) + "</div>" + (S.isAdmin ? "<div>" + botaoCorrigir(e) + "</div>" : "") + "</div>";
}

function viewHist() {
  let h = '<div class="seg" role="group" aria-label="Tipo de registro"><button type="button" data-act="hist" data-v="med" aria-pressed="' + (S.hist === "med") + '">Pressão e glicemia</button><button type="button" data-act="hist" data-v="dose" aria-pressed="' + (S.hist === "dose") + '">Remédios</button></div>';
  const tipo = S.hist === "med" ? "medicao" : "dose";
  let lista = entradas().filter(e => e.type === tipo);
  const temAlgum = lista.length > 0;
  let janela = null;
  if (tipo === "medicao") {
    const j = janela = janelaHist(lista);
    const dentro = lista.filter(e => e.ms >= j.desde && e.ms <= j.ate);
    const pr = (v, t) => '<button class="pill" data-act="range" data-v="' + v + '" aria-pressed="' + (String(S.range) === String(v)) + '">' + t + "</button>";
    h += '<div class="pills" role="group" aria-label="Período">' + pr(3, "3 dias") + pr(7, "7 dias") + pr(30, "30 dias") + pr(90, "90 dias") + pr("all", "Tudo") + "</div>";
    if (!j.tudo) {
      h += '<div class="periodo"><button class="btn sm" data-act="jan" data-v="-1" aria-label="Período anterior">‹ Antes</button>' +
        '<input type="date" id="h-data" value="' + j.fim + '" max="' + j.hoje + '" aria-label="Ir para a data">' +
        '<button class="btn sm" data-act="jan" data-v="1" aria-label="Período seguinte"' + (j.fim >= j.hoje ? " disabled" : "") + ">Depois ›</button></div>" +
        '<div class="periodo-txt">' + dm(new Date(j.desde)) + " a " + dmy(new Date(j.ate)) +
        (j.fim < j.hoje ? ' · <button class="linkbtn" type="button" data-act="jan-hoje">voltar para hoje</button>' : "") + "</div>";
    }
    if (S.carregandoAntigos) h += '<div class="notice">Carregando registros antigos…</div>';
    const detalhe = !j.tudo && S.range <= 7;
    const chave = S.range + "|" + (j.fim || "");
    const pa = dentro.filter(e => e.sys != null), gl = dentro.filter(e => e.glic != null);
    const grafPA = detalhe
      ? chartDetalhe("pa", pa, [{ color: "var(--c1)", val: e => e.sys }, { color: "var(--c2)", val: e => e.dia }], chave)
      : chartSvg([{ color: "var(--c1)", pts: pa.map(e => ({ t: e.ms, v: e.sys, id: e.id })) }, { color: "var(--c2)", pts: pa.map(e => ({ t: e.ms, v: e.dia, id: e.id })) }], j.desde, j.ate, "pa");
    const grafGl = detalhe
      ? chartDetalhe("gl", gl, [{ color: "var(--c1)", val: e => e.glic }], chave)
      : chartSvg([{ color: "var(--c1)", pts: gl.map(e => ({ t: e.ms, v: e.glic, id: e.id })) }], j.desde, j.ate, "gl");
    h += '<div class="card stack" style="gap:10px"><div class="legend"><span><i style="background:var(--c1)"></i>Máxima</span><span><i style="background:var(--c2)"></i>Mínima</span><span>Pressão (mmHg)</span></div>' + grafPA + cartaoPonto("pa") + "</div>";
    h += '<div class="card stack" style="gap:10px"><div class="legend"><span><i style="background:var(--c1)"></i>Glicemia (mg/dL)</span></div>' + grafGl + cartaoPonto("gl") + "</div>";
    h += '<p class="hint">' + (detalhe ? "Toque em um horário do gráfico para ver os detalhes. Arraste de lado para ver os outros." : "Toque no gráfico para ver a aferição mais próxima. Para ver cada horário, escolha 3 ou 7 dias.") + "</p>";
    if (!j.tudo) lista = dentro;
  }
  if (!lista.length) {
    h += temAlgum
      ? '<div class="card empty"><b>Nada registrado neste período</b>Use “‹ Antes” ou escolha outra data.</div>'
      : '<div class="card empty"><b>Nada registrado ainda</b>Os registros de todos os cuidadores aparecem aqui.</div>';
  } else {
    const grupos = new Map();
    lista.slice(0, S.more).forEach(e => { const k = dayStr(new Date(e.ms)); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e); });
    const hoje = dayStr(new Date()), ontem = dayStr(new Date(Date.now() - DIA));
    grupos.forEach((arr, k) => {
      const lab = k === hoje ? "Hoje" : k === ontem ? "Ontem" : shortDay(new Date(arr[0].ms));
      h += '<div><div class="day">' + esc(lab) + " · " + arr.length + (arr.length === 1 ? " registro" : " registros") + '</div><ul class="rows">' + arr.map(tipo === "medicao" ? linhaMedicao : linhaDose).join("") + "</ul></div>";
    });
    if (lista.length > S.more) h += '<button class="btn" data-act="more">Mostrar mais registros</button>';
  }
  if (!S.semMais && (!janela || janela.tudo)) h += '<button class="btn" data-act="antigos"' + (S.carregandoAntigos ? " disabled" : "") + ">" + (S.carregandoAntigos ? "Carregando…" : "Carregar histórico mais antigo") + '</button><p class="hint">O app mostra os últimos 60 dias ao vivo. Cada toque busca mais 6 meses para trás.</p>';
  return h;
}

function duracaoMed(m) {
  const hoje = dayStr(new Date());
  if (m.active === false) return { t: "Suspenso", c: "mute" };
  if (m.start && m.start > hoje) return { t: "Começa em " + dm(new Date(m.start + "T00:00")), c: "acc" };
  if (!m.end) return { t: "Uso contínuo", c: "acc" };
  if (m.end < hoje) return { t: "Encerrado em " + dm(new Date(m.end + "T00:00")), c: "mute" };
  const falta = Math.round((new Date(m.end + "T00:00") - new Date(hoje + "T00:00")) / DIA);
  return { t: "Até " + dm(new Date(m.end + "T00:00")) + (falta === 0 ? " (último dia)" : " · faltam " + falta + " dias"), c: "warn" };
}
/** Horário do cartão do remédio: um toque marca a dose daquele horário. */
function botaoHora(s) {
  const k = ' data-key="' + esc(s.key) + '"';
  const dia = s.outroDia ? " " + s.outroDia : "";
  const bt = (classe, act, texto, rotulo) => '<button type="button" class="hora ' + classe + '" data-act="' + act + '"' + k + ' aria-label="' + esc(rotulo) + '"><b>' + esc(s.time) + "</b><span>" + texto + "</span></button>";
  if (s.st === "dado") return bt("dado", "dose-info", "✓ dado " + hm(new Date(s.given.ms)), s.time + dia + ": já dado");
  const ins = ehInsulina(s.med);
  if (!ins && S.confirm === s.key) {
    const cedo = s.st === "futuro" && s.when.getTime() - Date.now() > CEDO;
    return bt("confirma", "dose", cedo ? "cedo: confirmar?" : "confirmar?", "Confirmar a dose das " + s.time + dia);
  }
  const texto = (s.st === "atrasado" ? "atrasado" : s.st === "agora" ? "na hora" : "marcar") + dia;
  return bt(s.st, ins ? "dose-ins" : "dose", texto, "Marcar a dose das " + s.time + dia);
}
function horariosDoCard(m) {
  const hoje = dayStr(new Date());
  const emUso = m.active !== false && (!m.start || m.start <= hoje) && (!m.end || m.end >= hoje);
  if (m.mode === "glicemia") {
    if (!emUso) return '<div class="small muted">Sem horário fixo: a dose é registrada a cada aplicação.</div>';
    const doHoje = S.entries.filter(e => e.type === "dose" && e.medId === m.id && dayStr(new Date(e.ms)) === hoje).sort((a, b) => a.ms - b.ms);
    return '<div class="small muted">Sem horário fixo. ' + (doHoje.length ? "Hoje: " + doHoje.map(e => hm(new Date(e.ms)) + " (" + esc(fmtNum(e.units)) + " UI)").join(", ") : "Nenhuma aplicação hoje.") + "</div>" +
      '<div><button class="btn primary sm" data-act="dose-livre" data-id="' + esc(m.id) + '">Registrar aplicação</button></div>';
  }
  if (ehSos(m)) {
    if (!emUsoHoje(m)) return '<div class="small muted">Só quando precisar.</div>';
    return '<div class="small muted">Só quando precisar. ' + esc(textoUltima(m)) + '</div><div><button class="btn primary sm" data-act="dose-sos" data-id="' + esc(m.id) + '">Registrar dose</button></div>';
  }
  const slots = slotsDaHora().filter(s => s.med.id === m.id);
  if (!slots.length) return '<div class="times">' + (m.times || []).map(t => '<span class="mono">' + esc(t) + "</span>").join("") + "</div>";
  return '<div class="times">' + slots.map(botaoHora).join("") + "</div>";
}
function cardMed(m) {
  const du = duracaoMed(m);
  const tipoIns = m.insulinType && !m.name.toLowerCase().includes(m.insulinType.toLowerCase()) ? "Insulina " + m.insulinType + " · " : "";
  const sub = ehInsulina(m) ? tipoIns + textoDoseMed(m) : (m.dose || "");
  return '<article class="card med' + faixa(m) + '"><div class="hd"><div style="min-width:0">' + etiqueta(m) + "<b>" + esc(m.name) + '</b><div class="muted">' + esc(sub) + '</div></div><span class="chip ' + du.c + '">' + esc(du.t) + "</span></div>" +
    horariosDoCard(m) +
    linhaEstoque(m) +
    (ehInsulina(m) && !corDe(m) && emTratamento(m) ? '<div class="small muted">Sem etiqueta de cor: ' + (S.isAdmin ? "toque em Corrigir para escolher." : "o administrador pode escolher.") + "</div>" : "") +
    (m.note ? '<div class="small muted">' + esc(m.note) + "</div>" : "") +
    '<div class="small muted">Cadastrado por ' + esc(nomeDe(m.by)) + "</div>" +
    (S.isAdmin ? '<div><button class="btn sm" data-act="edit-med" data-id="' + esc(m.id) + '">Corrigir ou encerrar</button></div>' : "") + "</article>";
}
function viewMeds() {
  const hoje = dayStr(new Date());
  const ms = S.meds.slice().sort((a, b) => a.name.localeCompare(b.name));
  const em = ms.filter(m => m.active !== false && (!m.end || m.end >= hoje));
  const velhos = ms.filter(m => !em.includes(m));
  let h = '<button class="btn primary" data-act="novo-med">Adicionar remédio</button>';
  h += '<div class="sec-title"><h2>Em uso</h2><span class="small muted">' + em.length + "</span></div>";
  if (em.some(m => m.mode !== "glicemia" && !ehSos(m))) h += '<p class="hint">Toque no horário para marcar que o remédio foi dado.</p>';
  h += em.length ? em.map(cardMed).join("") : '<div class="card empty"><b>Nenhum remédio cadastrado</b>Um cadastro só: nome, dose, horários e quanto tem em casa. Todos os cuidadores passam a ver a lista e a receber o aviso na hora certa.</div>';
  if (velhos.length) h += '<div class="sec-title"><h2>Encerrados ou suspensos</h2></div>' + velhos.map(cardMed).join("");
  h += '<p class="hint">Depois de cadastrado, só o administrador corrige ou encerra um remédio.</p>';
  return h;
}

/* ---------- estoque ---------- */
const ctxEst = () => ({ now: Date.now(), hoje: dayStr(new Date()), entries: entradas(), log: S.log, meds: S.meds });
const itensEst = () => EST.listarItens(S.meds, S.supplies);
const compras = () => EST.precisaComprar(itensEst(), ctxEst());
const qtdTxt = (it, q) => fmtNum(q, 1) + " " + it.unidade;
const nomeItem = chave => {
  const it = itensEst().find(i => i.key === chave);
  if (it) return it.nome;
  const [tp, id] = chave.split(":");
  const x = tp === "med" ? S.meds.find(m => m.id === id) : S.supplies.find(s => s.id === id);
  return x ? x.name : "Item removido";
};
const CLASSE_NIVEL = { zerado: "bad", urgente: "bad", atencao: "warn", ok: "ok", parado: "mute" };

const diaCurto = d => dm(new Date(d + "T00:00"));
const plural = (n, um, varios) => fmtNum(n) + " " + (n === 1 ? um : varios);

function cardFrasco(it) {
  const m = it.raw, ctx = ctxEst(), s = EST.situacao(it, ctx), sim = s.frasco;
  let uso;
  if (!m.frEm) uso = '<div class="small muted">Nenhum frasco em uso anotado.</div>';
  else {
    const faltam = EST.diasEntre(ctx.hoje, sim.descarte);
    uso = '<div class="qty">' + fmtNum(Math.max(0, m.frQty || 0), 0) + "<small>UI</small></div>" +
      '<div class="small muted">aberto em ' + diaCurto(m.frEm) + " · " + (faltam < 0 ? '<b style="color:var(--bad)">prazo vencido em ' + diaCurto(sim.descarte) + "</b>" : "usar até <b>" + diaCurto(sim.descarte) + "</b> (" + (faltam === 0 ? "hoje é o último dia" : "faltam " + plural(faltam, "dia", "dias")) + ")") + "</div>";
  }
  const lotes = (m.frLotes || []).filter(l => l.n > 0);
  const fechados = lotes.length
    ? '<div class="lotes">' + lotes.map(l => '<span class="chip ' + (l.val < ctx.hoje ? "bad" : "mute") + '">' + fmtNum(l.n) + " · val. " + EST.textoValidade(l.val, l.mes) + (l.val < ctx.hoje ? " (vencido)" : "") + "</span>").join("") + "</div>"
    : '<div class="small muted">Nenhum frasco fechado.</div>';
  const l = [];
  if (s.nivel === "parado") l.push(s.parado === "suspenso" ? "Remédio suspenso: não está descontando." : "Tratamento encerrado.");
  else if (s.dias != null && s.dias > 0) l.push((s.estimado ? "Pelo uso dos últimos dias, " : "") + "dá para <b>" + EST.fraseDias(s.dias) + "</b> · até por volta de " + dm(new Date(s.acabaEm)) + (s.cobreAteFim ? " · <b>suficiente até o fim do tratamento</b>" : ""));
  else if (s.dias == null && s.nivel !== "zerado") l.push("Ainda não há aplicações suficientes para calcular quantos dias duram.");
  if (s.perDay > 0 && s.nivel !== "parado") l.push("Uso: cerca de " + fmtNum(s.perDay, 1) + " UI por dia, contando " + fmtNum(m.frTeste || 0) + " UI de teste em cada aplicação");
  if (it.quando) l.push("Atualizado em " + dmHm(new Date(it.quando)) + (it.por ? " por " + esc(nomeDe(it.por)) : ""));
  const alertas = EST.alertasFrasco(m, ctx);
  // o estoque pode estar "em dia" e mesmo assim haver frasco vencido: o selo não pode ficar verde
  const urgente = s.nivel === "ok" && alertas.some(a => a.nivel === "bad");
  const avisos = alertas.map(a => '<div class="notice ' + (a.nivel === "bad" ? "bad" : "atencao") + '">' + esc(a.texto) + "</div>").join("");
  const k = ' data-key="' + esc(it.key) + '"';
  return '<article class="card stk' + faixa(m) + '"><div class="hd"><div style="min-width:0">' + etiqueta(m) + "<b>" + esc(it.nome) + '</b></div><span class="chip ' + (urgente ? "bad" : CLASSE_NIVEL[s.nivel]) + '">' + esc(urgente ? "Atenção" : EST.ROTULO_NIVEL[s.nivel]) + "</span></div>" +
    '<div class="rotulo">Frasco em uso</div>' + uso +
    '<div class="rotulo">Fechados: ' + EST.contarFechados(lotes) + "</div>" + fechados + avisos +
    l.map(x => '<div class="small muted">' + x + "</div>").join("") +
    '<div class="btns wrap"><button class="btn primary sm" data-act="fr-troca" data-id="' + esc(m.id) + '">Troquei o frasco</button><button class="btn sm" data-act="est-entrada"' + k + '>Chegaram frascos</button><button class="btn sm" data-act="est-contagem"' + k + '>Ajustar</button><button class="btn sm" data-act="est-cfg"' + k + ">Configurar</button></div></article>";
}

function cardEstoque(it) {
  if (it.frasco) return cardFrasco(it);
  const s = EST.situacao(it, ctxEst());
  const sup = it.tipo === "sup";
  const auto = sup && it.raw.auto;
  const l = [];
  if (s.negativo) l.push('<b style="color:var(--bad)">A conta ficou negativa.</b> Provavelmente faltou registrar uma compra. Faça uma contagem.');
  if (s.nivel === "parado") l.push(s.parado === "suspenso" ? "Remédio suspenso: não está descontando." : "Tratamento encerrado.");
  else if (s.doses != null) {
    l.push((s.qty > 0 ? "Dá para <b>" + EST.fraseDoses(s.doses) + "</b> · " : "") + "dado só quando precisa; avisa quando restarem " + fmtNum(it.alertDays) + " doses ou menos.");
  } else if (s.dias != null && s.qty > 0) {
    l.push((s.estimado ? "Pelo uso dos últimos dias, " : "") + "dá para <b>" + EST.fraseDias(s.dias) + "</b> · acaba por volta de " + dm(new Date(s.acabaEm)) + (s.cobreAteFim ? " · <b>suficiente até o fim do tratamento</b>" : ""));
  } else if (s.dias == null && s.nivel !== "zerado") {
    l.push(auto ? "O app calcula quanto tempo dura depois de alguns dias de registros." : sup ? "Anote os usos (botão “Usei”) ou informe o uso por dia em Configurar, para o app calcular quanto tempo dura." : "Ainda não há como calcular quantos dias duram.");
  }
  if (s.perDay > 0 && s.nivel !== "parado") l.push("Uso: cerca de " + fmtNum(s.perDay, 1) + " " + it.unidade + " por dia" + (s.provisorio ? " (poucos dias de dados)" : ""));
  if (it.quando) l.push("Atualizado em " + dmHm(new Date(it.quando)) + (it.por ? " por " + esc(nomeDe(it.por)) : ""));
  if (auto) l.unshift("Sai sozinho: " + EST.ROTULO_AUTO[auto] + ".");
  if (!sup && it.raw.kind === "insulina") l.push("Toque em Configurar para organizar por frascos, com validade e prazo depois de aberto.");
  const bot = '<button class="btn primary sm" data-act="est-entrada" data-key="' + esc(it.key) + '">Chegou mais</button>' +
    (sup && !auto ? '<button class="btn sm" data-act="est-uso1" data-key="' + esc(it.key) + '">Usei 1</button>' : "") +
    (sup ? '<button class="btn sm" data-act="est-uso" data-key="' + esc(it.key) + '">' + (auto ? "Usei a mais…" : "Usei…") + "</button>" : "") +
    '<button class="btn sm" data-act="est-contagem" data-key="' + esc(it.key) + '">Contei</button>' +
    '<button class="btn sm" data-act="est-cfg" data-key="' + esc(it.key) + '">Configurar</button>';
  const med = sup ? null : it.raw;
  return '<article class="card stk' + faixa(med) + '"><div class="hd"><div style="min-width:0">' + etiqueta(med) + "<b>" + esc(it.nome) + '</b></div><span class="chip ' + CLASSE_NIVEL[s.nivel] + '">' + esc(EST.ROTULO_NIVEL[s.nivel]) + "</span></div>" +
    '<div class="qty">' + fmtNum(s.qty, 1) + "<small>" + esc(it.unidade) + "</small></div>" +
    l.map(x => '<div class="small muted">' + x + "</div>").join("") + '<div class="btns wrap">' + bot + "</div></article>";
}

function textoMov(l) {
  const un = (() => { const [tp, id] = l.item.split(":"); const x = tp === "med" ? S.meds.find(m => m.id === id) : S.supplies.find(s => s.id === id); return x ? (x.stockUnit || x.unit || "") : ""; })();
  const q = fmtNum(l.qty, 1), u = l.un || un;
  const base = l.acao === "troca" ? "trocou o frasco" + (l.qty > 0 ? " · sobra descartada: " + q + " UI" : "")
    : l.type === "entrada" ? "+" + q + " " + u + " · chegou" : l.type === "saida" ? "−" + q + " " + u + " · usou" : "contagem: " + q + " " + u + (l.delta && !l.un ? " (ajuste " + (l.delta > 0 ? "+" : "−") + fmtNum(Math.abs(l.delta), 1) + ")" : "");
  return base + (l.note ? " · “" + l.note + "”" : "");
}

function viewEstoque() {
  const hoje = dayStr(new Date());
  const itens = itensEst();
  const meds = itens.filter(i => i.tipo === "med").sort((a, b) => a.nome.localeCompare(b.nome));
  const todosSups = itens.filter(i => i.tipo === "sup").sort((a, b) => a.nome.localeCompare(b.nome));
  const autos = todosSups.filter(i => i.raw.auto), sups = todosSups.filter(i => !i.raw.auto);
  const semControle = S.meds.filter(m => !m.stockOn && m.active !== false && (!m.end || m.end >= hoje)).sort((a, b) => a.name.localeCompare(b.name));
  let h = '<div class="card"><h2>Estoque</h2><p class="muted small" style="margin:6px 0 0">Quanto ainda tem em casa e quando é hora de comprar. Cada remédio é cadastrado uma vez só, com horários e quantidade. Eles descontam sozinhos a cada dose registrada, e as tiras, lancetas e agulhas saem junto com as medições e aplicações. Fraldas e outros itens você anota quando usa.</p></div>';
  if (S.leitorOk) h += '<button class="btn primary" data-act="est-ler"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6v12M6.5 6v12M9 6v12M13 6v12M15.5 6v12M18 6v12M21 6v12"/></svg>Ler código de barras</button>';
  h += '<div class="sec-title"><h2>Remédios</h2><span class="small muted">' + meds.length + "</span></div>";
  h += '<button class="btn primary" data-act="novo-med">Adicionar remédio</button>';
  h += meds.length ? meds.map(cardEstoque).join("") : '<div class="card empty"><b>Nenhum remédio no estoque</b>Toque em “Adicionar remédio”: num cadastro só vão a dose, os horários e quanto tem em casa.</div>';
  if (semControle.length) {
    h += '<div class="card stack" style="gap:6px"><b>Sem estoque informado</b>' + semControle.map(m =>
      '<div class="person"><span>' + etiqueta(m) + esc(m.name) + ' <span class="muted small">' + esc(ehInsulina(m) ? textoDoseMed(m) : (m.dose || "")) + '</span></span><button class="btn sm" data-act="est-controlar" data-id="' + esc(m.id) + '">Informar estoque</button></div>').join("") + "</div>";
  }
  h += '<div class="sec-title"><h2>Material que sai sozinho</h2><span class="small muted">' + autos.length + "</span></div>";
  h += autos.length ? autos.map(cardEstoque).join("") : '<div class="card empty"><b>Tiras, lancetas e agulhas</b>Cadastre aqui para o app descontar sozinho a cada medição de glicose e a cada aplicação de insulina.</div>';
  const falta = [["tiras", "glicemia", /tira/i, "Adicionar tiras"], ["lancetas", "glicemia", /lanceta/i, "Adicionar lancetas"], ["agulhas", "agulha", /agulha/i, "Adicionar agulhas"]]
    .filter(([, auto, re]) => !autos.some(i => i.raw.auto === auto && re.test(i.nome)));
  if (falta.length) h += '<div class="btns wrap">' + falta.map(([p, , , t]) => '<button class="btn" data-act="est-novo" data-preset="' + p + '">' + t + "</button>").join("") + "</div>" +
    (sups.some(i => /tira|lanceta|agulha/i.test(i.nome)) ? '<p class="hint">Já cadastrou esse material antes? Toque em Configurar no item e escolha “Descontar sozinho”.</p>' : "");
  h += '<div class="sec-title"><h2>Fraldas e outros itens</h2><span class="small muted">' + sups.length + "</span></div>";
  h += sups.length ? sups.map(cardEstoque).join("") : '<div class="card empty"><b>Nenhum item cadastrado</b>Cadastre as fraldas para acompanhar quantas ainda tem e quando comprar.</div>';
  h += '<div class="btns wrap"><button class="btn primary" data-act="est-novo" data-preset="fralda">Adicionar fraldas</button><button class="btn" data-act="est-novo">Outro item</button></div>';
  h += '<p class="hint">Exemplos de outros itens: lencinhos, luvas, algodão. Remédios entram em “Adicionar remédio”.</p>';
  const mov = S.log.slice(0, 15);
  if (mov.length) {
    h += '<div class="sec-title"><h2>Últimas movimentações</h2></div><ul class="rows">' + mov.map(l =>
      '<li class="row"><span class="tm">' + dm(new Date(l.ms)) + '</span><div class="mn"><b style="font-size:1rem">' + esc(nomeItem(l.item)) + '</b><span class="by">' + esc(textoMov(l)) + " · " + hm(new Date(l.ms)) + " · " + esc(nomeDe(l.by)) + '</span></div><span></span></li>').join("") + "</ul>";
  }
  return h;
}

/** Aviso na tela Hoje: o que precisa ser comprado. */
function avisoCompras() {
  const lista = compras();
  if (!lista.length) return "";
  return '<section class="buy" aria-label="Hora de comprar"><h2>Hora de comprar</h2>' + lista.map(({ it, s }) =>
    '<div class="it"><div class="nm">' + (it.tipo === "med" ? etiqueta(it.raw) : "") + "<b>" + esc(it.nome) + "</b><span>" +
    (s.nivel === "zerado" ? "Acabou" : (it.frasco ? plural(s.qty, "frasco fechado", "frascos fechados") : "Restam " + qtdTxt(it, s.qty)) + (s.doses != null ? " · dá para " + EST.fraseDoses(s.doses) : s.dias != null ? " · dá para " + EST.fraseDias(s.dias) : it.frasco ? "" : " · abaixo do mínimo")) +
    '</span></div><button class="btn sm primary" data-act="est-entrada" data-key="' + esc(it.key) + '">' + (it.frasco ? "Chegaram frascos" : "Chegou mais") + "</button></div>").join("") +
    '<button class="linkbtn" type="button" data-act="est-ver">Abrir o estoque</button></section>';
}

/** Grava uma movimentação e ajusta a quantidade do item, tudo junto. */
function moverEstoque(it, tipo, qty, nota) {
  const delta = tipo === "entrada" ? qty : tipo === "saida" ? -qty : qty - it.qty;
  const ref = it.tipo === "med" ? doc(db, "meds", it.id) : doc(db, "supplies", it.id);
  const b = writeBatch(db);
  b.update(ref, { stockQty: tipo === "contagem" ? qty : increment(delta), stockAt: serverTimestamp(), stockBy: S.uid });
  const log = { item: it.key, type: tipo, qty, delta, by: S.uid, ts: serverTimestamp() };
  if (nota) log.note = nota;
  b.set(doc(collection(db, "stockLog")), log);
  return b.commit();
}
const itemPorChave = k => itensEst().find(i => i.key === k);

/** Entrada no estoque. Quando vem do código de barras, "opcoes" traz o código e o tamanho da embalagem. */
function sheetEntrada(it, opcoes) {
  if (it.frasco) return sheetFrascosChegaram(it.raw, opcoes);
  const o = opcoes || {};
  const pack = o.pack > 0 ? o.pack : it.pack;
  const pacote = o.codigo ? "Embalagens" : it.tipo === "med" ? "Caixas" : "Pacotes";
  const campos = pack > 0
    ? '<div class="fields"><label class="fld">' + pacote + '<span class="u">com ' + fmtNum(pack) + ' cada</span><input class="big" id="f-cx" type="number" inputmode="numeric" min="0" step="1"' + (o.codigo ? ' value="1"' : " autofocus") + "></label>" +
      '<label class="fld">Avulsas<span class="u">' + esc(it.unidade) + '</span><input class="big" id="f-av" type="number" inputmode="decimal" min="0"></label></div>'
    : '<label class="fld">Quantidade que chegou<span class="u">' + esc(it.unidade) + '</span><input class="big" id="f-av" type="number" inputmode="decimal" min="0" autofocus></label>';
  openSheet("<h2>Chegou mais</h2>" +
    '<p class="muted" style="margin:0">' + esc(it.nome) + " · agora tem " + esc(qtdTxt(it, Math.max(0, it.qty))) + "</p>" +
    (o.codigo ? '<div class="notice info">Código ' + esc(o.codigo) + ' reconhecido. <button class="linkbtn" type="button" id="b-relink" style="padding:0;min-height:0">Não é este item</button></div>' : "") + campos +
    (it.raw.kind === "insulina" ? '<p class="hint">Em unidades (UI): um frasco de caneta costuma ter 300 UI. Confira na embalagem.</p>' : "") +
    '<div class="stamp" id="tot"></div>' +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="100" placeholder="Ex.: comprado na farmácia"></label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Registrar</button></div>');
  const total = () => {
    const cx = $("#f-cx") ? numVal("f-cx") : 0, av = numVal("f-av");
    return (isNaN(cx) ? 0 : cx) * (pack || 0) + (isNaN(av) ? 0 : av);
  };
  const mostrar = () => { const el = $("#tot"); if (!el) return; const t = total(); el.textContent = t > 0 ? "Vai entrar " + qtdTxt(it, t) + ". Ficará com " + qtdTxt(it, Math.max(0, it.qty) + t) + "." : "Informe quanto chegou."; };
  $("#panel").oninput = mostrar; mostrar();
  if ($("#b-relink")) $("#b-relink").onclick = () => sheetCodigoNovo(o.codigo, it.key);
  $("#save").onclick = () => {
    const t = total();
    if (!(t > 0)) return setErr("Informe quanto chegou.");
    if (t > 100000) return setErr("Confira a quantidade.");
    guardado(() => moverEstoque(it, "entrada", Math.round(t * 100) / 100, $("#f-note").value.trim()), "Entrada registrada");
  };
}

/* ---------- código de barras ---------- */
function sheetLeitor() {
  let parar = null, fechado = false;
  const aoEsconder = () => { if (document.hidden) closeSheet(); };
  const encerrar = () => {
    fechado = true;
    document.removeEventListener("visibilitychange", aoEsconder);
    if (parar) { parar(); parar = null; }
  };
  openSheet("<h2>Ler código de barras</h2>" +
    '<div class="camera"><video id="video" playsinline muted autoplay></video><div class="mira"></div></div>' +
    '<p class="hint" id="cam-msg" role="status">Abrindo a câmera…</p>' +
    '<button class="btn" type="button" id="b-foto">Ler de uma foto</button><input id="f-foto" type="file" accept="image/*" capture="environment" hidden>' +
    '<div class="sect"><label class="fld">Ou digite os números<span class="u">os que aparecem embaixo das barras</span><input id="f-cod" type="text" inputmode="numeric" maxlength="20" autocomplete="off"></label><button class="btn" type="button" id="b-cod">Usar este número</button></div>' +
    '<p class="err" id="f-err" role="alert"></p><button class="btn" data-close>Cancelar</button>', { onClose: encerrar });
  document.addEventListener("visibilitychange", aoEsconder);
  const video = $("#video");
  const msg = t => { const el = $("#cam-msg"); if (el) el.textContent = t; };
  const achou = codigo => { if (fechado) return; encerrar(); codigoLido(codigo); };
  const modulo = import("./leitor.js");
  modulo.then(async L => {
    if (fechado) return;
    const desligar = await L.iniciarLeitura(video, achou);
    if (fechado) { desligar(); return; }
    parar = desligar;
    msg("Aponte a câmera para o código de barras, com as barras dentro do quadro.");
  }).catch(e => {
    if (fechado) return;
    const cam = $(".camera"); if (cam) cam.hidden = true;
    msg(e && e.name === "NotAllowedError"
      ? "A câmera não foi liberada. Libere nas configurações do navegador ou do app, ou use uma foto ou os números."
      : "Não foi possível abrir a câmera. Use uma foto ou digite os números.");
  });
  $("#b-foto").onclick = () => $("#f-foto").click();
  $("#f-foto").onchange = async ev => {
    const arq = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!arq) return;
    setErr(""); msg("Lendo a foto…");
    try {
      const codigo = await (await modulo).lerFoto(arq);
      if (codigo) return achou(codigo);
      msg(""); setErr("Não consegui ler o código nesta foto. Chegue mais perto, com boa luz, ou digite os números.");
    } catch (e) { msg(""); setErr("Não foi possível ler a foto. Verifique a internet ou digite os números."); }
  };
  $("#b-cod").onclick = async () => {
    try {
      const L = await modulo;
      const codigo = L.normalizarCodigo($("#f-cod").value);
      if (!L.codigoValido(codigo)) return setErr("Esse número não confere. Digite todos os algarismos que estão embaixo das barras.");
      achou(codigo);
    } catch (e) { setErr("Não foi possível abrir o leitor. Verifique a internet."); }
  };
}
function codigoLido(codigo) {
  const ligado = S.codigos[codigo];
  const it = ligado && itemPorChave(ligado.item);
  if (it) return sheetEntrada(it, { codigo, pack: ligado.pack });
  sheetCodigoNovo(codigo);
}
/** Primeira leitura de um código (ou troca do item ligado a ele). */
function sheetCodigoNovo(codigo, atual) {
  const hoje = dayStr(new Date());
  const itens = itensEst().sort((a, b) => a.nome.localeCompare(b.nome));
  const semControle = S.meds.filter(m => !m.stockOn && m.active !== false && (!m.end || m.end >= hoje)).sort((a, b) => a.name.localeCompare(b.name));
  const op = (v, t) => '<option value="' + esc(v) + '">' + esc(t) + "</option>";
  openSheet("<h2>" + (atual ? "Trocar o item do código" : "Código novo") + "</h2>" +
    '<p class="muted" style="margin:0">' + esc(codigo) + (atual ? "" : " ainda não está ligado a um item. Faça isso uma vez só: depois o app reconhece sozinho.") + "</p>" +
    '<label class="fld">Este código é de<select id="f-alvo"><option value="">Escolha…</option>' + op("remedio", "Um remédio novo (dose e horários)") + op("novo", "Outro item novo (fraldas, tiras…)") +
    (itens.length ? '<optgroup label="Já no estoque">' + itens.map(i => op(i.key, i.nome)).join("") + "</optgroup>" : "") +
    (semControle.length ? '<optgroup label="Remédios sem estoque informado">' + semControle.map(m => op(EST.chaveMed(m.id), m.name)).join("") + "</optgroup>" : "") + "</select></label>" +
    '<div id="w-novo" class="stack" style="gap:16px" hidden><label class="fld">Nome do item<span class="u">Ex.: Fraldas G, Tiras de glicemia</span><input id="f-name" type="text" maxlength="60"></label>' +
    '<label class="fld">Unidade<span class="u">como contar: fraldas, tiras, caixas</span><input id="f-un" type="text" maxlength="20" value="unidades"></label></div>' +
    '<div id="w-med" class="stack" style="gap:16px" hidden><label class="fld">Quanto já tinha em casa<span class="u">sem contar o que chegou agora</span><input id="f-tinha" type="number" inputmode="decimal" min="0" value="0"></label>' +
    '<label class="fld" id="w-pd">Quanto sai a cada dose<span class="u">use 0,5 para meio comprimido</span><input id="f-pd" type="number" inputmode="decimal" min="0.1" step="0.5" value="1"></label></div>' +
    '<div class="fields"><label class="fld">Vêm nesta embalagem<span class="u" id="u-pk">unidades, comprimidos, ml…</span><input class="big" id="f-pk" type="number" inputmode="decimal" min="1"></label>' +
    '<label class="fld" id="w-cx">Chegaram<span class="u">embalagens (0 = só salvar o código)</span><input class="big" id="f-cx" type="number" inputmode="numeric" min="0" step="1" value="1"></label></div>' +
    '<div class="stamp" id="tot"></div>' +
    '<p class="hint" id="h-fr" hidden>Depois de salvar o código, o app pede a validade dos frascos.</p>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>');
  const remedioSem = v => semControle.find(m => EST.chaveMed(m.id) === v);
  /** Insulina controlada por frasco (ou que vai passar a ser). */
  const porFrasco = v => { const m = remedioSem(v), it = itemPorChave(v); return !!((m && ehInsulina(m)) || (it && it.frasco)); };
  const mostrar = () => {
    const el = $("#tot"); if (!el) return;
    const t = (numVal("f-pk") || 0) * (numVal("f-cx") || 0);
    el.textContent = t > 0 ? "Vai entrar: " + fmtNum(t) + "." : "Nada entra no estoque agora.";
  };
  $("#panel").oninput = mostrar; mostrar();
  $("#f-alvo").onchange = () => {
    const v = $("#f-alvo").value, m = remedioSem(v), it = itemPorChave(v);
    if (v === "remedio") return sheetMed(null, { codigo });
    $("#w-novo").hidden = v !== "novo";
    const fr = porFrasco(v);
    $("#w-med").hidden = !m || fr;
    if (m && !fr) { $("#w-pd").hidden = false; $("#f-pd").value = porDosePadrao(m); }
    $("#u-pk").textContent = fr ? "frascos" : "unidades, comprimidos, ml…";
    $("#w-cx").hidden = fr; $("#tot").hidden = fr; $("#h-fr").hidden = !fr;
    if (it && it.pack > 0 && !$("#f-pk").value) $("#f-pk").value = it.pack;
    mostrar();
  };
  $("#save").onclick = () => {
    const v = $("#f-alvo").value, pk = numVal("f-pk"), cx = numVal("f-cx");
    if (!v) return setErr("Escolha de que item é este código.");
    if (porFrasco(v)) {
      if (!(pk >= 1 && pk <= 20 && Number.isInteger(pk))) return setErr("Informe quantos frascos vêm na embalagem (de 1 a 20).");
      const ins = remedioSem(v) || itemPorChave(v).raw;
      setDoc(doc(db, "barcodes", codigo), { item: v, pack: pk, name: ins.name, by: S.uid, createdAt: serverTimestamp() }).catch(() => toast("Não foi possível salvar o código."));
      closeSheet();
      return ins.frOn ? sheetFrascosChegaram(ins, { codigo, pack: pk }) : sheetFrascoConfig(ins);
    }
    if (!(pk >= 1 && pk <= 100000)) return setErr("Informe quantas unidades vêm na embalagem.");
    if (!(cx >= 0 && cx <= 1000)) return setErr("Informe quantas embalagens chegaram (pode ser zero).");
    const total = Math.round(pk * cx * 100) / 100;
    const b = writeBatch(db);
    const marca = { stockAt: serverTimestamp(), stockBy: S.uid };
    const anotar = (chave, tipo, qty, nota) => {
      const l = { item: chave, type: tipo, qty, delta: qty, by: S.uid, ts: serverTimestamp() };
      if (nota) l.note = nota;
      b.set(doc(collection(db, "stockLog")), l);
    };
    let chave = v, nome = "";
    const med = remedioSem(v), it = itemPorChave(v);
    if (v === "novo") {
      nome = $("#f-name").value.trim();
      if (!nome) return setErr("Informe o nome do item.");
      const ref = doc(collection(db, "supplies"));
      chave = EST.chaveSup(ref.id);
      b.set(ref, Object.assign({ name: nome, unit: $("#f-un").value.trim() || "unidades", pack: pk, perDay: 0, alertDays: 7, minQty: 0, stockQty: total, active: true, by: S.uid, createdAt: serverTimestamp() }, marca));
      if (total > 0) anotar(chave, "entrada", total, "código de barras");
    } else if (med) {
      nome = med.name;
      const tinha = numVal("f-tinha"), pd = numVal("f-pd");
      if (!(tinha >= 0 && tinha <= 100000)) return setErr("Informe quanto já tinha em casa (pode ser zero).");
      if (!(pd > 0)) return setErr("Informe quanto sai a cada dose.");
      const dados = Object.assign({ stockOn: true, stockQty: tinha + total, stockUnit: med.stockUnit || unidadePadrao(med), pack: pk, alertDays: med.alertDays || 7, perDose: pd }, marca);
      b.update(doc(db, "meds", med.id), dados);
      anotar(chave, "contagem", tinha, "início do controle");
      if (total > 0) anotar(chave, "entrada", total, "código de barras");
    } else if (it) {
      nome = it.nome;
      const dados = total > 0 ? Object.assign({ stockQty: increment(total) }, marca) : {};
      if (!(it.pack > 0)) dados.pack = pk;
      if (Object.keys(dados).length) b.update(doc(db, it.tipo === "med" ? "meds" : "supplies", it.id), dados);
      if (total > 0) anotar(chave, "entrada", total, "código de barras");
    } else return setErr("Esse item não está mais disponível. Escolha outro.");
    b.set(doc(db, "barcodes", codigo), { item: chave, pack: pk, name: nome, by: S.uid, createdAt: serverTimestamp() });
    guardado(() => b.commit(), total > 0 ? "Entrada registrada e código salvo" : "Código salvo");
  };
}

function sheetContagem(it) {
  if (it.frasco) return sheetFrascoAjuste(it.raw);
  openSheet("<h2>Contei o que tem</h2>" +
    '<p class="muted" style="margin:0">' + esc(it.nome) + ". O app calcula que tem " + esc(qtdTxt(it, Math.max(0, it.qty))) + ". Conte o que está de fato em casa e informe aqui para corrigir.</p>" +
    '<label class="fld">Quanto tem agora<span class="u">' + esc(it.unidade) + '</span><input class="big" id="f-av" type="number" inputmode="decimal" min="0" value="' + esc(Math.max(0, Math.round(it.qty * 100) / 100)) + '" autofocus></label>' +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="100"></label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar contagem</button></div>');
  $("#save").onclick = () => {
    const v = numVal("f-av");
    if (isNaN(v) || v < 0) return setErr("Informe quanto tem agora (pode ser zero).");
    if (v > 100000) return setErr("Confira a quantidade.");
    guardado(() => moverEstoque(it, "contagem", Math.round(v * 100) / 100, $("#f-note").value.trim()), "Contagem salva");
  };
}

function sheetUso(it) {
  openSheet("<h2>Usei</h2>" +
    '<p class="muted" style="margin:0">' + esc(it.nome) + " · agora tem " + esc(qtdTxt(it, Math.max(0, it.qty))) + "</p>" +
    '<label class="fld">Quantas usou<span class="u">' + esc(it.unidade) + '</span><input class="big" id="f-av" type="number" inputmode="decimal" min="0" value="1" autofocus></label>' +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="100"></label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Registrar</button></div>');
  $("#save").onclick = () => {
    const v = numVal("f-av");
    if (!(v > 0)) return setErr("Informe quantas usou.");
    if (v > 1000) return setErr("Confira a quantidade.");
    guardado(() => moverEstoque(it, "saida", Math.round(v * 100) / 100, $("#f-note").value.trim()), "Uso registrado");
  };
}

function usoRapido(it) {
  if (S.busyEst) return;
  S.busyEst = true; setTimeout(() => { S.busyEst = false; }, 700);
  moverEstoque(it, "saida", 1, "").then(() => toast("Usou 1 · restam " + qtdTxt(it, Math.max(0, it.qty - 1)))).catch(() => toast("Não foi possível registrar. Tente de novo."));
}

function camposAlerta(it, porDose) {
  const o = it || {};
  return '<div class="fields"><label class="fld"><span id="l-ad">' + (porDose ? "Avisar quando restarem" : "Avisar quando faltarem") + '</span><span class="u" id="u-ad">' + (porDose ? "doses" : "dias de estoque") + '</span><input id="f-ad" type="number" inputmode="numeric" min="1" max="90" value="' + esc(o.alertDays != null ? o.alertDays : porDose ? 5 : 7) + '"></label></div>';
}

const PRESETS = {
  fralda: { titulo: "Adicionar fraldas", nome: "Fraldas", unidade: "fraldas", auto: "" },
  tiras: { titulo: "Adicionar tiras", nome: "Tiras de glicemia", unidade: "tiras", auto: "glicemia" },
  lancetas: { titulo: "Adicionar lancetas", nome: "Lancetas de segurança", unidade: "lancetas", auto: "glicemia" },
  agulhas: { titulo: "Adicionar agulhas", nome: "Agulhas da caneta", unidade: "agulhas", auto: "agulha" }
};
function sheetItem(x, preset) {
  const edit = !!x;
  const pre = (!edit && PRESETS[preset]) || { titulo: "Adicionar item", nome: "", unidade: "unidades", auto: "" };
  const auto = edit ? x.auto || "" : pre.auto;
  const opAuto = (v, t) => '<option value="' + v + '"' + (auto === v ? " selected" : "") + ">" + t + "</option>";
  openSheet("<h2>" + (edit ? "Configurar item" : pre.titulo) + "</h2>" +
    '<label class="fld">Nome<span class="u">Ex.: Fraldas G, Fraldas noturnas, Tiras de glicemia</span><input id="f-name" type="text" maxlength="60" value="' + esc(edit ? x.name : pre.nome) + '" autofocus></label>' +
    '<label class="fld">Unidade<span class="u">como contar: fraldas, tiras, caixas</span><input id="f-un" type="text" maxlength="20" value="' + esc(edit ? x.unit : pre.unidade) + '"></label>' +
    '<label class="fld">Descontar sozinho<span class="u">se houver duas marcas do mesmo material, ligue só uma</span><select id="f-auto">' + opAuto("", "Não: anotar o uso à mão") + opAuto("glicemia", "1 a cada medição de glicose") + opAuto("agulha", "1 na 1ª aplicação do dia de cada insulina") + "</select></label>" +
    (edit ? "" : '<label class="fld">Quanto tem agora<span class="u">conte o que está em casa</span><input class="big" id="f-q" type="number" inputmode="decimal" min="0" value="0"></label>') +
    '<div class="fields"><label class="fld">Pacote com<span class="u">opcional, unidades</span><input id="f-pk" type="number" inputmode="numeric" min="0" value="' + esc(edit ? x.pack || "" : "") + '"></label>' +
    '<label class="fld">Uso por dia<span class="u">opcional, estimativa</span><input id="f-pd" type="number" inputmode="decimal" min="0" step="0.5" value="' + esc(edit ? x.perDay || "" : "") + '"></label></div>' +
    camposAlerta(x) +
    '<label class="fld">Avisar também se restar menos de<span class="u">opcional, em ' + "unidades" + '</span><input id="f-mn" type="number" inputmode="numeric" min="0" value="' + esc(edit ? x.minQty || "" : "") + '"></label>' +
    '<p class="hint">Com o uso por dia (ou anotando cada uso no botão “Usei”), o app calcula para quantos dias dura e avisa na hora de comprar.</p>' +
    (!auto && preset !== "fralda" ? '<button type="button" class="btn" id="b-remedio">' + (edit ? "Este item é um remédio: cadastrar dose e horários" : "É um remédio? Cadastre com dose e horários") + "</button>" : "") +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>' +
    (edit ? '<button class="btn" id="stop">Parar de controlar este item</button>' : "") +
    (edit && S.isAdmin ? '<button class="btn danger" id="del">Apagar item</button>' : ""));
  const lerCampos = () => {
    const nome = $("#f-name").value.trim(), un = $("#f-un").value.trim() || "unidades";
    const pk = numVal("f-pk"), pd = numVal("f-pd"), ad = numVal("f-ad"), mn = numVal("f-mn");
    if (!nome) { setErr("Informe o nome."); return null; }
    if (!(ad >= 1 && ad <= 90)) { setErr("Informe de 1 a 90 dias para o aviso."); return null; }
    return { name: nome, unit: un, pack: isNaN(pk) ? 0 : Math.round(pk), perDay: isNaN(pd) ? 0 : pd, alertDays: Math.round(ad), minQty: isNaN(mn) ? 0 : Math.round(mn), auto: $("#f-auto").value };
  };
  $("#save").onclick = () => {
    const d = lerCampos(); if (!d) return;
    if (edit) return guardado(() => updateDoc(doc(db, "supplies", x.id), d), "Item salvo");
    const q = numVal("f-q");
    if (isNaN(q) || q < 0 || q > 100000) return setErr("Informe quanto tem agora (pode ser zero).");
    Object.assign(d, { stockQty: q, stockAt: serverTimestamp(), stockBy: S.uid, active: true, by: S.uid, createdAt: serverTimestamp() });
    guardado(() => addDoc(collection(db, "supplies"), d), "Item adicionado");
  };
  if ($("#b-remedio")) $("#b-remedio").onclick = () => (edit ? sheetVirarRemedio(x) : sheetMed(null, { nome: $("#f-name").value.trim() }));
  if (edit) {
    $("#stop").onclick = () => guardado(() => updateDoc(doc(db, "supplies", x.id), { active: false }), "Item removido do estoque");
    if ($("#del")) $("#del").onclick = function () {
      if (!this.dataset.ask) { this.dataset.ask = "1"; this.textContent = "Toque de novo para apagar de vez"; return; }
      guardado(() => deleteDoc(doc(db, "supplies", x.id)), "Item apagado");
    };
  }
}

/** Códigos de barras ligados ao item antigo passam a apontar para o remédio. */
function religarCodigos(b, de, para, nome) {
  Object.keys(S.codigos).filter(c => S.codigos[c].item === de).forEach(c =>
    b.set(doc(db, "barcodes", c), { item: para, pack: S.codigos[c].pack, name: nome, by: S.uid, createdAt: serverTimestamp() }));
}
/** Um remédio que foi anotado como item comum passa para o cadastro de remédios, com a quantidade. */
function sheetVirarRemedio(x) {
  const semEstoque = S.meds.filter(m => !m.stockOn && !ehInsulina(m) && emTratamento(m)).sort((a, b) => a.name.localeCompare(b.name));
  if (!semEstoque.length) return sheetMed(null, { deItem: x });
  openSheet("<h2>Este item é um remédio</h2>" +
    '<p class="muted" style="margin:0">' + esc(x.name) + ". A quantidade passa para o remédio, e cada dose registrada desconta sozinha.</p>" +
    '<label class="fld">Qual remédio é?<select id="f-alvo"><option value="">Ainda não cadastrado: cadastrar agora</option>' + semEstoque.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name) + "</option>").join("") + "</select></label>" +
    '<label class="fld" id="w-pd" hidden>Quanto sai a cada dose<span class="u">use 0,5 para meio comprimido</span><input id="f-pd" type="number" inputmode="decimal" min="0.1" step="0.5" value="1"></label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Continuar</button></div>');
  const escolhido = () => semEstoque.find(m => m.id === $("#f-alvo").value);
  $("#f-alvo").onchange = () => { const m = escolhido(); $("#w-pd").hidden = !m; if (m) $("#f-pd").value = porDosePadrao(m, x.unit); };
  $("#save").onclick = () => {
    const m = escolhido();
    if (!m) return sheetMed(null, { deItem: x });
    const pd = numVal("f-pd");
    if (!(pd > 0)) return setErr("Informe quanto sai a cada dose.");
    const q = Math.max(0, Number(x.stockQty) || 0);
    guardado(() => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), { stockOn: true, stockQty: q, stockUnit: x.unit || unidadePadrao(m), perDose: pd, pack: x.pack || 0, alertDays: x.alertDays || 7, stockAt: serverTimestamp(), stockBy: S.uid });
      b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(m.id), type: "contagem", qty: q, delta: q, by: S.uid, ts: serverTimestamp(), note: "veio do item " + x.name });
      b.update(doc(db, "supplies", x.id), { active: false });
      religarCodigos(b, EST.chaveSup(x.id), EST.chaveMed(m.id), m.name);
      return b.commit();
    }, "Item juntado ao remédio");
  };
}

function unidadePadrao(m) { return m.kind === "insulina" ? "UI" : m.kind === "liquido" ? "ml" : m.kind === "comprimido" ? "comprimidos" : "unidades"; }
/**
 * Quanto sai do estoque a cada dose, tirado do texto da dose. Se o texto está numa medida diferente da contada
 * (ex.: "40 gotas" com estoque em ml), devolve vazio para a pessoa informar: o app não converte.
 */
function porDosePadrao(m, unidade) {
  const un = String(unidade || m.stockUnit || unidadePadrao(m)).trim().toLowerCase();
  const r = /(\d+(?:[.,]\d+)?)\s*(comprimidos?|cp|c[aá]psulas?|gotas?|ml)\b/i.exec(m.dose || "");
  if (!r) return 1;
  const medida = r[2].toLowerCase();
  const combina = medida === "ml" ? /^ml/.test(un) : medida.startsWith("gota") ? /^gota/.test(un) : /comprim|c[aá]ps|unid|^cp/.test(un);
  return combina ? Number(r[1].replace(",", ".")) : "";
}
function sheetControleMed(m) {
  if (ehInsulina(m)) return sheetFrascoConfig(m);
  const on = !!m.stockOn;
  openSheet("<h2>" + (on ? "Configurar estoque" : "Informar estoque") + "</h2>" +
    '<p class="muted" style="margin:0">' + esc(m.name) + " · a cada dose registrada o app desconta do estoque.</p>" +
    (on ? "" : '<label class="fld">Quanto tem em casa agora<span class="u" id="u-q"></span><input class="big" id="f-q" type="number" inputmode="decimal" min="0" autofocus></label>') +
    '<label class="fld">Contado em<span class="u">comprimidos, ml, UI…</span><input id="f-un" type="text" maxlength="20" value="' + esc(m.stockUnit || unidadePadrao(m)) + '"></label>' +
    '<label class="fld">Quanto sai a cada dose<span class="u">use 0,5 para meio comprimido</span><input id="f-pd" type="number" inputmode="decimal" min="0.1" step="0.5" value="' + esc(m.perDose || porDosePadrao(m)) + '"></label>' +
    '<label class="fld">Caixa ou frasco com<span class="u">opcional: facilita registrar compras</span><input id="f-pk" type="number" inputmode="numeric" min="0" value="' + esc(m.pack || "") + '"></label>' +
    camposAlerta(m, ehSos(m)) +
    '<p class="hint">' + (ehSos(m) ? "O aviso de compra aparece quando restarem essas doses." : "Comprar com antecedência: o aviso aparece quando faltar esse número de dias.") + "</p>" +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>' +
    (on ? '<button class="btn" id="stop">Parar de controlar este remédio</button>' : ""));
  if ($("#u-q")) $("#u-q").textContent = "conte os comprimidos, gotas ou ml que estão em casa";
  $("#save").onclick = () => {
    const un = $("#f-un").value.trim() || unidadePadrao(m);
    const ad = numVal("f-ad"), pk = numVal("f-pk");
    const pd = numVal("f-pd");
    if (!(pd > 0)) return setErr("Informe quanto sai a cada dose.");
    if (!(ad >= 1 && ad <= 90)) return setErr("Informe um número de 1 a 90 para o aviso.");
    const d = { stockOn: true, stockUnit: un, pack: isNaN(pk) ? 0 : Math.round(pk), alertDays: Math.round(ad), perDose: pd };
    if (on) return guardado(() => updateDoc(doc(db, "meds", m.id), d), "Estoque configurado");
    const q = numVal("f-q");
    if (isNaN(q) || q < 0 || q > 100000) return setErr("Informe quanto tem em casa agora (pode ser zero).");
    Object.assign(d, { stockQty: q, stockAt: serverTimestamp(), stockBy: S.uid });
    guardado(async () => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), d);
      b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(m.id), type: "contagem", qty: q, delta: q, by: S.uid, ts: serverTimestamp(), note: "início do controle" });
      await b.commit();
    }, "Estoque informado");
  };
  if (on) $("#stop").onclick = () => guardado(() => updateDoc(doc(db, "meds", m.id), { stockOn: false }), "Estoque deste remédio não é mais controlado");
}

/** Período escolhido no relatório. */
function periodoRel() {
  const hoje = new Date();
  let de, ate;
  if (S.relDias === "x") {
    if (!S.relDe || !S.relAte) return { erro: "Escolha as duas datas." };
    de = new Date(S.relDe + "T00:00"); ate = new Date(S.relAte + "T00:00");
    if (ate < de) return { erro: "A data final precisa ser depois da inicial." };
    if ((ate - de) / DIA > 180) return { erro: "Escolha no máximo 180 dias." };
  } else {
    ate = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    de = new Date(ate.getTime()); de.setDate(de.getDate() - (Number(S.relDias) - 1));
  }
  const fim = new Date(ate.getTime()); fim.setHours(23, 59, 59, 999);
  return { de, ate, fim };
}
async function buscarPeriodo(p) {
  const snap = await getDocs(query(collection(db, "entries"), where("ts", ">=", Timestamp.fromDate(p.de)), where("ts", "<=", Timestamp.fromDate(p.fim)), orderBy("ts")));
  return snap.docs.map(d => { const x = d.data({ serverTimestamps: "estimate" }); return Object.assign({}, x, { id: d.id, ms: x.ts && x.ts.toMillis ? x.ts.toMillis() : Date.now() }); });
}
/** Registros do período para mostrar na tela: os recentes vêm ao vivo; períodos antigos são buscados uma vez. */
function registrosRel(p) {
  const dentro = e => e.ms >= p.de.getTime() && e.ms <= p.fim.getTime();
  if (p.de.getTime() >= S.base0) return { entries: S.entries.filter(dentro) };
  const chave = p.de.getTime() + "-" + p.fim.getTime();
  const c = S.relCache;
  if (c && c.chave === chave) return c;
  const novo = S.relCache = { chave, carregando: true };
  buscarPeriodo(p).then(entries => { novo.entries = entries; }).catch(() => { novo.erro = true; })
    .then(() => { novo.carregando = false; if (S.relCache === novo) render(); });
  return novo;
}
/** Lista longa do relatório: mostra o começo e um botão para abrir o resto. */
function tabelaRel(chave, cabecalho, linhas) {
  const LIMITE = 30;
  const aberta = S.relAberto[chave];
  const vis = aberta ? linhas : linhas.slice(-LIMITE);
  return (linhas.length > LIMITE ? '<button class="btn sm" data-act="rel-tudo" data-v="' + chave + '">' + (aberta ? "Mostrar só as mais recentes" : "Mostrar todas as " + linhas.length + " linhas") + "</button>" : "") +
    '<div class="rolar"><table class="tab"><thead><tr>' + cabecalho.map(c => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>" + vis.join("") + "</tbody></table></div>";
}
function relatorioNaTela(p) {
  const d = registrosRel(p);
  if (d.carregando) return '<div class="notice">Buscando os registros do período…</div>';
  if (d.erro) return '<div class="notice bad">Não foi possível buscar este período. Verifique a internet. <button class="linkbtn" type="button" data-act="rel-tentar">Tentar de novo</button></div>';
  const r = REL.calcular({ entries: d.entries, meds: S.meds, from: p.de, to: p.ate });
  const quem = e => (e.importado ? "histórico importado" : nomeDe(e.by));
  const quando = e => { const x = new Date(e.ms); return "<b>" + dm(x) + "</b><br>" + hm(x); };
  const secao = t => '<div class="sec-title"><h2>' + t + "</h2></div>";
  let h = secao("Resumo") + '<div class="card resumo"><div class="small muted">' + esc(S.cfg.patientName) + " · " + dmy(p.de) + " a " + dmy(p.ate) + "</div><dl>" +
    REL.resumoLinhas(r).map(l => "<dt>" + esc(l[0]) + "</dt><dd>" + esc(l[1]) + "</dd>").join("") + "</dl></div>";
  const ini = p.de.getTime(), fim = p.fim.getTime();
  h += '<div class="card stack" style="gap:10px"><div class="legend"><span><i style="background:var(--c1)"></i>Máxima</span><span><i style="background:var(--c2)"></i>Mínima</span><span>Pressão (mmHg)</span></div>' +
    chartSvg([{ color: "var(--c1)", pts: r.pa.map(e => ({ t: e.ms, v: e.sys })) }, { color: "var(--c2)", pts: r.pa.map(e => ({ t: e.ms, v: e.dia })) }], ini, fim) + "</div>";
  h += '<div class="card stack" style="gap:10px"><div class="legend"><span><i style="background:var(--c1)"></i>Glicemia (mg/dL)</span></div>' +
    chartSvg([{ color: "var(--c1)", pts: r.gl.map(e => ({ t: e.ms, v: e.glic })) }], ini, fim) + "</div>";

  h += secao("Pressão e glicemia");
  h += r.medicoes.length ? tabelaRel("med", ["Data", "Pressão", "Glicemia", "Detalhes"], r.medicoes.map(e => {
    const det = [e.glic != null && e.momento !== "outro" ? MOMENTOS[e.momento] : "", e.pulse != null ? "pulso " + e.pulse : "", e.note ? "“" + e.note + "”" : "", quem(e)].filter(Boolean).join(" · ");
    return "<tr><td>" + quando(e) + '</td><td class="n">' + (e.sys != null ? e.sys + "/" + e.dia : "-") + '</td><td class="n">' + (e.glic != null ? e.glic : "-") + '</td><td class="det">' + esc(det) + "</td></tr>";
  })) : '<div class="card empty">Nenhuma medição no período.</div>';

  h += secao("Medicamentos");
  const meds = REL.medsDoPeriodo(S.meds, p.de, p.ate).slice().sort((a, b) => a.name.localeCompare(b.name));
  h += meds.length ? '<ul class="rows">' + meds.map(m => '<li class="row um"><div class="mn"><b>' + esc(REL.nomeRemedio(m)) + '</b><span class="by">' + esc([REL.textoDose(m), m.mode === "glicemia" ? "" : REL.horariosRemedio(m), REL.textoDuracao(m)].filter(Boolean).join(" · ")) +
    '</span><span class="by">Registros no período: <strong>' + esc(REL.registrosRemedio(m, r.aderencia)) + "</strong></span>" + (m.note ? '<span class="by">' + esc(m.note) + "</span>" : "") + "</div></li>").join("") + "</ul>"
    : '<div class="card empty">Nenhum medicamento cadastrado para o período.</div>';

  if (r.insulina.length) {
    h += secao("Insulina: aplicações") + tabelaRel("ins", ["Data", "Dose", "Local", "Detalhes"], r.insulina.map(e => {
      const det = [e.medName, e.glicBefore != null ? "glicemia antes " + e.glicBefore : "", e.sched ? "marcada " + e.sched.split("T")[1] : "extra", quem(e)].filter(Boolean).join(" · ");
      return "<tr><td>" + quando(e) + '</td><td class="n">' + (e.units != null ? fmtNum(e.units) + " UI" : "-") + "</td><td>" + esc(LOCAIS[e.site] || "-") + '</td><td class="det">' + esc(det) + "</td></tr>";
    }));
  }
  const outras = d.entries.filter(e => e.type === "dose" && e.kind !== "insulina").sort((a, b) => a.ms - b.ms);
  if (outras.length) {
    h += secao("Outros remédios: doses registradas") + tabelaRel("out", ["Data", "Remédio", "Detalhes"], outras.map(e => {
      const det = [e.doseText, e.sched ? "marcada " + e.sched.split("T")[1] : e.sos ? "quando precisou" : "extra", e.sos && e.note ? "“" + e.note + "”" : "", quem(e)].filter(Boolean).join(" · ");
      return "<tr><td>" + quando(e) + "</td><td>" + esc(e.medName || "") + '</td><td class="det">' + esc(det) + "</td></tr>";
    }));
  }
  h += '<p class="hint">Valores digitados pelos cuidadores. Documento de apoio à consulta.</p>';
  return h;
}

function viewRel() {
  const pill = (v, t) => '<button class="pill" data-act="rel-dias" data-v="' + v + '" aria-pressed="' + (String(S.relDias) === String(v)) + '">' + t + "</button>";
  let h = '<div class="card stack"><div><h2>Relatório para o médico</h2><p class="muted small" style="margin:4px 0 0">Veja aqui na tela. Se quiser levar ou enviar, baixe o arquivo.</p></div>';
  h += '<div class="pills" role="group" aria-label="Período">' + pill(7, "7 dias") + pill(15, "15 dias") + pill(30, "30 dias") + pill(60, "60 dias") + pill("x", "Escolher datas") + "</div>";
  if (S.relDias === "x") {
    h += '<div class="fields"><label class="fld">De<input id="r-de" type="date" value="' + esc(S.relDe) + '"></label><label class="fld">Até<input id="r-ate" type="date" value="' + esc(S.relAte) + '"></label></div>';
  }
  const p = periodoRel();
  h += '<div class="btns"><button class="btn primary" data-act="rel-pdf"' + (S.relBusy || p.erro ? " disabled" : "") + '>Baixar PDF</button><button class="btn" data-act="rel-csv"' + (S.relBusy || p.erro ? " disabled" : "") + ">Planilha</button></div>";
  if (S.relMsg) h += '<p class="err" role="alert">' + esc(S.relMsg) + "</p>";
  if (S.relBusy) h += '<p class="hint">Preparando o documento…</p>';
  h += "</div>";
  if (S.relArq) {
    h += '<div class="card stack"><div><b>Documento pronto</b><div class="small muted" style="overflow-wrap:anywhere">' + esc(S.relArq.nome) + '</div></div><div class="btns">' +
      ((navigator.share && navigator.canShare) ? '<button class="btn primary" data-act="rel-share">Compartilhar</button>' : "") +
      '<button class="btn" data-act="rel-baixar">Salvar no aparelho</button></div><button class="linkbtn" data-act="rel-limpar" type="button">Descartar</button></div>';
  }
  h += p.erro ? '<div class="notice">' + esc(p.erro) + "</div>" : relatorioNaTela(p);
  return h;
}

function render() {
  if (S.view !== "app") return;
  const t = new Date();
  $("#today-date").textContent = longDay(t);
  $("#who").innerHTML = "<b>" + esc(S.name) + "</b>" + (S.isAdmin ? " · admin" : "");
  document.querySelectorAll(".tabs button").forEach(b => {
    if (b.dataset.tab === S.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  const n = pendentes().length;
  const dot = $("#dot"); dot.hidden = !n; dot.textContent = n;
  const nc = new Set(compras().map(x => x.it.key).concat(S.meds.filter(m => EST.alertasFrasco(m, ctxEst()).some(a => a.nivel === "bad")).map(m => EST.chaveMed(m.id)))).size;
  const dot2 = $("#dot2"); dot2.hidden = !nc; dot2.textContent = nc;
  document.title = (n ? "(" + n + ") " : "") + "Cuidados da Vó";
  let h = "";
  if (S.err === "permission-denied") h += '<div class="notice bad">Seu acesso foi removido ou ainda não foi liberado. Fale com o administrador do app.</div>';
  else if (S.err) h += '<div class="notice bad">Problema ao sincronizar (' + esc(S.err) + "). Se os dados não atualizarem, feche e abra o app.</div>";
  if (!navigator.onLine) h += '<div class="notice">Sem internet. O que você registrar fica guardado e é enviado quando a conexão voltar.</div>';
  h += S.tab === "hoje" ? viewHoje() : S.tab === "hist" ? viewHist() : S.tab === "meds" ? viewMeds() : S.tab === "est" ? viewEstoque() : viewRel();
  // guarda a posição dos gráficos que rolam de lado; um gráfico novo começa no fim (mais recente)
  document.querySelectorAll("#main .chartscroll").forEach(el => { S.rolagem[el.dataset.key] = el.scrollLeft; });
  $("#main").innerHTML = h;
  document.querySelectorAll("#main .chartscroll").forEach(el => { const p = S.rolagem[el.dataset.key]; el.scrollLeft = p != null ? p : el.scrollWidth; });
}

/* ---------- registros ---------- */
function gravarMaterial(b, usados) {
  usados.forEach(x => b.update(doc(db, "supplies", x.id), { stockQty: increment(-x.qty), stockAt: serverTimestamp(), stockBy: S.uid }));
}
function anotarTroca(b, med, sobra) {
  b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(med.id), type: "saida", qty: sobra, delta: -sobra, un: "UI", acao: "troca", by: S.uid, ts: serverTimestamp() });
}
/** O que a dose tira do estoque do remédio (null se ele não é controlado). */
function planoDaDose(med, dose, opts) {
  if (!med.stockOn) return null;
  const marca = { stockAt: serverTimestamp(), stockBy: S.uid };
  if (med.frOn) {
    const teste = opts.teste != null ? opts.teste : Number(med.frTeste) || 0;
    const gasto = (Number(dose.units) || 0) + teste;
    if (opts.troca) {
      const t = EST.trocarFrasco(med, opts.troca.indice, dayStr(new Date()));
      const frTroca = Date.now();
      return { baixa: gasto, teste, frId: frTroca, restam: t.dados.frQty - gasto, sobra: t.sobra, dados: Object.assign({}, t.dados, { frQty: t.dados.frQty - gasto, frTroca }, marca) };
    }
    return { baixa: gasto, teste, frId: med.frTroca || 0, restam: (Number(med.frQty) || 0) - gasto, dados: Object.assign({ frQty: increment(-gasto) }, marca) };
  }
  const gasto = consumoDaDose(med, dose);
  if (!(gasto > 0)) return null;
  return { baixa: gasto, restam: (Number(med.stockQty) || 0) - gasto, dados: Object.assign({ stockQty: increment(-gasto) }, marca) };
}
function registrarDose(med, sched, extra, opts) {
  opts = opts || {};
  const base = { type: "dose", medId: med.id, medName: med.name, kind: med.kind || "outro", doseText: textoDoseMed(med), by: S.uid, ts: serverTimestamp() };
  if (sched) base.sched = sched;
  Object.assign(base, extra || {});
  const ref = sched ? doc(db, "entries", "dose_" + med.id + "_" + sched.replace(/[-:]/g, "")) : doc(collection(db, "entries"));
  const plano = planoDaDose(med, base, opts), usados = opts.mat || [];
  if (!plano && !usados.length) return setDoc(ref, base);
  // Dose e descontos entram juntos. Se a dose já foi registrada por outra pessoa, nada é descontado.
  const b = writeBatch(db);
  if (plano) {
    base.baixa = plano.baixa;
    if (plano.frId != null) { base.frId = plano.frId; base.teste = plano.teste; }
    b.update(doc(db, "meds", med.id), plano.dados);
    if (opts.troca) anotarTroca(b, med, plano.sobra);
  }
  if (usados.length) { base.mat = usados; gravarMaterial(b, usados); }
  b.set(ref, base);
  return b.commit();
}
function consumoDaDose(med, dose) {
  if (ehInsulina(med)) return Number(dose.units != null ? dose.units : med.units) || 0;
  if (dose.qtd > 0) return dose.qtd;
  return med.perDose > 0 ? med.perDose : 1;
}
/** Texto "restam X" para depois de registrar uma dose. */
function restamApos(med, dose, opts) {
  const p = planoDaDose(med, dose || {}, opts || {});
  if (!p) return "";
  const q = fmtNum(Math.max(0, p.restam));
  return med.frOn ? " · restam cerca de " + q + " UI no frasco" : " · restam " + q + " " + (med.stockUnit || "unidades");
}

/* ---------- material que sai junto com o registro ---------- */
function linhaPasso(chave, nome, sub, valor) {
  return '<div class="passo" data-passo="' + esc(chave) + '"><span><b>' + esc(nome) + "</b><small>" + esc(sub) + '</small></span><div><button type="button" class="btn sm" data-step="-1" aria-label="Menos: ' + esc(nome) + '">−</button><output>' + valor + '</output><button type="button" class="btn sm" data-step="1" aria-label="Mais: ' + esc(nome) + '">+</button></div></div>';
}
const linhasMaterial = lista => lista.map(x => linhaPasso(x.id, x.nome, "em casa: " + fmtNum(x.tem) + " " + x.un, x.qty)).join("");
const lerPasso = chave => { const o = document.querySelector('#panel [data-passo="' + chave + '"] output'); return o ? Number(o.textContent) : 0; };
const materialEscolhido = lista => lista.map(x => ({ id: x.id, nome: x.nome, qty: lerPasso(x.id) })).filter(x => x.qty > 0 && S.supplies.some(s => s.id === x.id));
function registrarMedicao(data, usados) {
  const ref = doc(collection(db, "entries"));
  if (!usados.length) return setDoc(ref, data);
  const b = writeBatch(db);
  b.set(ref, Object.assign(data, { mat: usados }));
  gravarMaterial(b, usados);
  return b.commit();
}

/* ---------- frascos de insulina ---------- */
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
function campoValidade(val, soMes) {
  const [a, m, d] = val ? val.split("-") : ["", "", ""];
  const atual = new Date().getFullYear();
  const anos = []; for (let y = atual - 1; y <= atual + 8; y++) anos.push(String(y));
  if (a && !anos.includes(a)) anos.unshift(a);
  const op = (v, t, sel) => '<option value="' + v + '"' + (sel ? " selected" : "") + ">" + t + "</option>";
  return '<div class="validade"><label class="fld">Dia<span class="u">se houver</span><input type="number" inputmode="numeric" min="1" max="31" data-d value="' + (val && !soMes ? Number(d) : "") + '"></label>' +
    '<label class="fld">Mês<span class="u">validade</span><select data-m>' + op("", "—") + MESES.map((n, i) => { const v = String(i + 1).padStart(2, "0"); return op(v, v + " " + n, v === m); }).join("") + "</select></label>" +
    '<label class="fld">Ano<span class="u">validade</span><select data-a>' + op("", "—") + anos.map(y => op(y, y, y === a)).join("") + "</select></label></div>";
}
/** null = em branco; false = data que não existe; senão {val, mes}. */
function lerValidade(raiz) {
  const d = raiz.querySelector("[data-d]").value.trim(), m = raiz.querySelector("[data-m]").value, a = raiz.querySelector("[data-a]").value;
  if (!d && !m && !a) return null;
  return EST.validadeDe(d, m, a) || false;
}
function linhaLote(l) {
  return '<div class="lote" data-lote><label class="fld">Quantos frascos<input type="number" inputmode="numeric" min="0" max="200" step="1" data-n value="' + (l ? l.n : "") + '"></label>' + campoValidade(l && l.val, l && l.mes) + "</div>";
}
function lerLotes() {
  let lotes = [];
  for (const el of document.querySelectorAll("#panel [data-lote]")) {
    const txt = el.querySelector("[data-n]").value.trim(), n = txt === "" ? 0 : Number(txt), v = lerValidade(el);
    if (!Number.isInteger(n) || n < 0 || n > 200) return { erro: "Confira a quantidade de frascos fechados." };
    if (n === 0) continue;
    if (!v) return { erro: "Informe o mês e o ano da validade dos frascos fechados." };
    lotes = EST.somarLote(lotes, v, n);
  }
  return { lotes };
}
/** Campos do frasco em uso e dos fechados, usados no começo do controle e na conferência. */
function camposFrascos(m) {
  const novo = !m.frOn, tem = novo || !!m.frEm;
  return '<div class="sect"><label class="marcar"><input type="checkbox" id="f-tem"' + (tem ? " checked" : "") + "><span>Há um frasco em uso na caneta</span></label>" +
    '<div id="w-aberto" class="stack" style="gap:12px"' + (tem ? "" : " hidden") + ">" +
    '<div class="fields"><label class="fld">Aberto em<span class="u">dia da troca</span><input id="f-em" type="date" max="' + dayStr(new Date()) + '" value="' + esc(m.frEm || dayStr(new Date())) + '"></label>' +
    '<label class="fld">Quanto resta<span class="u">UI, veja na escala</span><input id="f-resta" type="number" inputmode="decimal" min="0" value="' + (m.frEm ? Math.max(0, Math.round(m.frQty || 0)) : "") + '"></label></div>' +
    '<div class="rotulo">Validade deste frasco (opcional)</div><div id="w-valab">' + campoValidade(m.frVal, false) + "</div></div></div>" +
    '<div class="sect"><b>Frascos fechados em casa</b><div id="w-lotes" class="stack" style="gap:12px">' + ((m.frLotes && m.frLotes.length) ? m.frLotes.map(linhaLote).join("") : linhaLote()) + "</div>" +
    '<button type="button" class="btn sm" id="b-lote" style="align-self:flex-start">Adicionar outra validade</button></div>';
}
function ligarCamposFrascos() {
  $("#f-tem").onchange = () => { $("#w-aberto").hidden = !$("#f-tem").checked; };
  $("#b-lote").onclick = () => $("#w-lotes").insertAdjacentHTML("beforeend", linhaLote());
}
function lerCamposFrascos(cap) {
  const d = { frEm: null, frQty: 0, frVal: null };
  if ($("#f-tem").checked) {
    const em = $("#f-em").value, resta = numVal("f-resta"), v = lerValidade($("#w-valab"));
    if (!em || em > dayStr(new Date())) return { erro: "Informe quando o frasco em uso foi aberto." };
    if (!(resta >= 0 && resta <= cap)) return { erro: "Informe quanto resta no frasco em uso (de 0 a " + fmtNum(cap) + " UI)." };
    if (v === false) return { erro: "Confira a validade do frasco em uso." };
    Object.assign(d, { frEm: em, frQty: resta, frVal: v ? v.val : null });
  }
  const l = lerLotes();
  if (l.erro) return l;
  d.frLotes = l.lotes;
  return { dados: d };
}
function sheetFrascoConfig(m) {
  const novo = !m.frOn;
  openSheet("<h2>" + (novo ? "Organizar por frascos" : "Configurar insulina") + "</h2>" +
    '<p class="muted" style="margin:0">' + etiqueta(m) + esc(m.name) + (novo ? ". Cada aplicação desconta a dose e o teste da caneta do frasco em uso." : "") + "</p>" +
    '<div class="fields"><label class="fld">UI em cada frasco<span class="u">veja na embalagem</span><input id="f-cap" type="number" inputmode="numeric" min="50" max="1000" value="' + esc(m.frCap || 300) + '"></label>' +
    '<label class="fld">Teste da caneta<span class="u">UI por aplicação</span><input id="f-teste" type="number" inputmode="decimal" min="0" max="20" step="0.5" value="' + esc(m.frTeste != null ? m.frTeste : 3) + '"></label></div>' +
    '<label class="fld">Dias de uso depois de aberto<span class="u">o que diz a bula ou o farmacêutico para esta insulina</span><input id="f-dias" type="number" inputmode="numeric" min="1" max="120" value="' + esc(m.frDias || "") + '"></label>' +
    camposAlerta(m) +
    (novo ? camposFrascos(m) : '<p class="hint">Para corrigir quanto tem em casa, use “Ajustar” no estoque.</p>') +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>' +
    (m.stockOn ? '<button class="btn" id="stop">Parar de controlar este remédio</button>' : ""));
  if (novo) ligarCamposFrascos();
  $("#save").onclick = () => {
    const cap = numVal("f-cap"), teste = numVal("f-teste"), dias = numVal("f-dias"), ad = numVal("f-ad");
    if (!(cap >= 50 && cap <= 1000)) return setErr("Informe quantas UI vêm em cada frasco.");
    if (!(teste >= 0 && teste <= 20)) return setErr("Informe as unidades do teste da caneta (pode ser zero).");
    if (!(dias >= 1 && dias <= 120)) return setErr("Informe por quantos dias o frasco pode ser usado depois de aberto.");
    if (!(ad >= 1 && ad <= 90)) return setErr("Informe de 1 a 90 dias para o aviso.");
    const d = { frCap: Math.round(cap), frTeste: teste, frDias: Math.round(dias), alertDays: Math.round(ad) };
    if (!novo) return guardado(() => updateDoc(doc(db, "meds", m.id), d), "Insulina configurada");
    const f = lerCamposFrascos(d.frCap);
    if (f.erro) return setErr(f.erro);
    Object.assign(d, f.dados, { stockOn: true, frOn: true, stockUnit: "UI", frTroca: Date.now(), stockAt: serverTimestamp(), stockBy: S.uid });
    const n = EST.contarFechados(d.frLotes);
    guardado(() => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), d);
      b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(m.id), type: "contagem", qty: n, delta: 0, un: "frascos fechados", by: S.uid, ts: serverTimestamp(), note: "início do controle por frascos" });
      return b.commit();
    }, "Frascos organizados");
  };
  if ($("#stop")) $("#stop").onclick = () => guardado(() => updateDoc(doc(db, "meds", m.id), { stockOn: false, frOn: false }), "Estoque deste remédio não é mais controlado");
}
function sheetFrascoAjuste(m) {
  openSheet("<h2>Ajustar frascos</h2>" +
    '<p class="muted" style="margin:0">' + etiqueta(m) + esc(m.name) + ". Confira o que há de fato na caneta e na geladeira.</p>" +
    camposFrascos(m) +
    '<p class="hint">Para tirar um lote (descartado ou vencido), deixe a quantidade em zero.</p>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>');
  ligarCamposFrascos();
  $("#save").onclick = () => {
    const atual = S.meds.find(x => x.id === m.id) || m;
    const f = lerCamposFrascos(atual.frCap);
    if (f.erro) return setErr(f.erro);
    const d = Object.assign(f.dados, { stockAt: serverTimestamp(), stockBy: S.uid });
    if (d.frEm !== (atual.frEm || null)) d.frTroca = Date.now(); // outro frasco: doses antigas não voltam para ele
    const n = EST.contarFechados(d.frLotes);
    guardado(() => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), d);
      b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(m.id), type: "contagem", qty: n, delta: 0, un: "frascos fechados", by: S.uid, ts: serverTimestamp(), note: d.frEm ? "no frasco em uso: " + fmtNum(d.frQty) + " UI" : "sem frasco em uso" });
      return b.commit();
    }, "Frascos conferidos");
  };
}
function sheetFrascosChegaram(m, opcoes) {
  const o = opcoes || {};
  const pack = o.pack > 0 && o.pack <= 20 ? o.pack : 0;
  openSheet("<h2>Chegaram frascos</h2>" +
    '<p class="muted" style="margin:0">' + etiqueta(m) + esc(m.name) + " · há " + plural(EST.contarFechados(m.frLotes), "frasco fechado", "frascos fechados") + "</p>" +
    (o.codigo ? '<div class="notice info">Código ' + esc(o.codigo) + ' reconhecido. <button class="linkbtn" type="button" id="b-relink" style="padding:0;min-height:0">Não é este item</button></div>' : "") +
    '<label class="fld">Quantos frascos chegaram<span class="u">' + (pack ? "a embalagem lida vem com " + fmtNum(pack) : "com a mesma validade") + '</span><input class="big" id="f-n" type="number" inputmode="numeric" min="1" max="200" step="1"' + (pack ? ' value="' + pack + '"' : " autofocus") + "></label>" +
    '<div class="rotulo">Validade na embalagem</div><div id="w-valn">' + campoValidade() + "</div>" +
    '<p class="hint">Se vieram validades diferentes, registre uma de cada vez.</p>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Registrar</button></div>');
  if ($("#b-relink")) $("#b-relink").onclick = () => sheetCodigoNovo(o.codigo, EST.chaveMed(m.id));
  $("#save").onclick = () => {
    const n = numVal("f-n"), v = lerValidade($("#w-valn"));
    if (!(n >= 1 && n <= 200 && Number.isInteger(n))) return setErr("Informe quantos frascos chegaram.");
    if (!v) return setErr("Informe o mês e o ano da validade.");
    if (v.val < dayStr(new Date())) return setErr("Essa validade já passou. Confira a embalagem.");
    const atual = S.meds.find(x => x.id === m.id) || m;
    guardado(() => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), { frLotes: EST.somarLote(atual.frLotes, v, n), stockAt: serverTimestamp(), stockBy: S.uid });
      b.set(doc(collection(db, "stockLog")), { item: EST.chaveMed(m.id), type: "entrada", qty: n, delta: n, un: n === 1 ? "frasco" : "frascos", by: S.uid, ts: serverTimestamp(), note: "validade " + EST.textoValidade(v.val, v.mes) });
      return b.commit();
    }, "Frascos registrados");
  };
}
/** Opções de onde saiu o frasco novo; vem marcado o que vence primeiro. */
function opcoesLote(m) {
  const hoje = dayStr(new Date()), sug = EST.loteSugerido(m.frLotes, hoje);
  return (m.frLotes || []).map((l, i) => '<option value="' + i + '"' + (i === sug ? " selected" : "") + ">Validade " + EST.textoValidade(l.val, l.mes) + " · " + plural(l.n, "fechado", "fechados") + (l.val < hoje ? " (vencido)" : "") + "</option>").join("") +
    '<option value="-1"' + (sug < 0 ? " selected" : "") + ">Um que não está anotado</option>";
}
function loteEscolhido(m) {
  const i = Number($("#f-lote").value), l = (m.frLotes || [])[i];
  if (l && l.val < dayStr(new Date())) return { erro: "Esse frasco está vencido: não use. Escolha outro." };
  return { indice: l ? i : -1 };
}
function sheetTroca(m) {
  const hoje = dayStr(new Date()), resta = Math.max(0, Math.round(m.frQty || 0));
  openSheet("<h2>Troquei o frasco</h2>" +
    '<p class="muted" style="margin:0">' + etiqueta(m) + esc(m.name) + "</p>" +
    (m.frEm ? '<div class="notice">O frasco anterior, aberto em ' + diaCurto(m.frEm) + (resta > 0 ? ", ainda tinha cerca de <b>" + fmtNum(resta) + " UI</b> pela conta. Essa sobra sai do estoque." : " sai de uso.") + "</div>" : "") +
    '<label class="fld">De onde saiu o novo<span class="u">use primeiro o que vence antes</span><select id="f-lote">' + opcoesLote(m) + "</select></label>" +
    '<label class="fld">Aberto em<input id="f-em" type="date" max="' + hoje + '" value="' + hoje + '"></label>' +
    '<div class="stamp" id="tot"></div>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Confirmar troca</button></div>');
  const mostrar = () => {
    const el = $("#tot"); if (!el) return;
    const em = $("#f-em").value, l = (m.frLotes || [])[Number($("#f-lote").value)];
    el.textContent = em ? "Novo frasco: " + fmtNum(m.frCap) + " UI · usar até " + diaCurto(EST.descarteFrasco({ frEm: em, frDias: m.frDias, frVal: l ? l.val : null })) + ". Anote a data no frasco." : "Informe a data.";
  };
  $("#panel").oninput = $("#panel").onchange = mostrar; mostrar();
  $("#save").onclick = () => {
    const atual = S.meds.find(x => x.id === m.id) || m;
    const em = $("#f-em").value, esc2 = loteEscolhido(atual);
    if (!em || em > hoje) return setErr("Informe quando o frasco foi aberto.");
    if (esc2.erro) return setErr(esc2.erro);
    const t = EST.trocarFrasco(atual, esc2.indice, em);
    guardado(() => {
      const b = writeBatch(db);
      b.update(doc(db, "meds", m.id), Object.assign(t.dados, { frTroca: Date.now(), stockAt: serverTimestamp(), stockBy: S.uid }));
      anotarTroca(b, atual, t.sobra);
      return b.commit();
    }, "Troca registrada");
  };
}
/** Linha do frasco em uso no cartão do remédio. */
function linhaFrasco(m) {
  if (!m.stockOn || !m.frOn || m.active === false) return "";
  const hoje = dayStr(new Date()), ate = EST.descarteFrasco(m);
  const txt = !m.frEm ? "Nenhum frasco em uso anotado." : "Frasco em uso: cerca de " + fmtNum(Math.max(0, m.frQty || 0), 0) + " UI · " + (hoje > ate ? '<b style="color:var(--bad)">prazo vencido</b>' : "usar até " + diaCurto(ate));
  return '<div class="frasco"><span class="small">' + txt + '</span><button type="button" class="btn sm" data-act="fr-troca" data-id="' + esc(m.id) + '">Troquei o frasco</button></div>';
}
/** Situação do estoque no cartão do remédio, com o atalho para informar ou repor. */
function linhaEstoque(m) {
  if (!emTratamento(m)) return "";
  if (m.stockOn && m.frOn) return linhaFrasco(m);
  const it = m.stockOn && itemPorChave(EST.chaveMed(m.id));
  if (!it) return '<div class="frasco"><span class="small">Estoque não informado.</span><button type="button" class="btn sm" data-act="est-controlar" data-id="' + esc(m.id) + '">Informar estoque</button></div>';
  const s = EST.situacao(it, ctxEst());
  return '<div class="frasco"><span class="small">Em casa: <b>' + esc(qtdTxt(it, s.qty)) + "</b>" + (s.qty <= 0 ? "" : s.doses != null ? " · dá para " + EST.fraseDoses(s.doses) : s.dias != null ? " · dá para " + EST.fraseDias(s.dias) : "") +
    (s.nivel === "zerado" || s.nivel === "urgente" ? ' · <b style="color:var(--bad)">' + EST.ROTULO_NIVEL[s.nivel] + "</b>" : "") +
    '</span><button type="button" class="btn sm" data-act="est-entrada" data-key="' + esc(it.key) + '">Chegou mais</button></div>';
}
/** Aviso na tela Hoje: frasco vencido, no fim ou sem anotação. */
function avisoFrascos() {
  const ctx = ctxEst();
  const lista = S.meds.map(m => ({ m, a: EST.alertasFrasco(m, ctx).filter(a => a.tipo !== "sobra") })).filter(x => x.a.length);
  if (!lista.length) return "";
  return '<section class="alert insulina" aria-label="Atenção com a insulina"><h2>Atenção com a insulina</h2>' + lista.map(({ m, a }) =>
    '<div class="it' + faixa(m) + '"><div class="nm">' + etiqueta(m) + "<b>" + esc(m.name) + "</b>" + a.map(x => "<span>" + esc(x.texto) + "</span>").join(" ") + "</div>" +
    (a.some(x => x.tipo !== "vencido") ? '<button class="btn sm" data-act="fr-troca" data-id="' + esc(m.id) + '">Troquei o frasco</button>' : '<button class="btn sm" data-act="est-ver">Abrir o estoque</button>') + "</div>").join("") + "</section>";
}

function sheetMedicao() {
  const mat = EST.materialPadrao(S.supplies, "glicemia", true);
  openSheet('<h2>Nova medição</h2><div class="stamp">Será registrada em <b data-stamp></b> (hora deste aparelho)</div>' +
    '<p class="hint" style="margin-top:-6px">Preencha só o que foi medido.</p>' +
    '<div class="sect" style="border:0;padding:0"><b>Pressão arterial</b><div class="fields">' +
    '<label class="fld">Máxima<span class="u">o número maior</span><input class="big" id="f-sys" type="number" inputmode="numeric" min="50" max="260" autofocus></label>' +
    '<label class="fld">Mínima<span class="u">o número menor</span><input class="big" id="f-dia" type="number" inputmode="numeric" min="30" max="160"></label>' +
    '<label class="fld">Pulso<span class="u">opcional, bpm</span><input class="big" id="f-pul" type="number" inputmode="numeric" min="30" max="220"></label></div></div>' +
    '<div class="sect"><b>Glicemia</b><label class="fld">Valor<span class="u">mg/dL</span><input class="big" id="f-glic" type="number" inputmode="numeric" min="20" max="600"></label>' +
    '<div class="fld" role="group" aria-label="Momento">Momento da medição<div class="opts">' + Object.keys(MOMENTOS).map(k => '<label><input type="radio" name="f-mom" value="' + k + '"><span>' + MOMENTOS[k] + "</span></label>").join("") + "</div></div></div>" +
    (mat.length ? '<div class="sect" id="w-mat" hidden><b>Material usado <span class="muted small">sai do estoque</span></b>' + linhasMaterial(mat) + '<p class="hint">Mude só se usou mais ou menos que isso.</p></div>' : "") +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="140" placeholder="Ex.: sentada, tontura"></label>' +
    '<p class="err" id="f-err" role="alert"></p><p class="hint">Depois de salvo, só o administrador consegue corrigir.</p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>');
  $("#panel").oninput = () => { const w = $("#w-mat"); if (w) w.hidden = isNaN(numVal("f-glic")); };
  $("#save").onclick = () => {
    const s = numVal("f-sys"), d = numVal("f-dia"), pl = numVal("f-pul"), gl = numVal("f-glic");
    const temPA = !isNaN(s) || !isNaN(d), temGl = !isNaN(gl);
    if (!temPA && !temGl) return setErr("Informe a pressão, a glicemia ou as duas.");
    const data = { type: "medicao", by: S.uid, ts: serverTimestamp() };
    if (temPA) {
      if (!(s >= 50 && s <= 260)) return setErr("Informe a máxima entre 50 e 260.");
      if (!(d >= 30 && d <= 160)) return setErr("Informe a mínima entre 30 e 160.");
      if (s <= d) return setErr("A máxima precisa ser maior que a mínima.");
      data.sys = Math.round(s); data.dia = Math.round(d);
      if (!isNaN(pl)) { if (!(pl >= 30 && pl <= 220)) return setErr("O pulso deve estar entre 30 e 220."); data.pulse = Math.round(pl); }
    }
    if (temGl) {
      if (!(gl >= 20 && gl <= 600)) return setErr("Informe a glicemia entre 20 e 600 mg/dL.");
      const m = radio("f-mom");
      if (!m) return setErr("Escolha o momento da glicemia (por exemplo, em jejum).");
      data.glic = Math.round(gl); data.momento = m;
    }
    const nota = $("#f-note").value.trim(); if (nota) data.note = nota;
    const usados = temGl ? materialEscolhido(mat) : [];
    guardado(() => registrarMedicao(data, usados), "Medição registrada" + (usados.length ? " · material descontado" : ""));
  };
}

function sugestaoLocal(medId) {
  const ult = S.entries.find(e => e.type === "dose" && e.kind === "insulina" && e.site);
  if (!ult) return RODIZIO[0];
  const i = RODIZIO.indexOf(ult.site);
  return RODIZIO[(i + 1) % RODIZIO.length];
}
function sheetInsulina(med, sched) {
  const sug = sugestaoLocal(med.id);
  const ultLocal = S.entries.find(e => e.type === "dose" && e.kind === "insulina" && e.site);
  const gl = S.entries.find(e => e.type === "medicao" && e.glic != null && Date.now() - e.ms < 3 * 60 * MIN);
  const frasco = !!(med.stockOn && med.frOn);
  const anterior = EST.aplicacaoDeHoje(entradas(), med.id, Date.now());
  const mat = EST.materialPadrao(S.supplies, "agulha", !anterior);
  const alertas = frasco ? EST.alertasFrasco(med, ctxEst()).filter(a => a.tipo !== "sobra" && a.tipo !== "vencido") : [];
  const blocoFrasco = !frasco ? "" : '<div class="sect"><b>Frasco</b>' +
    (med.frEm ? '<p class="small muted" style="margin:0">Em uso: cerca de ' + fmtNum(Math.max(0, med.frQty || 0), 0) + " UI · aberto em " + diaCurto(med.frEm) + " · usar até " + diaCurto(EST.descarteFrasco(med)) + "</p>" : "") +
    alertas.map(a => '<div class="notice ' + (a.nivel === "bad" ? "bad" : "atencao") + '">' + esc(a.texto) + "</div>").join("") +
    '<div class="notice bad" id="av-dose" hidden></div>' +
    '<label class="marcar"><input type="checkbox" id="f-troquei"><span>Troquei o frasco antes desta aplicação</span></label>' +
    '<label class="fld" id="w-lote" hidden>De onde saiu o novo<select id="f-lote">' + opcoesLote(med) + "</select></label></div>";
  const blocoSai = !frasco && !mat.length ? "" : '<div class="sect"><b>Também sai do estoque</b>' +
    (frasco ? linhaPasso("teste", "Teste da caneta", "UI descartadas antes de aplicar", Number(med.frTeste) || 0) : "") + linhasMaterial(mat) +
    (mat.length ? '<p class="hint">' + (anterior ? "Mesma agulha da aplicação das " + hm(new Date(anterior.ms)) + ". Se trocou, marque 1." : "Primeira aplicação de hoje desta insulina: agulha nova.") + "</p>" : "") +
    (frasco ? '<div class="stamp" id="tot"></div>' : "") + "</div>";
  openSheet("<h2>Aplicar insulina</h2>" +
    (corDe(med) ? '<div class="etiqueta-topo ' + corDe(med) + '">Etiqueta ' + CORES[corDe(med)].toLowerCase() + " · " + esc(med.name) + "</div>" : "") +
    '<p class="muted" style="margin:0">' + esc(med.name) + (med.mode === "glicemia" ? " · dose conforme a glicemia" : " · prescrita: " + esc(fmtNum(med.units)) + " UI" + (sched ? " · marcada para " + esc(sched.split("T")[1]) : "")) + "</p>" +
    '<div class="stamp">Será registrada em <b data-stamp></b> (hora deste aparelho)</div>' +
    (sched && new Date(sched).getTime() - Date.now() > CEDO ? '<div class="notice">Ainda é cedo: o horário marcado é ' + faltaTxt(new Date(sched)) + ". Registre somente se a aplicação já foi feita.</div>" : "") +
    '<label class="fld">Dose aplicada<span class="u">unidades (UI)</span><input class="big" id="f-un" type="number" inputmode="decimal" step="0.5" min="0.5" max="300" value="' + (med.mode === "glicemia" ? "" : esc(med.units)) + '" autofocus></label>' +
    '<div class="fld" role="group" aria-label="Local">Local da aplicação<div class="opts">' + RODIZIO.map(k => '<label><input type="radio" name="f-loc" value="' + k + '"' + (k === sug ? " checked" : "") + "><span>" + LOCAIS[k] + "</span></label>").join("") + "</div>" +
    '<span class="u">' + (ultLocal ? "Última vez: " + esc(LOCAIS[ultLocal.site]) + ", " + esc(dmHm(new Date(ultLocal.ms))) + ". Sugerido: " + esc(LOCAIS[sug]) + "." : "Sem aplicação anterior registrada.") + "</span></div>" +
    '<label class="fld">Glicemia antes (opcional)<span class="u">mg/dL' + (gl ? " · da medição das " + hm(new Date(gl.ms)) : "") + '</span><input id="f-gb" type="number" inputmode="numeric" min="20" max="600" value="' + (gl ? gl.glic : "") + '"></label>' +
    blocoFrasco + blocoSai +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="140"></label>' +
    '<p class="err" id="f-err" role="alert"></p><p class="hint">Depois de salvo, só o administrador consegue corrigir.</p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Confirmar aplicação</button></div>');
  const atualizar = () => {
    const el = $("#save"); if (!el || !$("#f-un")) return;
    const un = numVal("f-un");
    el.textContent = un > 0 ? "Confirmar " + fmtNum(un) + " UI" : "Confirmar aplicação";
    if (!frasco) return;
    const troquei = $("#f-troquei").checked, teste = lerPasso("teste");
    $("#w-lote").hidden = !troquei;
    $("#tot").textContent = un > 0 ? "Sai do frasco: " + fmtNum(un) + " + " + fmtNum(teste) + " do teste = " + fmtNum(un + teste) + " UI" : "Informe a dose.";
    const falta = !troquei && !!med.frEm && un > 0 && un + teste > Math.max(0, med.frQty || 0);
    $("#av-dose").hidden = !falta;
    if (falta) $("#av-dose").textContent = "Pela conta, o frasco em uso não tem o suficiente para esta aplicação. Se trocou o frasco, marque abaixo.";
  };
  $("#panel").oninput = $("#panel").onchange = atualizar; atualizar();
  $("#save").onclick = () => {
    const un = numVal("f-un"), gb = numVal("f-gb"), loc = radio("f-loc");
    if (!(un >= 0.5 && un <= 300)) return setErr("Informe a dose em unidades (entre 0,5 e 300).");
    if (!loc) return setErr("Escolha o local da aplicação.");
    const extra = { units: un, site: loc, doseText: fmtNum(un) + " UI" };
    if (!isNaN(gb)) { if (!(gb >= 20 && gb <= 600)) return setErr("Confira a glicemia anterior."); extra.glicBefore = Math.round(gb); }
    const nota = $("#f-note").value.trim(); if (nota) extra.note = nota;
    const atual = S.meds.find(x => x.id === med.id) || med;
    const opts = { mat: materialEscolhido(mat) };
    if (frasco && atual.frOn) {
      opts.teste = lerPasso("teste");
      if ($("#f-troquei").checked) {
        const e = loteEscolhido(atual);
        if (e.erro) return setErr(e.erro);
        opts.troca = { indice: e.indice };
      }
    }
    const resto = restamApos(atual, extra, opts);
    guardado(() => registrarDose(atual, sched, extra, opts), "Aplicação registrada" + resto);
  };
}

function linhaHorario(v) {
  return '<div class="trow"><input type="time" value="' + esc(v || "") + '" aria-label="Horário" style="min-height:56px;border:2px solid var(--line);border-radius:12px;padding:0 14px;background:var(--bg);font-size:1.15rem"><button type="button" class="btn sm" data-rmtime>Remover</button></div>';
}
/** Campos de estoque dentro do cadastro do remédio. */
function camposEstoqueNoCadastro(m, pre) {
  const item = pre.deItem, codigo = pre.codigo;
  return '<div class="sect"><b>Estoque em casa</b>' +
    (codigo ? '<div class="notice info">O código ' + esc(codigo) + " vai ficar ligado a este remédio.</div>" : "") +
    '<label class="marcar"' + (codigo || item ? " hidden" : "") + '><input type="checkbox" id="f-estoque"' + (m ? "" : " checked") + "><span>Informar quanto tem em casa</span></label>" +
    '<div id="w-estoque" class="stack" style="gap:16px">' +
    '<div id="w-qtd" class="stack" style="gap:16px">' +
    '<label class="fld">Quanto tem em casa agora<input class="big" id="f-q" type="number" inputmode="decimal" min="0" value="' + esc(item ? Math.max(0, item.stockQty || 0) : "") + '"></label>' +
    '<div class="fields"><label class="fld">Contado em<span class="u">comprimidos, ml…</span><input id="f-un" type="text" maxlength="20" value="' + esc(item ? item.unit || "" : "") + '"></label>' +
    '<label class="fld">Sai a cada dose<span class="u" id="u-pd">na mesma medida</span><input id="f-pd" type="number" inputmode="decimal" min="0.1" step="0.5" value="1"></label></div>' +
    '<label class="fld">Caixa ou frasco com<span class="u">' + (codigo ? "quantas unidades vêm na embalagem lida" : "opcional: facilita registrar compras") + '</span><input id="f-pk" type="number" inputmode="numeric" min="0" value="' + esc(item ? item.pack || "" : "") + '"></label></div>' +
    '<div id="w-frascos" class="stack" style="gap:16px">' +
    '<div class="fields"><label class="fld">UI em cada frasco<span class="u">veja na embalagem</span><input id="f-cap" type="number" inputmode="numeric" min="50" max="1000" value="300"></label>' +
    '<label class="fld">Teste da caneta<span class="u">UI por aplicação</span><input id="f-teste" type="number" inputmode="decimal" min="0" max="20" step="0.5" value="3"></label></div>' +
    '<label class="fld">Dias de uso depois de aberto<span class="u">o que diz a bula ou o farmacêutico para esta insulina</span><input id="f-dias" type="number" inputmode="numeric" min="1" max="120"></label>' +
    (codigo ? '<label class="fld">Frascos por embalagem<span class="u">quantos vêm na embalagem lida</span><input id="f-fpk" type="number" inputmode="numeric" min="1" max="20"></label>' : "") +
    camposFrascos({}) + "</div>" +
    camposAlerta(item, !!m && ehSos(m)) +
    "</div></div>";
}
/** Confere os campos de estoque. Devolve {erro} ou {dados, anotacao, porEmbalagem}. */
function lerEstoqueNoCadastro(ins, codigo) {
  const ad = numVal("f-ad");
  if (!(ad >= 1 && ad <= 90)) return { erro: "Informe um número de 1 a 90 para o aviso de compra." };
  const comum = { stockOn: true, alertDays: Math.round(ad), stockAt: serverTimestamp(), stockBy: S.uid };
  if (ins) {
    const cap = numVal("f-cap"), teste = numVal("f-teste"), dias = numVal("f-dias"), fpk = codigo ? numVal("f-fpk") : 0;
    if (!(cap >= 50 && cap <= 1000)) return { erro: "Informe quantas UI vêm em cada frasco." };
    if (!(teste >= 0 && teste <= 20)) return { erro: "Informe as unidades do teste da caneta (pode ser zero)." };
    if (!(dias >= 1 && dias <= 120)) return { erro: "Informe por quantos dias o frasco pode ser usado depois de aberto." };
    if (codigo && !(fpk >= 1 && fpk <= 20 && Number.isInteger(fpk))) return { erro: "Informe quantos frascos vêm na embalagem (de 1 a 20)." };
    const f = lerCamposFrascos(Math.round(cap));
    if (f.erro) return f;
    const n = EST.contarFechados(f.dados.frLotes);
    return {
      dados: Object.assign(comum, f.dados, { frOn: true, frCap: Math.round(cap), frTeste: teste, frDias: Math.round(dias), stockUnit: "UI", frTroca: Date.now() }),
      anotacao: { qty: n, delta: 0, un: "frascos fechados", note: "início do controle por frascos" }, porEmbalagem: fpk
    };
  }
  const q = numVal("f-q"), pd = numVal("f-pd"), pk = numVal("f-pk");
  if (!(q >= 0 && q <= 100000)) return { erro: "Informe quanto tem em casa (pode ser zero), ou desmarque o estoque." };
  if (!(pd > 0)) return { erro: "Informe quanto sai a cada dose." };
  if (codigo && !(pk >= 1 && pk <= 100000)) return { erro: "Informe quantas unidades vêm na embalagem lida." };
  return {
    dados: Object.assign(comum, { stockQty: q, stockUnit: $("#f-un").value.trim() || "unidades", perDose: pd, pack: isNaN(pk) ? 0 : Math.round(pk) }),
    anotacao: { qty: q, delta: q, note: "início do controle" }, porEmbalagem: Math.round(pk)
  };
}
function sheetMed(m, pre) {
  pre = pre || {};
  const edit = !!m;
  const kind = m ? (m.kind || "outro") : "comprimido";
  const times = m && m.times && m.times.length ? m.times : ["08:00"];
  const cont = edit ? !m.end : true;
  const mode = m && m.mode === "glicemia" ? "glicemia" : "fixo";
  const nomeInicial = m ? m.name : pre.deItem ? pre.deItem.name : pre.nome || "";
  const comEstoque = !edit || !m.stockOn;
  openSheet("<h2>" + (edit ? "Corrigir remédio" : "Adicionar remédio") + "</h2>" +
    '<div class="fld" role="group" aria-label="Tipo">Tipo<div class="opts">' + Object.keys(TIPOS).map(k => '<label><input type="radio" name="f-kind" value="' + k + '"' + (k === kind ? " checked" : "") + "><span>" + TIPOS[k] + "</span></label>").join("") + "</div></div>" +
    '<label class="fld">Nome<span class="u" id="u-nome"></span><input id="f-name" type="text" maxlength="80" value="' + esc(nomeInicial) + '" autofocus></label>' +
    '<div id="w-ins" class="stack" style="gap:16px"><div class="fld" role="group" aria-label="Etiqueta de cor">Etiqueta de cor<span class="u">para não confundir uma insulina com a outra: cole uma igual na caneta</span><div class="opts">' + Object.keys(CORES).map(c => '<label><input type="radio" name="f-cor" value="' + c + '"' + (m && m.cor === c ? " checked" : "") + '><span class="cor ' + c + '">' + CORES[c] + "</span></label>").join("") + '</div><div class="notice atencao" id="av-cor" hidden></div></div>' +
    '<div class="fld" role="group" aria-label="Tipo de insulina">Tipo de insulina<div class="opts">' + INSULINAS.map(k => '<label><input type="radio" name="f-it" value="' + k + '"' + (m && m.insulinType === k ? " checked" : "") + "><span>" + k + "</span></label>").join("") + "</div></div>" +
    '<div class="fld" role="group" aria-label="Quando aplicar">Quando aplicar<div class="opts"><label><input type="radio" name="f-mode" value="fixo"' + (mode === "fixo" ? " checked" : "") + '><span>Horários fixos</span></label><label><input type="radio" name="f-mode" value="glicemia"' + (mode === "glicemia" ? " checked" : "") + '><span>Conforme a glicemia</span></label></div><span class="u">Em "conforme a glicemia" a dose é digitada a cada aplicação.</span></div>' +
    '<label class="fld" id="w-units">Dose prescrita<span class="u">unidades (UI)</span><input id="f-units" type="number" inputmode="decimal" step="0.5" min="0.5" max="300" value="' + esc(m && m.units) + '"></label></div>' +
    '<label class="fld" id="w-dose">Dose<span class="u">Ex.: 50 mg, 1 comprimido, 20 gotas</span><input id="f-dose" type="text" maxlength="80" value="' + esc(m && m.dose) + '"></label>' +
    '<div class="fld" id="w-quando" role="group" aria-label="Quando dar">Quando dar<div class="opts"><label><input type="radio" name="f-quando" value="fixo"' + (m && ehSos(m) ? "" : " checked") + '><span>Horários fixos</span></label><label><input type="radio" name="f-quando" value="sos"' + (m && ehSos(m) ? " checked" : "") + '><span>Só quando precisar</span></label></div><span class="u">"Só quando precisar" não tem horário nem aviso: a dose é registrada quando for dada.</span></div>' +
    '<div class="fld" id="w-times">Horários do dia<div id="f-times">' + times.map(linhaHorario).join("") + '</div><button type="button" class="btn sm" id="add-time" style="align-self:flex-start">Adicionar horário</button></div>' +
    '<div class="fld" role="group" aria-label="Duração">Duração<div class="opts"><label><input type="radio" name="f-dur" value="cont"' + (cont ? " checked" : "") + '><span>Uso contínuo</span></label><label><input type="radio" name="f-dur" value="lim"' + (cont ? "" : " checked") + "><span>Por um período</span></label></div></div>" +
    '<div class="fields"><label class="fld">Começa em<input id="f-start" type="date" value="' + esc((m && m.start) || dayStr(new Date())) + '"></label>' +
    '<label class="fld" id="end-wrap"' + (cont ? " hidden" : "") + '>Termina em<input id="f-end" type="date" value="' + esc((m && m.end) || "") + '"></label></div>' +
    '<label class="fld">Observação (opcional)<input id="f-note" type="text" maxlength="140" value="' + esc(m && m.note) + '" placeholder="Ex.: depois do café da manhã"></label>' +
    (edit ? '<div class="fld" role="group" aria-label="Situação">Situação<div class="opts"><label><input type="radio" name="f-act" value="1"' + (m.active !== false ? " checked" : "") + '><span>Em uso</span></label><label><input type="radio" name="f-act" value="0"' + (m.active === false ? " checked" : "") + "><span>Suspenso</span></label></div></div>" : "") +
    (comEstoque ? camposEstoqueNoCadastro(m, pre) : '<p class="hint">A quantidade em casa deste remédio é ajustada na aba Estoque.</p>') +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<p class="hint">' + (edit ? "Como administrador, você pode corrigir qualquer remédio." : "Depois de cadastrado, só o administrador consegue corrigir.") + "</p>" +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>' +
    (edit ? '<button class="btn danger" id="del">Apagar remédio</button>' : ""));
  const p = $("#panel");
  if (comEstoque) ligarCamposFrascos();
  // unidade e quantidade por dose acompanham o tipo e o texto da dose, até a pessoa digitar outra coisa
  let unMao = !!(pre.deItem && pre.deItem.unit), pdMao = false, adMao = !!pre.deItem;
  const sync = () => {
    const ins = radio("f-kind") === "insulina";
    const livre = ins && radio("f-mode") === "glicemia";
    const sos = !ins && radio("f-quando") === "sos";
    $("#w-ins").hidden = !ins; $("#w-dose").hidden = ins; $("#w-quando").hidden = ins; $("#w-times").hidden = livre || sos;
    $("#w-units").hidden = livre;
    $("#u-nome").textContent = ins ? "Marca ou nome. Se deixar em branco, usa o tipo de insulina." : "";
    $("#end-wrap").hidden = radio("f-dur") === "cont";
    const cor = radio("f-cor");
    const outra = ins && cor && S.meds.find(x => (!m || x.id !== m.id) && emTratamento(x) && corDe(x) === cor);
    $("#av-cor").hidden = !outra;
    if (outra) $("#av-cor").textContent = outra.name + " já usa a etiqueta " + CORES[cor].toLowerCase() + ". Use cores diferentes para não confundir.";
    if (!comEstoque) return;
    $("#w-estoque").hidden = !$("#f-estoque").checked;
    $("#w-qtd").hidden = ins; $("#w-frascos").hidden = !ins;
    $("#l-ad").textContent = sos ? "Avisar quando restarem" : "Avisar quando faltarem";
    $("#u-ad").textContent = sos ? "doses" : "dias de estoque";
    if (!adMao) $("#f-ad").value = sos ? 5 : 7;
    if (!unMao) $("#f-un").value = unidadePadrao({ kind: radio("f-kind") });
    const medida = $("#f-un").value.trim();
    $("#u-pd").textContent = medida ? "em " + medida : "na mesma medida";
    if (!pdMao) $("#f-pd").value = porDosePadrao({ dose: $("#f-dose").value }, medida);
  };
  p.querySelectorAll('input[type="radio"], #f-estoque').forEach(r => r.addEventListener("change", sync));
  p.oninput = ev => {
    if (ev.target.id === "f-un") { unMao = true; sync(); }
    if (ev.target.id === "f-pd") pdMao = true;
    if (ev.target.id === "f-ad") adMao = true;
    if (ev.target.id === "f-dose") sync();
  };
  sync();
  $("#add-time").onclick = () => { $("#f-times").insertAdjacentHTML("beforeend", linhaHorario("")); };
  p.onclick = ev => {
    const b = ev.target.closest("[data-rmtime]");
    if (b && $("#f-times").children.length > 1) b.parentElement.remove();
  };
  $("#save").onclick = () => {
    const k = radio("f-kind"), ins = k === "insulina";
    const livre = ins && radio("f-mode") === "glicemia";
    const sos = !ins && radio("f-quando") === "sos";
    let nome = $("#f-name").value.trim();
    const it = radio("f-it"), cor = radio("f-cor");
    if (ins) {
      if (!cor) return setErr("Escolha a etiqueta de cor da insulina: verde ou laranja.");
      if (!it) return setErr("Escolha o tipo de insulina.");
      if (!nome) nome = "Insulina " + it;
    }
    const dose = $("#f-dose").value.trim();
    const un = numVal("f-units");
    const times = [...new Set([...document.querySelectorAll("#f-times input")].map(i => i.value).filter(Boolean))].sort();
    const cont2 = radio("f-dur") === "cont";
    const ini = $("#f-start").value, fim = $("#f-end").value;
    if (!nome) return setErr("Informe o nome do remédio.");
    if (!ins && !dose) return setErr("Informe a dose.");
    if (ins && !livre && !(un >= 0.5 && un <= 300)) return setErr("Informe a dose prescrita em unidades (UI).");
    if (!livre && !sos && !times.length) return setErr("Informe pelo menos um horário.");
    if (!ini) return setErr("Informe quando começa.");
    if (!cont2 && !fim) return setErr("Informe quando termina.");
    if (!cont2 && fim < ini) return setErr("A data final precisa ser depois da inicial.");
    const estoque = comEstoque && $("#f-estoque").checked ? lerEstoqueNoCadastro(ins, pre.codigo) : null;
    if (estoque && estoque.erro) return setErr(estoque.erro);
    const data = {
      name: nome, kind: k, dose: ins ? "" : dose, mode: livre ? "glicemia" : sos ? "sos" : "fixo", times: livre || sos ? [] : times,
      start: ini, end: cont2 ? null : fim, continuous: cont2, note: $("#f-note").value.trim(), cor: ins ? cor : null
    };
    if (ins) { data.insulinType = it; data.units = (livre && isNaN(un)) ? null : un; }
    if (edit) {
      data.active = radio("f-act") === "1"; data.editedAt = serverTimestamp(); data.editedBy = S.uid;
      if (!ins && m.frOn) Object.assign(data, { frOn: false, stockOn: false }); // deixou de ser insulina
    } else { data.active = true; data.by = S.uid; data.createdAt = serverTimestamp(); }
    if (estoque) Object.assign(data, estoque.dados);
    // remédio, estoque e código de barras entram juntos
    const ref = edit ? doc(db, "meds", m.id) : doc(collection(db, "meds"));
    const chave = EST.chaveMed(ref.id);
    const b = writeBatch(db);
    if (edit) b.update(ref, data); else b.set(ref, data);
    if (estoque) b.set(doc(collection(db, "stockLog")), Object.assign({ item: chave, type: "contagem", by: S.uid, ts: serverTimestamp() }, estoque.anotacao));
    if (estoque && pre.codigo) b.set(doc(db, "barcodes", pre.codigo), { item: chave, pack: estoque.porEmbalagem, name: nome, by: S.uid, createdAt: serverTimestamp() });
    if (pre.deItem) {
      b.update(doc(db, "supplies", pre.deItem.id), { active: false });
      if (!ins) religarCodigos(b, EST.chaveSup(pre.deItem.id), chave, nome);
    }
    guardado(() => b.commit(), edit ? "Remédio corrigido" : estoque ? "Remédio cadastrado, com estoque" : "Remédio cadastrado");
  };
  if (edit) {
    $("#del").onclick = function () {
      if (!this.dataset.ask) { this.dataset.ask = "1"; this.textContent = "Toque de novo para apagar de vez"; return; }
      guardado(() => deleteDoc(doc(db, "meds", m.id)), "Remédio apagado");
    };
  }
}

function paraInputLocal(ms) { const d = new Date(ms); return dayStr(d) + "T" + hm(d); }
/** Devolve (positivo) ou tira (negativo) unidades do remédio que a dose descontou. Frasco já trocado não recebe de volta. */
function ajustarRemedio(b, e, volta) {
  const m = S.meds.find(x => x.id === e.medId);
  if (!m || !volta || !podeVoltar(m, e)) return false;
  const campo = e.frId != null ? "frQty" : "stockQty";
  b.update(doc(db, "meds", m.id), { [campo]: increment(volta), stockAt: serverTimestamp(), stockBy: S.uid });
  return true;
}
const podeVoltar = (m, e) => (e.frId != null ? !!m.frOn && e.frId === (m.frTroca || 0) : !m.frOn && !!m.stockOn);
const materialQueExiste = e => (e.mat || []).filter(x => S.supplies.some(s => s.id === x.id));
/** O que o registro descontou e ainda pode voltar ao estoque, em texto. */
function oQueVolta(e) {
  const out = materialQueExiste(e).map(x => fmtNum(x.qty) + " × " + x.nome);
  const m = S.meds.find(x => x.id === e.medId);
  if (m && e.baixa > 0 && podeVoltar(m, e)) out.push(e.frId != null ? fmtNum(e.baixa) + " UI no frasco em uso" : fmtNum(e.baixa) + " × " + m.name);
  return out;
}
function sheetEditarRegistro(e) {
  const volta = oQueVolta(e);
  let campos = "";
  if (e.type === "medicao") {
    campos = '<div class="fields"><label class="fld">Máxima<input class="big" id="f-sys" type="number" inputmode="numeric" value="' + esc(e.sys) + '"></label><label class="fld">Mínima<input class="big" id="f-dia" type="number" inputmode="numeric" value="' + esc(e.dia) + '"></label><label class="fld">Pulso<input class="big" id="f-pul" type="number" inputmode="numeric" value="' + esc(e.pulse) + '"></label></div>' +
      '<label class="fld">Glicemia (mg/dL)<input class="big" id="f-glic" type="number" inputmode="numeric" value="' + esc(e.glic) + '"></label>' +
      '<div class="fld" role="group" aria-label="Momento">Momento<div class="opts">' + Object.keys(MOMENTOS).map(k => '<label><input type="radio" name="f-mom" value="' + k + '"' + (e.momento === k ? " checked" : "") + "><span>" + MOMENTOS[k] + "</span></label>").join("") + "</div></div>";
  } else if (e.kind === "insulina") {
    campos = '<p style="margin:0">' + esc(e.medName) + '</p><label class="fld">Dose (UI)<input class="big" id="f-un" type="number" inputmode="decimal" step="0.5" value="' + esc(e.units) + '"></label>' +
      '<div class="fld" role="group" aria-label="Local">Local<div class="opts">' + RODIZIO.map(k => '<label><input type="radio" name="f-loc" value="' + k + '"' + (e.site === k ? " checked" : "") + "><span>" + LOCAIS[k] + "</span></label>").join("") + "</div></div>" +
      '<label class="fld">Glicemia antes<input id="f-gb" type="number" inputmode="numeric" value="' + esc(e.glicBefore) + '"></label>';
  } else {
    campos = "<p style=\"margin:0\">" + esc(e.medName) + " · " + esc(e.doseText || "") + "</p>";
  }
  openSheet("<h2>Corrigir registro</h2><p class=\"hint\">Registro de " + esc(nomeDe(e.by)) + ". A correção fica marcada como feita pelo administrador.</p>" + campos +
    '<label class="fld">Data e hora<input id="f-dt" type="datetime-local" value="' + paraInputLocal(e.ms) + '"></label>' +
    '<label class="fld">Observação<input id="f-note" type="text" maxlength="140" value="' + esc(e.note) + '"></label>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="save">Salvar</button></div>' +
    (volta.length ? '<label class="marcar"><input type="checkbox" id="f-dev" checked><span>Ao apagar, devolver ao estoque: ' + esc(volta.join(", ")) + "</span></label>" : "") +
    '<button class="btn danger" id="del">Apagar registro</button>');
  const ref = doc(db, "entries", e.id);
  $("#save").onclick = () => {
    const ms = new Date($("#f-dt").value).getTime();
    if (isNaN(ms)) return setErr("Data e hora inválidas.");
    const data = { ts: Timestamp.fromMillis(ms), note: $("#f-note").value.trim(), editedAt: serverTimestamp(), editedBy: S.uid };
    if (e.type === "medicao") {
      const s = numVal("f-sys"), d = numVal("f-dia"), pl = numVal("f-pul"), gl = numVal("f-glic");
      if (!isNaN(s) || !isNaN(d)) { if (!(s >= 50 && s <= 260 && d >= 30 && d <= 160 && s > d)) return setErr("Confira a máxima e a mínima."); data.sys = Math.round(s); data.dia = Math.round(d); } else { data.sys = null; data.dia = null; }
      data.pulse = isNaN(pl) ? null : Math.round(pl);
      if (!isNaN(gl)) { if (!(gl >= 20 && gl <= 600)) return setErr("Confira a glicemia."); data.glic = Math.round(gl); data.momento = radio("f-mom") || e.momento || "outro"; } else { data.glic = null; }
      if (data.sys == null && data.glic == null) return setErr("Deixe pelo menos a pressão ou a glicemia.");
    } else if (e.kind === "insulina") {
      const un = numVal("f-un"), gb = numVal("f-gb");
      if (!(un >= 0.5 && un <= 300)) return setErr("Confira a dose.");
      data.units = un; data.doseText = fmtNum(un) + " UI"; data.site = radio("f-loc") || e.site || null;
      data.glicBefore = isNaN(gb) ? null : Math.round(gb);
    }
    // mudou a dose: o estoque do remédio acompanha a diferença
    const dif = e.kind === "insulina" && e.baixa != null && data.units != null ? data.units - Number(e.units) : 0;
    guardado(() => {
      if (!dif) return updateDoc(ref, data);
      const b = writeBatch(db);
      if (ajustarRemedio(b, e, -dif)) data.baixa = Math.max(0, e.baixa + dif);
      b.update(ref, data);
      return b.commit();
    }, "Registro corrigido");
  };
  $("#del").onclick = function () {
    if (!this.dataset.ask) { this.dataset.ask = "1"; this.textContent = "Toque de novo para apagar de vez"; return; }
    const devolver = !!($("#f-dev") && $("#f-dev").checked);
    guardado(() => {
      if (!devolver) return deleteDoc(ref);
      const b = writeBatch(db);
      b.delete(ref);
      materialQueExiste(e).forEach(x => b.update(doc(db, "supplies", x.id), { stockQty: increment(x.qty), stockAt: serverTimestamp(), stockBy: S.uid }));
      ajustarRemedio(b, e, Number(e.baixa) || 0);
      return b.commit();
    }, "Registro apagado" + (devolver ? " · estoque ajustado" : ""));
  };
}

/* ---------- avisos (notificações) ---------- */
const avisosDesligados = () => { try { return localStorage.getItem("avisos-off") === "1"; } catch (e) { return false; } };
const marcarAvisos = off => { try { if (off) localStorage.setItem("avisos-off", "1"); else localStorage.removeItem("avisos-off"); } catch (e) { /* segue */ } };

async function atualizarPush() {
  if (ehIOS() && !emModoApp()) S.pushState = "ios-install";
  else if (!("Notification" in window) || !("serviceWorker" in navigator)) S.pushState = "unsupported";
  else S.pushState = Notification.permission;
  if (S.pushState === "granted" && !avisosDesligados()) registrarToken();
}
async function registrarToken() {
  try {
    if (!vapidKey || /COLE/i.test(vapidKey)) return;
    const m = await obterMessaging();
    if (!m) { S.pushState = "unsupported"; return; }
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(m, { vapidKey, serviceWorkerRegistration: reg });
    if (token) await setDoc(doc(db, "tokens", token), { uid: S.uid, ua: navigator.userAgent.slice(0, 140), updatedAt: serverTimestamp() });
    if (!S.msgOuvindo) {
      S.msgOuvindo = true;
      onMessage(m, p => { const d = (p && p.data) || {}; toast(d.body || "Hora do remédio"); render(); });
    }
  } catch (e) {
    S.pushErro = (e && e.code) || "erro";
  }
}
async function ativarAvisos() {
  try {
    const perm = await Notification.requestPermission();
    S.pushState = perm;
    if (perm === "granted") { marcarAvisos(false); await registrarToken(); }
  } catch (e) { /* segue */ }
  sheetAjustes();
}

async function desativarAvisos() {
  try {
    const m = await obterMessaging();
    if (m) {
      const reg = await navigator.serviceWorker.ready;
      const token = await getToken(m, { vapidKey, serviceWorkerRegistration: reg });
      if (token) await deleteDoc(doc(db, "tokens", token)).catch(() => {});
      await deleteToken(m);
    }
  } catch (e) { /* segue */ }
  marcarAvisos(true);
  sheetAjustes();
}

function tick() {
  const now = new Date();
  $("#clock").textContent = hm(now);
  tickStamp();
  if (S.view !== "app") return;
  const sig = pendentes().map(s => s.key).join(",");
  const minuto = dayStr(now) + hm(now);
  if (sig !== S.sig) { S.sig = sig; render(); }
  else if (minuto !== S.lastMinute) { S.lastMinute = minuto; render(); }
}

/* ---------- ajustes ---------- */
async function sheetAjustes() {
  let avisos;
  if (S.pushState === "granted" && avisosDesligados()) avisos = '<div class="notice">Avisos desligados neste aparelho.</div><button class="btn primary block" id="b-avisos">Ligar os avisos de novo</button>';
  else if (S.pushState === "granted") avisos = '<div class="notice info">Avisos ativados neste aparelho. Você recebe uma notificação na hora de cada remédio, sem alarme.</div><button class="btn block" id="b-desligar">Desligar avisos neste aparelho</button><p class="hint">O som e a vibração são os do próprio celular. Para mudar, abra as configurações de notificação do aparelho.</p>';
  else if (S.pushState === "denied") avisos = '<div class="notice bad">Os avisos estão bloqueados neste aparelho. Libere nas configurações do navegador ou do app e abra de novo.</div>';
  else if (S.pushState === "ios-install") avisos = '<div class="notice info"><b>iPhone:</b> toque em Compartilhar no Safari, depois em <b>Adicionar à Tela de Início</b>. Abra o app pelo ícone novo e volte aqui para ativar os avisos. Precisa do iOS 16.4 ou mais novo.</div>';
  else if (S.pushState === "unsupported") avisos = '<div class="notice">Este navegador não recebe avisos. O app ainda avisa quando está aberto.</div>';
  else avisos = '<button class="btn primary block" id="b-avisos">Ativar avisos de remédio</button>';
  const instalar = S.installEvt ? '<button class="btn block" id="b-instalar">Instalar o app neste aparelho</button>' : "";
  openSheet("<h2>Ajustes</h2>" +
    '<div class="sect" style="border:0;padding:0"><label class="fld">Seu nome no app<input id="f-meunome" type="text" maxlength="40" value="' + esc(S.name) + '"></label><button class="btn" id="b-nome">Salvar nome</button></div>' +
    '<div class="sect"><b>Avisos de remédio</b>' + avisos + instalar + "</div>" +
    '<div id="admin-box"></div>' +
    '<p class="err" id="f-err" role="alert"></p>' +
    '<div class="sect"><button class="btn danger block" id="b-sair">Sair</button><button class="btn block" data-close>Fechar</button><p class="hint" style="text-align:center">Cuidados da Vó · versão ' + VERSAO_APP + "</p></div>");
  $("#b-nome").onclick = async () => {
    const n = $("#f-meunome").value.trim();
    if (!n) return setErr("Escreva seu nome.");
    try { await updateDoc(doc(db, "caregivers", S.uid), { name: n }); S.name = n; render(); toast("Nome salvo"); } catch (e) { setErr("Não foi possível salvar."); }
  };
  if ($("#b-avisos")) $("#b-avisos").onclick = ativarAvisos;
  if ($("#b-desligar")) $("#b-desligar").onclick = desativarAvisos;
  if ($("#b-instalar")) $("#b-instalar").onclick = async () => { S.installEvt.prompt(); S.installEvt = null; closeSheet(); };
  $("#b-sair").onclick = async () => { closeSheet(); pararDados(); S.view = "auth"; S.authMode = "entrar"; await signOut(auth); };
  if (S.isAdmin) montarAdmin();
}
async function montarAdmin() {
  let code = "";
  try { const s = await getDoc(doc(db, "config", "secret")); if (s.exists()) code = s.data().joinCode || ""; } catch (e) { /* segue */ }
  const box = $("#admin-box"); if (!box) return;
  const pessoas = Object.keys(S.caregivers).map(uid => ({ uid, n: S.caregivers[uid].name })).sort((a, b) => a.n.localeCompare(b.n));
  box.innerHTML = '<div class="sect"><b>Administração</b>' +
    '<label class="fld">Nome da paciente<input id="f-pac" type="text" maxlength="80" value="' + esc(S.cfg.patientName) + '"></label>' +
    '<label class="fld">Código da família<span class="u">quem for criar o acesso precisa dele</span><input id="f-code" type="text" autocapitalize="characters" value="' + esc(code) + '"></label>' +
    '<button class="btn" id="b-adm">Salvar</button>' +
    '<div class="sect"><b>Histórico</b><p class="hint" style="margin:0">Traga medições antigas de uma planilha. Cada linha vira um registro com a data e a hora originais.</p><button class="btn" id="b-imp">Importar histórico de medições</button></div>' +
    '<div><b>Cuidadores</b>' + pessoas.map(p => '<div class="person"><span>' + esc(p.n) + (p.uid === S.uid ? ' <span class="muted small">(você)</span>' : "") + "</span>" +
      (p.uid === S.uid ? "" : '<button class="btn sm danger" data-rm="' + esc(p.uid) + '">Remover acesso</button>') + "</div>").join("") + "</div></div>";
  $("#b-imp").onclick = () => sheetImportar();
  $("#b-adm").onclick = async () => {
    const pac = $("#f-pac").value.trim(), cd = $("#f-code").value.trim().toUpperCase();
    if (!pac) return setErr("Informe o nome da paciente.");
    if (cd.length < 4) return setErr("O código precisa ter pelo menos 4 caracteres.");
    try {
      await updateDoc(doc(db, "config", "app"), { patientName: pac });
      await setDoc(doc(db, "config", "secret"), { joinCode: cd });
      toast("Salvo");
    } catch (e) { setErr("Não foi possível salvar."); }
  };
  box.onclick = async ev => {
    const b = ev.target.closest("[data-rm]"); if (!b) return;
    if (!b.dataset.ask) { b.dataset.ask = "1"; b.textContent = "Toque de novo para remover"; return; }
    try { await deleteDoc(doc(db, "caregivers", b.dataset.rm)); toast("Acesso removido"); montarAdmin(); } catch (e) { setErr("Não foi possível remover."); }
  };
}

/* ---------- importar histórico (administrador) ---------- */
async function lerArquivoTexto(arq) {
  const buf = await arq.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder("windows-1252").decode(buf); }
}

function sheetImportar() {
  openSheet("<h2>Importar histórico</h2>" +
    '<p class="muted" style="margin:0">Cole as linhas da planilha, com a linha de cabeçalho, ou escolha um arquivo. Colunas aceitas: <b>Data</b>, <b>Hora</b>, <b>Máxima</b>, <b>Mínima</b>, <b>Pulso</b>, <b>Glicemia</b>, <b>Momento</b> e <b>Observação</b>. A pressão também pode vir numa coluna só, como 120/80.</p>' +
    '<label class="fld">Tabela<textarea id="f-imp" rows="8" placeholder="Data&#9;Hora&#9;Máxima&#9;Mínima&#9;Pulso&#9;Glicemia"></textarea></label>' +
    '<label class="fld">Ou escolha um arquivo (.csv ou .txt)<input id="f-arq" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain"></label>' +
    '<label class="fld">Hora para linhas sem horário<span class="u">usada só quando a linha não tem hora nem período (manhã, tarde, noite)</span><input id="f-hp" type="time" value="08:00"></label>' +
    '<div id="imp-prev" class="stack" style="gap:10px"></div><p class="err" id="f-err" role="alert"></p>' +
    '<div class="btns"><button class="btn" data-close>Fechar</button><button class="btn primary" id="b-conf">Conferir</button></div>');
  let ultimo = null;
  $("#f-arq").onchange = async ev => {
    const arq = ev.target.files && ev.target.files[0];
    if (!arq) return;
    try { $("#f-imp").value = await lerArquivoTexto(arq); setErr(""); } catch (e) { setErr("Não foi possível ler o arquivo."); }
  };
  $("#b-conf").onclick = async () => {
    setErr(""); $("#imp-prev").innerHTML = "";
    const M = await import("./importar.js");
    const r = M.converter($("#f-imp").value, { horaPadrao: $("#f-hp").value || "08:00" });
    ultimo = r;
    const lista = r.erros.slice(0, 15).map(e => "<li>" + (e.n ? "Linha " + e.n + ": " : "") + esc(e.msg) + "</li>").join("");
    let h = '<div class="notice info"><b>' + r.linhas.length + "</b> medições prontas para importar" +
      (r.ignoradas ? " · " + r.ignoradas + " linhas vazias ignoradas" : "") +
      (r.semHora ? " · " + r.semHora + " sem horário (vão usar " + esc($("#f-hp").value || "08:00") + ")" : "") + ".</div>";
    if (r.erros.length) h += '<div class="notice bad"><b>' + r.erros.length + (r.erros.length === 1 ? " linha com problema" : " linhas com problema") + " (não serão importadas):</b><ul style=\"margin:6px 0 0;padding-left:18px\">" + lista + (r.erros.length > 15 ? "<li>… e mais " + (r.erros.length - 15) + "</li>" : "") + "</ul></div>";
    if (r.linhas.length) {
      const amostra = r.linhas.slice(0, 5).map(l => {
        const d = new Date(l.ms);
        return "<li><b>" + dmy(d) + " " + hm(d) + "</b> · " + (l.sys != null ? l.sys + "/" + l.dia : "") + (l.glic != null ? " · glicemia " + l.glic : "") + "</li>";
      }).join("");
      h += '<div class="notice"><b>Primeiras linhas, para você conferir:</b><ul style="margin:6px 0 0;padding-left:18px">' + amostra + "</ul></div>";
      h += '<p class="hint">Se você importar de novo as mesmas linhas, elas não duplicam: o registro com a mesma data e hora é atualizado.</p>' +
        '<button class="btn primary" id="b-go">Importar ' + r.linhas.length + " medições</button>";
    }
    $("#imp-prev").innerHTML = h;
    const go = $("#b-go");
    if (go) go.onclick = async () => {
      go.disabled = true; $("#b-conf").disabled = true;
      const linhas = ultimo.linhas;
      try {
        for (let i = 0; i < linhas.length; i += 400) {
          const b = writeBatch(db);
          linhas.slice(i, i + 400).forEach(l => {
            const d = { type: "medicao", by: S.uid, ts: Timestamp.fromMillis(l.ms), importado: true, importedAt: serverTimestamp() };
            ["sys", "dia", "pulse", "glic", "momento", "note"].forEach(k => { if (l[k] != null) d[k] = l[k]; });
            b.set(doc(db, "entries", l.id), d);
          });
          await b.commit();
          go.textContent = "Importando… " + Math.min(i + 400, linhas.length) + " de " + linhas.length;
        }
        closeSheet();
        S.older = []; S.olderIni = S.base0; S.semMais = false;
        S.tab = "hist"; S.hist = "med"; S.range = "all";
        await carregarAntigos(Math.min(...linhas.map(l => l.ms)));
        toast(linhas.length + " medições importadas");
      } catch (e) {
        go.disabled = false; $("#b-conf").disabled = false;
        go.textContent = "Importar " + linhas.length + " medições";
        setErr(e && e.code === "permission-denied"
          ? "O Firestore recusou a importação. As regras novas ainda não foram publicadas no console do Firebase."
          : "Não foi possível importar. Verifique a conexão e tente de novo.");
      }
    };
  };
}

/* ---------- relatório ---------- */
async function gerarRelatorio(modo) {
  S.relMsg = ""; S.relArq = null;
  const p = periodoRel();
  if (p.erro) { S.relMsg = p.erro; render(); return; }
  S.relBusy = true; render();
  try {
    const entries = await buscarPeriodo(p);
    const dados = { entries, meds: S.meds, nomes: S.caregivers, paciente: S.cfg.patientName, from: p.de, to: p.ate };
    S.relArq = modo === "pdf" ? await REL.gerarPDF(dados) : REL.gerarCSV(dados);
  } catch (e) {
    S.relMsg = (e && e.message && !e.code) ? e.message : "Não foi possível gerar o documento. Verifique a internet e tente de novo.";
  }
  S.relBusy = false; render();
}
function baixar(arq) {
  const url = URL.createObjectURL(arq.blob);
  const a = document.createElement("a");
  a.href = url; a.download = arq.nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function compartilhar(arq) {
  try {
    const file = new File([arq.blob], arq.nome, { type: arq.blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "Acompanhamento de saúde" });
    else baixar(arq);
  } catch (e) {
    if (e && e.name !== "AbortError") baixar(arq);
  }
}

/* ---------- eventos ---------- */
document.addEventListener("click", ev => {
  if (ev.target.closest("[data-close]")) { closeSheet(); return; }
  if (ev.target === $("#ov")) { closeSheet(); return; }
  const au = ev.target.closest("[data-auth]");
  if (au) { S.authMode = au.dataset.auth; S.authMsg = ""; renderAuth(); return; }
  const tb = ev.target.closest(".tabs button");
  if (tb) { S.tab = tb.dataset.tab; S.more = 60; S.ponto = null; S.rolagem = {}; S.relCache = null; render(); window.scrollTo(0, 0); return; }
  if (ev.target.closest("#who")) { sheetAjustes(); return; }
  const graf = ev.target.closest("svg[data-g]");
  if (graf) {
    const caixa = graf.getBoundingClientRect();
    const x = (ev.clientX - caixa.left) * graf.viewBox.baseVal.width / caixa.width;
    const perto = (S.mapaPts[graf.dataset.g] || []).reduce((m, p) => (!m || Math.abs(p.x - x) < Math.abs(m.x - x) ? p : m), null);
    if (perto) selecionarPonto(graf.dataset.g, perto.id);
    return;
  }
  const passo = ev.target.closest("[data-step]");
  if (passo) {
    const o = passo.parentElement.querySelector("output");
    o.textContent = Math.max(0, Math.min(50, Number(o.textContent) + Number(passo.dataset.step)));
    $("#panel").dispatchEvent(new Event("input"));
    return;
  }
  const a = ev.target.closest("[data-act]");
  if (!a) return;
  const act = a.dataset.act;
  if (act === "recarregar") { location.reload(); return; }
  if (S.view !== "app") return;
  if (act === "nova-medicao") sheetMedicao();
  else if (act === "novo-med") sheetMed(null);
  else if (act === "ajustes") sheetAjustes();
  else if (act === "hist") { S.hist = a.dataset.v; S.more = 60; render(); }
  else if (act === "range") { S.range = a.dataset.v === "all" ? "all" : Number(a.dataset.v); S.ponto = null; S.more = 60; render(); garantirPeriodo(); }
  else if (act === "jan") moverJanela(Number(a.dataset.v));
  else if (act === "jan-hoje") { S.fim = ""; S.ponto = null; render(); }
  else if (act === "ponto") selecionarPonto(a.dataset.g, a.dataset.id);
  else if (act === "ponto-fechar") { S.ponto = null; render(); }
  else if (act === "antigos") carregarAntigos();
  else if (act === "more") { S.more += 60; render(); }
  else if (act === "edit-entry") { const e = entradas().find(x => x.id === a.dataset.id); if (e) sheetEditarRegistro(e); }
  else if (act === "est-ver") { S.tab = "est"; render(); window.scrollTo(0, 0); }
  else if (act === "est-entrada") { const it = itemPorChave(a.dataset.key); if (it) sheetEntrada(it); }
  else if (act === "est-contagem") { const it = itemPorChave(a.dataset.key); if (it) sheetContagem(it); }
  else if (act === "est-uso") { const it = itemPorChave(a.dataset.key); if (it) sheetUso(it); }
  else if (act === "est-uso1") { const it = itemPorChave(a.dataset.key); if (it) usoRapido(it); }
  else if (act === "est-cfg") {
    const it = itemPorChave(a.dataset.key);
    if (it) { if (it.tipo === "med") sheetControleMed(it.raw); else sheetItem(it.raw); }
  }
  else if (act === "est-controlar") { const m = S.meds.find(x => x.id === a.dataset.id); if (m) sheetControleMed(m); }
  else if (act === "est-novo") sheetItem(null, a.dataset.preset || "");
  else if (act === "est-ler") sheetLeitor();
  else if (act === "fr-troca") { const m = S.meds.find(x => x.id === a.dataset.id); if (m && m.frOn) sheetTroca(m); }
  else if (act === "edit-med") { const m = S.meds.find(x => x.id === a.dataset.id); if (m) sheetMed(m); }
  else if (act === "dose-sos") { const m = S.meds.find(x => x.id === a.dataset.id); if (m) sheetDoseSos(m); }
  else if (act === "dose-livre") { const m = S.meds.find(x => x.id === a.dataset.id); if (m) sheetInsulina(m, null); }
  else if (act === "dose-ins") {
    const s = acharSlot(a.dataset.key);
    if (s && !s.given) sheetInsulina(s.med, s.sched);
    else if (s) { toast("Já foi registrada por " + nomeDe(s.given.by)); render(); }
  } else if (act === "dose-info") {
    const s = acharSlot(a.dataset.key);
    if (s && s.given) toast("Dado às " + hm(new Date(s.given.ms)) + " por " + nomeDe(s.given.by));
  } else if (act === "dose") {
    const key = a.dataset.key;
    if (S.confirm !== key) { S.confirm = key; render(); clearTimeout(S.confirmT); S.confirmT = setTimeout(() => { S.confirm = null; render(); }, 5000); return; }
    S.confirm = null;
    const s = acharSlot(key);
    if (!s) { render(); return; }
    if (s.given) { toast("Já foi registrada por " + nomeDe(s.given.by)); render(); return; }
    registrarDose(s.med, s.sched, {}).then(() => toast("Dose registrada" + restamApos(s.med, {}))).catch(e => {
      toast(e && e.code === "permission-denied" ? "Outra pessoa acabou de registrar esta dose." : "Não foi possível registrar. Tente de novo.");
    });
    render();
  } else if (act === "rel-dias") { S.relDias = a.dataset.v === "x" ? "x" : Number(a.dataset.v); S.relMsg = ""; S.relArq = null; S.relAberto = {}; render(); }
  else if (act === "rel-tudo") { S.relAberto[a.dataset.v] = !S.relAberto[a.dataset.v]; render(); }
  else if (act === "rel-tentar") { S.relCache = null; render(); }
  else if (act === "rel-pdf") gerarRelatorio("pdf");
  else if (act === "rel-csv") gerarRelatorio("csv");
  else if (act === "rel-share") compartilhar(S.relArq);
  else if (act === "rel-baixar") baixar(S.relArq);
  else if (act === "rel-limpar") { S.relArq = null; render(); }
});
document.addEventListener("change", ev => {
  if (ev.target.id === "a-show") { const p = $("#a-pass"); if (p) p.type = ev.target.checked ? "text" : "password"; }
  if (ev.target.id === "r-de" || ev.target.id === "r-ate") {
    if (ev.target.id === "r-de") S.relDe = ev.target.value; else S.relAte = ev.target.value;
    S.relMsg = ""; S.relArq = null; S.relAberto = {}; render();
  }
  if (ev.target.id === "h-data" && ev.target.value) {
    S.fim = ev.target.value >= dayStr(new Date()) ? "" : ev.target.value;
    S.ponto = null; S.more = 60; render(); garantirPeriodo();
  }
});
document.addEventListener("submit", ev => {
  if (ev.target.id === "f-auth") { ev.preventDefault(); enviarAuth(); }
});
document.addEventListener("keydown", ev => {
  if (ev.key === "Escape" && !$("#ov").hidden) closeSheet();
  const alvo = ev.target.closest && ev.target.closest('[data-act="ponto"]');
  if (alvo && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); selecionarPonto(alvo.dataset.g, alvo.dataset.id); }
});
window.addEventListener("online", () => render());
window.addEventListener("offline", () => render());
window.addEventListener("beforeinstallprompt", ev => { ev.preventDefault(); S.installEvt = ev; });

/* ---------- início ---------- */
function telaConfigurar() {
  $("#top").hidden = true; $("#tabs").hidden = true;
  $("#main").innerHTML = '<div class="auth"><img class="logo" src="icons/icon-192.png" alt=""><h1>Cuidados da Vó</h1>' +
    '<div class="notice bad"><b>Falta configurar o Firebase.</b><br>Abra o arquivo <b>firebase-config.js</b>, cole os dados do seu projeto e publique de novo. O passo a passo está em <b>COMO_CONFIGURAR.md</b>.</div></div>';
}

(function iniciar() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => {}); });
  }
  setInterval(tick, 15000);
  tick();
  if (!configurado) { telaConfigurar(); return; }
  onAuthStateChanged(auth, async user => {
    if (S.authBusy) return;
    if (!user) { pararDados(); S.uid = null; renderAuth(); return; }
    await entrar(user);
  });
})();
