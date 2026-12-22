const { fetchComTimeout } = require("../../utils/fetchComTimeout");
const { resumir, criarCartao } = require("../../services/pubgMatchesCard");
const base = "https://api.pubg.com/shards/steam";
const allowedMentions = { parse: [] };
const headers = { Accept: "application/vnd.api+json" };

async function buscarPartida(id, jogador, modo) {
  const resposta = await fetchComTimeout(base + "/matches/" + encodeURIComponent(id), { headers });
  if (!resposta.ok) throw new Error("HTTP " + resposta.status);
  const match = await resposta.json();
  const info = match.data?.attributes;
  if (!info?.gameMode) throw new Error("Modo ausente");
  if (info.gameMode !== modo) return null;
  const dados = match.included?.find(item => item.type === "participant" &&
    item.attributes?.stats?.playerId === jogador)?.attributes?.stats;
  const data = new Date(info.createdAt);
  if (!info.createdAt || !Number.isFinite(data.getTime()) ||
      !Number.isFinite(dados?.kills) || !Number.isFinite(dados?.damageDealt) ||
      dados.kills < 0 || dados.damageDealt < 0) throw new Error("Dados incompletos");
  return {data, kills:dados.kills, dano:dados.damageDealt, posicao:dados.winPlace};
}

// O registro do subcomando continua em commands/pubg.js.
module.exports = {
  async execute(interaction) {
    await interaction.deferReply();
    const nick = interaction.options.getString("nick",true).trim();
    const modo = interaction.options.getString("modo",true);
    const nomeModo = modo === "squad-fpp" ? "Squad FPP" : "Dupla FPP";
    const chave = process.env.PUBG_API_KEY;
    const responder = content => interaction.editReply({content,allowedMentions});
    if (!chave) return responder("❌ A chave da API do PUBG não está configurada.");
    if (!nick || nick.includes(",")) return responder("Informe o nick exato de um jogador.");
    let historico;
    try {
      const resposta = await fetchComTimeout(base+"/players?filter[playerNames]="+encodeURIComponent(nick),
        {headers:{...headers,Authorization:"Bearer "+chave}});
      if (resposta.status===429) return responder("Limite de consultas atingido. Tente de novo em alguns minutos.");
      if (resposta.status===404) return responder("Jogador não encontrado na Steam.");
      if (!resposta.ok) throw new Error("Falha ao consultar jogador");
      const jogador = (await resposta.json()).data?.[0];
      if (!jogador) return responder("Jogador não encontrado na Steam.");
      const refs = jogador.relationships?.matches?.data ?? [];
      const ids = [...new Set(refs.map(ref=>ref.id).filter(Boolean))];
      if (!ids.length) return responder("O jogador não tem partidas recentes disponíveis na API.");
      const partidas = [];
      let parcial = false;
      for (let i=0; i<ids.length; i+=10) {
        const lote = await Promise.allSettled(ids.slice(i,i+10).map(id=>buscarPartida(id,jogador.id,modo)));
        for (const r of lote) {
          if (r.status==="rejected") parcial=true;
          else if (r.value) partidas.push(r.value);
        }
      }
      if (!partidas.length) return responder(parcial ?
        "Não consegui carregar o histórico completo. Tente novamente mais tarde." :
        "Nenhuma partida recente de "+nomeModo+" encontrada para esse jogador.");
      historico=resumir(jogador.attributes.name,nomeModo,partidas,parcial);
    } catch (erro) {
      console.warn("[pubg matches]",erro.name);
      return responder("Não consegui consultar o histórico do PUBG. Tente novamente mais tarde.");
    }
    try {
      const png=await criarCartao(historico);
      return await interaction.editReply({
        files:[{attachment:png,name:"ntmc-pubg-matches.png",description:historico.resumo.slice(0,1024)}],
        allowedMentions,
      });
    } catch (erro) {
      console.warn("[pubg matches card]",erro.code ?? erro.name);
      return responder(historico.resumo);
    }
  },
};
