require("dotenv").config();

const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { execFile } = require("node:child_process");

const FFMPEG_PATH = path.resolve(__dirname, "bin", "ffmpeg");
process.env.PATH = `${FFMPEG_PATH}${path.delimiter}${process.env.PATH || ""}`;
const YT_DLP_PATH = path.resolve(process.env.YT_DLP_PATH ||
  (process.platform === "win32" ? "./bin/yt-dlp.exe" : "./bin/yt-dlp"));

const {
  createAudioPlayer, createAudioResource, AudioPlayerStatus,
  NoSubscriberBehavior, getVoiceConnection, VoiceConnectionStatus,
} = require("@discordjs/voice");

const LIMITE_DOWNLOADS = 2;
const LIMITE_ESPERA = 32;
const INATIVIDADE_MS = 5 * 60_000;
const RECONECTAR_MS = 15_000;
const TIMEOUT_DOWNLOAD_MS = 300_000;
const LIMITE_DURACAO_SEG = 30 * 60;
const LIMITE_ARQUIVO = 100 * 1024 * 1024;
const musicas = new Map();
let downloadsAtivos = 0;
const espera = [];
const operacoesMusicais = new Set();
let encerrandoMusicas = false;

function acompanharOperacao(tarefa) {
  operacoesMusicais.add(tarefa);
  const remover = () => operacoesMusicais.delete(tarefa);
  tarefa.then(remover, remover);
  return tarefa;
}

function erroCancelamento() {
  return Object.assign(new Error("Operação cancelada"), { name: "AbortError" });
}

// FIFO global. O slot só é liberado quando o processo fecha, inclusive no STOP.
function reservarDownload(signal) {
  if (signal.aborted) return Promise.reject(erroCancelamento());
  return new Promise((resolve, reject) => {
    const pedido = {
      liberarListener() { signal.removeEventListener("abort", cancelar); },
      iniciar() {
        pedido.liberarListener();
        downloadsAtivos++;
        let liberado = false;
        resolve(() => {
          if (liberado) return;
          liberado = true;
          downloadsAtivos--;
          while (downloadsAtivos < LIMITE_DOWNLOADS && espera.length) {
            espera.shift().iniciar();
          }
        });
      },
    };
    function cancelar() {
      const i = espera.indexOf(pedido);
      if (i >= 0) espera.splice(i, 1);
      pedido.liberarListener();
      reject(erroCancelamento());
    }
    if (downloadsAtivos < LIMITE_DOWNLOADS) return pedido.iniciar();
    if (espera.length >= LIMITE_ESPERA) return reject(new Error("Fila global de downloads cheia"));
    espera.push(pedido);
    signal.addEventListener("abort", cancelar, { once: true });
  });
}

// Não usamos a rejeição imediata de execFile com AbortSignal para liberar
// a vaga: aguardamos 'close', para não contar um processo ainda vivo como livre.
function executarDownload(args, signal) {
  if (signal.aborted) return Promise.reject(erroCancelamento());
  return new Promise((resolve, reject) => {
    let erro = null;
    let fechado = false;
    let forcado;
    let watchdog;
    const filho = execFile(YT_DLP_PATH, args, {
      timeout: TIMEOUT_DOWNLOAD_MS, windowsHide: true, maxBuffer: 10 * 1024 * 1024,
    }, error => { if (error) erro = error; });
    function cancelar() {
      if (fechado) return;
      try { filho.kill(); } catch (error) { erro = error; }
      if (!fechado && !forcado) {
        forcado = setTimeout(() => {
          try { if (!fechado) filho.kill("SIGKILL"); } catch {}
        }, 3000);
        forcado.unref?.();
      }
    }
    filho.once("error", error => { erro = error; });
    filho.once("close", (code, sinal) => {
      fechado = true;
      clearTimeout(forcado);
      clearTimeout(watchdog);
      signal.removeEventListener("abort", cancelar);
      if (signal.aborted) reject(erroCancelamento());
      else if (erro || code !== 0) reject(erro || new Error(`yt-dlp terminou: ${code ?? sinal}`));
      else resolve();
    });
    watchdog = setTimeout(() => {
      erro = new Error("Tempo limite de download excedido");
      cancelar();
    }, TIMEOUT_DOWNLOAD_MS);
    watchdog.unref?.();
    signal.addEventListener("abort", cancelar, { once: true });
    if (signal.aborted) cancelar();
  });
}

