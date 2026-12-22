const {
  SlashCommandBuilder,
  EmbedBuilder,
  ApplicationCommandOptionType,
  version: discordJsVersion,
} = require("discord.js");

const {
  fetchComTimeout,
} = require("../utils/fetchComTimeout");

// ==================================================
// FORMATA LATÊNCIA
// ==================================================

function formatarLatencia(
  latencia,
) {
  if (
    latencia ===
    null
  ) {
    return "";
  }

  return (
    ` • \`${latencia}ms\``
  );
}

// ==================================================
// STATUS DO DISCORD
// ==================================================

async function verificarDiscord() {
  const inicio =
    Date.now();

  try {
    const resposta =
      await fetchComTimeout(
        "https://discordstatus.com/api/v2/status.json",
      );

    const latencia =
      Date.now() -
      inicio;

    if (
      !resposta.ok
    ) {
      throw new Error(
        `HTTP ${resposta.status}`,
      );
    }

    const dados =
      await resposta.json();

    const indicador =
      dados.status
        ?.indicator;

    const descricao =
      dados.status
        ?.description;

    // ========================================
    // STATUSPAGE
    //
    // none = tudo operacional
    // minor = problema menor
    // major = problema importante
    // critical = problema crítico
    // ========================================

    if (
      indicador ===
      "none"
    ) {
      return (
        "🟢 Operacional" +
        formatarLatencia(
          latencia,
        )
      );
    }

    if (
      indicador ===
      "minor"
    ) {
      return (
        `🟡 ${descricao || "Instabilidade menor"}` +
        formatarLatencia(
          latencia,
        )
      );
    }

    if (
      indicador ===
      "major"
    ) {
      return (
        `🟠 ${descricao || "Instabilidade"}` +
        formatarLatencia(
          latencia,
        )
      );
    }

    if (
      indicador ===
      "critical"
    ) {
      return (
        `🔴 ${descricao || "Indisponível"}` +
        formatarLatencia(
          latencia,
        )
      );
    }

    return (
      `🟡 ${descricao || "Status desconhecido"}` +
      formatarLatencia(
        latencia,
      )
    );
  } catch (
    error
  ) {
    console.error(
      "Erro ao verificar status do Discord:",
      error,
    );

    return (
      "⚫ Não foi possível consultar"
    );
  }
}

// ==================================================
// STATUS DA STEAM WEB API
// ==================================================

async function verificarSteam() {
  const inicio =
    Date.now();

  try {
    const resposta =
      await fetchComTimeout(
        "https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/",
      );

    const latencia =
      Date.now() -
      inicio;

    if (
      !resposta.ok
    ) {
      throw new Error(
        `HTTP ${resposta.status}`,
      );
    }

    // ========================================
    // TENTA LER A RESPOSTA
    //
    // Se a Steam devolver JSON válido,
    // consideramos a Web API operacional.
    // ========================================

    await resposta.json();

    return (
      "🟢 Web API operacional" +
      formatarLatencia(
        latencia,
      )
    );
  } catch (
    error
  ) {
    console.error(
      "Erro ao verificar Steam:",
      error,
    );

    return (
      "🔴 Web API indisponível"
    );
  }
}

// ==================================================
// STATUS DA API DO PUBG
// ==================================================

async function verificarPubg() {
  const inicio =
    Date.now();

  try {
    const resposta =
      await fetchComTimeout(
        "https://api.pubg.com/status",
      );

    const latencia =
      Date.now() -
      inicio;

    if (
      !resposta.ok
    ) {
      throw new Error(
        `HTTP ${resposta.status}`,
      );
    }

    return (
      "🟢 Operacional" +
      formatarLatencia(
        latencia,
      )
    );
  } catch (
    error
  ) {
    console.error(
      "Erro ao verificar API PUBG:",
      error,
    );

    return (
      "🔴 Indisponível / Instável"
    );
  }
}

// ==================================================
// FORMATA TEMPO
// ==================================================

function formatarTempo(
  milissegundos,
) {
  let segundos =
    Math.floor(
      milissegundos /
      1000,
    );

  const dias =
    Math.floor(
      segundos /
      86400,
    );

  segundos %=
    86400;

  const horas =
    Math.floor(
      segundos /
      3600,
    );

  segundos %=
    3600;

  const minutos =
    Math.floor(
      segundos /
      60,
    );

  segundos %=
    60;

  const partes =
    [];

  if (
    dias > 0
  ) {
    partes.push(
      `${dias}d`,
    );
  }

  if (
    horas > 0
  ) {
    partes.push(
      `${horas}h`,
    );
  }

  if (
    minutos > 0
  ) {
    partes.push(
      `${minutos}m`,
    );
  }

  partes.push(
    `${segundos}s`,
  );

  return partes.join(
    " ",
  );
}

// ==================================================
// CONTA COMANDOS
//
// /help = 1
//
// /mod ban
// /mod kick
// /mod block
// /mod unblock
//
// = 4
//
// Assim contamos os comandos que realmente
// podem ser executados, não apenas os nomes raiz.
// ==================================================

