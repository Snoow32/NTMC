const { fetchComTimeout } = require("../utils/fetchComTimeout");
const { cacheApis, erroHTTP } = require("../utils/apiCache");
const CACHE_TEMPORADA_MS = 6 * 60 * 60 * 1000;

async function obterTemporadaAtual(apiKey) {
  if (!apiKey) throw new Error("PUBG_API_KEY não configurada.");
  return cacheApis.consultar("pubg", "temporada", apiKey, async () => {
    const resposta = await fetchComTimeout("https://api.pubg.com/shards/steam/seasons", {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/vnd.api+json" },
    });
    if (!resposta.ok) {
      const erro = erroHTTP(resposta, `Erro ao buscar temporadas: HTTP ${resposta.status}`);
      await resposta.body?.cancel().catch(() => {});
      throw erro;
    }
    const dados = await resposta.json();
    const temporada = dados.data?.find(t => t.attributes?.isCurrentSeason === true && t.attributes?.isOffseason === false)
      ?? dados.data?.find(t => t.attributes?.isCurrentSeason === true);
    if (typeof temporada?.id !== "string" || !temporada.id) throw new Error("A API não informou uma temporada atual.");
    console.log(`🏆 Temporada atual do PUBG: ${temporada.id}`);
    return temporada.id;
  }, { ttlMs: CACHE_TEMPORADA_MS });
}

function limparCacheTemporada() { cacheApis.limpar("temporada"); }
module.exports = { obterTemporadaAtual, limparCacheTemporada };
