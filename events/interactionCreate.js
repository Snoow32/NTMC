const {
  Events,
  MessageFlags,
} = require("discord.js");

const {
  getGuildConfig,
} = require("../database/configManager");

const {
  erroPermissao,
  canalBloqueado,
  ehDesbloqueio,
} = require("../utils/interactionPolicy");

module.exports = {
  name:
    Events.InteractionCreate,

  once:
    false,

  async execute(
    interaction,
  ) {
    // ==================================================
    // MODAL SUBMIT
    // ==================================================

    if (
      interaction.isModalSubmit()
    ) {
      // ==========================================
      // MODAIS SÓ FUNCIONAM NO SERVIDOR
      // ==========================================

      if (
        !interaction.inGuild()
      ) {
        return interaction.reply({
          content:
            "❌ Este recurso só pode ser usado em servidores.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      try {
        // ========================================
        // MODAIS DO /MOD
        // ========================================

        if (
          interaction.customId ===
            "mod_ban" ||
          interaction.customId ===
            "mod_kick"
        ) {
          const erro = erroPermissao(interaction);
          if (erro) {
            return interaction.reply({
              content: erro,
              flags: MessageFlags.Ephemeral,
            });
          }

          // O canal pode ter sido bloqueado enquanto o modal estava aberto.
          const config = await getGuildConfig(interaction.guildId);
          if (canalBloqueado(config, interaction.channelId)) {
            return interaction.reply({
              content: "🚫 O uso do bot está bloqueado neste canal.",
              flags: MessageFlags.Ephemeral,
            });
          }

          const command =
            interaction.client
              .commands
              .get(
                "mod",
              );

          if (
            !command ||
            typeof command
              .handleModalSubmit !==
              "function"
          ) {
            console.error(
              "Handler de modal do /mod não encontrado.",
            );

            return interaction.reply({
              content:
                "❌ Não consegui processar este formulário.",

              flags:
                MessageFlags.Ephemeral,
            });
          }

          return await command
            .handleModalSubmit(
              interaction,
            );
        }

        // ========================================
        // MODAL NÃO CONHECIDO
        // ========================================

        return;
      } catch (
        error
      ) {
        console.error(
          `Erro ao processar modal ${interaction.customId}:`,
          error,
        );

        if (
          interaction.replied ||
          interaction.deferred
        ) {
          return interaction
            .followUp({
              content:
                "❌ Houve um erro ao processar este formulário.",

              flags:
                MessageFlags.Ephemeral,
            })
            .catch(
              () => {},
            );
        }

        return interaction
          .reply({
            content:
              "❌ Houve um erro ao processar este formulário.",

            flags:
              MessageFlags.Ephemeral,
          })
          .catch(
            () => {},
          );
      }
    }

    // ==================================================
    // DAQUI PARA BAIXO:
    // SOMENTE SLASH COMMANDS
    // ==================================================

    if (
      !interaction
        .isChatInputCommand()
    ) {
      return;
    }

    // ==================================================
    // BLOQUEIA COMANDOS FORA DE SERVIDORES
    // ==================================================

    if (
      !interaction.inGuild()
    ) {
      return interaction.reply({
        content:
          "❌ Os comandos deste bot só podem ser usados em servidores.",

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // PROCESSA SLASH COMMAND
    // ==================================================

    try {
      // As permissões padrão dos slash commands podem ser personalizadas
      // no Discord. A política do NTMC também é aplicada na execução.
      const erro = erroPermissao(interaction);
      if (erro) {
        return interaction.reply({
          content: erro,
          flags: MessageFlags.Ephemeral,
        });
      }

      const config = await getGuildConfig(interaction.guildId);

      // Apenas um administrador autorizado pode usar /mod unblock
      // mesmo quando o canal atual está bloqueado.
      if (
        canalBloqueado(config, interaction.channelId) &&
        !ehDesbloqueio(interaction)
      ) {
        return interaction.reply({
          content:
            "🚫 O uso do bot está bloqueado neste canal.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // PROCURA O COMANDO
      // ==========================================

      const command =
        interaction.client
          .commands
          .get(
            interaction.commandName,
          );

      if (!command) {
        console.error(
          `Comando não encontrado: ${interaction.commandName}`,
        );

        return interaction.reply({
          content:
            "❌ Este comando não está disponível no momento.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==========================================
      // EXECUTA
      // ==========================================

      await command.execute(
        interaction,
      );
    } catch (
      error
    ) {
      console.error(
        `Erro ao executar /${interaction.commandName}:`,
        error,
      );

      // ==========================================
      // JÁ RESPONDEU / DEFER
      // ==========================================

      if (
        interaction.replied ||
        interaction.deferred
      ) {
        return interaction
          .followUp({
            content:
              "❌ Houve um erro ao executar este comando.",

            flags:
              MessageFlags.Ephemeral,
          })
          .catch(
            () => {},
          );
      }

      // ==========================================
      // AINDA NÃO RESPONDEU
      // ==========================================

      return interaction
        .reply({
          content:
            "❌ Houve um erro ao executar este comando.",

          flags:
            MessageFlags.Ephemeral,
        })
        .catch(
          () => {},
        );
    }
  },
};