function contarComandos(
  client,
) {
  let total =
    0;

  for (
    const command
    of client.commands.values()
  ) {
    const dados =
      command.data
        .toJSON();

    const opcoes =
      dados.options ||
      [];

    // ========================================
    // SUBCOMANDOS DIRETOS
    // ========================================

    const subcomandos =
      opcoes.filter(
        (option) =>
          option.type ===
          ApplicationCommandOptionType.Subcommand,
      );

    // ========================================
    // GRUPOS DE SUBCOMANDOS
    // ========================================

    const grupos =
      opcoes.filter(
        (option) =>
          option.type ===
          ApplicationCommandOptionType.SubcommandGroup,
      );

    let totalInterno =
      subcomandos.length;

    for (
      const grupo
      of grupos
    ) {
      totalInterno +=
        (
          grupo.options ||
          []
        )
          .filter(
            (option) =>
              option.type ===
              ApplicationCommandOptionType.Subcommand,
          )
          .length;
    }

    // ========================================
    // SE NÃO POSSUI SUBCOMANDOS,
    // O PRÓPRIO COMANDO CONTA COMO 1
    // ========================================

    if (
      totalInterno >
      0
    ) {
      total +=
        totalInterno;
    } else {
      total++;
    }
  }

  return total;
}

// ==================================================
// FORMATA DATA PARA O DISCORD
// ==================================================

function timestampDiscord(
  data,
  formato =
    "F",
) {
  if (
    !data
  ) {
    return (
      "Não disponível"
    );
  }

  const unix =
    Math.floor(
      data.getTime() /
      1000,
    );

  return (
    `<t:${unix}:${formato}>`
  );
}

// ==================================================
// COMANDO /STATS
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "stats",
      )

      .setDescription(
        "Mostra informações e o estado atual do bot e de seus serviços.",
      ),

  // ==================================================
  // EXECUÇÃO
  // ==================================================

  async execute(
    interaction,
  ) {
    // ==========================================
    // AS CONSULTAS EXTERNAS PODEM DEMORAR
    // ==========================================

    await interaction.deferReply();

    try {
      // ========================================
      // CONSULTA OS 3 SERVIÇOS AO MESMO TEMPO
      // ========================================

      const [
        statusDiscord,
        statusSteam,
        statusPubg,
      ] =
        await Promise.all([
          verificarDiscord(),
          verificarSteam(),
          verificarPubg(),
        ]);

      // ========================================
      // BOT
      // ========================================

      const client =
        interaction.client;

      const guild =
        interaction.guild;

      const botMember =
        guild.members.me;

      const versaoBot =
        process.env.VERSION ||
        "Versão desconhecida";

      const uptime =
        formatarTempo(
          client.uptime ||
          0,
        );

      const totalComandos =
        contarComandos(
          client,
        );

      // ========================================
      // QUANDO O PROCESSO DO BOT INICIOU
      // ========================================

      const iniciadoEm =
        new Date(
          Date.now() -
          (
            client.uptime ||
            0
          ),
        );

      // ========================================
      // DONO DO SERVIDOR
      // ========================================

      let donoTexto =
        `<@${guild.ownerId}>`;

      try {
        const dono =
          await guild.fetchOwner();

        donoTexto =
          `${dono.user.username}`;
      } catch (
        error
      ) {
        console.error(
          "Não consegui buscar o dono do servidor:",
          error,
        );
      }

      // ========================================
      // EMBED
      // ========================================

      const embed =
        new EmbedBuilder()

          .setColor(
            "#5865F2",
          )

          .setAuthor({
            name:
              `${client.user.username} • Informações`,
            
            iconURL:
              client.user
                .displayAvatarURL({
                  size:
                    256,
                }),
          })

          .setDescription(
            "Informações do bot, do servidor e dos serviços utilizados.",
          )

          // ====================================
          // BOT
          // ====================================

          .addFields(
            {
              name:
                "🤖 Bot",

              value:
                `**Nome:** ${client.user.username}\n` +
                `**Versão:** \`${versaoBot}\`\n` +
                `**Lib official:** \`${discordJsVersion}\`\n` +
                `**Comandos disponíveis:** \`${totalComandos}\`\n` +
                `**Tempo online:** \`${uptime}\``,

              inline:
                false,
            },

            // ====================================
            // SERVIÇOS
            // ====================================

            {
              name:
                "🌐 Status dos serviços",

              value:
                `**Discord API:** ${statusDiscord}\n` +
                `**Steam API:** ${statusSteam}\n` +
                `**PUBG API:** ${statusPubg}`,

              inline:
                false,
            },

            // ====================================
            // SERVIDOR
            // ====================================

            {
              name:
                "🏠 Servidor",

              value:
                `**Nome:** ${guild.name}\n` +
                `**Membros:** \`${guild.memberCount}\`\n` +
                `**Canais:** \`${guild.channels.cache.size}\`\n` +
                `**Cargos:** \`${guild.roles.cache.size}\`\n` +
                `**Dono:** ${donoTexto}`,

              inline:
                false,
            },

            // ====================================
            // DESENVOLVIMENTO
            // ====================================

            {
              name:
                "🛠️ Desenvolvimento",

              value:
                "**Criado por:** Snoow [mr_snoow]",

              inline:
                false,
            },
          )

          .setThumbnail(
            client.user
              .displayAvatarURL({
                size:
                  256,
              }),
          )

          .setFooter({
            text:
              `${client.user.username} • Versão ${versaoBot}`,
          })

          .setTimestamp();

      // ========================================
      // ENVIA
      // ========================================

      return interaction.editReply({
        embeds: [
          embed,
        ],
      });
    } catch (
      error
    ) {
      console.error(
        "Erro no /stats:",
        error,
      );

      return interaction.editReply(
        "❌ Não consegui carregar as informações do bot.",
      );
    }
  },
};