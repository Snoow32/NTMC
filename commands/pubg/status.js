const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const {
  fetchComTimeout,
} = require("../../utils/fetchComTimeout");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("pubg-api")
    .setDescription("Verifica o estado atual dos servidores da API do PUBG."),

  async execute(interaction) {
    await interaction.deferReply();

    try {
      const inicio = Date.now();
      const resposta =
        await fetchComTimeout(
          "https://api.pubg.com/status",
        );
      const latencia = Date.now() - inicio;

      if (resposta.ok) {
        const embedOnline = new EmbedBuilder()
          .setTitle("🟢 API PUBG: Operacional")
          .setDescription(
            `Os servidores da Krafton estão online e a responder a pedidos.\n**Latência:** \`${latencia}ms\``,
          )
          .setColor("#43b581");

        return interaction.editReply({ embeds: [embedOnline] });
      }

      throw new Error("Servidor retornou erro.");
    } catch (erro) {
      const embedOffline = new EmbedBuilder()
        .setTitle("🔴 API PUBG: Instabilidade")
        .setDescription(
          "Os servidores da Krafton não estão a responder neste momento. Tente novamente mais tarde.",
        )
        .setColor("#f04747");

      await interaction.editReply({ embeds: [embedOffline] });
    }
  },
};
