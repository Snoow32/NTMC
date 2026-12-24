const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} = require("discord.js");

const {
  getGuildConfig,
  updateGuildConfig,
} = require("../database/configManager");

const {
  salvarCanal,
} = require("../musicConfig");

const {
  buscarUltimaNoticiaPubg,
  enviarNoticiaPubg,
  comTravaPubgNews,
} = require("../services/pubgNews");

const {
  MAX_DELETE_AFTER_SECONDS,
} = require(
  "../utils/auditLogUtils",
);

// ==================================================
// COMANDO /CONFIG
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "config",
      )

      .setDescription(
        "Configura os sistemas do bot neste servidor.",
      )

      // ==========================================
      // /CONFIG WELCOME
      // ==========================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "welcome",
            )

            .setDescription(
              "Configura o canal de boas-vindas.",
            )

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal onde as mensagens de boas-vindas serão enviadas",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
                  ),
            ),
      )

      // ==========================================
      // /CONFIG LOGS
      // ==========================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "logs",
            )

            .setDescription(
              "Configura o sistema de auditoria e logs.",
            )

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal onde os registros serão enviados",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
                  ),
            )

            .addIntegerOption(
              (option) =>
                option

                  .setName(
                    "tempo",
                  )

                  .setDescription(
                    "Tempo para apagar os logs em segundos. 0 = nunca. Máximo: 7 dias.",
                  )

                  .setRequired(
                    true,
                  )

                  .setMinValue(
                    0,
                  )

                  .setMaxValue(
                    MAX_DELETE_AFTER_SECONDS,
                  ),
            )

            .addBooleanOption(
              (option) =>
                option

                  .setName(
                    "ativo",
                  )

                  .setDescription(
                    "Ativar ou desativar os registros?",
                  )

                  .setRequired(
                    true,
                  ),
            ),
      )

      // ==========================================
      // /CONFIG AUTOROLE
      // ==========================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "autorole",
            )

            .setDescription(
              "Configura o cargo automático para usuários ou bots.",
            )

            // ======================================
            // TIPO
            // OBRIGATÓRIO
            // ======================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "tipo",
                  )

                  .setDescription(
                    "Para quem este cargo será dado?",
                  )

                  .setRequired(
                    true,
                  )

                  .addChoices(
                    {
                      name:
                        "Usuário",

                      value:
                        "user",
                    },

                    {
                      name:
                        "App/Bot",

                      value:
                        "bot",
                    },
                  ),
            )

            // ======================================
            // ATIVO
            // OBRIGATÓRIO
            //
            // Precisa vir antes de "cargo",
            // pois cargo é opcional.
            // ======================================

            .addBooleanOption(
              (option) =>
                option

                  .setName(
                    "ativo",
                  )

                  .setDescription(
                    "Ativar ou desativar este auto-role?",
                  )

                  .setRequired(
                    true,
                  ),
            )

            // ======================================
            // CARGO
            // OPCIONAL
            //
            // Só será exigido pelo código
            // quando ativo = true.
            // ======================================

            .addRoleOption(
              (option) =>
                option

                  .setName(
                    "cargo",
                  )

                  .setDescription(
                    "Cargo que será atribuído",
                  )

                  .setRequired(
                    false,
                  ),
            ),
      )

      // ==========================================
      // /CONFIG MUSIC
      // ==========================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "music",
            )

            .setDescription(
              "Configura o canal onde o comando de música pode ser usado.",
            )

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal de texto onde o comando /music será permitido",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
                  ),
            ),
      )

      // ==========================================
      // /CONFIG PUBG-NEWS
      // ==========================================

      .addSubcommand(
        (subcommand) =>
          subcommand

            .setName(
              "pubg-news",
            )

            .setDescription(
              "Configura o canal de notícias do PUBG.",
            )

            // ======================================
            // CANAL
            // ======================================

            .addChannelOption(
              (option) =>
                option

                  .setName(
                    "canal",
                  )

                  .setDescription(
                    "Canal onde as novidades do PUBG serão publicadas",
                  )

                  .setRequired(
                    true,
                  )

                  .addChannelTypes(
                    ChannelType.GuildText,
                  ),
            )

            // ======================================
            // STATUS
            // ======================================

            .addStringOption(
              (option) =>
                option

                  .setName(
                    "status",
                  )

                  .setDescription(
                    "Ativar ou desativar as notícias automáticas",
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

      // /CONFIG STATUS: notificações do ciclo de vida do bot
      .addSubcommand((subcommand) =>
        subcommand
          .setName("status")
          .setDescription("Configura os avisos de status do bot neste servidor.")
          .addChannelOption((option) => option
            .setName("channel")
            .setDescription("Canal de texto que receberá os avisos")
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText))
          .addStringOption((option) => option
            .setName("status")
            .setDescription("Ativa ou desativa as notificações")
            .setRequired(true)
            .addChoices({ name: "Enable", value: "enable" }, { name: "Disable", value: "disable" })),
      )

      // ==========================================
      // SOMENTE ADMINISTRADORES
      // ==========================================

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

    if (subcommand === "status") {
      const notificacoes = interaction.client.ntmcStatus;
      if (!notificacoes) {
        return interaction.reply({ content: "❌ Serviço de notificações indisponível.", flags: MessageFlags.Ephemeral });
      }
      return notificacoes.configurar(interaction);
    }

    // ==================================================
    // /CONFIG WELCOME
    // ==================================================

    if (
      subcommand ===
      "welcome"
    ) {
      const canalSelecionado =
        interaction.options
          .getChannel(
            "canal",
          );

      await updateGuildConfig(
        interaction.guild.id,

        {
          welcome: {
            channelId:
              canalSelecionado.id,
          },
        },
      );

      return interaction.reply({
        content:
          `✅ Canal de boas-vindas configurado com sucesso para ${canalSelecionado}!`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // /CONFIG LOGS
    // ==================================================

    if (
      subcommand ===
      "logs"
    ) {
      const canal =
        interaction.options
          .getChannel(
            "canal",
          );

      const ativo =
        interaction.options
          .getBoolean(
            "ativo",
          );

      const apagarDepois =
        interaction.options
          .getInteger(
            "tempo",
          );

      const guildId =
        interaction.guild.id;

      // ==========================================
      // GARANTE QUE A CONFIGURAÇÃO EXISTE
      // ==========================================

      await getGuildConfig(
        guildId,
      );

      // ==========================================
      // SALVA CONFIGURAÇÃO
      // ==========================================

      await updateGuildConfig(
        guildId,

        {
          auditLog: {
            channelId:
              canal.id,

            active:
              ativo,

            deleteAfter:
              apagarDepois,
          },
        },
      );

      const status =
        ativo
          ? "✅ Ativado"
          : "❌ Desativado";

      const tempo =
        apagarDepois === 0

          ? "♾️ Não apagar"

          : `🗑️ ${apagarDepois} segundos`;

      return interaction.reply({
        content:
          `Sistema de Auditoria atualizado!\n\n` +
          `**Canal:** ${canal}\n` +
          `**Status:** ${status}\n` +
          `**Excluir logs:** ${tempo}`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // /CONFIG AUTOROLE
    // ==================================================

    if (
      subcommand ===
      "autorole"
    ) {
      const tipo =
        interaction.options
          .getString(
            "tipo",
            true,
          );

      const ativo =
        interaction.options
          .getBoolean(
            "ativo",
            true,
          );

      const cargo =
        interaction.options
          .getRole(
            "cargo",
          );

      const guild =
        interaction.guild;

      const botMember =
        guild.members.me;

      // ==========================================
      // TIPO AMIGÁVEL
      // ==========================================

      const tipoTexto =
        tipo ===
        "user"

          ? "Usuários"

          : "Bots";

      // ==================================================
      // DESATIVAR
      //
      // Não precisamos validar cargo ou hierarquia
      // para simplesmente desligar o auto-role.
      // ==================================================

      if (
        !ativo
      ) {
        const config =
          await getGuildConfig(
            guild.id,
          );

        const cargoAtualId =
          config.autoRole
            ?.[tipo]
            ?.roleId ??
          null;

        await updateGuildConfig(
          guild.id,

          {
            autoRole: {
              [tipo]: {
                roleId:
                  cargoAtualId,

                active:
                  false,
              },
            },
          },
        );

        return interaction.reply({
          content:
            `❌ Auto-role desativado.\n\n` +
            `**Alvo:** ${tipoTexto}`,

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // PARA ATIVAR É OBRIGATÓRIO ESCOLHER UM CARGO
      // ==================================================

      if (!cargo) {
        return interaction.reply({
          content:
            "❌ Você precisa selecionar um cargo para ativar o auto-role.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // MEMBRO DO BOT
      // ==================================================

      if (!botMember) {
        return interaction.reply({
          content:
            "❌ Não consegui verificar minhas permissões neste servidor.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // @EVERYONE
      //
      // O cargo @everyone não pode ser atribuído
      // manualmente.
      // ==================================================

      if (
        cargo.id ===
        guild.id
      ) {
        return interaction.reply({
          content:
            "❌ O cargo **@everyone** não pode ser usado como auto-role.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // CARGO GERENCIADO
      //
      // Exemplos:
      //
      // - cargo de bot
      // - integração
      // - booster
      //
      // O Discord controla esses cargos.
      // ==================================================

      if (
        cargo.managed
      ) {
        return interaction.reply({
          content:
            "❌ Esse cargo é gerenciado pelo Discord ou por uma integração e não pode ser atribuído manualmente.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // PERMISSÃO MANAGE ROLES
      // ==================================================

      if (
        !botMember
          .permissions
          .has(
            PermissionFlagsBits.ManageRoles,
          )
      ) {
        return interaction.reply({
          content:
            "❌ Eu preciso da permissão **Gerenciar Cargos** para usar esse auto-role.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // HIERARQUIA
      //
      // O cargo que será atribuído precisa estar
      // abaixo do cargo mais alto do bot.
      // ==================================================

      const cargoMaisAltoBot =
        botMember.roles.highest;

      if (
        cargo
          .comparePositionTo(
            cargoMaisAltoBot,
          ) >=
        0
      ) {
        return interaction.reply({
          content:
            "❌ Eu não consigo atribuir esse cargo porque ele está igual ou acima do meu cargo mais alto.\n\n" +
            "Mova meu cargo para cima dele na lista de cargos do servidor.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // GARANTIA EXTRA DO DISCORD.JS
      // ==================================================

      if (
        !cargo.editable
      ) {
        return interaction.reply({
          content:
            "❌ Eu não consigo gerenciar esse cargo com minha configuração atual.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      // ==================================================
      // SALVA SOMENTE DEPOIS DE PASSAR
      // POR TODAS AS VALIDAÇÕES
      // ==================================================

      await updateGuildConfig(
        guild.id,

        {
          autoRole: {
            [tipo]: {
              roleId:
                cargo.id,

              active:
                true,
            },
          },
        },
      );

      return interaction.reply({
        content:
          `✅ Auto-role ativado!\n\n` +
          `**Alvo:** ${tipoTexto}\n` +
          `**Cargo:** ${cargo}`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==================================================
    // /CONFIG MUSIC
    // ==================================================

    if (
      subcommand ===
      "music"
    ) {
      // ==========================================
      // VERIFICAÇÃO EXTRA DE ADMIN
      // ==========================================

      if (
        !interaction
          .memberPermissions
          ?.has(
            PermissionFlagsBits.Administrator,
          )
      ) {
        return interaction.reply({
          content:
            "❌ Somente administradores podem configurar o canal de música.",

          flags:
            MessageFlags.Ephemeral,
        });
      }

      const canal =
        interaction.options
          .getChannel(
            "canal",
          );

      try {
        await salvarCanal(
          interaction.guild.id,

          canal.id,
        );

        return interaction.reply({
          content:
            `✅ Canal de música configurado com sucesso!\n\n` +
            `🎵 Canal permitido: ${canal}\n` +
            `Agora qualquer membro poderá usar o comando /music nesse canal.`,

          flags:
            MessageFlags.Ephemeral,
        });
      } catch (
        error
      ) {
        console.error(
          "Erro ao configurar canal de música:",

          error,
        );

        return interaction.reply({
          content:
            "❌ Não consegui salvar a configuração do canal.",

          flags:
            MessageFlags.Ephemeral,
        });
      }
    }

    // ==================================================
    // /CONFIG PUBG-NEWS
    // ==================================================

    if (
      subcommand ===
      "pubg-news"
    ) {
      const canal =
        interaction.options
          .getChannel(
            "canal",
          );

      const status =
        interaction.options
          .getString(
            "status",
          );

      const guildId =
        interaction.guild.id;

      const ativo =
        status ===
        "enable";

      // Mantem o fluxo original de ativacao; a trava impede que o monitor
      // publique ou sobrescreva o cursor durante a configuracao manual.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const resposta = await comTravaPubgNews(guildId, async () => {
          if (!ativo) {
            await updateGuildConfig(guildId, {
              pubgNews: { active: false, channelId: canal.id, lastNewsId: null },
            });
            return `❌ Notícias automáticas do PUBG desativadas.\n\n**Canal:** ${canal}`;
          }
          const permissoes = canal.permissionsFor(interaction.guild.members.me);
          if (!permissoes?.has(PermissionFlagsBits.ViewChannel) ||
              !permissoes.has(PermissionFlagsBits.SendMessages) ||
              !permissoes.has(PermissionFlagsBits.EmbedLinks)) {
            return "❌ Eu preciso das permissões **Ver canal**, **Enviar mensagens** e **Inserir links** nesse canal.";
          }
          const ultimaNoticia = await buscarUltimaNoticiaPubg();
          if (!ultimaNoticia) return "❌ Não encontrei nenhuma notícia recente do PUBG na Steam.";
          await enviarNoticiaPubg(canal, ultimaNoticia,
            "📰 **Notícias do PUBG ativadas! Esta é a publicação mais recente:**");
          await updateGuildConfig(guildId, {
            pubgNews: { active: true, channelId: canal.id, lastNewsId: String(ultimaNoticia.gid) },
          });
          return `✅ Notícias automáticas do PUBG ativadas.\n\n**Canal:** ${canal}\n` +
            "**Verificação:** a cada **30 minutos**\n\n📰 A publicação mais recente já foi enviada no canal.";
        });
        return interaction.editReply(resposta);
      } catch (error) {
        console.error("Erro ao configurar PUBG News:", error.message);
        return interaction.editReply("❌ Não consegui atualizar a configuração das notícias do PUBG.");
      }
    }
  },
};