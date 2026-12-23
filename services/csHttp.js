const { cacheApis, erroHTTP } = require("../utils/apiCache");

class ErroPerfil extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroPerfil";
  }
}

// Só códigos e mensagens locais saem desta função. Nunca registre o corpo bruto.
function motivoSteam(dados) {
  const texto = typeof dados === "string" ? dados :
    [dados?.playerstats?.error, dados?.response?.error, dados?.response?.message,
      dados?.error?.message, dados?.error, dados?.message].filter(v => typeof v === "string").join(" ");
  if (/not public|is private|privacy|private profile/i.test(texto)) return "PRIVACIDADE";
  if (/no stats|no statistics|stats (?:are )?not (?:available|found)|has not played|never played/i.test(texto)) return "SEM_STATS";
  if (/invalid (?:web )?api key|key is invalid|validat(?:e|ing) (?:your )?key/i.test(texto)) return "CHAVE";
  if (/invalid steam[ _]?id|steam[ _]?id is invalid|user not found/i.test(texto)) return "ID_INVALIDO";
  if (/access denied|not authorized|insufficient privileges/i.test(texto)) return "ACESSO_NEGADO";
  return texto.trim() ? "OUTRO" : "SEM_DETALHE";
}

async function lerMotivo(resposta) {
  try {
    const texto = (await resposta.text()).slice(0,8192);
    try { return motivoSteam(JSON.parse(texto)); }
    catch { return motivoSteam(texto); }
  } catch { return "CORPO_INDISPONIVEL"; }
}

async function consultarSemCache(url, headers = {}) {
  const resposta = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!resposta.ok) {
    const steam = new URL(url).hostname === "api.steampowered.com";
    const motivo = steam ? await lerMotivo(resposta) : undefined;
    if (!steam) await resposta.body?.cancel().catch(() => {});
    if (resposta.status === 429) {
      throw Object.assign(new ErroPerfil("Limite de consultas atingido. Tente novamente em alguns minutos."), {status: 429, retryAfterMs: erroHTTP(resposta).retryAfterMs});
    }
    const erro = new Error("Falha HTTP");
    erro.status = resposta.status;
    erro.motivo = motivo;
    throw erro;
  }
  const dados = await resposta.json();
  if (dados?.playerstats?.error && new URL(url).hostname === "api.steampowered.com") {
    throw Object.assign(new Error("Steam recusou a consulta"), {
      status: resposta.status, motivo: motivoSteam(dados),
    });
  }
  return dados;
}

// Só guarda respostas úteis dos endpoints utilizados pelo perfil CS2.
function cachearCS(url, dados) {
  const rota = new URL(url).pathname;
  if (rota.includes("ResolveVanityURL")) return dados?.response?.success === 1 && /^7656119\d{10}$/.test(dados.response.steamid);
  if (rota.includes("GetUserStatsForGame")) {
    const stats = dados?.playerstats?.stats;
    return Array.isArray(stats) && ["total_kills", "total_deaths"].every(n => stats.some(s => s.name === n &&
      s.value != null && String(s.value).trim() !== "" && Number.isSafeInteger(Number(s.value)) && Number(s.value) >= 0));
  }
  if (rota.includes("GetPlayerSummaries")) return Array.isArray(dados?.response?.players) && dados.response.players.length > 0;
  if (rota.endsWith("/stats/cs2")) {
    const kd = dados?.lifetime?.["Average K/D Ratio"];
    return (typeof kd === "string" || typeof kd === "number") && /^\d+(\.\d+)?$/.test(String(kd).trim().replace(",", ".")) &&
      Number(dados.lifetime.Matches) !== 0;
  }
  if (rota === "/data/v4/players") return !!dados?.player_id && !!dados?.games?.cs2;
  if (rota === "/v3/profile/matches") return Array.isArray(dados) && dados.length > 0;
  return false;
}

async function consultarJSON(url, headers = {}) {
  const grupo = { "api.steampowered.com": "steam", "open.faceit.com": "faceit", "api-public.cs-prod.leetify.com": "leetify" }[new URL(url).hostname];
  if (!grupo) return consultarSemCache(url, headers);
  try {
    return await cacheApis.consultar(grupo, "cs", [url, headers], () => consultarSemCache(url, headers), {
      cachear: dados => cachearCS(url, dados),
    });
  } catch (erro) {
    if (erro.status === 429 && !(erro instanceof ErroPerfil)) {
      throw Object.assign(new ErroPerfil("Limite de consultas atingido. Tente novamente em alguns minutos."), { status: 429 });
    }
    throw erro;
  }
}

module.exports = { consultarJSON, ErroPerfil };
