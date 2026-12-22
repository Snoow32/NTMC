const {
  SlashCommandBuilder,
} = require("discord.js");

// ==================================================
// MÓDULOS DOS SUBCOMANDOS
// ==================================================

const profile =
  require("./pubg/profile");

const matches =
  require("./pubg/matches");

const clip =
  require("./pubg/clip");

const status =
  require("./pubg/status");

// ==================================================
// COMANDO /PUBG
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "pubg",
      )

      .setDescription(
        "Comandos relacionados ao PUBG.",
      )

      // ==================================================
      // /PUBG PROFILE
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "profile",
            )

            .setDescription(
              "Mostra as estatísticas da temporada atual de um jogador.",
            )

            // ========================================
            // NICK
            // ========================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "nick",
                  )

                  .setDescription(
                    "Nome exato do jogador no jogo",
                  )

                  .setRequired(
                    true,
                  ),
            )

            // ========================================
            // MODO
            // ========================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "modo",
                  )

                  .setDescription(
                    "Selecione o modo de jogo",
                  )

                  .setRequired(
                    true,
                  )

                  .addChoices(
                    {
                      name:
                        "Squad FPP",

                      value:
                        "squad-fpp",
                    },

                    {
                      name:
                        "Dupla FPP",

                      value:
                        "duo-fpp",
                    },
                  ),
            ),
      )

      // ==================================================
      // /PUBG MATCHES
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "matches",
            )

            .setDescription(
              "Mostra o desempenho das últimas partidas.",
            )

            // ========================================
            // NICK
            // ========================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "nick",
                  )

                  .setDescription(
                    "Nome exato do jogador no jogo",
                  )

                  .setRequired(
                    true,
                  ),
            )

            // ========================================
            // MODO
            // ========================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "modo",
                  )

                  .setDescription(
                    "Selecione o modo de jogo para filtrar",
                  )

                  .setRequired(
                    true,
                  )

                  .addChoices(
                    {
                      name:
                        "Squad FPP",

                      value:
                        "squad-fpp",
                    },

                    {
                      name:
                        "Dupla FPP",

                      value:
                        "duo-fpp",
                    },
                  ),
            ),
      )

      // ==================================================
      // /PUBG CLIP
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "clip",
            )

            .setDescription(
              "Procura o último streamer que matou o jogador.",
            )

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "nick",
                  )

                  .setDescription(
                    "Seu nick exato no PUBG PC",
                  )

                  .setRequired(
                    true,
                  ),
            ),
      )

      // ==================================================
      // /PUBG STATUS
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "status",
            )

            .setDescription(
              "Verifica o estado atual da API do PUBG.",
            ),
      ),

  // ==================================================
  // EXECUÇÃO
  // ==================================================

  async execute(
    interaction,
  ) {
    const subcommand =
      interaction.options
        .getSubcommand();

    // ==========================================
    // /PUBG PROFILE
    // ==========================================

    if (
      subcommand ===
      "profile"
    ) {
      return profile.execute(
        interaction,
      );
    }

    // ==========================================
    // /PUBG MATCHES
    // ==========================================

    if (
      subcommand ===
      "matches"
    ) {
      return matches.execute(
        interaction,
      );
    }

    // ==========================================
    // /PUBG CLIP
    // ==========================================

    if (
      subcommand ===
      "clip"
    ) {
      return clip.execute(
        interaction,
      );
    }

    // ==========================================
    // /PUBG STATUS
    // ==========================================

    if (
      subcommand ===
      "status"
    ) {
      return status.execute(
        interaction,
      );
    }
  },
};