const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ComponentType,
} = require("discord.js");

const {
  joinVoiceChannel,
  entersState,
  VoiceConnectionStatus,
  AudioPlayerStatus,
  getVoiceConnection,
} = require("@discordjs/voice");

const ytSearch =
  require("yt-search");

const {
  obterPlayer,
  tocarProxima,
  cancelarDownloadAtual,
} = require("../musicPlayer");

const {
  obterCanal,
} = require("../musicConfig");

// ==================================================
// CONFIGURAÇÃO DA FILA
// ==================================================

const LIMITE_FILA =
  50;

const COOLDOWN_MUSIC_MS =
  5000;


// ==================================================
// COOLDOWN POR USUÁRIO
//
// Chave:
// servidor + usuário
//
// Assim o cooldown de um servidor não interfere
// no uso do mesmo usuário em outro servidor.
// ==================================================

const cooldownsMusic =
  new Map();


// ==================================================
// VERIFICA COOLDOWN
// ==================================================

function verificarCooldownMusic(
  guildId,
  userId,
) {
  const chave =
    `${guildId}:${userId}`;


  const agora =
    Date.now();


  const expiraEm =
    cooldownsMusic.get(
      chave,
    ) ??
    0;


  // ==========================================
  // AINDA ESTÁ EM COOLDOWN
  // ==========================================

  if (
    expiraEm >
    agora
  ) {
    return (
      expiraEm -
      agora
    );
  }


  // ==========================================
  // CRIA NOVO COOLDOWN
  // ==========================================

  const novoExpiraEm =
    agora +
    COOLDOWN_MUSIC_MS;


  cooldownsMusic.set(
    chave,
    novoExpiraEm,
  );


  // ==========================================
  // LIMPEZA AUTOMÁTICA
  // ==========================================

  const timer =
    setTimeout(
      () => {
        // Só remove se ainda for
        // exatamente este cooldown.

        if (
          cooldownsMusic.get(
            chave,
          ) ===
          novoExpiraEm
        ) {
          cooldownsMusic.delete(
            chave,
          );
        }
      },

      COOLDOWN_MUSIC_MS +
        1000,
    );


  // Não mantém o processo Node vivo
  // somente por causa deste timer.
  timer.unref?.();


  return 0;
}

// ==================================================
// BOTÕES
// ==================================================

function criarBotoes() {
  return new ActionRowBuilder()
    .addComponents(
      new ButtonBuilder()

        .setCustomId(
          "music_prev",
        )

        .setEmoji("⏮️")

        .setStyle(
          ButtonStyle.Secondary,
        ),

      new ButtonBuilder()

        .setCustomId(
          "music_pause",
        )

        .setEmoji("⏸️")

        .setStyle(
          ButtonStyle.Secondary,
        ),

      new ButtonBuilder()

        .setCustomId(
          "music_resume",
        )

        .setEmoji("▶️")

        .setStyle(
          ButtonStyle.Success,
        ),

      new ButtonBuilder()

        .setCustomId(
          "music_skip",
        )

        .setEmoji("⏭️")

        .setStyle(
          ButtonStyle.Primary,
        ),

      new ButtonBuilder()

        .setCustomId(
          "music_stop",
        )

        .setEmoji("⏹️")

        .setStyle(
          ButtonStyle.Danger,
        ),
    );
}

// ==================================================
// STATUS DO PLAYER
// ==================================================

function obterStatus(dados) {
  if (dados.baixando) {
    return "⏳ Preparando";
  }

  if (
    dados.player.state
      .status ===
    AudioPlayerStatus.Playing
  ) {
    return "▶️ Tocando";
  }

  if (
    dados.player.state
      .status ===
    AudioPlayerStatus.Paused
  ) {
    return "⏸️ Pausada";
  }

  if (
    dados.player.state
      .status ===
    AudioPlayerStatus.AutoPaused
  ) {
    return (
      "⏸️ Pausada automaticamente"
    );
  }

  return "⏹️ Parada";
}

// ==================================================
// EMBED
// ==================================================

