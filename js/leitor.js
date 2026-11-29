// Leitura de código de barras (EAN e UPC) pela câmera ou por uma foto.
// Usa o leitor do próprio celular quando existe (Android) e, nos outros (iPhone, computador), a biblioteca ZXing.
const ZXING = "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js";
const NATIVOS = ["ean_13", "ean_8", "upc_a"];

/** Só os números. Um UPC de 12 dígitos vira o EAN-13 equivalente (com zero na frente). */
export function normalizarCodigo(texto) {
  const c = String(texto == null ? "" : texto).replace(/\D/g, "");
  return c.length === 12 ? "0" + c : c;
}

/** Confere o dígito verificador (códigos de 8, 13 ou 14 dígitos). Evita leituras e digitações erradas. */
export function codigoValido(c) {
  if (!/^(\d{8}|\d{13,14})$/.test(c)) return false;
  const d = c.split("").map(Number);
  const verificador = d.pop();
  const soma = d.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === verificador;
}

const aproveitar = texto => { const c = normalizarCodigo(texto); return codigoValido(c) ? c : null; };

function carregarZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  return new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = ZXING;
    s.onload = () => ok(window.ZXing);
    s.onerror = () => { s.remove(); erro(new Error("Não foi possível carregar o leitor. Verifique a internet.")); };
    document.head.appendChild(s);
  });
}

/** Devolve uma função que recebe um vídeo ou imagem e responde com o código lido, ou null. */
export async function criarDecodificador() {
  if ("BarcodeDetector" in window) {
    try {
      const aceitos = await window.BarcodeDetector.getSupportedFormats();
      if (aceitos.includes("ean_13")) {
        const detector = new window.BarcodeDetector({ formats: NATIVOS.filter(f => aceitos.includes(f)) });
        return async fonte => {
          for (const achado of await detector.detect(fonte)) { const c = aproveitar(achado.rawValue); if (c) return c; }
          return null;
        };
      }
    } catch (e) { /* usa a biblioteca */ }
  }
  const Z = await carregarZXing();
  const leitor = new Z.MultiFormatReader();
  leitor.setHints(new Map([
    [Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A]],
    [Z.DecodeHintType.TRY_HARDER, true]
  ]));
  const tela = document.createElement("canvas");
  return async fonte => {
    const video = !!fonte.videoWidth;
    const larg = fonte.videoWidth || fonte.width, alt = fonte.videoHeight || fonte.height;
    if (!larg || !alt) return null;
    // no vídeo, olha só a faixa do meio (onde está a mira)
    const rl = video ? larg * 0.9 : larg, ra = video ? alt * 0.5 : alt;
    const escala = Math.min(1, 1200 / rl);
    tela.width = Math.round(rl * escala); tela.height = Math.round(ra * escala);
    tela.getContext("2d", { willReadFrequently: true }).drawImage(fonte, (larg - rl) / 2, (alt - ra) / 2, rl, ra, 0, 0, tela.width, tela.height);
    try {
      const imagem = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(tela)));
      return aproveitar(leitor.decodeWithState(imagem).getText());
    } catch (e) {
      return null; // nenhum código nesta imagem
    }
  };
}

/** Liga a câmera traseira no elemento de vídeo e chama aoLer(codigo) uma vez. Devolve a função que desliga. */
export async function iniciarLeitura(video, aoLer) {
  const fluxo = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
  });
  let ativo = true;
  const parar = () => { ativo = false; fluxo.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  let decodificar;
  try {
    video.srcObject = fluxo;
    await video.play();
    decodificar = await criarDecodificador();
  } catch (e) {
    parar();
    throw e;
  }
  let anterior = null;
  (async function volta() {
    if (!ativo) return;
    let c = null;
    if (video.readyState >= 2) { try { c = await decodificar(video); } catch (e) { /* tenta no próximo quadro */ } }
    if (!ativo) return;
    // exige duas leituras iguais seguidas
    if (c && c === anterior) { parar(); aoLer(c); return; }
    if (c) anterior = c;
    setTimeout(volta, 150);
  })();
  return parar;
}

/** Lê o código de uma foto escolhida ou tirada na hora. */
export async function lerFoto(arquivo) {
  const imagem = await createImageBitmap(arquivo);
  const decodificar = await criarDecodificador();
  return decodificar(imagem);
}
