const { fetchComTimeout } = require("../utils/fetchComTimeout");
const { cacheApis, erroHTTP } = require("../utils/apiCache");

const urls = Object.freeze({
  discord: "https://discordstatus.com/api/v2/status.json",
  steam: "https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/",
  pubg: "https://api.pubg.com/status",
});

async function consultarStatus(servico) {
  if (!Object.hasOwn(urls, servico)) throw new Error("Serviço desconhecido");
  return cacheApis.consultar("status-" + servico, "status", servico, async () => {
    const inicio = Date.now();
    const resposta = await fetchComTimeout(urls[servico]);
    const latencia = Date.now() - inicio;
    if (!resposta.ok) {
      const erro = erroHTTP(resposta, `HTTP ${resposta.status}`);
      await resposta.body?.cancel().catch(() => {});
      throw erro;
    }
    let dados = null;
    if (servico !== "pubg") dados = await resposta.json();
    else await resposta.body?.cancel().catch(() => {});
    return { latencia, dados, medidoEm: Date.now() };
  }, { ttlMs: 60000 });
}

module.exports = { consultarStatus };
