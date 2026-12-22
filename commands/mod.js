const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} = require("discord.js");

const {
  updateGuildConfigAtomic,
} = require("../database/configManager");

// ==================================================
// CRIA MODAL DE PUNIÇÃO
// ==================================================

function criarModalPunicao(tipo) {
  const ehBan =
    tipo === "ban";

  // ==================================================
  // SELETOR DE USUÁRIO
  // ==================================================

  const seletorUsuario =
    new UserSelectMenuBuilder()

      .setCustomId(
        "mod_alvo",
      )

      .setPlaceholder(
        "Selecione um membro",
      )

      .setMinValues(
        1,
      )

      .setMaxValues(
        1,
      )

      .setRequired(
        true,
      );

  // ==================================================
  // LABEL DO USUÁRIO
  // ==================================================

  const labelUsuario =
    new LabelBuilder()

      .setLabel(
        "Membro",
      )

      .setDescription(
        ehBan
          ? "Selecione o membro que será banido."
          : "Selecione o membro que será expulso.",
      )

      .setUserSelectMenuComponent(
        seletorUsuario,
      );

  // ==================================================
  // CAMPO DE MOTIVO
  // ==================================================

  const campoMotivo =
    new TextInputBuilder()

      .setCustomId(
        "mod_motivo",
      )

      .setStyle(
        TextInputStyle.Paragraph,
      )

      .setPlaceholder(
        "Digite o motivo da punição...",
      )

      .setRequired(
        false,
      )

      // Evita criar um motivo gigante
      // no Audit Log do Discord.
      .setMaxLength(
        400,
      );

  // ==================================================
  // LABEL DO MOTIVO
  // ==================================================

  const labelMotivo =
    new LabelBuilder()

      .setLabel(
        "Motivo",
      )

      .setDescription(
        "Opcional. Se ficar vazio, será usado um motivo padrão.",
      )

      .setTextInputComponent(
        campoMotivo,
      );

  // ==================================================
  // MODAL
  // ==================================================

  return new ModalBuilder()

    .setCustomId(
      ehBan
        ? "mod_ban"
        : "mod_kick",
    )

    .setTitle(
      ehBan
        ? "Banir membro"
        : "Expulsar membro",
    )

    .addLabelComponents(
      labelUsuario,
      labelMotivo,
    );
}

// ==================================================
// EXECUTA BAN OU KICK APÓS O MODAL
// ==================================================

