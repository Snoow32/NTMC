const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");

const {
  fetchComTimeout,
} = require("../utils/fetchComTimeout");

const {
  obterTemporadaAtual,
} = require("../services/pubgSeason");

const {
  getGuildConfig,
  updateGuildConfigAtomic,
} = require("../database/configManager");


// ==================================================
// CONFIGURAÇÃO DO RANKING
// ==================================================

const PONTOS_POR_KILL =
  1;

const PONTOS_POR_VITORIA =
  10;

const LIMITE_JOGADORES_RANK =
  10;


// ==================================================
// MODOS USADOS NO RANKING
// ==================================================

const MODOS_RANK = [
  "squad-fpp",
  "duo-fpp",
];


// ==================================================
// HEADERS PUBG
// ==================================================

function criarHeaders(
  apiKey,
) {
  return {
    Authorization:
      `Bearer ${apiKey}`,

    Accept:
      "application/vnd.api+json",
  };
}


// ==================================================
// PROCURA JOGADOR PELO NICK
// ==================================================

async function buscarJogador(
  nick,
  apiKey,
) {
  const nickCodificado =
    encodeURIComponent(
      nick,
    );


  const resposta =
    await fetchComTimeout(
      "https://api.pubg.com/shards/steam/players" +
        `?filter[playerNames]=${nickCodificado}`,

      {
        headers:
          criarHeaders(
            apiKey,
          ),
      },
    );


  if (
    resposta.status ===
    404
  ) {
    return null;
  }


  if (
    !resposta.ok
  ) {
    throw new Error(
      `Erro ao procurar jogador: HTTP ${resposta.status}`,
    );
  }


  const dados =
    await resposta.json();


  if (
    !dados.data?.length
  ) {
    return null;
  }


  return dados.data[0];
}


// ==================================================
// BUSCA ESTATÍSTICAS EM BATCH
//
// O PUBG permite buscar até 10 jogadores
// de uma vez para um único modo.
//
// Ranking:
// 1 request -> squad-fpp
// 1 request -> duo-fpp
//
// Total normal: 2 requests.
// ==================================================

async function buscarStatsModoBatch(
  jogadores,
  seasonId,
  modo,
  apiKey,
) {
  // ==========================================
  // IDS DOS JOGADORES
  // ==========================================

  const ids =
    jogadores
      .map(
        (
          jogador,
        ) =>
          jogador.accountId,
      )
      .filter(
        Boolean,
      );


  // ==========================================
  // NENHUM ID
  // ==========================================

  if (
    ids.length ===
    0
  ) {
    return [];
  }


  // ==========================================
  // PROTEÇÃO DO LIMITE DO ENDPOINT
  // ==========================================

  if (
    ids.length >
    10
  ) {
    throw new Error(
      "O endpoint batch do PUBG aceita no máximo 10 jogadores por consulta.",
    );
  }


  // ==========================================
  // URL DO BATCH
  // ==========================================

  const url =
    "https://api.pubg.com/shards/steam/" +

    `seasons/${encodeURIComponent(
      seasonId,
    )}/` +

    `gameMode/${encodeURIComponent(
      modo,
    )}/players` +

    `?filter[playerIds]=${ids.join(
      ",",
    )}`;


  // ==========================================
  // REQUEST
  // ==========================================

  const resposta =
    await fetchComTimeout(
      url,

      {
        headers:
          criarHeaders(
            apiKey,
          ),
      },
    );


  // ==========================================
  // RATE LIMIT
  // ==========================================

  if (
    resposta.status ===
    429
  ) {
    throw new Error(
      `Rate limit atingido ao consultar ${modo}.`,
    );
  }


  // ==========================================
  // OUTRO ERRO HTTP
  // ==========================================

  if (
    !resposta.ok
  ) {
    throw new Error(
      `Erro no batch ${modo}: HTTP ${resposta.status}`,
    );
  }


  // ==========================================
  // JSON
  // ==========================================

  const dados =
    await resposta.json();


  // ==========================================
  // NORMALIZA DATA
  //
  // Normalmente o batch retorna uma coleção.
  // Também aceitamos objeto único por segurança.
  // ==========================================

  const itens =
    Array.isArray(
      dados.data,
    )

      ? dados.data

      : dados.data

        ? [
            dados.data,
          ]

        : [];


  // ==========================================
  // CONVERTE RESPOSTA
  // ==========================================

  const resultados =
    itens
      .map(
        (
          item,
        ) => {
          // ====================================
          // ID DO JOGADOR
          // ====================================

          const accountId =
            item
              .relationships
              ?.player
              ?.data
              ?.id ??

            item.id ??

            null;


          if (
            !accountId
          ) {
            return null;
          }


          // ====================================
          // STATS DO MODO SOLICITADO
          // ====================================

          const stats =
            item
              .attributes
              ?.gameModeStats
              ?.[modo] ??

            // Fallback defensivo
            item
              .attributes
              ?.stats ??

            {};


          // ====================================
          // RETORNO NORMALIZADO
          // ====================================

          return {
            accountId,

            kills:
              Number(
                stats.kills ??
                0,
              ),

            vitorias:
              Number(
                stats.wins ??
                0,
              ),

            partidas:
              Number(
                stats.roundsPlayed ??
                0,
              ),
          };
        },
      )

      .filter(
        Boolean,
      );


  return resultados;
}


