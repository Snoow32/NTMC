const { consultarPremier } = require("../../services/csPremier");
const { criarCartao } = require("../../services/csCard");
const { buscarPerfil } = require("../../services/csProfile");
const { ErroPerfil } = require("../../services/csHttp");

function mensagem(erro) {
  if (erro instanceof ErroPerfil) return erro.message;
  if (erro.name === "TimeoutError") return "A consulta demorou demais. Tente novamente.";
  if (erro.etapa) {
    const motivo = {
      PRIVACIDADE: "A Steam indicou uma restrição de privacidade. Confira a visibilidade do perfil e dos detalhes dos jogos.",
      SEM_STATS: "A Steam não disponibilizou estatísticas de CS2 para esta conta.",
      CHAVE: "A Steam recusou a chave da API. Avise a equipe do bot.",
      ID_INVALIDO: "A Steam recusou o identificador. Confira o SteamID64 ou o link do perfil.",
      ACESSO_NEGADO: "A Steam negou acesso aos dados solicitados.",
    }[erro.motivo];
    if (motivo) return motivo;
    if (erro.status === 400) {
      return erro.etapa === "ResolveVanityURL"
        ? "A Steam recusou a URL personalizada (HTTP 400). Tente o SteamID64 de 17 dígitos."
        : "A Steam recusou a consulta de estatísticas do CS2 (HTTP 400). Não foi possível identificar a causa.";
    }
    if (erro.status >= 500) return "O serviço da Steam está indisponível. Tente novamente mais tarde.";
    if (erro.name === "SyntaxError") return "A Steam enviou uma resposta em formato inesperado.";
    if (erro.name === "TypeError") return "Não consegui concluir a conexão com a Steam.";
    if (erro.status === 200) return "A Steam respondeu sem liberar as estatísticas do CS2.";
  }
  if (erro.status === 401 || erro.status === 403) {
    return "Acesso negado. Confira a privacidade do perfil e a chave da API no bot.";
  }
  if (erro.status === 404) return "Perfil ou estatísticas indisponíveis na plataforma. Confira o identificador e a privacidade.";
  return "Falha ao consultar o perfil. Tente novamente mais tarde.";
}

module.exports = {
  async execute(interaction) {
    const nick = interaction.options.getString("nick", true).trim();
    const plataforma = interaction.options.getString("plataforma") ?? "steam";
    await interaction.deferReply();
    let perfil;
    try {
      perfil = await buscarPerfil(plataforma, nick);
    } catch (erro) {
      console.warn("[cs profile]", plataforma, erro.etapa ?? "perfil",
        erro.status ?? erro.name, erro.motivo ?? "");
      return interaction.editReply({ content: "❌ " + mensagem(erro), allowedMentions: { parse: [] } });
    }

    if (plataforma === "steam") {
      perfil.premier = await consultarPremier(perfil.url.split("/").pop());
    }
    const especial = perfil.premier;
    const pontuacao = especial
      ? " • Premier atual " + (especial.atual ?? "—") + " • Melhor observado " + especial.melhor
      : "";
    const resumo = perfil.campos.filter(([, v]) => v != null)
      .map(([k,v]) => k + " " + v).join(" • ") + pontuacao;
    const descricao = (perfil.nome + " • " + plataforma + " • " + resumo).slice(0,1024);
    const allowedMentions = { parse: [] };
    try {
      const png = await criarCartao(perfil);
      const nome = "ntmc-cs2.png";
      // O PNG fica solto na mensagem. Links entre < > evitam prévias automáticas.
      const resposta = {
        files: [{ attachment: png, name: nome, description: descricao }],
        allowedMentions,
      };
      if (perfil.leetify || especial) {
        const selo = process.env.LEETIFY_BADGE_URL?.trim();
        const credito = selo?.startsWith("https://")
          ? "[Data Provided by Leetify](<" + selo + ">)"
          : "Data Provided by Leetify";
        resposta.content = credito + " • **[View on Leetify](<" + (especial?.url ?? perfil.url) + ">)**";
      }
      return await interaction.editReply(resposta);
    } catch (erro) {
      console.warn("[cs card]", plataforma, erro.code ?? erro.name);
      return interaction.editReply({
        content: [perfil.fonte, "<" + perfil.url + ">", resumo].join("\n"),
        embeds: [], attachments: [], allowedMentions,
      });
    }
  },
};
