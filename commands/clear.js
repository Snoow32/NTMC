const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()

    .setName("clear")
    .setDescription("Apaga uma quantidade específica de mensagens do chat.")
    .addIntegerOption((option) =>
      option

        .setName("quantidade")
        .setDescription("Número de mensagens para apagar (1 a 100)")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(100),
    )

    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  async execute(interaction) {
    const quantidade = interaction.options.getInteger("quantidade");

    try {
      const mensagensApagadas = await interaction.channel.bulkDelete(
        quantidade,
        true,
      );

      await interaction.reply({
        content: `${interaction.user} apagou ${mensagensApagadas.size} mensagens desse canal 🧹`,
      });
    } catch (error) {
      console.error(
        "Erro ao apagar mensagens:",

        error,
      );

      await interaction.reply({
        content: "❌ Ocorreu um erro ao tentar apagar as mensagens. Lembre-se que o Discord bloqueia a exclusão de mensagens com mais de 14 dias.",

        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