// ==================================================
// MONTA RANKING USANDO BATCH
// ==================================================

async function buscarRanking(
  jogadores,
  seasonId,
  apiKey,
) {
  // ==========================================
  // MAPA DOS JOGADORES
  //
  // Começa todo mundo com zero.
  // Depois somamos squad + duo.
  // ==========================================

  const rankingPorId =
    new Map();


  for (
    const jogador
    of jogadores
  ) {
    if (
      !jogador.accountId
    ) {
      continue;
    }


    rankingPorId.set(
      jogador.accountId,

      {
        nick:
          jogador.nick,

        accountId:
          jogador.accountId,

        kills:
          0,

        vitorias:
          0,

        partidas:
          0,

        pontos:
          0,
      },
    );
  }


  // ==========================================
  // BUSCA OS DOIS MODOS
  //
  // 1 request squad-fpp
  // 1 request duo-fpp
  // ==========================================

  const respostasPorModo =
    await Promise.all(
      MODOS_RANK.map(
        (
          modo,
        ) =>
          buscarStatsModoBatch(
            jogadores,
            seasonId,
            modo,
            apiKey,
          ),
      ),
    );


  // ==========================================
  // SOMA AS ESTATÍSTICAS
  // ==========================================

  for (
    const resultadosModo
    of respostasPorModo
  ) {
    for (
      const stats
      of resultadosModo
    ) {
      const jogador =
        rankingPorId.get(
          stats.accountId,
        );


      if (
        !jogador
      ) {
        continue;
      }


      jogador.kills +=
        stats.kills;


      jogador.vitorias +=
        stats.vitorias;


      jogador.partidas +=
        stats.partidas;
    }
  }


  // ==========================================
  // TRANSFORMA MAP EM ARRAY
  // ==========================================

  const ranking =
    [
      ...rankingPorId.values(),
    ];


  // ==========================================
  // CALCULA PONTOS
  // ==========================================

  for (
    const jogador
    of ranking
  ) {
    jogador.pontos =

      jogador.kills *
        PONTOS_POR_KILL +

      jogador.vitorias *
        PONTOS_POR_VITORIA;
  }


  return ranking;
}


// ==================================================
// VERIFICA ADMIN
// ==================================================

function isAdmin(
  interaction,
) {
  return (
    interaction
      .memberPermissions
      ?.has(
        PermissionFlagsBits.Administrator,
      ) ??

    false
  );
}


