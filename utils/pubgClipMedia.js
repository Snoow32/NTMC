const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const MiB = 1024 * 1024;
const LIMITE_DISCO = 96 * MiB;
const LIMITE_ANEXO = 24 * MiB;
const TIMEOUT_MIDIA = 300_000;

// Mesma configuração da Etapa 04 (sem depender da ordem de carregamento do player).
function caminhosMidia(env = process.env, plataforma = process.platform, raiz = path.resolve(__dirname, "..")) {
  const sufixo = plataforma === "win32" ? ".exe" : "";
  const ffmpegDir = path.join(raiz, "bin", "ffmpeg");
  return {
    ytDlp: path.resolve(env.YT_DLP_PATH || path.join(raiz, "bin", `yt-dlp${sufixo}`)),
    ffmpegDir,
    ffmpeg: path.join(ffmpegDir, `ffmpeg${sufixo}`),
    ffprobe: path.join(ffmpegDir, `ffprobe${sufixo}`),
  };
}

function erroMidia(codigo) { return Object.assign(new Error(codigo), { code: codigo }); }

function limiteAnexo(valor) {
  // Limite conservador se a interação não informar o tamanho permitido.
  return Math.min(LIMITE_ANEXO, Number.isSafeInteger(valor) && valor > 0 ? valor : 8 * MiB);
}

// Sem shell. Nunca devolve stdout/stderr brutos de ferramentas externas em erros.
// Aguarda close antes de liberar a reserva; no Windows tenta encerrar a árvore.
function executarProcesso(bin, args, { signal, capturar = false } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason ?? erroMidia("CANCELADO"));
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    let filho, erro, fechado = false, matando = false, arvore = null;
    let timerArvore, arvorePendente = false, codigoSaida;
    let tamanho = 0;
    const blocos = [];
    function concluir() {
      if (!fechado || arvorePendente) return;
      signal?.removeEventListener("abort", cancelar);
      if (erro) reject(erro);
      else if (codigoSaida !== 0) reject(erroMidia("PROCESSO_FALHOU"));
      else resolve(Buffer.concat(blocos).toString("utf8"));
    }
    function matarFilho() { try { filho.kill("SIGKILL"); } catch {} }
    function terminarArvore() {
      if (!arvorePendente) return;
      arvorePendente = false;
      clearTimeout(timerArvore);
      if (!fechado) matarFilho();
      concluir();
    }
    function matar() {
      if (fechado || matando) return;
      matando = true;
      if (!filho.pid) { matarFilho(); return; }
      if (!windows) {
        try { process.kill(-filho.pid, "SIGKILL"); } catch { matarFilho(); }
        return;
      }
      try {
        arvore = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"),
          ["/PID", String(filho.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", shell: false });
        arvorePendente = true;
        arvore.once("error", terminarArvore);
        arvore.once("close", terminarArvore);
        timerArvore = setTimeout(() => { try { arvore.kill(); } catch {} matarFilho(); terminarArvore(); }, 5000);
        timerArvore.unref?.();
      } catch { matarFilho(); }
    }
    function cancelar() { erro ??= signal.reason ?? erroMidia("CANCELADO"); matar(); }
    try {
      filho = spawn(bin, args, { windowsHide: true, shell: false, detached: !windows,
        stdio: ["ignore", capturar ? "pipe" : "ignore", "ignore"] });
    } catch (e) { reject(e); return; }
    filho.stdout?.on("data", bloco => {
      if (erro) return;
      tamanho += bloco.length;
      if (tamanho > 128 * 1024) { erro = erroMidia("SAIDA_EXCESSIVA"); matar(); }
      else blocos.push(bloco);
    });
    filho.once("error", e => { erro ??= e; });
    filho.once("close", code => { fechado = true; codigoSaida = code; concluir(); });
    signal?.addEventListener("abort", cancelar, { once: true });
    if (signal?.aborted) cancelar();
  });
}

async function tamanhoPasta(pasta) {
  let total = 0;
  for (const entrada of await fs.readdir(pasta, { withFileTypes: true })) {
    const arquivo = path.join(pasta, entrada.name);
    try {
      if (entrada.isDirectory()) total += await tamanhoPasta(arquivo);
      else if (entrada.isFile()) total += (await fs.stat(arquivo)).size;
    } catch (e) { if (e.code !== "ENOENT") throw e; }
    if (total > LIMITE_DISCO) break;
  }
  return total;
}

// Verificação periódica, não uma quota de disco do sistema operacional.
async function executarComLimite(executar, bin, args, pasta, signal, capturar = false) {
  const controle = new AbortController();
  const combinado = AbortSignal.any([signal, controle.signal]);
  let verificacao;
  const checar = () => {
    if (verificacao) return verificacao;
    verificacao = tamanhoPasta(pasta).then(tamanho => {
      if (tamanho > LIMITE_DISCO) controle.abort(erroMidia("LIMITE_DISCO"));
    }).catch(() => controle.abort(erroMidia("FALHA_VERIFICACAO_DISCO"))).finally(() => { verificacao = null; });
    return verificacao;
  };
  await checar();
  combinado.throwIfAborted();
  const timer = setInterval(checar, 300);
  timer.unref?.();
  try {
    const resultado = await executar(bin, args, { signal: combinado, capturar });
    await checar();
    // A checagem acima pode ter compartilhado uma leitura iniciada antes do close.
    await checar();
    combinado.throwIfAborted();
    return resultado;
  } finally { clearInterval(timer); if (verificacao) await verificacao; }
}