async function limparPasta(pasta) {
  if (!pasta) return;
  try {
    await fs.rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.warn("Não foi possível limpar a pasta de música:", error.code ?? error.name);
  }
}

function sessaoAtiva(dados) {
  return Boolean(dados && !dados.encerrado && musicas.get(dados.guildId) === dados);
}

async function atualizarPainelSeguro(dados) {
  if (!sessaoAtiva(dados)) return;
  try { await dados.atualizarPainel?.(); }
  catch (error) { console.warn("Erro ao atualizar painel de música:", error.code ?? error.name); }
}

function limparTimer(dados, chave) {
  clearTimeout(dados[chave]);
  dados[chave] = null;
}

// Uma sessão vazia fica disponível por cinco minutos; não encerra músicas pausadas.
function atualizarInatividade(dados) {
  if (!sessaoAtiva(dados)) return;
  if (dados.faixa || dados.fila.length || dados.pedidos || dados.conectando || dados.limpando) {
    limparTimer(dados, "timerInatividade");
    return;
  }
  if (dados.timerInatividade) return;
  dados.timerInatividade = setTimeout(() => {
    dados.timerInatividade = null;
    if (sessaoAtiva(dados) && !dados.faixa && !dados.fila.length && !dados.pedidos && !dados.conectando && !dados.limpando) {
      void encerrarSessao(dados, "inatividade");
    }
  }, INATIVIDADE_MS);
  dados.timerInatividade.unref?.();
}

function cancelarDownloadAtual(dados) {
  const faixa = dados.downloadAtual;
  if (!faixa) return false;
  faixa.controller.abort();
  return true;
}

function destruirRecurso(resource) {
  try { resource?.playStream?.destroy(); } catch {}
}

// Captura a pasta e o recurso da faixa exata; nenhum await pode limpar outra faixa.
function finalizarFaixa(dados, faixa) {
  if (!sessaoAtiva(dados) || dados.faixa !== faixa || !faixa.resource) return;
  dados.faixa = null;
  dados.atual = null;
  dados.pasta = null;
  dados.tocando = false;
  dados.baixando = false;
  dados.iniciando = false;
  dados.limpando = true;
  destruirRecurso(faixa.resource);
  void acompanharOperacao(limparPasta(faixa.pasta).then(() => {
    if (!sessaoAtiva(dados)) return;
    dados.limpando = false;
    void tocarProxima(dados.guildId, dados);
  }));
}

function obterPlayer(guildId) {
  if (encerrandoMusicas) throw new Error("Player em encerramento");
  if (musicas.has(guildId)) return musicas.get(guildId);
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
  const dados = {
    guildId, player, fila: [], atual: null, pasta: null, faixa: null,
    tocando: false, baixando: false, iniciando: false, aguardandoDownload: false,
    limpando: false, downloadAtual: null, versao: 0, encerrado: false,
    controller: new AbortController(), pedidos: 0, conectando: null,
    conexao: null, removerListeners: null, timerInatividade: null, timerReconexao: null,
    painel: null, collector: null, atualizarPainel: null, criandoPainel: null,
    fecharPainel: null, operacaoPainel: Promise.resolve(),
  };
  player.on(AudioPlayerStatus.Idle, oldState => {
    const faixa = dados.faixa;
    if (faixa?.resource && oldState?.resource === faixa.resource) finalizarFaixa(dados, faixa);
  });
  player.on("error", error => {
    const faixa = dados.faixa;
    if (!sessaoAtiva(dados) || !faixa?.resource || error.resource !== faixa.resource) return;
    console.error("Erro no player:", error.message);
    finalizarFaixa(dados, faixa);
  });
  musicas.set(guildId, dados);
  atualizarInatividade(dados);
  return dados;
}