function criarEmbed(dados) {
  const embed =
    new EmbedBuilder()

      .setColor("#9146FF")

      .setTitle(
        "🎶 Player de música",
      )

      .setDescription(
        dados.atual
          ? `**Agora:**\n` +
              `[${dados.atual.title}](${dados.atual.url})`
          : "Nenhuma música tocando no momento.",
      )

      .addFields({
        name: "Status",

        value:
          obterStatus(dados),

        inline: true,
      });

  // ==========================================
  // FILA
  // ==========================================

  if (
    dados.fila.length > 0
  ) {
    embed.addFields({
      name:
        "📜 Próximas músicas",

      value:
        dados.fila

          .slice(0, 10)

          .map(
            (
              musica,
              index,
            ) =>
              `**${index + 1}.** ${musica.title}`,
          )

          .join("\n"),
    });
  } else {
    embed.addFields({
      name: "📜 Fila",

      value:
        "Nenhuma música na fila.",
    });
  }

  return embed;
}

// ==================================================
// FUNÇÃO QUE O musicPlayer PODE USAR
// PARA ATUALIZAR O PAINEL
// ==================================================

function configurarAtualizadorPainel(
  dados,
) {
  dados.atualizarPainel =
    async () => {
      if (!dados.painel) {
        return;
      }

      try {
        await dados.painel.edit(
          {
            content: null,

            embeds: [
              criarEmbed(
                dados,
              ),
            ],

            components: [
              criarBotoes(),
            ],
          },
        );
      } catch (error) {
        // ======================================
        // O PAINEL PODE TER SIDO APAGADO
        // ======================================

        if (
          dados.collector
        ) {
          dados.collector.stop(
            "painel_indisponivel",
          );
        }

        dados.collector =
          null;

        dados.painel =
          null;

        dados.atualizarPainel =
          null;

        throw error;
      }
    };
}

// ==================================================
// DESATIVA UM PAINEL ANTIGO
// ==================================================

async function encerrarPainelAnterior(
  dados,
) {
  if (dados.collector) {
    dados.collector.stop(
      "substituido",
    );

    dados.collector =
      null;
  }

  if (dados.painel) {
    await dados.painel
      .edit({
        // Remove os botões.

        components: [],
      })
      .catch(() => {});
  }

  dados.painel = null;

  dados.atualizarPainel =
    null;
}

// ==================================================
// CRIA O ÚNICO COLLECTOR DO SERVIDOR
// ==================================================

