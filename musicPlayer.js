
require("dotenv").config();

const path = require("path");

// ==================================================
// CAMINHO DO FFMPEG
// ==================================================

const FFMPEG_PATH = path.resolve(
  __dirname,
  "bin",
  "ffmpeg"
);

// Adiciona o FFmpeg ao PATH antes de carregar
// o Discord e o prism-media.
process.env.PATH = `${FFMPEG_PATH}${path.delimiter}${process.env.PATH || ""}`;

const {
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
  getVoiceConnection,
} = require("@discordjs/voice");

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

const execFileAsync =
  promisify(
    execFile,
  );

const YT_DLP_PATH = path.resolve(
  process.env.YT_DLP_PATH || "./bin/yt-dlp.exe"
);

const musicas =
  new Map();


// ==================================================
// LIMPA UMA PASTA TEMPORÁRIA ESPECÍFICA
// ==================================================

async function limparPastaCaminho(
  pasta,
) {
  if (!pasta) {
    return;
  }

  await fs
    .rm(
      pasta,
      {
        recursive:
          true,

        force:
          true,
      },
    )
    .catch(
      () => {},
    );
}


// ==================================================
// LIMPA A PASTA DA MÚSICA ATUAL
// ==================================================

async function limparPastaAtual(
  dados,
) {
  if (!dados.pasta) {
    return;
  }

  const pasta =
    dados.pasta;

  dados.pasta =
    null;

  await limparPastaCaminho(
    pasta,
  );
}


// ==================================================
// CANCELA DOWNLOAD ATUAL
// ==================================================

function cancelarDownloadAtual(
  dados,
) {
  const download =
    dados.downloadAtual;

  if (!download) {
    return false;
  }

  // Remove a referência antes de abortar.
  // Assim uma nova sessão já pode começar.
  dados.downloadAtual =
    null;

  try {
    if (
      !download
        .controller
        .signal
        .aborted
    ) {
      download
        .controller
        .abort();
    }
  } catch (
    error
  ) {
    console.error(
      "Erro ao cancelar download de música:",
      error,
    );
  }

  return true;
}


// ==================================================
// ATUALIZA O PAINEL SEM DERRUBAR O PLAYER
// ==================================================

async function atualizarPainelSeguro(
  dados,
) {
  if (
    typeof dados.atualizarPainel !==
    "function"
  ) {
    return;
  }

  try {
    await dados
      .atualizarPainel();
  } catch (
    error
  ) {
    console.error(
      "Erro ao atualizar painel de música:",
      error,
    );
  }
}


// ==================================================
// PEGA OU CRIA O PLAYER DO SERVIDOR
// ==================================================

function obterPlayer(
  guildId,
) {
  if (
    !musicas.has(
      guildId,
    )
  ) {
    const player =
      createAudioPlayer({
        behaviors: {
          noSubscriber:
            NoSubscriberBehavior
              .Pause,
        },
      });

    const dados = {
      player,

      fila:
        [],

      tocando:
        false,

      baixando:
        false,

      iniciando:
        false,

      atual:
        null,

      // Pasta da música que está
      // sendo usada pelo player.
      pasta:
        null,

      // Informações sobre o download
      // que está ocorrendo agora.
      downloadAtual:
        null,

      // ========================================
      // PAINEL
      // ========================================

      painel:
        null,

      collector:
        null,

      atualizarPainel:
        null,

      // Impede duas chamadas de /music
      // de criarem dois painéis ao mesmo tempo.
      criandoPainel:
        null,

      // ========================================
      // CONTROLE DE SESSÃO
      //
      // STOP incrementa esta versão.
      //
      // Operações antigas ficam proibidas
      // de alterar o novo estado.
      // ========================================

      versao:
        0,
    };


    // ==========================================
    // MÚSICA TERMINOU
    // ==========================================

    player.on(
      AudioPlayerStatus
        .Idle,

      async () => {
        await limparPastaAtual(
          dados,
        );

        dados.tocando =
          false;

        dados.atual =
          null;

        try {
          await tocarProxima(
            guildId,
          );
        } catch (
          error
        ) {
          console.error(
            "Erro ao iniciar próxima música:",
            error,
          );
        }

        await atualizarPainelSeguro(
          dados,
        );
      },
    );


    // ==========================================
    // ERRO NO PLAYER
    // ==========================================

    player.on(
      "error",

      async (
        error,
      ) => {
        console.error(
          "Erro no player:",
          error,
        );

        await limparPastaAtual(
          dados,
        );

        dados.tocando =
          false;

        dados.atual =
          null;

        try {
          await tocarProxima(
            guildId,
          );
        } catch (
          erroProxima
        ) {
          console.error(
            "Erro ao tentar próxima música:",
            erroProxima,
          );
        }

        await atualizarPainelSeguro(
          dados,
        );
      },
    );


    musicas.set(
      guildId,
      dados,
    );
  }

  return musicas.get(
    guildId,
  );
}


