const { SlashCommandBuilder } = require("discord.js");

const profile = require("./cs/profile");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("cs")
    .setDescription("Estatísticas de Counter-Strike 2.")

    // ==========================================
    // /CS PROFILE
    // ==========================================

    .addSubcommand((subcommand) =>
      subcommand
        .setName("profile")
        .setDescription(
          "Mostra o K/D e as estatísticas do jogador de CS2.",
        )

        // ======================================
        // NICK
        // ======================================

        .addStringOption((option) =>
          option
            .setName("nick")
            .setDescription(
              "SteamID64, link ou ID personalizado da Steam (também para GC) ou nick da FACEIT",
            )
            .setMinLength(1)
            .setMaxLength(160)
            .setRequired(true),
        )

        // ======================================
        // PLATAFORMA
        // ======================================

        .addStringOption((option) =>
          option
            .setName("plataforma")
            .setDescription(
              "Escolha a origem das estatísticas (padrão Steam oficial).",
            )
            .setRequired(false)
            .addChoices(
              {
                name: "Steam oficial",
                value: "steam",
              },
              {
                name: "FACEIT",
                value: "faceit",
              },
              {
                name: "Gamers Club",
                value: "gamersclub",
              },
            ),
        ),
    ),

  // ==========================================
  // EXECUÇÃO
  // ==========================================

  async execute(interaction) {
    const subcommand =
      interaction.options.getSubcommand();

    if (subcommand === "profile") {
      return profile.execute(interaction);
    }
  },
};