async function executarPunicaoModal(
  interaction,
  tipo,
) {
  const ehBan =
    tipo === "ban";

  // ==================================================
  // SEGURANÇA EXTRA
  //
  // Mesmo o /mod sendo exclusivo para admins,
  // verificamos novamente quando o modal é enviado.
// ==================================================

  if (
    !interaction.memberPermissions?.has(
      PermissionFlagsBits.Administrator,
    )
  ) {
    return interaction.reply({
      content:
        "❌ Você não possui permissão para usar este recurso.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // USUÁRIO SELECIONADO
  // ==================================================

  const usuariosSelecionados =
    interaction.fields
      .getSelectedUsers(
        "mod_alvo",
        true,
      );

  const alvo =
    usuariosSelecionados.first();

  if (!alvo) {
    return interaction.reply({
      content:
        "❌ Nenhum usuário foi selecionado.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // MOTIVO
  // ==================================================

  const motivoDigitado =
    interaction.fields
      .getTextInputValue(
        "mod_motivo",
      )
      .trim();

  const motivo =
    motivoDigitado ||
    "Nenhum motivo informado.";

  const guild =
    interaction.guild;

  // ==================================================
  // BUSCA MEMBRO
  // ==================================================

  const membro =
    await guild.members
      .fetch(
        alvo.id,
      )
      .catch(
        () => null,
      );

  if (!membro) {
    return interaction.reply({
      content:
        "❌ Usuário não encontrado neste servidor.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // NÃO PODE PUNIR A SI MESMO
  // ==================================================

  if (
    alvo.id ===
    interaction.user.id
  ) {
    return interaction.reply({
      content:
        ehBan
          ? "❌ Você não pode banir a si mesmo."
          : "❌ Você não pode expulsar a si mesmo.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // DONO DO SERVIDOR
  // ==================================================

  if (
    alvo.id ===
    guild.ownerId
  ) {
    return interaction.reply({
      content:
        ehBan
          ? "❌ O dono do servidor não pode ser banido."
          : "❌ O dono do servidor não pode ser expulso.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // PEGA QUEM EXECUTOU
  // ==================================================

  const executor =
    await guild.members
      .fetch(
        interaction.user.id,
      )
      .catch(
        () => null,
      );

  if (!executor) {
    return interaction.reply({
      content:
        "❌ Não consegui verificar suas permissões.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // HIERARQUIA DO MODERADOR
  // ==================================================

  if (
    executor.id !==
    guild.ownerId
  ) {
    const cargoExecutor =
      executor.roles.highest;

    const cargoAlvo =
      membro.roles.highest;

    if (
      cargoExecutor
        .comparePositionTo(
          cargoAlvo,
        ) <= 0
    ) {
      return interaction.reply({
        content:
          ehBan

            ? "❌ Você não pode banir este usuário porque o cargo dele é igual ou superior ao seu."

            : "❌ Você não pode expulsar este usuário porque o cargo dele é igual ou superior ao seu.",

        flags:
          MessageFlags.Ephemeral,
      });
    }
  }

  // ==================================================
  // HIERARQUIA DO BOT
  // ==================================================

  if (
    ehBan &&
    !membro.bannable
  ) {
    return interaction.reply({
      content:
        "❌ Eu não consigo banir este usuário. O cargo dele é igual ou superior ao meu cargo mais alto.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  if (
    !ehBan &&
    !membro.kickable
  ) {
    return interaction.reply({
      content:
        "❌ Eu não consigo expulsar este usuário. O cargo dele é igual ou superior ao meu cargo mais alto.",

      flags:
        MessageFlags.Ephemeral,
    });
  }

  // ==================================================
  // MOTIVO PARA AUDIT LOG
  // ==================================================

  const motivoAudit =
    `${motivo} | Moderador: ${interaction.user.tag}`;

  // ==================================================
  // BAN
  // ==================================================

  if (ehBan) {
    try {
      await membro.ban({
        reason:
          motivoAudit,
      });

      return interaction.reply({
        content:
          `🔨 **${alvo.username}** foi banido com sucesso.\n` +
          `**Motivo:** ${motivo}`,
      });
    } catch (
      error
    ) {
      console.error(
        "Erro ao banir usuário:",
        error,
      );

      return interaction.reply({
        content:
          "❌ Ocorreu um erro ao tentar banir o usuário.",

        flags:
          MessageFlags.Ephemeral,
      });
    }
  }

  // ==================================================
  // KICK
  // ==================================================

  try {
    await membro.kick(
      motivoAudit,
    );

    return interaction.reply({
      content:
        `👢 **${alvo.username}** foi expulso com sucesso.\n` +
        `**Motivo:** ${motivo}`,
    });
  } catch (
    error
  ) {
    console.error(
      "Erro ao expulsar usuário:",
      error,
    );

    return interaction.reply({
      content:
        "❌ Ocorreu um erro ao tentar expulsar o usuário.",

      flags:
        MessageFlags.Ephemeral,
    });
  }
}

// ==================================================
// COMANDO /MOD
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "mod",
      )

      .setDescription(
        "Comandos de moderação e administração do servidor.",
      )

      // ==================================================
      // /MOD BAN
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "ban",
            )

            .setDescription(
              "Abre o painel para banir um membro.",
            ),
      )

      // ==================================================
      // /MOD KICK
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "kick",
            )

            .setDescription(
              "Abre o painel para expulsar um membro.",
            ),
      )

      // ==================================================
      // /MOD BLOCK
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "block",
            )

            .setDescription(
              "Bloqueia o uso do bot em um canal.",
            )

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal onde o bot será bloqueado",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
                  ),
            ),
      )

      // ==================================================
      // /MOD UNBLOCK
      // ==================================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "unblock",
            )

            .setDescription(
              "Remove o bloqueio do bot em um canal.",
            )

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal que será desbloqueado",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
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
  // EXECUÇÃO DO SLASH COMMAND
  // ==================================================

  async execute(
    interaction,
  ) {
    const subcommand =
      interaction.options
        .getSubcommand();

    // ==================================================
    // /MOD BAN
    // ==================================================

    if (
      subcommand ===
      "ban"
    ) {
      const modal =
        criarModalPunicao(
          "ban",
        );

      return interaction.showModal(
        modal,
      );
    }

    // ==================================================
    // /MOD KICK
    // ==================================================

    if (
      subcommand ===
      "kick"
    ) {
      const modal =
        criarModalPunicao(
          "kick",
        );

      return interaction.showModal(
        modal,
      );
    }

    // ==================================================
    // /MOD BLOCK
    // ==================================================

    if (
      subcommand ===
      "block"
    ) {
      const canal =
        interaction.options
          .getChannel(
            "canal",
          );

      const guildId =
        interaction.guild.id;

      const {
        resultado,
      } =
        await updateGuildConfigAtomic(
          guildId,

          (config) => {
            if (
              !Array.isArray(
                config.blockChannels,
              )
            ) {
              config.blockChannels =
                [];
            }

            if (
              config.blockChannels
                .includes(
                  canal.id,
                )
            ) {
              return {
                jaBloqueado:
                  true,

                total:
                  config.blockChannels
                    .length,
              };
            }

            config.blockChannels
              .push(
                canal.id,
              );

            return {
              jaBloqueado:
                false,

              total:
                config.blockChannels
                  .length,
            };
          },
        );

      if (
        resultado.jaBloqueado
      ) {
        return interaction.reply({
          content:
            `⚠️ O canal ${canal} já está bloqueado.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }

      return interaction.reply({
        content:
          `🚫 O canal ${canal} foi bloqueado para o uso do bot.\n\n` +
          `Canais bloqueados atualmente: **${resultado.total}**`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // /MOD UNBLOCK
    // ==================================================

    if (
      subcommand ===
      "unblock"
    ) {
      const canal =
        interaction.options
          .getChannel(
            "canal",
          );

      const guildId =
        interaction.guild.id;

      const {
        resultado,
      } =
        await updateGuildConfigAtomic(
          guildId,

          (config) => {
            if (
              !Array.isArray(
                config.blockChannels,
              )
            ) {
              config.blockChannels =
                [];
            }

            if (
              !config.blockChannels
                .includes(
                  canal.id,
                )
            ) {
              return {
                estavaBloqueado:
                  false,

                total:
                  config.blockChannels
                    .length,
              };
            }

            config.blockChannels =
              config.blockChannels
                .filter(
                  (id) =>
                    id !==
                    canal.id,
                );

            return {
              estavaBloqueado:
                true,

              total:
                config.blockChannels
                  .length,
            };
          },
        );

      if (
        !resultado
          .estavaBloqueado
      ) {
        return interaction.reply({
          content:
            `⚠️ O canal ${canal} não está bloqueado.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }

      return interaction.reply({
        content:
          `✅ O canal ${canal} foi desbloqueado.\n\n` +
          `🚫 Canais bloqueados restantes: **${resultado.total}**`,

        flags:
          MessageFlags.Ephemeral,
      });
    }
  },

  // ==================================================
  // ENVIO DOS MODAIS
  // ==================================================

  async handleModalSubmit(
    interaction,
  ) {
    if (
      interaction.customId ===
      "mod_ban"
    ) {
      return executarPunicaoModal(
        interaction,
        "ban",
      );
    }

    if (
      interaction.customId ===
      "mod_kick"
    ) {
      return executarPunicaoModal(
        interaction,
        "kick",
      );
    }
  },
};