// ==================================================
// TOCA A PRÓXIMA MÚSICA
// ==================================================

async function tocarProxima(
  guildId,
) {
  const dados =
    obterPlayer(
      guildId,
    );


  // ==========================================
  // JÁ EXISTE OPERAÇÃO EM ANDAMENTO
  // ==========================================

  if (
    dados.iniciando ||
    dados.tocando ||
    dados.baixando
  ) {
    return;
  }


  // ==========================================
  // FILA VAZIA
  // ==========================================

  if (
    dados.fila.length ===
    0
  ) {
    await atualizarPainelSeguro(
      dados,
    );

    return;
  }


  // ==========================================
  // CONEXÃO DE VOZ
  // ==========================================

  const conexao =
    getVoiceConnection(
      guildId,
    );

  if (!conexao) {
    dados.fila =
      [];

    dados.atual =
      null;

    await atualizarPainelSeguro(
      dados,
    );

    return;
  }


  // ==========================================
  // INICIA PREPARAÇÃO
  // ==========================================

  dados.iniciando =
    true;

  dados.baixando =
    true;

  const musica =
    dados.fila.shift();

  const versaoInicio =
    dados.versao;

  dados.atual =
    musica;


  await atualizarPainelSeguro(
    dados,
  );


  // ==========================================
  // PASTA LOCAL
  //
  // Não usamos dados.pasta durante o download.
  // Isso evita uma sessão antiga apagar os
  // arquivos de uma sessão nova.
  // ==========================================

  let pastaDownload =
    null;


  // ==========================================
  // CONTROLE DE CANCELAMENTO
  // ==========================================

  const controller =
    new AbortController();


  try {
    // ========================================
    // CRIA PASTA TEMPORÁRIA
    // ========================================

    pastaDownload =
      await fs.mkdtemp(
        path.join(
          os.tmpdir(),

          "discord-music-",
        ),
      );


    // ========================================
    // STOP PODE TER SIDO USADO ENQUANTO
    // A PASTA ERA CRIADA
    // ========================================

    if (
      versaoInicio !==
      dados.versao
    ) {
      return;
    }


    // ========================================
    // REGISTRA DOWNLOAD ATUAL
    // ========================================

    dados.downloadAtual = {
      versao:
        versaoInicio,

      controller,

      pasta:
        pastaDownload,
    };


    const arquivo =
      path.join(
        pastaDownload,

        "musica.%(ext)s",
      );


    // ========================================
    // DOWNLOAD
    //
    // Agora usamos "signal".
    //
    // Quando STOP chama controller.abort(),
    // o execFile é cancelado.
    // ========================================

    await execFileAsync(
      YT_DLP_PATH,

      [

        "--ffmpeg-location",
        FFMPEG_PATH,
        
        "--no-warnings",

        "--no-playlist",

        "-f",

        "bestaudio/best",

        "-x",

        "--audio-format",

        "mp3",

        "--audio-quality",

        "5",

        "-o",

        arquivo,

        musica.url,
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

        signal:
          controller.signal,
      },
    );


    // ========================================
    // SESSÃO ANTIGA NÃO PODE CONTINUAR
    // ========================================

    if (
      versaoInicio !==
      dados.versao
    ) {
      return;
    }


    // ========================================
    // PROCURA MP3
    // ========================================

    const arquivos =
      await fs.readdir(
        pastaDownload,
      );

    const nomeArquivo =
      arquivos.find(
        (
          nome,
        ) =>
          nome
            .toLowerCase()
            .endsWith(
              ".mp3",
            ),
      );


    if (!nomeArquivo) {
      throw new Error(
        "Arquivo MP3 não encontrado",
      );
    }


    // ========================================
    // CONFERE NOVAMENTE A SESSÃO
    // ========================================

    if (
      versaoInicio !==
      dados.versao
    ) {
      return;
    }


    const caminho =
      path.join(
        pastaDownload,

        nomeArquivo,
      );


    // ========================================
    // CRIA RECURSO DE ÁUDIO
    // ========================================

    const resource =
      createAudioResource(
        caminho,
      );


    // ========================================
    // DOWNLOAD TERMINOU
    // ========================================

    if (
      dados.downloadAtual
        ?.versao ===
      versaoInicio
    ) {
      dados.downloadAtual =
        null;
    }


    // ========================================
    // A PASTA AGORA PERTENCE À MÚSICA
    // QUE SERÁ TOCADA.
    //
    // O evento Idle apagará depois.
    // ========================================

    dados.pasta =
      pastaDownload;


    // Impede o finally de apagar
    // a pasta que ainda será utilizada.
    pastaDownload =
      null;


    dados.baixando =
      false;

    dados.tocando =
      true;


    // ========================================
    // CONECTA PLAYER
    // ========================================

    conexao.subscribe(
      dados.player,
    );


    // ========================================
    // TOCA
    // ========================================

    dados.player.play(
      resource,
    );


    console.log(
      `Tocando agora: ${musica.title}`,
    );


    await atualizarPainelSeguro(
      dados,
    );
  } catch (
    error
  ) {
    // ========================================
    // CANCELAMENTO PELO STOP
    // NÃO É UM ERRO REAL
    // ========================================

    const cancelado =
      versaoInicio !==
        dados.versao ||

      error?.name ===
        "AbortError" ||

      error?.code ===
        "ABORT_ERR";


    if (!cancelado) {
      console.error(
        "Erro ao baixar música:",
        error,
      );
    }


    // ========================================
    // UMA SESSÃO VELHA NUNCA ALTERA
    // UMA SESSÃO NOVA
    // ========================================

    if (
      versaoInicio ===
      dados.versao
    ) {
      dados.baixando =
        false;

      dados.tocando =
        false;

      dados.atual =
        null;
    }
  } finally {
    // ========================================
    // REMOVE REFERÊNCIA DO DOWNLOAD
    // SOMENTE SE AINDA FOR O MESMO
    // ========================================

    if (
      dados.downloadAtual
        ?.versao ===
      versaoInicio
    ) {
      dados.downloadAtual =
        null;
    }


    // ========================================
    // LIMPA DOWNLOAD ABORTADO OU COM ERRO
    // ========================================

    if (
      pastaDownload
    ) {
      await limparPastaCaminho(
        pastaDownload,
      );
    }


    // ========================================
    // UMA SESSÃO ANTIGA NÃO PODE ALTERAR
    // O "iniciando" DE UMA SESSÃO NOVA
    // ========================================

    if (
      versaoInicio ===
      dados.versao
    ) {
      dados.iniciando =
        false;
    }
  }


  // ==========================================
  // SESSÃO CANCELADA
  // ==========================================

  if (
    versaoInicio !==
    dados.versao
  ) {
    return;
  }


  // ==========================================
  // MÚSICA FALHOU
  //
  // TENTA A PRÓXIMA DA FILA.
  // ==========================================

  if (
    !dados.tocando &&
    !dados.baixando &&
    dados.fila.length >
      0
  ) {
    return tocarProxima(
      guildId,
    );
  }


  await atualizarPainelSeguro(
    dados,
  );
}


// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  obterPlayer,

  tocarProxima,

  cancelarDownloadAtual,

  musicas,
};