function lerProbe(texto) {
  let dados;
  try { dados = JSON.parse(texto); } catch { throw erroMidia("VIDEO_INVALIDO"); }
  const duracao = Number(dados?.format?.duration);
  const streams = Array.isArray(dados?.streams) ? dados.streams : [];
  const video = streams.find(s => s?.codec_type === "video");
  const audio = streams.find(s => s?.codec_type === "audio");
  if (!Number.isFinite(duracao) || duracao <= 0 || !video || !Number.isInteger(video.height) || video.height <= 0 ||
      !Number.isInteger(video.width) || video.width <= 0) throw erroMidia("VIDEO_INVALIDO");
  return { duracao, video, audio, mp4: String(dados.format.format_name).split(",").includes("mp4") };
}

function compativel(info, duracao) {
  return info.mp4 && info.video.codec_name === "h264" && info.video.pix_fmt === "yuv420p" &&
    (!info.audio || info.audio.codec_name === "aac") && info.duracao <= duracao + 0.75;
}

function planoConversao(limite, duracao) {
  const total = Math.floor(limite * 0.85 * 8 / duracao / 1000);
  const audio = total >= 800 ? 96 : total >= 350 ? 64 : 48;
  const video = Math.min(1100, total - audio);
  if (video < 100) throw erroMidia("LIMITE_ANEXO");
  return { video, audio, altura: video >= 600 ? 480 : video >= 300 ? 360 : 240 };
}

async function arquivoValido(arquivo) {
  const stat = await fs.lstat(arquivo);
  if (!stat.isFile() || stat.size <= 0 || stat.size > LIMITE_DISCO) throw erroMidia("VIDEO_INVALIDO");
  return stat.size;
}

async function prepararClipe({ pasta, videoId, inicio, fim, limite, caminhos = caminhosMidia(),
  signal = AbortSignal.timeout(TIMEOUT_MIDIA), executar = executarProcesso }) {
  if (typeof videoId !== "string" || !/^\d{1,20}$/.test(videoId) || !Number.isSafeInteger(inicio) ||
      !Number.isSafeInteger(fim) || inicio < 0 || fim <= inicio || fim - inicio > 45) throw erroMidia("TRECHO_INVALIDO");
  limite = limiteAnexo(limite);
  const duracao = fim - inicio;
  // Não inicia trabalho se nem uma codificação de baixa qualidade couber.
  planoConversao(limite, duracao);
  const rodar = (bin, args, capturar = false) => executarComLimite(executar, bin, args, pasta, signal, capturar);
  const probe = async arquivo => lerProbe(await rodar(caminhos.ffprobe, ["-v", "error", "-protocol_whitelist", "file,pipe",
    "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,width,height,pix_fmt", "-of", "json", arquivo], true));
  // VOD validado; sem configuração local do yt-dlp, playlists ou resolução ilimitada.
  // O tamanho total do VOD não representa o tamanho do trecho, então limitamos a pasta.
  await rodar(caminhos.ytDlp, ["--ignore-config", "--no-cache-dir", "--no-playlist", "--no-warnings", "--no-progress",
    "--socket-timeout", "15", "--retries", "2", "--fragment-retries", "2", "--ffmpeg-location", caminhos.ffmpegDir,
    "--download-sections", `*${inicio}-${fim}`, "-f", "b[height<=480]/b[height<=720]", "-o", path.join(pasta, "entrada.%(ext)s"),
    "--", `https://www.twitch.tv/videos/${videoId}`]);
  const entradas = (await fs.readdir(pasta)).filter(n => /^entrada\.(mp4|mkv|webm|ts|m4v)$/i.test(n));
  if (entradas.length !== 1) throw erroMidia("VIDEO_NAO_GERADO");
  const entrada = path.join(pasta, entradas[0]);
  const tamanho = await arquivoValido(entrada);
  const info = await probe(entrada);
  if (entradas[0].toLowerCase().endsWith(".mp4") && tamanho <= limite && compativel(info, duracao)) return { arquivo: entrada, convertido: false, tamanho };
  const plano = planoConversao(limite, Math.min(duracao, info.duracao));
  const saida = path.join(pasta, "clip.mp4");
  await rodar(caminhos.ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-protocol_whitelist", "file,pipe",
    "-threads", "2", "-i", entrada, "-t", String(duracao), "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn",
    "-map_metadata", "-1", "-map_chapters", "-1", "-filter_threads", "1", "-vf", `scale=-2:trunc(min(${plano.altura}\\,ih)/2)*2`,
    "-c:v", "libx264", "-preset", "veryfast", "-threads", "2", "-pix_fmt", "yuv420p", "-b:v", `${plano.video}k`,
    "-maxrate", `${plano.video}k`, "-bufsize", `${plano.video * 2}k`, "-c:a", "aac", "-b:a", `${plano.audio}k`,
    "-movflags", "+faststart", saida]);
  const final = await arquivoValido(saida);
  if (final > limite) throw erroMidia("LIMITE_ANEXO");
  if (!compativel(await probe(saida), duracao)) throw erroMidia("VIDEO_INVALIDO");
  return { arquivo: saida, convertido: true, tamanho: final };
}

module.exports = { caminhosMidia, limiteAnexo, executarProcesso, prepararClipe, lerProbe, planoConversao, LIMITE_DISCO };
