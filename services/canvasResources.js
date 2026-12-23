const path = require("node:path");
const fs = require("node:fs");

// Somente dois conjuntos fixos de recursos locais. Nenhum caminho vem do usuário.
const temas = Object.freeze({
  pubg: { pasta: "pubg", imagem: "survivor", familia: "NTMCPubg" },
  cs: { pasta: "cs", imagem: "operator", familia: "NTMCDisplay" },
});
const fontes = new Map();
const recursos = new Map();
let Canvas;

function obterCanvas() {
  if (Canvas) return Canvas;
  let erroNapi;
  try {
    const engine = require("@napi-rs/canvas");
    if (typeof engine.createCanvas !== "function" || typeof engine.loadImage !== "function") {
      throw new Error("Backend Canvas incompatível");
    }
    return (Canvas = engine);
  } catch (erro) {
    erroNapi = erro;
  }
  // Mantém node-canvas como alternativa se o backend nativo não carregar.
  try {
    const engine = require("canvas");
    if (typeof engine.createCanvas !== "function" || typeof engine.loadImage !== "function") {
      throw new Error("Backend Canvas incompatível");
    }
    console.warn("[canvas] usando backend alternativo", erroNapi.code ?? erroNapi.name);
    return (Canvas = engine);
  } catch (erro) {
    throw new Error("Nenhum backend Canvas disponível", {
      cause: new AggregateError([erroNapi, erro]),
    });
  }
}

function obterFonte(engine, pasta, familia) {
  if (fontes.has(familia)) return fontes.get(familia);
  const arquivo = path.join(pasta, "BarlowCondensed_700Bold.ttf");
  try {
    if (!fs.existsSync(arquivo)) throw new Error("Fonte ausente");
    if (typeof engine.registerFont === "function") {
      engine.registerFont(arquivo, { family: familia, weight: "bold" });
    } else if (engine.GlobalFonts?.registerFromPath) {
      if (!engine.GlobalFonts.registerFromPath(arquivo, familia)) throw new Error("Fonte não registrada");
    } else {
      throw new Error("Registro de fontes indisponível");
    }
    fontes.set(familia, familia);
    return familia;
  } catch (erro) {
    // Ainda permite gerar um cartão legível se a instalação estiver sem TTF.
    console.warn("[canvas] fonte indisponível; usando sans-serif", familia, erro.code ?? erro.name);
    fontes.set(familia, "sans-serif");
    return "sans-serif";
  }
}

function obterRecursos(tema) {
  if (!Object.hasOwn(temas, tema)) throw new Error("Tema Canvas desconhecido");
  if (recursos.has(tema)) return recursos.get(tema);
  const pendente = Promise.resolve().then(async () => {
    const engine = obterCanvas();
    const def = temas[tema];
    const pasta = path.join(__dirname, "../assets", def.pasta);
    const familia = obterFonte(engine, pasta, def.familia);
    let ultimoErro;
    // Prioriza o PNG original, mas aceita WEBP em instalações que usam esse formato.
    for (const ext of ["png", "webp"]) {
      const arquivo = path.join(pasta, `${def.imagem}.${ext}`);
      if (!fs.existsSync(arquivo)) continue;
      try {
        const imagem = await engine.loadImage(arquivo);
        return Object.freeze({ Canvas: engine, imagem, familia });
      } catch (erro) {
        ultimoErro = erro;
      }
    }
    throw new Error(`Arte local indisponível: ${def.imagem} (PNG/WEBP)`, { cause: ultimoErro });
  });
  recursos.set(tema, pendente);
  // Não memoriza falhas; a próxima chamada pode tentar carregar a arte novamente.
  pendente.catch(() => { if (recursos.get(tema) === pendente) recursos.delete(tema); });
  return pendente;
}

const segmentador = new Intl.Segmenter("pt-BR", { granularity: "grapheme" });
function normalizarNome(valor, limite = 32) {
  const texto = String(valor ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ").trim();
  const partes = [];
  for (const { segment } of segmentador.segment(texto)) {
    if (partes.length === limite) return partes.slice(0, limite - 1).join("") + "…";
    partes.push(segment);
  }
  return partes.join("");
}

function criarDesenho(c, familia, corFaixa) {
  function bloco(x, y, w, altura, cor) {
    c.fillStyle = cor;
    c.fillRect(x, y, w, altura);
  }
  function texto(t, x, y, tamanho, cor, max, align = "left") {
    const valor = String(t);
    const fonte = familia === "sans-serif" ? familia : `"${familia}"`;
    c.font = `bold ${tamanho}px ${fonte}`;
    c.fillStyle = cor;
    c.textAlign = align;
    if (Number.isFinite(max) && max > 0) {
      // Alguns backends cortam o texto em vez de reduzir maxWidth.
      // Mede antes e só diminui o tamanho quando a largura não cabe.
      const largura = c.measureText(valor).width;
      if (Number.isFinite(largura) && largura > max) {
        const ajustado = Math.max(1, Math.floor(tamanho * max / largura * 0.99 * 10) / 10);
        c.font = `bold ${ajustado}px ${fonte}`;
      }
      c.fillText(valor, x, y, max);
    } else c.fillText(valor, x, y);
  }
  function faixa(x, y, w, altura, cor = corFaixa) {
    c.fillStyle = cor;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w - 16, y + altura);
    c.lineTo(x - 16, y + altura);
    c.closePath();
    c.fill();
  }
  return { bloco, texto, faixa };
}

module.exports = { obterCanvas, obterRecursos, normalizarNome, criarDesenho };
