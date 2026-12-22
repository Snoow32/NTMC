const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");

const {
  getGuildConfig,
  updateGuildConfigAtomic,
} = require("../database/configManager");

// ==================================================
// COMANDO /AUTOKICK
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName("autokick")

      .setDescription(
        "Configura e gerencia o sistema de auto-kick.",
      )

      // ==================================================
      // /AUTOKICK SET
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName("set")

            .setDescription(
              "Cria, ativa ou desativa uma regra de auto-kick.",
            )

            // ==========================================
            // USUÁRIO
            // ==========================================

            .addUserOption(
              (option) =>
                option

                  .setName(
                    "kick",
                  )

                  .setDescription(
                    "Usuário que será desconectado caso remova o alvo",
                  )

                  .setRequired(
                    true,
                  ),
            )

            // ==========================================
            // ALVO
            // ==========================================

            .addUserOption(
              (option) =>
                option

                  .setName(
                    "protegido",
                  )

                  .setDescription(
                    "Usuário protegido pela regra",
                  )

                  .setRequired(
                    true,
                  ),
            )

            // ==========================================
            // STATUS
            // ==========================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "status",
                  )

                  .setDescription(
                    "Ativar ou desativar esta regra",
                  )

                  .setRequired(
                    true,
                  )

                  .addChoices(
                    {
                      name:
                        "Enable",

                      value:
                        "enable",
                    },

                    {
                      name:
                        "Disable",

                      value:
                        "disable",
                    },
                  ),
            ),
      )

      // ==================================================
      // /AUTOKICK LIST
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "list",
            )

            .setDescription(
              "Mostra todas as regras de auto-kick ativas.",
            ),
      )

      // ==================================================
      // /AUTOKICK CLEAR
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "clear",
            )

            .setDescription(
              "Remove todas as regras de auto-kick.",
            )

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "confirmar",
                  )

                  .setDescription(
                    "Tem certeza que deseja apagar todas as regras?",
                  )

                  .setRequired(
                    true,
                  )

                  .addChoices(
                    {
                      name:
                        "Sim",

                      value:
                        "yes",
                    },

                    {
                      name:
                        "Não",

                      value:
                        "no",
                    },
                  ),
            ),
      )

      // ==================================================
      // SOMENTE ADMINISTRADORES
      // ==================================================

      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator,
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

    // ==================================================
    // /AUTOKICK SET
    // ==================================================

    if (
      subcommand ===
      "set"
    ) {
      const usuario =
        interaction.options
          .getUser(
            "kick",
          );

      const alvo =
        interaction.options
          .getUser(
            "protegido",
          );

      const status =
        interaction.options
          .getString(
            "status",
          );

      const guildId =
        interaction.guild.id;

      // ==========================================
      // USUÁRIO E ALVO IGUAIS
      // ==========================================

      if (
        usuario.id ===
        alvo.id
      ) {
        return interaction.reply({
          content:
            "❌ O usuário e o alvo não podem ser a mesma pessoa.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // ALTERAÇÃO ATÔMICA
      // ==========================================

      const {
        resultado,
      } =
        await updateGuildConfigAtomic(
          guildId,

          (config) => {
            if (
              !Array.isArray(
                config.autoKick,
              )
            ) {
              config.autoKick =
                [];
            }

            const indice =
              config.autoKick
                .findIndex(
                  (regra) =>
                    regra.usuarioId ===
                      usuario.id &&

                    regra.alvoId ===
                      alvo.id,
                );

            // ====================================
            // ENABLE
            // ====================================

            if (
              status ===
              "enable"
            ) {
              if (
                indice !==
                -1
              ) {
                config.autoKick[
                  indice
                ].active =
                  true;

                return {
                  status:
                    "enabled",

                  criada:
                    false,
                };
              }

              config.autoKick.push(
                {
                  usuarioId:
                    usuario.id,

                  alvoId:
                    alvo.id,

                  active:
                    true,
                },
              );

              return {
                status:
                  "enabled",

                criada:
                  true,
              };
            }

            // ====================================
            // DISABLE
            // ====================================

            if (
              indice ===
              -1
            ) {
              return {
                status:
                  "not_found",
              };
            }

            config.autoKick[
              indice
            ].active =
              false;

            return {
              status:
                "disabled",
            };
          },
        );

      // ==========================================
      // ENABLE
      // ==========================================

      if (
        resultado.status ===
        "enabled"
      ) {
        return interaction.reply({
          content:
            `✅ Auto-kick ativado.\n\n` +
            `**Usuário:** ${usuario}\n` +
            `**Alvo protegido:** ${alvo}\n\n` +
            `Se ${usuario} desconectar ${alvo} de uma call, ${usuario} também será desconectado.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // NÃO EXISTE
      // ==========================================

      if (
        resultado.status ===
        "not_found"
      ) {
        return interaction.reply({
          content:
            `⚠️ Não existe uma regra de auto-kick para ${usuario} → ${alvo}.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // DISABLE
      // ==========================================

      return interaction.reply({
        content:
          `❌ Auto-kick desativado.\n\n` +
          `**Usuário:** ${usuario}\n` +
          `**Alvo:** ${alvo}`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // /AUTOKICK LIST
    // ==================================================

    if (
      subcommand ===
      "list"
    ) {
      const guildId =
        interaction.guild.id;

      const config =
        await getGuildConfig(
          guildId,
        );

      // ==========================================
      // SOMENTE REGRAS ATIVAS
      // ==========================================

      const regrasAtivas =
        Array.isArray(
          config.autoKick,
        )

          ? config.autoKick.filter(
              (regra) =>
                regra.active ===
                true,
            )

          : [];

      // ==========================================
      // NENHUMA REGRA
      // ==========================================

      if (
        regrasAtivas.length ===
        0
      ) {
        return interaction.reply({
          content:
            "📭 Não existe nenhuma regra de auto-kick ativa neste servidor.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // MONTA A LISTA
      //
      // Usuário = quem será punido
      // Alvo = quem está protegido
      // ==========================================

      const linhas =
        regrasAtivas.map(
          (
            regra,
            index,
          ) =>
            `**${index + 1}.** ` +
            `<@${regra.usuarioId}> → ` +
            `<@${regra.alvoId}>`,
        );

      const cabecalho =
        `⚡ **Auto-kicks ativos:** ${regrasAtivas.length}\n\n` +
        `**Será desconectado -> Usuário protegido**\n\n`;

      // ==========================================
      // DIVIDE SE A LISTA FOR MUITO GRANDE
      // ==========================================

      const blocos =
        [];

      let blocoAtual =
        cabecalho;

      for (
        const linha
        of linhas
      ) {
        if (
          blocoAtual.length +
            linha.length +
            1 >
          1800
        ) {
          blocos.push(
            blocoAtual,
          );

          blocoAtual =
            linha +
            "\n";
        } else {
          blocoAtual +=
            linha +
            "\n";
        }
      }

      if (
        blocoAtual.length >
        0
      ) {
        blocos.push(
          blocoAtual,
        );
      }

      // ==========================================
      // PRIMEIRA RESPOSTA
      // ==========================================

      await interaction.reply({
        content:
          blocos[0],

        flags:
          MessageFlags.Ephemeral,

        // Exibe menções sem
        // notificar os usuários.

        allowedMentions: {
          parse:
            [],
        },
      });

      // ==========================================
      // MAIS BLOCOS, SE NECESSÁRIO
      // ==========================================

      for (
        let i = 1;
        i < blocos.length;
        i++
      ) {
        await interaction.followUp({
          content:
            blocos[i],

          flags:
            MessageFlags.Ephemeral,

          allowedMentions: {
            parse:
              [],
          },
        });
      }

      return;
    }

    // ==================================================
    // /AUTOKICK CLEAR
    // ==================================================

    if (
      subcommand ===
      "clear"
    ) {
      const confirmar =
        interaction.options
          .getString(
            "confirmar",
          );

      // ==========================================
      // CANCELADO
      // ==========================================

      if (
        confirmar ===
        "no"
      ) {
        return interaction.reply({
          content:
            "✅ Operação cancelada. Nenhuma regra foi removida.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      const guildId =
        interaction.guild.id;

      // ==========================================
      // LIMPEZA ATÔMICA
      // ==========================================

      const {
        resultado,
      } =
        await updateGuildConfigAtomic(
          guildId,

          (config) => {
            if (
              !Array.isArray(
                config.autoKick,
              )
            ) {
              config.autoKick =
                [];
            }

            if (
              config.autoKick
                .length ===
              0
            ) {
              return {
                vazio:
                  true,

                total:
                  0,

                ativas:
                  0,
              };
            }

            const total =
              config.autoKick
                .length;

            const ativas =
              config.autoKick.filter(
                (regra) =>
                  regra.active ===
                  true,
              ).length;

            // ====================================
            // LIMPA TODAS AS REGRAS
            // ====================================

            config.autoKick =
              [];

            return {
              vazio:
                false,

              total,

              ativas,
            };
          },
        );

      // ==========================================
      // NÃO HAVIA REGRAS
      // ==========================================

      if (
        resultado.vazio
      ) {
        return interaction.reply({
          content:
            "📭 Não existem regras de auto-kick para remover.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // SUCESSO
      // ==========================================

      return interaction.reply({
        content:
          `🧹 Todas as regras de auto-kick foram removidas.\n\n` +
          `**Regras removidas:** ${resultado.total}\n` +
          `**Regras que estavam ativas:** ${resultado.ativas}`,

        flags:
          MessageFlags.Ephemeral,
      });
    }
  },
};