function criarCollector(
  dados,
  guildId,
) {
  if (!dados.painel) {
    return;
  }

  // ==========================================
  // GARANTIA EXTRA:
  // NUNCA DEIXA DOIS COLLECTORS
  // ==========================================

  if (dados.collector) {
    dados.collector.stop(
      "substituido",
    );
  }

  const collector =
    dados.painel
      .createMessageComponentCollector(
        {
          componentType:
            ComponentType.Button,
        },
      );

  dados.collector =
    collector;

  // ==========================================
  // BOTÕES
  // ==========================================

  collector.on(
    "collect",

    async (i) => {
      try {
        // ======================================
        // SERVIDOR ERRADO
        // ======================================

        if (
          i.guildId !== guildId
        ) {
          return i.reply({
            content:
              "❌ Este painel não pertence a este servidor.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // CONEXÃO DO BOT
        // ======================================

        const conexao =
          getVoiceConnection(
            guildId,
          );

        if (!conexao) {
          return i.reply({
            content:
              "❌ O bot não está conectado a um canal de voz.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // QUEM CLICOU PRECISA ESTAR
        // NA MESMA CALL
        // ======================================

        const membro =
          await i.guild.members
            .fetch(
              i.user.id,
            )
            .catch(
              () => null,
            );

        const canalBot =
          conexao.joinConfig
            .channelId;

        if (
          !membro?.voice
            ?.channelId ||
          membro.voice
            .channelId !==
            canalBot
        ) {
          return i.reply({
            content:
              "❌ Você precisa estar no mesmo canal de voz que o bot para usar estes controles.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        const player =
          dados.player;

        // ======================================
        // PAUSE
        // ======================================

        if (
          i.customId ===
          "music_pause"
        ) {
          if (
            player.state
              .status ===
            AudioPlayerStatus.Playing
          ) {
            player.pause();

            await dados
              .atualizarPainel
              ?.();

            return i.reply({
              content:
                "⏸️ Música pausada.",

              flags:
                MessageFlags.Ephemeral,
            });
          }

          return i.reply({
            content:
              "A música não está tocando.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // RESUME
        // ======================================

        if (
          i.customId ===
          "music_resume"
        ) {
          if (
            player.state
              .status ===
              AudioPlayerStatus.Paused ||
            player.state
              .status ===
              AudioPlayerStatus.AutoPaused
          ) {
            player.unpause();

            await dados
              .atualizarPainel
              ?.();

            return i.reply({
              content:
                "▶️ Música retomada.",

              flags:
                MessageFlags.Ephemeral,
            });
          }

          return i.reply({
            content:
              "A música não está pausada.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // SKIP
        // ======================================

        if (
          i.customId ===
          "music_skip"
        ) {
          // Ainda não existe recurso
          // tocando para parar.

          if (dados.baixando) {
            return i.reply({
              content:
                "⏳ A música ainda está sendo preparada. Aguarde ela começar para pular.",

              flags:
                MessageFlags.Ephemeral,
            });
          }

          const pulou =
            player.stop();

          return i.reply({
            content: pulou
              ? "⏭️ Música pulada."
              : "⚠️ Não há música tocando para pular.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // PREVIOUS
        // ======================================

        if (
          i.customId ===
          "music_prev"
        ) {
          return i.reply({
            content:
              "⚠️ Histórico ainda não disponível.",

            flags:
              MessageFlags.Ephemeral,
          });
        }

        // ======================================
        // STOP
        // ======================================

        if (
          i.customId ===
          "music_stop"
        ) {
          // ====================================
          // INVALIDA QUALQUER SESSÃO ANTIGA
          // ====================================

          dados.versao++;


          // ====================================
          // CANCELA YT-DLP SE ESTIVER BAIXANDO
          // ====================================

          cancelarDownloadAtual(
            dados,
          );


          // ====================================
          // LIMPA ESTADO
          // ====================================

          dados.fila =
            [];

          dados.atual =
            null;

          dados.tocando =
            false;

          dados.baixando =
            false;

          dados.iniciando =
            false;


          // ====================================
          // PARA PLAYER
          // ====================================

          player.stop(
            true,
          );


          // ====================================
          // SAI DA CALL
          // ====================================

          conexao.destroy();


          // ====================================
          // ATUALIZA PAINEL
          // ====================================

          await dados
            .atualizarPainel
            ?.();


          return i.reply({
            content:
              "⏹️ Reprodução parada e fila limpa.",

            flags:
              MessageFlags.Ephemeral,
          });
        }
      } catch (error) {
        console.error(
          "Erro nos controles de música:",
          error,
        );

        if (
          !i.replied &&
          !i.deferred
        ) {
          await i
            .reply({
              content:
                "❌ Ocorreu um erro ao usar este controle.",

              flags:
                MessageFlags.Ephemeral,
            })
            .catch(
              () => {},
            );
        }
      }
    },
  );

  // ==========================================
  // COLLECTOR TERMINOU
  // ==========================================

  collector.on(
    "end",

    () => {
      // Só limpa se ainda for
      // exatamente este collector.

      if (
        dados.collector ===
        collector
      ) {
        dados.collector =
          null;
      }
    },
  );
}

// ==================================================
// GARANTE QUE EXISTE UM ÚNICO PAINEL
// ==================================================

async function garantirPainel(
  interaction,
  dados,
  guildId,
) {
  // ==========================================
  // JÁ EXISTE UMA OPERAÇÃO DE PAINEL
  //
  // Se duas pessoas usarem /music quase
  // ao mesmo tempo, somente a primeira
  // manipula/cria o painel.
  //
  // As outras aguardam a mesma Promise.
  // ==========================================

  if (
    dados.criandoPainel
  ) {
    await dados
      .criandoPainel;

    return;
  }


  // ==========================================
  // CRIA A OPERAÇÃO PROTEGIDA
  // ==========================================

  const operacaoPainel =
    (async () => {
      // ========================================
      // PAINEL ESTÁ EM OUTRO CANAL
      //
      // Pode acontecer se o canal configurado
      // de música tiver sido alterado.
      // ========================================

      if (
        dados.painel &&
        dados.painel.channelId !==
          interaction.channelId
      ) {
        await encerrarPainelAnterior(
          dados,
        );
      }


      // ========================================
      // PAINEL JÁ EXISTE
      // ========================================

      if (
        dados.painel
      ) {
        try {
          configurarAtualizadorPainel(
            dados,
          );


          await dados
            .atualizarPainel();


          // ====================================
          // COLLECTOR SUMIU
          //
          // Recria para a mesma mensagem.
          // ====================================

          if (
            !dados.collector
          ) {
            criarCollector(
              dados,
              guildId,
            );
          }


          return;
        } catch (
          error
        ) {
          // ====================================
          // PAINEL PROVAVELMENTE FOI APAGADO
          // ====================================

          console.error(
            "Painel de música antigo indisponível. Criando outro:",
            error,
          );


          await encerrarPainelAnterior(
            dados,
          );
        }
      }


      // ========================================
      // CRIA NOVO PAINEL
      // ========================================

      const novoPainel =
        await interaction
          .channel
          .send({
            embeds: [
              criarEmbed(
                dados,
              ),
            ],

            components: [
              criarBotoes(),
            ],
          });


      // ========================================
      // SOMENTE DEPOIS DO SEND TERMINAR
      // REGISTRAMOS O PAINEL
      //
      // Como existe a trava acima, nenhuma
      // segunda chamada consegue chegar aqui
      // simultaneamente.
      // ========================================

      dados.painel =
        novoPainel;


      // ========================================
      // ATUALIZADOR
      // ========================================

      configurarAtualizadorPainel(
        dados,
      );


      // ========================================
      // COLLECTOR
      // ========================================

      criarCollector(
        dados,
        guildId,
      );
    })();


  // ==========================================
  // REGISTRA A TRAVA
  // ==========================================

  dados.criandoPainel =
    operacaoPainel;


  try {
    // ========================================
    // AGUARDA A CRIAÇÃO/ATUALIZAÇÃO
    // ========================================

    await operacaoPainel;
  } finally {
    // ========================================
    // LIBERA A TRAVA
    //
    // A comparação garante que uma operação
    // antiga nunca apague uma trava mais nova.
    // ========================================

    if (
      dados.criandoPainel ===
      operacaoPainel
    ) {
      dados.criandoPainel =
        null;
    }
  }
}

// ==================================================
// COMANDO
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName("music")

      .setDescription(
        "Toca e controla músicas no canal de voz",
      )

      .addStringOption(
        (option) =>
          option

            .setName(
              "nome",
            )

            .setDescription(
              "Nome da música ou link do YouTube",
            )

            .setRequired(
              true,
            ),
      ),

  async execute(
    interaction,
  ) {
    const guildId =
      interaction.guild.id;

    // ==========================================
    // CANAL CONFIGURADO
    // ==========================================

    const canalConfigurado =
      await obterCanal(
        guildId,
      );

    if (!canalConfigurado) {
      return interaction.reply(
        {
          content:
            "❌ O canal de música ainda não foi configurado por um administrador.",

          flags:
            MessageFlags.Ephemeral,
        },
      );
    }

    // ==========================================
    // CANAL DE TEXTO CORRETO
    // ==========================================

    if (
      interaction.channelId !==
      canalConfigurado
    ) {
      return interaction.reply(
        {
          content:
            `❌ Você só pode usar o comando /music no canal <#${canalConfigurado}>.`,

          flags:
            MessageFlags.Ephemeral,
        },
      );
    }

    // ==========================================
    // USUÁRIO PRECISA ESTAR EM CALL
    // ==========================================

    const canal =
      interaction.member.voice
        ?.channel;

    if (!canal) {
      return interaction.reply(
        {
          content:
            "❌ Entre em um canal de voz primeiro!",

          flags:
            MessageFlags.Ephemeral,
        },
      );
    }

    // ==========================================
    // PLAYER DO SERVIDOR
    // ==========================================

    const dados =
      obterPlayer(
        guildId,
      );


    // ==========================================
    // FILA CHEIA
    //
    // Fazemos esta checagem antes da busca
    // no YouTube para não gastar processamento
    // desnecessariamente.
    // ==========================================

    if (
      dados.fila.length >=
      LIMITE_FILA
    ) {
      return interaction.reply({
        content:
          `❌ A fila já atingiu o limite de **${LIMITE_FILA} músicas**.`,

        flags:
          MessageFlags.Ephemeral,
      });
    }


    // ==========================================
    // COOLDOWN
    // ==========================================

    const cooldownRestante =
      verificarCooldownMusic(
        guildId,

        interaction.user.id,
      );


    if (
      cooldownRestante >
      0
    ) {
      const segundos =
        Math.ceil(
          cooldownRestante /
          1000,
        );


      return interaction.reply({
        content:
          `⏳ Aguarde **${segundos}s** antes de adicionar outra música.`,

        flags:
          MessageFlags.Ephemeral,
      });
    }

    // ==========================================
    // RESPOSTA DO COMANDO SERÁ PRIVADA
    //
    // O painel público será outra mensagem.
    // ==========================================

    await interaction.deferReply(
      {
        flags:
          MessageFlags.Ephemeral,
      },
    );

    try {
      const consulta =
        interaction.options
          .getString(
            "nome",
          );

      // ========================================
      // BUSCA YOUTUBE
      // ========================================

      const resultado =
        await ytSearch(
          consulta,
        );

      const video =
        resultado.videos?.[0];

      if (!video) {
        return interaction.editReply(
          "❌ Não encontrei essa música no YouTube.",
        );
      }

      // ========================================
      // CONEXÃO EXISTENTE
      // ========================================

      let conexao =
        getVoiceConnection(
          guildId,
        );


      // ========================================
      // BOT ESTÁ EM OUTRA CALL
      // ========================================

      if (
        conexao &&
        conexao.joinConfig
          .channelId !==
          canal.id
      ) {
        return interaction.editReply(
          "❌ O bot já está tocando música em outro canal de voz.",
        );
      }


      // ========================================
      // CONTROLE DA CONEXÃO
      //
      // Precisamos saber se ESTA execução
      // criou a conexão.
      //
      // Assim, se algo der errado, não destruímos
      // uma conexão que já existia antes.
      // ========================================

      let conexaoCriadaAgora =
        false;


      // ========================================
      // ENTRA NA CALL
      // ========================================

      if (!conexao) {
        conexao =
          joinVoiceChannel(
            {
              channelId:
                canal.id,

              guildId,

              adapterCreator:
                interaction
                  .guild
                  .voiceAdapterCreator,

              selfDeaf:
                true,
            },
          );


        conexaoCriadaAgora =
          true;
      }


      // ========================================
      // ESPERA CONEXÃO FICAR PRONTA
      // ========================================

      try {
        await entersState(
          conexao,

          VoiceConnectionStatus
            .Ready,

          30000,
        );
      } catch (
        error
      ) {
        console.error(
          "Erro ao conectar no canal de voz:",
          error,
        );


        // ======================================
        // LIMPA SOMENTE A CONEXÃO QUE ESTA
        // EXECUÇÃO CRIOU
        // ======================================

        if (
          conexaoCriadaAgora &&
          getVoiceConnection(
            guildId,
          ) === conexao
        ) {
          try {
            conexao.destroy();
          } catch (
            erroDestroy
          ) {
            console.error(
              "Erro ao destruir conexão de voz com falha:",
              erroDestroy,
            );
          }
        }


        return interaction.editReply(
          "❌ Não consegui entrar no canal de voz. Verifique minhas permissões e tente novamente.",
        );
      }

      // ========================================
      // CONECTA O PLAYER
      // ========================================

      conexao.subscribe(
        dados.player,
      );

      // ========================================
      // VERIFICA O LIMITE NOVAMENTE
      //
      // Enquanto estávamos pesquisando no YouTube,
      // outras pessoas podem ter adicionado músicas.
      //
      // Esta é a checagem definitiva.
      // ========================================

      if (
        dados.fila.length >=
        LIMITE_FILA
      ) {
        return interaction.editReply(
          `❌ A fila atingiu o limite de **${LIMITE_FILA} músicas** enquanto seu pedido estava sendo processado.`,
        );
      }

      // ========================================
      // ADICIONA À FILA
      // ========================================

      dados.fila.push({
        title:
          video.title,

        url:
          video.url,
      });

      // ========================================
      // PAINEL ÚNICO
      // ========================================

      await garantirPainel(
        interaction,

        dados,

        guildId,
      );

      // ========================================
      // INICIA PLAYER
      //
      // Não esperamos o download terminar
      // para responder ao slash command.
      // ========================================

      tocarProxima(
        guildId,
      ).catch(
        (error) => {
          console.error(
            "Erro ao iniciar reprodução:",
            error,
          );
        },
      );

      // Mostra imediatamente a fila nova.

      await dados
        .atualizarPainel
        ?.();

      // ========================================
      // CONFIRMAÇÃO PRIVADA
      // ========================================

      return interaction.editReply(
        `🎵 **${video.title}** foi adicionada à fila!`,
      );
    } catch (error) {
      console.error(
        "Erro no /music:",
        error,
      );

      return interaction.editReply(
        "❌ Não consegui adicionar essa música.",
      );
    }
  },
};