function vincularConexao(dados, conexao) {
  if (!sessaoAtiva(dados)) return false;
  if (dados.conexao === conexao) return true;
  dados.removerListeners?.();
  limparTimer(dados, "timerReconexao");
  dados.conexao = conexao;
  let jaPronta = conexao.state.status === VoiceConnectionStatus.Ready;
  function mudou(_, estado) {
    if (!sessaoAtiva(dados) || dados.conexao !== conexao) return;
    if (estado.status === VoiceConnectionStatus.Destroyed) {
      void encerrarSessao(dados, "conexao encerrada");
    } else if (estado.status === VoiceConnectionStatus.Ready) {
      jaPronta = true;
      limparTimer(dados, "timerReconexao");
      if (dados.fila.length) void tocarProxima(dados.guildId, dados);
    } else if (jaPronta && !dados.timerReconexao) {
      dados.timerReconexao = setTimeout(() => {
        dados.timerReconexao = null;
        if (sessaoAtiva(dados) && dados.conexao === conexao && conexao.state.status !== VoiceConnectionStatus.Ready) {
          void encerrarSessao(dados, "conexao perdida");
        }
      }, RECONECTAR_MS);
      dados.timerReconexao.unref?.();
    }
  }
  function erro(error) { console.warn("Erro na conexão de voz:", error.message); }
  conexao.on("stateChange", mudou);
  conexao.on("error", erro);
  dados.removerListeners = () => {
    conexao.off("stateChange", mudou);
    // Mantém o listener de erro até o objeto da conexão ser descartado.
    // Um erro tardio de um transporte encerrado não deve derrubar o Node.
  };
  return true;
}

// Invalida e retira a sessão do Map antes de qualquer operação assíncrona.
// Uma nova sessão possui outro player, outro painel e outros arquivos.
function encerrarSessao(dados, motivo = "stop") {
  return acompanharOperacao(encerrarSessaoInterna(dados, motivo));
}

async function encerrarSessaoInterna(dados, motivo) {
  if (!sessaoAtiva(dados)) return;
  dados.encerrado = true;
  dados.versao++;
  musicas.delete(dados.guildId);
  limparTimer(dados, "timerInatividade");
  limparTimer(dados, "timerReconexao");
  dados.controller.abort();
  cancelarDownloadAtual(dados);
  const faixa = dados.faixa;
  dados.faixa = null;
  dados.downloadAtual = null;
  dados.fila = [];
  dados.atual = null;
  dados.pasta = null;
  dados.tocando = dados.baixando = dados.iniciando = dados.aguardandoDownload = false;
  dados.removerListeners?.();
  dados.removerListeners = null;
  const conexao = dados.conexao;
  dados.conexao = null;
  try { dados.player.stop(true); } catch (error) { console.warn("Erro ao parar player:", error.message); }
  destruirRecurso(faixa?.resource);
  try {
    if (conexao && getVoiceConnection(dados.guildId) === conexao && conexao.state.status !== VoiceConnectionStatus.Destroyed) conexao.destroy();
  } catch (error) { console.warn("Erro ao encerrar conexão:", error.message); }
  const painel = Promise.resolve().then(() => dados.fecharPainel?.(motivo)).catch(error => {
    console.warn("Erro ao desativar painel:", error.code ?? error.name);
  });
  // O download ainda em execução é responsável pela própria pasta e pelo slot.
  if (faixa?.resource) await limparPasta(faixa.pasta);
  await painel;
}

function tocarProxima(guildId, dados = musicas.get(guildId)) {
  return acompanharOperacao(tocarProximaInterna(guildId, dados));
}

