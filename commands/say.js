const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "say",
      )

      .setDescription(
        "Faz o bot enviar uma mensagem no canal atual.",
      )

      // ==========================================
      // MENSAGEM
      // ==========================================

      .addStringOption(
        (option) =>
          option

            .setName(
              "msg",
            )

            .setDescription(
              "Mensagem que o bot deverá enviar",
            )

            .setRequired(
              true,
            )

            // Limite normal de uma
            // mensagem do Discord.
            .setMaxLength(
              2000,
            ),
      )

      // ==========================================
      // SOMENTE ADMINISTRADORES
      // ==========================================

      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator,
      ),

  async execute(
    interaction,
  ) {
    const mensagem =
      interaction.options
        .getString(
          "msg",
          true,
        );

    // ==========================================
    // VERIFICA SE O CANAL ACEITA MENSAGENS
    // ==========================================

    if (
      !interaction.channel ||
      !interaction.channel
        .isTextBased()
    ) {
      return interaction.reply({
        content:
          "❌ Não é possível enviar mensagens neste canal.",

        flags:
          MessageFlags.Ephemeral,
      });
    }

    try {
      // ==========================================
      // BOT ENVIA A MENSAGEM
      // ==========================================

      await interaction.channel.send({
        content:
          mensagem,

        // Evita que alguém use /say
        // para disparar @everyone,
        // @here ou menções acidentais.
        allowedMentions: {
          parse:
            [],
        },
      });

      // ==========================================
      // CONFIRMAÇÃO PRIVADA
      // ==========================================

      return interaction.reply({
        content:
          "✅ Mensagem enviada.",

        flags:
          MessageFlags.Ephemeral,
      });
    } catch (
      error
    ) {
      console.error(
        "Erro no /say:",
        error,
      );

      return interaction.reply({
        content:
          "❌ Não consegui enviar a mensagem neste canal.",

        flags:
          MessageFlags.Ephemeral,
      });
    }
  },
};