const { fetchComTimeout } = require("../utils/fetchComTimeout");
const { cacheApis, erroHTTP } = require("../utils/apiCache");

const BASE = "https://api.pubg.com/shards/steam";
const TTL = 120000;

async function consultarPubg(url, apiKey, { fetcher = fetchComTimeout, cachear, ttlMs = TTL, escopo = "pubg", transformar = r => r } = {}) {
  return cacheApis.consultar(apiKey ? "pubg" : "partidas", escopo, [url, apiKey ?? null], async () => {
    const headers = { Accept: "application/vnd.api+json" };
    if (apiKey) headers.Authorization = "Bearer " + apiKey;
    const resposta = await fetcher(url, { headers });
    if (!resposta.ok) {
      const erro = erroHTTP(resposta, "PUBG HTTP " + resposta.status);
      await resposta.body?.cancel().catch(() => {});
      throw erro;
    }
    return transformar(await resposta.json());
  }, { ttlMs, cachear });
}

async function buscarJogadorPubg(nick, apiKey, fetcher) {
  const dados = await consultarPubg(BASE + "/players?filter[playerNames]=" + encodeURIComponent(nick), apiKey, {
    fetcher, cachear: r => Array.isArray(r?.data) && !!r.data[0]?.id && !!r.data[0]?.attributes?.name,
  });
  return dados?.data?.[0] ?? null;
}

module.exports = { BASE, consultarPubg, buscarJogadorPubg };
