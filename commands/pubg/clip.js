const {
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  MessageFlags,
} = require("discord.js");

const {
  fetchComTimeout,
} = require("../../utils/fetchComTimeout");

const {
  tentarIniciarClip,
  finalizarClip,
} = require("../../utils/pubgClipLimiter");

const {
  execFile,
} = require("child_process");

const {
  promisify,
} = require("util");

const fs =
  require("fs/promises");

const os =
  require("os");

const path =
  require("path");

const execFileAsync =
  promisify(execFile);


// ==================================================
// TRANSFORMA DATA EM TIMESTAMP DO DISCORD
//
// O Discord mostra a data/hora de acordo com
// a configuração de horário de cada usuário.
// ==================================================

function criarTimestampDiscord(
  data,
) {
  const timestamp =
    new Date(
      data,
    ).getTime();

  if (
    !Number.isFinite(
      timestamp,
    )
  ) {
    return null;
  }

  return Math.floor(
    timestamp / 1000,
  );
}


// ==================================================
// COMANDO
// ==================================================

module.exports = {
  data:
    new SlashCommandBuilder()

      .setName(
        "pubg-clip",
      )

      .setDescription(
        "Encontra quem matou você e envia o clipe",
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


  async execute(
    interaction,
  ) {
    const nick =
      interaction.options
        .getString(
          "nick",
        );

    const apiKey =
      process.env
        .PUBG_API_KEY;

    const guildId =
      interaction.guildId;

    const userId =
      interaction.user.id;


    // ==================================================
    // API KEY
    //
    // Verifica antes de ocupar uma vaga
    // do processador de clipes.
    // ==================================================

    if (!apiKey) {
      return interaction.reply({
        content:
          "❌ A chave da API do PUBG não está configurada.",

        flags:
          MessageFlags.Ephemeral,
      });
    }


    // ==================================================
    // LIMITADOR DE PROCESSAMENTO
    //
    // Controla:
    //
    // - cooldown por usuário
    // - um clipe por servidor
    // - limite global
    // ==================================================

    const limite =
      tentarIniciarClip(
        guildId,
        userId,
      );


    // ==================================================
    // NÃO CONSEGUIU RESERVAR VAGA
    // ==================================================

    if (
      !limite.permitido
    ) {
      // ==========================================
      // COOLDOWN DO USUÁRIO
      // ==========================================

      if (
        limite.motivo ===
        "cooldown"
      ) {
        return interaction.reply({
          content:
            `⏳ Aguarde **${limite.restante} segundos** antes de procurar outro clipe.`,

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // SERVIDOR JÁ PROCESSANDO
      // ==========================================

      if (
        limite.motivo ===
        "guild_busy"
      ) {
        return interaction.reply({
          content:
            "🎬 Já existe um clipe sendo preparado neste servidor. Aguarde ele terminar.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // LIMITE GLOBAL
      // ==========================================

      if (
        limite.motivo ===
        "global_busy"
      ) {
        return interaction.reply({
          content:
            "⚙️ O bot já está processando o número máximo de clipes no momento. Tente novamente em alguns instantes.",

          flags:
            MessageFlags.Ephemeral,
        });
      }


      // ==========================================
      // FALLBACK
      // ==========================================

      return interaction.reply({
        content:
          "❌ Não foi possível iniciar a busca do clipe.",

        flags:
          MessageFlags.Ephemeral,
      });
    }


    // ==================================================
    // DEFER
    //
    // Se não conseguirmos responder ao Discord,
    // devolvemos a vaga imediatamente.
    // ==================================================

    try {
      await interaction
        .deferReply();
    } catch (
      error
    ) {
      finalizarClip(
        guildId,
      );

      throw error;
    }


    // ==================================================
    // VARIÁVEIS QUE PRECISAM EXISTIR
    // TAMBÉM NO CATCH / FINALLY
    // ==================================================

    let pastaTemp =
      null;

    let informacoesClipe =
      null;

    let linkTwitch =
      null;


    try {
      // ========================================
      // INÍCIO DA BUSCA
      // ========================================

      await interaction.editReply(
        `🔎 Procurando o jogador **${nick}** e verificando gravações recentes...`,
      );


      // ========================================
      // BUSCAR JOGADOR NA API OFICIAL
      // ========================================

      const resposta =
        await fetchComTimeout(
          `https://api.pubg.com/shards/steam/players?filter[playerNames]=${encodeURIComponent(
            nick,
          )}`,

          {
            headers: {
              Authorization:
                `Bearer ${apiKey}`,

              Accept:
                "application/vnd.api+json",
            },
          },
        );


      // ========================================
      // ERRO DA API
      // ========================================

      if (!resposta.ok) {
        if (
          resposta.status ===
          404
        ) {
          return interaction.editReply(
            `❌ Jogador **${nick}** não encontrado na Steam.`,
          );
        }

        return interaction.editReply(
          `❌ Não foi possível procurar **${nick}** na API do PUBG.`,
        );
      }


      const dados =
        await resposta.json();


      // ========================================
      // JOGADOR NÃO ENCONTRADO
      // ========================================

      if (
        !dados.data?.length
      ) {
        return interaction.editReply(
          `❌ Jogador **${nick}** não encontrado.`,
        );
      }


      // ========================================
      // DADOS DO JOGADOR
      // ========================================

      const jogador =
        dados.data[0];

      const nomeReal =
        jogador.attributes.name;

      const accountId =
        jogador.id;


      // ========================================
      // JOGADOR ENCONTRADO
      // ========================================

      await interaction.editReply(
        `✅ Jogador encontrado: **${nomeReal}**\n` +
          "🔎 Procurando a morte mais recente com gravação disponível...",
      );


      // ========================================
      // CONSULTAR PUBG REPORT
      // ========================================

      const respostaReport =
        await fetchComTimeout(
          `https://api.pubg.report/v1/players/${accountId}/streams`,
        );


      // ========================================
      // PUBG REPORT FALHOU
      // ========================================

      if (
        !respostaReport.ok
      ) {
        return interaction.editReply(
          `❌ O PUBG Report não respondeu enquanto eu procurava clipes de **${nomeReal}**.\n` +
            "Tente novamente mais tarde.",
        );
      }


      const dadosReport =
        await respostaReport
          .json();


      // ========================================
      // JUNTA TODOS OS EVENTOS
      // ========================================

      const eventos =
        Object.values(
          dadosReport,
        ).flat();


      // ========================================
      // FILTRA SOMENTE:
      //
      // - morte
      // - jogador pesquisado é a vítima
      // - existe VOD
      // - existe horário no VOD
      // ========================================

      const mortes =
        eventos.filter(
          (evento) =>
            evento.Event ===
              "LogPlayerDeath" &&

            evento.Victim
              ?.toLowerCase() ===
              nomeReal
                .toLowerCase() &&

            evento.VideoID &&

            evento.TimeDiff,
        );


      // ========================================
      // NENHUMA MORTE COM VÍDEO
      // ========================================

      if (
        mortes.length ===
        0
      ) {
        return interaction.editReply(
          `❌ Nenhuma morte com gravação encontrada para **${nomeReal}**.`,
        );
      }


      // ========================================
      // MAIS RECENTE PRIMEIRO
      // ========================================

      mortes.sort(
        (
          a,
          b,
        ) =>
          new Date(
            b.TimeEvent,
          ) -
          new Date(
            a.TimeEvent,
          ),
      );


      // ========================================
      // MORTE MAIS RECENTE
      // ========================================

      const ultimaMorte =
        mortes[0];


      // ========================================
      // ID DO VOD
      //
      // Alguns IDs podem vir começando com "v".
      // ========================================

      const videoId =
        String(
          ultimaMorte.VideoID,
        ).replace(
          /^v/,
          "",
        );


      // ========================================
      // HORÁRIO NO VOD
      //
      // Exemplo:
      //
      // 01:24:56
      // ========================================

      const partesTempo =
        String(
          ultimaMorte.TimeDiff,
        )

          .split(
            ":",
          )

          .map(
            Number,
          );


      // ========================================
      // VALIDA HORÁRIO
      // ========================================

      if (
        partesTempo.length !==
          3 ||

        partesTempo.some(
          (numero) =>
            !Number.isFinite(
              numero,
            ),
        )
      ) {
        return interaction.editReply(
          "❌ Não consegui interpretar o horário da gravação.",
        );
      }


      const [
        horas,
        minutos,
        segundos,
      ] =
        partesTempo;


      // ========================================
      // CONVERTE PARA SEGUNDOS
      // ========================================

      const segundosTotais =
        horas * 3600 +
        minutos * 60 +
        segundos;


      // ========================================
      // LINK DIRETO DA TWITCH
      // NO MOMENTO DA MORTE
      // ========================================

      linkTwitch =
        `https://www.twitch.tv/videos/${videoId}` +
        `?t=${horas}h${minutos}m${segundos}s`;


      // ========================================
      // RECORTE
      //
      // 15 segundos antes
      // 30 segundos depois
      //
      // Total aproximado:
      // 45 segundos
      // ========================================

      const inicio =
        Math.max(
          0,

          segundosTotais -
            15,
        );

      const fim =
        segundosTotais +
        30;


      // ========================================
      // DATA/HORA DA MORTE
      // ========================================

      const timestampEvento =
        criarTimestampDiscord(
          ultimaMorte.TimeEvent,
        );


      const dataHoraTexto =
        timestampEvento

          ? `<t:${timestampEvento}:F>`

          : ultimaMorte.TimeEvent ||
            "Não informada";


      // ========================================
      // QUEM MATOU
      // ========================================

      const assassino =
        ultimaMorte.Killer ||
        "Desconhecido";


      // ========================================
      // INFORMAÇÕES FIXAS
      //
      // A PARTIR DAQUI ELAS NÃO SOMEM MAIS,
      // MESMO SE A MENSAGEM FOR EDITADA.
      // ========================================

      informacoesClipe =
        `**Jogador procurado:** ${nomeReal}\n` +

        `**Quem matou:** ${assassino}\n` +

        `**Momento no VOD:** ${ultimaMorte.TimeDiff}\n` +

        `**Data/hora da morte:** ${dataHoraTexto}`;


      // ========================================
      // CLIPE ENCONTRADO
      // ========================================

      await interaction.editReply(
        `🎯 **Clipe encontrado!**\n\n` +

          `${informacoesClipe}\n\n` +

          "⌛ Baixando e preparando o clipe...",
      );


      // ========================================
      // PASTA TEMPORÁRIA
      // ========================================

      pastaTemp =
        await fs.mkdtemp(
          path.join(
            os.tmpdir(),

            "pubg-clip-",
          ),
        );


      // ========================================
      // ARQUIVO DE SAÍDA
      // ========================================

      const arquivoSaida =
        path.join(
          pastaTemp,

          "clip.mp4",
        );


      // ========================================
      // DOWNLOAD COM YT-DLP
      // ========================================

      await execFileAsync(
        "yt-dlp",

        [
          "--no-warnings",

          "--no-progress",

          "--force-overwrites",


          // ====================================
          // BAIXA SOMENTE O TRECHO DESEJADO
          // ====================================

          "--download-sections",

          `*${inicio}-${fim}`,


          // ====================================
          // MELHORA O CORTE
          // ====================================

          "--force-keyframes-at-cuts",


          // ====================================
          // MELHOR VÍDEO + ÁUDIO
          // ====================================

          "-f",

          "bv*+ba/b",


          // ====================================
          // MP4
          // ====================================

          "--merge-output-format",

          "mp4",


          // ====================================
          // SAÍDA
          // ====================================

          "-o",

          arquivoSaida,


          // ====================================
          // VOD
          // ====================================

          linkTwitch,
        ],

        {
          timeout:
            300000,

          windowsHide:
            true,

          maxBuffer:
            10 *
            1024 *
            1024,
        },
      );


      // ========================================
      // PROCURA O ARQUIVO MP4
      // ========================================

      let arquivos;

      try {
        arquivos =
          await fs.readdir(
            pastaTemp,
          );
      } catch {
        arquivos =
          [];
      }


      const arquivoVideo =
        arquivos.find(
          (nome) =>
            nome
              .toLowerCase()
              .endsWith(
                ".mp4",
              ),
        );


      // ========================================
      // NÃO GEROU MP4
      //
      // MANTÉM TODAS AS INFORMAÇÕES.
      // ========================================

      if (
        !arquivoVideo
      ) {
        return interaction.editReply(
          `❌ **O clipe foi encontrado, mas não consegui gerar o arquivo de vídeo.**\n\n` +

            `${informacoesClipe}\n\n` +

            `▶️ **Assista pela Twitch:** ${linkTwitch}`,
        );
      }


      // ========================================
      // CAMINHO REAL DO VÍDEO
      // ========================================

      const caminhoVideo =
        path.join(
          pastaTemp,

          arquivoVideo,
        );


      // ========================================
      // TAMANHO DO ARQUIVO
      // ========================================

      const estatisticas =
        await fs.stat(
          caminhoVideo,
        );


      // ========================================
      // ARQUIVO VAZIO
      // ========================================

      if (
        estatisticas.size ===
        0
      ) {
        return interaction.editReply(
          `❌ **O clipe foi encontrado, mas o arquivo baixado veio vazio.**\n\n` +

            `${informacoesClipe}\n\n` +

            `▶️ **Assista pela Twitch:** ${linkTwitch}`,
        );
      }


      // ========================================
      // LIMITE DINÂMICO DE ANEXO DO DISCORD
      // ========================================

      const limiteArquivo =
        interaction
          .attachmentSizeLimit;


      // ========================================
      // CONVERTE PARA MB
      // ========================================

      const limiteMB =
        (
          limiteArquivo /
          (
            1024 *
            1024
          )
        ).toFixed(
          1,
        );


      // ========================================
      // ARQUIVO MAIOR QUE O LIMITE
      // ========================================

      if (
        estatisticas.size >
        limiteArquivo
      ) {
        return interaction.editReply(
          `⚠️ **O clipe foi encontrado, mas ficou maior que o limite permitido nesta conversa.**\n\n` +

            `${informacoesClipe}\n\n` +

            `**Limite atual:** ${limiteMB} MB\n\n` +

            `▶️ **Assista pela Twitch:** ${linkTwitch}`,
        );
      }


      // ========================================
      // EMBED FINAL
      // ========================================

      const embed =
        new EmbedBuilder()

          .setTitle(
            "🎯 Último streamer que matou você",
          )

          .setColor(
            "#9146FF",
          )

          .setDescription(
            `**Jogador procurado:** ${nomeReal}\n` +

              `**Quem matou:** ${assassino}\n` +

              `**Mapa:** ${
                ultimaMorte.Map ||
                "Desconhecido"
              }\n` +

              `**Modo:** ${
                ultimaMorte.Mode ||
                "Desconhecido"
              }\n\n` +

              `[▶ Assistir à gravação original na Twitch](${linkTwitch})`,
          )

          .addFields(
            {
              name:
                "⏱️ Momento no VOD",

              value:
                String(
                  ultimaMorte.TimeDiff,
                ),

              inline:
                true,
            },

            {
              name:
                "🕒 Data/hora da morte",

              value:
                dataHoraTexto,

              inline:
                true,
            },

            {
              name:
                "🎮 Partida",

              value:
                String(
                  ultimaMorte.MatchID ||
                    "Desconhecida",
                ),

              inline:
                false,
            },
          )

          .setFooter({
            text:
              "Dados fornecidos pelo PUBG Report",
          })

          .setTimestamp();


      // ========================================
      // ANEXO
      // ========================================

      const attachment =
        new AttachmentBuilder(
          caminhoVideo,

          {
            name:
              "pubg-clip.mp4",
          },
        );


      // ========================================
      // RESPOSTA FINAL
      // ========================================

      await interaction.editReply({
        content:
          "🎬 **Aqui está o clipe encontrado!**",

        embeds: [
          embed,
        ],

        files: [
          attachment,
        ],
      });
    } catch (
      error
    ) {
      console.error(
        "Erro no /pubg-clip:",
        error,
      );


      // ========================================
      // ERRO DEPOIS QUE O CLIPE
      // JÁ FOI ENCONTRADO
      //
      // MANTÉM AS INFORMAÇÕES.
      // ========================================

      if (
        informacoesClipe &&
        linkTwitch
      ) {
        return interaction.editReply(
          `❌ **O clipe foi encontrado, mas ocorreu um erro ao preparar o vídeo.**\n\n` +

            `${informacoesClipe}\n\n` +

            `▶️ **Assista pela Twitch:** ${linkTwitch}`,
        );
      }


      // ========================================
      // ERRO ANTES DE LOCALIZAR O CLIPE
      // ========================================

      const mensagem =
        error.code ===
          "ENOENT"

          ? "❌ Não encontrei o yt-dlp ou o FFmpeg. Confira se estão instalados e adicionados ao PATH do Windows."

          : "❌ Não consegui procurar ou preparar o clipe. Tente novamente.";


      return interaction.editReply(
        mensagem,
      );
    } finally {
      // ========================================
      // REMOVE ARQUIVOS TEMPORÁRIOS
      // ========================================

      if (
        pastaTemp
      ) {
        await fs
          .rm(
            pastaTemp,

            {
              recursive:
                true,

              force:
                true,
            },
          )

          .catch(
            (
              error,
            ) => {
              console.error(
                "Erro ao limpar pasta temporária do PUBG Clip:",
                error,
              );
            },
          );
      }


      // ========================================
      // LIBERA A VAGA DO LIMITADOR
      //
      // Isso acontece:
      //
      // - se funcionar
      // - se PUBG API falhar
      // - se PUBG Report falhar
      // - se yt-dlp falhar
      // - se FFmpeg falhar
      // - se houver qualquer return dentro do try
      // ========================================

      finalizarClip(
        guildId,
      );
    }
  },
};