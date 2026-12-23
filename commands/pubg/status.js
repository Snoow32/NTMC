const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const { consultarStatus } = require("../../services/apiStatus");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("pubg-api")
    .setDescription("Verifica o estado atual dos servidores da API do PUBG."),

  async execute(interaction) {
    await interaction.deferReply();

    try {
      const { latencia } = await consultarStatus("pubg");
      const embedOnline = new EmbedBuilder()
        .setTitle("🟢 API PUBG: Operacional")
        .setDescription(
          `A API do PUBG respondeu à última verificação (cache de até 1 min).\n**Latência da consulta:** \`${latencia}ms\``,
        )
        .setColor("#43b581");

      return interaction.editReply({ embeds: [embedOnline] });

    } catch (erro) {
      const embedOffline = new EmbedBuilder()
        .setTitle("🔴 API PUBG: Instabilidade")
        .setDescription(
          "Não foi possível confirmar o status da API do PUBG a partir do bot. Tente novamente mais tarde.",
        )
        .setColor("#f04747");

      await interaction.editReply({ embeds: [embedOffline] });
    }
  },
};
