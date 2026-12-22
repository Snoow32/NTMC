const { fetchComTimeout } = require("../../utils/fetchComTimeout");
const { obterTemporadaAtual } = require("../../services/pubgSeason");
const { montarPerfil, criarCartao } = require("../../services/pubgCard");

const base = "https://api.pubg.com/shards/steam/players";
const allowedMentions = { parse: [] };

async function consultar(url, apiKey) {
  const resposta = await fetchComTimeout(url, {
    headers: { Authorization: "Bearer " + apiKey, Accept: "application/vnd.api+json" },
  });
  if (!resposta.ok) {
    throw Object.assign(new Error("PUBG HTTP"), { status: resposta.status });
  }
  return (await resposta.json()).data;
}

// O comando e as opções já são registrados em commands/pubg.js.
module.exports = {
  async execute(interaction) {
    await interaction.deferReply();
    const nick = interaction.options.getString("nick", true).trim();
    const modo = interaction.options.getString("modo", true);
    const apiKey = process.env.PUBG_API_KEY;
    const responder = content => interaction.editReply({ content, allowedMentions });
    if (!apiKey) return responder("❌ A chave da API do PUBG não está configurada.");
    if (!nick || nick.includes(",")) return responder("Informe o nick exato de um jogador do PUBG.");
    const ausente = () => responder("❌ Jogador não encontrado na Steam. Confira o nick do PUBG.");
    let perfil;
    let etapa = "jogador";
    try {
      const jogadores = await consultar(base + "?filter[playerNames]=" + encodeURIComponent(nick), apiKey);
      if (!jogadores?.length) return ausente();
      const jogador = jogadores[0];
      etapa = "temporada";
      const seasonId = await obterTemporadaAtual(apiKey);
      etapa = "estatísticas";
      const dados = await consultar(base + "/" + encodeURIComponent(jogador.id) +
        "/seasons/" + encodeURIComponent(seasonId), apiKey);
      const stats = dados?.attributes?.gameModeStats?.[modo];
      if (!stats) return responder("Não há estatísticas disponíveis para esse modo na temporada atual.");
      perfil = montarPerfil(jogador.attributes.name, modo, seasonId, jogador.id, stats);
    } catch (erro) {
      console.warn("[pubg profile]", etapa, erro.status ?? erro.name);
      if (etapa === "jogador" && erro.status === 404) return ausente();
      if (erro.status === 429) return responder("Limite de consultas do PUBG atingido. Tente novamente em alguns minutos.");
      return responder("❌ Não consegui consultar os dados do PUBG agora. Tente novamente mais tarde.");
    }

    const resumo = [perfil.nome, "Steam", perfil.modo, perfil.seasonId,
      ...perfil.campos.map(([k,v]) => k + " " + v), "ID " + perfil.accountId].join(" • ");
    try {
      const png = await criarCartao(perfil);
      return await interaction.editReply({
        files: [{ attachment: png, name: "ntmc-pubg.png", description: resumo.slice(0,1024) }],
        allowedMentions,
      });
    } catch (erro) {
      console.warn("[pubg card]", erro.code ?? erro.name);
      return responder(resumo);
    }
  },
};