// ==================================================
// COMANDO /RANK
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "rank",
      )

      .setDescription(
        "Ranking de jogadores PUBG do servidor.",
      )


      // ==================================================
      // /RANK TOP
      // ==================================================

      .addSubcommand(
        (
          subcommand,
        ) =>
          subcommand

            .setName(
              "top",
            )

            .setDescription(
              "Mostra o ranking PUBG do servidor.",
            ),
      )


      // ==================================================
      // /RANK LIST
      // ==================================================

      .addSubcommand(
        (
          subcommand,
        ) =>
          subcommand

            .setName(
              "list",
            )

            .setDescription(
              "Mostra os jogadores registrados no ranking.",
            ),
      )


      // ==================================================
      // /RANK ADD
      // ==================================================

      .addSubcommand(
        (
          subcommand,
        ) =>
          subcommand

            .setName(
              "add",
            )

            .setDescription(
              "Adiciona um jogador PUBG ao ranking.",
            )

            .addStringOption(
              (
                option,
              ) =>
                option

                  .setName(
                    "nick",
                  )

                  .setDescription(
                    "Nick exato do jogador no PUBG PC",
                  )

                  .setRequired(
                    true,
                  ),
            ),
      )


      // ==================================================
      // /RANK REMOVE
      // ==================================================

      .addSubcommand(
        (
          subcommand,
        ) =>
          subcommand

            .setName(
              "remove",
            )

            .setDescription(
              "Remove um jogador do ranking.",
            )

            .addStringOption(
              (
                option,
              ) =>
                option

                  .setName(
                    "nick",
                  )

                  .setDescription(
                    "Nick do jogador que será removido",
                  )

                  .setRequired(
                    true,
                  ),
            ),
      )


      // ==================================================
      // /RANK RESET
      // ==================================================

      .addSubcommand(
        (
          subcommand,
        ) =>
          subcommand

            .setName(
              "reset",
            )

            .setDescription(
              "Remove todos os jogadores do ranking.",
            ),
      ),


  // ==================================================
  // EXECUÇÃO
  // ==================================================

  async execute(
    interaction,
  ) {
    const subcommand =
      interaction
        .options
        .getSubcommand();


    const guildId =
      interaction.guild.id;


    const apiKey =
      process.env
        .PUBG_API_KEY;


    // ==================================================
    // /RANK ADD
    // ==================================================

    if (
      subcommand ===
      "add"
    ) {
      // ==========================================
      // SOMENTE ADMINISTRADORES
      // ==========================================

      if (
        !isAdmin(
          interaction,
        )
      ) {
        return interaction.reply({
          content:
            "❌ Somente administradores podem adicionar jogadores ao ranking.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // API KEY
      // ==========================================

      if (
        !apiKey
      ) {
        return interaction.reply({
          content:
            "❌ A chave da API do PUBG não está configurada.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // NICK
      // ==========================================

      const nick =
        interaction
          .options
          .getString(
            "nick",
            true,
          )
          .trim();


      // ==========================================
      // DEFER
      // ==========================================

      await interaction.deferReply({
        flags:
          MessageFlags.Ephemeral,
      });


      try {
        // ========================================
        // PROCURA JOGADOR
        // ========================================

        const jogador =
          await buscarJogador(
            nick,
            apiKey,
          );


        if (
          !jogador
        ) {
          return interaction.editReply(
            `❌ O jogador **${nick}** não foi encontrado no PUBG PC.`,
          );
        }


        const nomeReal =
          jogador
            .attributes
            .name;


        const accountId =
          jogador.id;


        // ========================================
        // ALTERAÇÃO ATÔMICA
        // ========================================

        const {
          resultado,
        } =
          await updateGuildConfigAtomic(
            guildId,

            (
              config,
            ) => {
              if (
                !Array.isArray(
                  config.pubgRank,
                )
              ) {
                config.pubgRank =
                  [];
              }


              // ====================================
              // DUPLICADO
              // ====================================

              const existente =
                config
                  .pubgRank
                  .find(
                    (
                      item,
                    ) =>
                      item.accountId ===
                        accountId ||

                      item
                        .nick
                        .toLowerCase() ===
                        nomeReal
                          .toLowerCase(),
                  );


              if (
                existente
              ) {
                return {
                  adicionado:
                    false,

                  duplicado:
                    true,

                  limiteAtingido:
                    false,

                  nick:
                    existente.nick,
                };
              }


              // ====================================
              // LIMITE
              // ====================================

              if (
                config
                  .pubgRank
                  .length >=
                LIMITE_JOGADORES_RANK
              ) {
                return {
                  adicionado:
                    false,

                  duplicado:
                    false,

                  limiteAtingido:
                    true,

                  total:
                    config
                      .pubgRank
                      .length,
                };
              }


              // ====================================
              // ADICIONA
              // ====================================

              config.pubgRank.push({
                nick:
                  nomeReal,

                accountId,

                addedAt:
                  new Date()
                    .toISOString(),

                addedBy:
                  interaction
                    .user
                    .id,
              });


              return {
                adicionado:
                  true,

                duplicado:
                  false,

                limiteAtingido:
                  false,

                nick:
                  nomeReal,

                total:
                  config
                    .pubgRank
                    .length,
              };
            },
          );


        // ========================================
        // LIMITE ATINGIDO
        // ========================================

        if (
          resultado
            .limiteAtingido
        ) {
          return interaction.editReply(

            `⚠️ O ranking atingiu o limite de **${LIMITE_JOGADORES_RANK} jogadores**.\n\n` +

            "Remova alguém com `/rank remove` antes de adicionar outro jogador.",
          );
        }


        // ========================================
        // DUPLICADO
        // ========================================

        if (
          !resultado
            .adicionado
        ) {
          return interaction.editReply(
            `⚠️ **${resultado.nick}** já está registrado no ranking.`,
          );
        }


        // ========================================
        // SUCESSO
        // ========================================

        return interaction.editReply(

          `✅ **${resultado.nick}** foi adicionado ao ranking.\n` +

          `Jogadores registrados: **${resultado.total}/${LIMITE_JOGADORES_RANK}**`,
        );
      } catch (
        error
      ) {
        console.error(
          "Erro no /rank add:",
          error,
        );


        return interaction.editReply(
          "❌ Não consegui validar ou adicionar este jogador.",
        );
      }
    }


    // ==================================================
    // /RANK REMOVE
    // ==================================================

    if (
      subcommand ===
      "remove"
    ) {
      // ==========================================
      // ADMIN
      // ==========================================

      if (
        !isAdmin(
          interaction,
        )
      ) {
        return interaction.reply({
          content:
            "❌ Somente administradores podem remover jogadores do ranking.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      const nick =
        interaction
          .options
          .getString(
            "nick",
            true,
          )
          .trim();


      // ==========================================
      // ALTERAÇÃO ATÔMICA
      // ==========================================

      const {
        resultado,
      } =
        await updateGuildConfigAtomic(
          guildId,

          (
            config,
          ) => {
            if (
              !Array.isArray(
                config.pubgRank,
              )
            ) {
              config.pubgRank =
                [];
            }


            const indice =
              config
                .pubgRank
                .findIndex(
                  (
                    item,
                  ) =>
                    item
                      .nick
                      .toLowerCase() ===

                    nick
                      .toLowerCase(),
                );


            if (
              indice ===
              -1
            ) {
              return {
                removido:
                  false,
              };
            }


            const [
              jogadorRemovido,
            ] =
              config
                .pubgRank
                .splice(
                  indice,
                  1,
                );


            return {
              removido:
                true,

              nick:
                jogadorRemovido
                  .nick,

              total:
                config
                  .pubgRank
                  .length,
            };
          },
        );


      // ==========================================
      // NÃO ENCONTRADO
      // ==========================================

      if (
        !resultado
          .removido
      ) {
        return interaction.reply({
          content:
            `⚠️ **${nick}** não está registrado no ranking.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // SUCESSO
      // ==========================================

      return interaction.reply({
        content:

          `🗑️ **${resultado.nick}** foi removido do ranking.\n` +

          `Jogadores restantes: **${resultado.total}**`,

        flags:
          MessageFlags.Ephemeral,
      });
    }


    // ==================================================
    // /RANK LIST
    // ==================================================

    if (
      subcommand ===
      "list"
    ) {
      const config =
        await getGuildConfig(
          guildId,
        );


      const jogadores =
        Array.isArray(
          config.pubgRank,
        )

          ? [
              ...config.pubgRank,
            ]

          : [];


      // ==========================================
      // VAZIO
      // ==========================================

      if (
        jogadores.length ===
        0
      ) {
        return interaction.reply({
          content:
            "📭 Ainda não existem jogadores registrados no ranking.",
        });
      }


      // ==========================================
      // PROTEÇÃO
      // ==========================================

      if (
        jogadores.length >
        LIMITE_JOGADORES_RANK
      ) {
        return interaction.reply({
          content:

            `⚠️ Existem **${jogadores.length} jogadores** cadastrados, mas o limite atual é **${LIMITE_JOGADORES_RANK}**.\n\n` +

            "Use `/rank remove` para reduzir a lista antes de usar este comando.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // ORDEM ALFABÉTICA
      // ==========================================

      jogadores.sort(
        (
          a,
          b,
        ) =>
          a
            .nick
            .localeCompare(
              b.nick,
              "pt-BR",
            ),
      );


      // ==========================================
      // LINHAS
      // ==========================================

      const linhas =
        jogadores.map(
          (
            jogador,
            index,
          ) =>
            `**${index + 1}.** ${jogador.nick}`,
        );


      // ==========================================
      // EMBED
      // ==========================================

      const embed =
        new EmbedBuilder()

          .setTitle(
            "📋 Jogadores registrados",
          )

          .setColor(
            "#f2a900",
          )

          .setDescription(
            linhas.join(
              "\n",
            ),
          )

          .setFooter({
            text:
              `${jogadores.length}/${LIMITE_JOGADORES_RANK} jogador(es) registrado(s)`,
          })

          .setTimestamp();


      return interaction.reply({
        embeds: [
          embed,
        ],
      });
    }


    // ==================================================
    // /RANK RESET
    // ==================================================

    if (
      subcommand ===
      "reset"
    ) {
      // ==========================================
      // ADMIN
      // ==========================================

      if (
        !isAdmin(
          interaction,
        )
      ) {
        return interaction.reply({
          content:
            "❌ Somente administradores podem limpar o ranking.",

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

          (
            config,
          ) => {
            if (
              !Array.isArray(
                config.pubgRank,
              )
            ) {
              config.pubgRank =
                [];
            }


            const quantidade =
              config
                .pubgRank
                .length;


            if (
              quantidade ===
              0
            ) {
              return {
                removidos:
                  0,
              };
            }


            config.pubgRank =
              [];


            return {
              removidos:
                quantidade,
            };
          },
        );


      // ==========================================
      // JÁ VAZIO
      // ==========================================

      if (
        resultado
          .removidos ===
        0
      ) {
        return interaction.reply({
          content:
            "📭 O ranking já está vazio.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // SUCESSO
      // ==========================================

      return interaction.reply({
        content:

          `🧹 Ranking limpo com sucesso!\n` +

          `Jogadores removidos: **${resultado.removidos}**`,

        flags:
          MessageFlags.Ephemeral,
      });
    }


    // ==================================================
    // /RANK TOP
    // ==================================================

    if (
      subcommand ===
      "top"
    ) {
      // ==========================================
      // API KEY
      // ==========================================

      if (
        !apiKey
      ) {
        return interaction.reply({
          content:
            "❌ A chave da API do PUBG não está configurada.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // CONFIG
      // ==========================================

      const config =
        await getGuildConfig(
          guildId,
        );


      const jogadores =
        Array.isArray(
          config.pubgRank,
        )

          ? config.pubgRank

          : [];


      // ==========================================
      // VAZIO
      // ==========================================

      if (
        jogadores.length ===
        0
      ) {
        return interaction.reply({
          content:
            "📭 Ainda não existem jogadores registrados no ranking.",
        });
      }


      // ==========================================
      // PROTEÇÃO DO BATCH
      // ==========================================

      if (
        jogadores.length >
        LIMITE_JOGADORES_RANK
      ) {
        return interaction.reply({
          content:

            `⚠️ Existem **${jogadores.length} jogadores** cadastrados, mas o limite atual é **${LIMITE_JOGADORES_RANK}**.\n\n` +

            "Use `/rank remove` para reduzir a lista antes de gerar o ranking.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // DEFER
      // ==========================================

      await interaction
        .deferReply();


      try {
        // ========================================
        // TEMPORADA ATUAL
        // ========================================

        const seasonId =
          await obterTemporadaAtual(
            apiKey,
          );


        // ========================================
        // RANKING
        //
        // Agora usa batch.
        // ========================================

        const ranking =
          await buscarRanking(
            jogadores,
            seasonId,
            apiKey,
          );


        // ========================================
        // NENHUM RESULTADO
        // ========================================

        if (
          ranking.length ===
          0
        ) {
          return interaction.editReply(
            "❌ Não consegui carregar as estatísticas dos jogadores registrados.",
          );
        }


        // ========================================
        // ORDENAÇÃO
        // ========================================

        ranking.sort(
          (
            a,
            b,
          ) => {
            if (
              b.pontos !==
              a.pontos
            ) {
              return (
                b.pontos -
                a.pontos
              );
            }


            if (
              b.vitorias !==
              a.vitorias
            ) {
              return (
                b.vitorias -
                a.vitorias
              );
            }


            if (
              b.kills !==
              a.kills
            ) {
              return (
                b.kills -
                a.kills
              );
            }


            return (
              a
                .nick
                .localeCompare(
                  b.nick,
                )
            );
          },
        );


        // ========================================
        // CARTÃO DO RANKING
        // ========================================
        const regras = {
          kill: PONTOS_POR_KILL,
          vitoria: PONTOS_POR_VITORIA,
          limite: LIMITE_JOGADORES_RANK,
        };
        const resumo = [
          "Ranking PUBG • Temporada atual • Squad FPP + Dupla FPP",
          ...ranking.map((j, i) =>
            (i + 1) + "º " + j.nick + " • " + j.pontos + " pts • " +
            j.kills + " eliminações • " + j.vitorias + " vitórias"),
          "Eliminação +" + regras.kill + " • Vitória +" + regras.vitoria,
        ].join("\n");
        const allowedMentions = { parse: [] };
        try {
          const { criarRanking } = require("../services/pubgRankCard");
          const imagem = await criarRanking(ranking, regras);
          return await interaction.editReply({
            files: [{
              attachment: imagem,
              name: "ntmc-pubg-ranking.png",
              description: resumo.slice(0, 1024),
            }],
            allowedMentions,
          });
        } catch (erroCartao) {
          console.warn("[rank top] Falha no cartão:", erroCartao.code ?? erroCartao.name);
          return interaction.editReply({ content: resumo, allowedMentions });
        }
      } catch (
        error
      ) {
        console.error(
          "Erro no /rank top:",
          error,
        );


        return interaction.editReply(
          "❌ Não consegui atualizar o ranking PUBG neste momento.",
        );
      }
    }
  },
};