async function tocarProximaInterna(guildId, dados) {
  if (!sessaoAtiva(dados) || dados.faixa || dados.limpando) return;
  if (!dados.fila.length) {
    atualizarInatividade(dados);
    void atualizarPainelSeguro(dados);
    return;
  }
  const conexao = dados.conexao;
  if (!conexao || getVoiceConnection(guildId) !== conexao || conexao.state.status === VoiceConnectionStatus.Destroyed) {
    await encerrarSessao(dados, "conexao perdida");
    return;
  }
  if (conexao.state.status !== VoiceConnectionStatus.Ready) return;
  const musica = dados.fila.shift();
  const faixa = { controller: new AbortController(), pasta: null, resource: null };
  dados.faixa = dados.downloadAtual = faixa;
  dados.atual = musica;
  dados.iniciando = dados.baixando = dados.aguardandoDownload = true;
  atualizarInatividade(dados);
  void atualizarPainelSeguro(dados);
  const ativa = () => sessaoAtiva(dados) && dados.faixa === faixa && !faixa.controller.signal.aborted;
  let liberar, pasta, transferida = false;
  try {
    liberar = await reservarDownload(faixa.controller.signal);
    if (!ativa()) return;
    dados.aguardandoDownload = false;
    void atualizarPainelSeguro(dados);
    pasta = await fs.mkdtemp(path.join(os.tmpdir(), "discord-music-"));
    if (!ativa()) return;
    await executarDownload([
      "--ffmpeg-location", FFMPEG_PATH, "--no-warnings", "--no-playlist",
      "--match-filter", `duration <= ${LIMITE_DURACAO_SEG} & !is_live`,
      "--max-filesize", "100M", "-f", "bestaudio/best", "-x",
      "--audio-format", "mp3", "--audio-quality", "5", "-o",
      path.join(pasta, "musica.%(ext)s"), "--", musica.url,
    ], faixa.controller.signal);
    liberar(); liberar = null;
    if (!ativa()) return;
    const arquivos = await fs.readdir(pasta);
    const nome = arquivos.find(n => n.toLowerCase().endsWith(".mp3"));
    if (!nome) throw new Error("Arquivo MP3 não encontrado");
    const arquivo = path.join(pasta, nome);
    const stat = await fs.stat(arquivo);
    if (!stat.isFile() || stat.size <= 0 || stat.size > LIMITE_ARQUIVO) throw new Error("Arquivo de áudio inválido ou acima do limite");
    if (!ativa()) return;
    if (getVoiceConnection(guildId) !== conexao || dados.conexao !== conexao || conexao.state.status === VoiceConnectionStatus.Destroyed) {
      void encerrarSessao(dados, "conexao perdida");
      return;
    }
    const resource = createAudioResource(arquivo);
    faixa.resource = resource;
    faixa.pasta = pasta;
    dados.pasta = pasta;
    dados.downloadAtual = null;
    dados.iniciando = dados.baixando = dados.aguardandoDownload = false;
    dados.tocando = true;
    conexao.subscribe(dados.player);
    dados.player.play(resource);
    transferida = true;
    dados.ultimoErro = null;
    console.log(`Tocando agora: ${musica.title}`);
    void atualizarPainelSeguro(dados);
  } catch (error) {
    if (ativa()) {
      console.warn("Erro ao preparar música:", error.message);
      dados.ultimoErro = "Não consegui preparar a última música.";
    }
    if (!transferida) destruirRecurso(faixa.resource);
  } finally {
    liberar?.();
    if (!transferida) {
      // Mantém a faixa ocupada até concluir a limpeza. O STOP pode criar uma sessão nova.
      await limparPasta(pasta);
      if (sessaoAtiva(dados) && dados.faixa === faixa) {
        dados.faixa = dados.downloadAtual = dados.atual = dados.pasta = null;
        dados.tocando = dados.baixando = dados.iniciando = dados.aguardandoDownload = false;
        void tocarProxima(guildId, dados);
      }
    }
  }
}

// Inclui operações de sessões já retiradas do Map por um STOP anterior.
async function encerrarMusicas() {
  encerrandoMusicas = true;
  await Promise.allSettled([...musicas.values()].map(dados => encerrarSessao(dados, "encerramento")));
  while (operacoesMusicais.size) await Promise.allSettled([...operacoesMusicais]);
}

module.exports = {
  encerrarMusicas,
  obterPlayer, tocarProxima, cancelarDownloadAtual, musicas, sessaoAtiva,
  encerrarSessao, vincularConexao, atualizarInatividade, LIMITE_DURACAO_SEG,
};
