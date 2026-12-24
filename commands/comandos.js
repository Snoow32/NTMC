const {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} = require("discord.js");

// ==================================================
// COMANDO /COMANDOS
// ==================================================

module.exports = {
  data: new SlashCommandBuilder()
    .setName("comandos")
    .setDescription(
      "Consulte os comandos do bot em um painel privado.",
    ),

  // ==================================================
  // EXECUÇÃO
  // ==================================================

  async execute(interaction) {
    const { client, memberPermissions } = interaction;

    // ==================================================
    // VERIFICAÇÃO DE PERMISSÕES
    // ==================================================

    const admin = memberPermissions?.has(
      PermissionFlagsBits.Administrator,
    );

    const gerenciaMensagens =
      admin ||
      memberPermissions?.has(
        PermissionFlagsBits.ManageMessages,
      );

    const campos = [];

    let total = 0;

    // ==================================================
    // CONSTRUÇÃO DAS CATEGORIAS
    // ==================================================

    function categoria(name, itens) {
      const linhas = [];

      for (const [nome, descricao] of itens) {
        const raiz = nome.split(" ")[0];

        // Ignora comandos que não estão carregados
        if (
          client.commands?.size &&
          !client.commands.has(raiz)
        ) {
          continue;
        }

        // Procura o ID do comando no Discord
        const id =
          client.application?.commands?.cache?.find(
            cmd =>
              cmd.name === raiz &&
              cmd.type === 1,
          )?.id;

        // Cria um comando clicável quando disponível
        const atalho = id
          ? "</" + nome + ":" + id + ">"
          : "`/" + nome + "`";

        linhas.push(
          atalho + "  ·  " + descricao,
        );
      }

      if (linhas.length) {
        campos.push({
          name,
          value: linhas.join("\n"),
        });
      }

      total += linhas.length;
    }

    // ==================================================
    // COUNTER-STRIKE 2
    // ==================================================

    categoria("🎯  Counter-Strike 2", [
      [
        "cs profile",
        "K/D e estatísticas do jogador. Steam por padrão, FACEIT ou Gamers Club.",
      ],
    ]);

    // ==================================================
    // PUBG BATTLEGROUNDS
    // ==================================================

    categoria("🪂  PUBG Battlegrounds", [
      [
        "pubg profile",
        "Desempenho na temporada atual.",
      ],
      [
        "pubg matches",
        "Últimas 10 partidas com gráfico de dano.",
      ],
      [
        "pubg clip",
        "Busque clipes no PUBG Report.",
      ],
      [
        "pubg status",
        "Confira se o PUBG está online.",
      ],
    ]);

    // ==================================================
    // RANKING PUBG
    // ==================================================

    categoria("🏆  Ranking do servidor (PUBG)", [
      [
        "rank top",
        "Classificação e pontuação no PUBG.",
      ],
      [
        "rank list",
        "Jogadores inscritos no ranking.",
      ],
    ]);

    // ==================================================
    // MÚSICA E UTILIDADES
    // ==================================================

    categoria("🎧  Música e utilidades", [
      [
        "music",
        "Busque músicas e controle a fila de reprodução.",
      ],
      [
        "status",
        "Status do bot, do servidor e dos serviços.",
      ],
      [
        "comandos",
        "Abra este guia privado.",
      ],
    ]);

    // ==================================================
    // MODERAÇÃO
    // ==================================================

    if (gerenciaMensagens) {
      const moderacao = [
        [
          "clear",
          "Apague de 1 a 100 mensagens do canal.",
        ],
      ];

      if (admin) {
        moderacao.push(
          [
            "say",
            "Envie uma mensagem pelo bot.",
          ],
          [
            "mod ban",
            "Abra o painel de banimento.",
          ],
          [
            "mod kick",
            "Abra o painel de expulsão.",
          ],
          [
            "mod block",
            "Bloqueie o bot em um canal.",
          ],
          [
            "mod unblock",
            "Libere o bot em um canal.",
          ],
        );
      }

      categoria(
        "🛡️  Moderação",
        moderacao,
      );
    }

    // ==================================================
    // COMANDOS EXCLUSIVOS PARA ADMINISTRADORES
    // ==================================================

    if (admin) {
      // ==============================================
      // ADMINISTRAÇÃO DO RANKING
      // ==============================================

      categoria("📋  Gestão do ranking", [
        [
          "rank add",
          "Inscreva um jogador.",
        ],
        [
          "rank remove",
          "Retire um jogador.",
        ],
        [
          "rank reset",
          "Remova todos os jogadores do ranking.",
        ],
      ]);

      // ==============================================
      // CONFIGURAÇÕES DO SERVIDOR
      // ==============================================

      categoria("⚙️  Configurações do servidor", [
        [
          "config welcome",
          "Canal de boas-vindas.",
        ],
        [
          "config logs",
          "Registros de auditoria.",
        ],
        [
          "config autorole",
          "Cargos automáticos.",
        ],
        [
          "config music",
          "Canal de música.",
        ],
        [
          "config pubg-news",
          "Notícias automáticas do PUBG.",
        ],
        [
          "config status",
          "Avisos de status e falhas do bot.",
        ],
      ]);

      // ==============================================
      // AUTO-KICK
      // ==============================================

      categoria("🔒  Auto-kick", [
        [
          "autokick set",
          "Crie, ative ou desative uma regra.",
        ],
        [
          "autokick list",
          "Consulte as regras ativas.",
        ],
        [
          "autokick clear",
          "Remova todas as regras.",
        ],
      ]);
    }

    // ==================================================
    // VERSÃO DO BOT
    // ==================================================

    const versao =
      process.env.VERSION?.trim();

    // ==================================================
    // CONSTRUÇÃO DO EMBED
    // ==================================================

    const guia = new EmbedBuilder()

      .setColor(0xF5AA28)

      .setAuthor({
        name: client.user.username,

        iconURL:
          client.user.displayAvatarURL({
            size: 128,
          }),
      })

      .setTitle(
        "Guia de comandos",
      )

      .setDescription(
        "**" +
          total +
          " comandos**  ·  Digite `/` no chat e escolha uma opção abaixo.",
      )

      .addFields(campos)

      .setFooter({
        text: [
          "NTMC",
          versao && "Versão " + versao,
          "Só você vê este painel por 5 minutos",
        ]
          .filter(Boolean)
          .join("  •  "),
      });

    // ==================================================
    // RESPOSTA PRIVADA
    // ==================================================

    await interaction.reply({
      flags: MessageFlags.Ephemeral,

      embeds: [guia],

      allowedMentions: {
        parse: [],
      },
    });

    // ==================================================
    // EXCLUSÃO AUTOMÁTICA APÓS 5 MINUTOS
    // ==================================================

    setTimeout(async () => {
      try {
        await interaction.deleteReply();
      } catch (erro) {
        // Ignora caso a mensagem já tenha sido apagada
        if (erro.code !== 10008) {
          console.warn(
            "[comandos] Falha ao apagar o painel",
            erro.code,
          );
        }
      }
    }, 300000).unref();
  },
};