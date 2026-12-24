const {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  EmbedBuilder, MessageFlags, ComponentType,
} = require("discord.js");
const {
  joinVoiceChannel, entersState, VoiceConnectionStatus, AudioPlayerStatus,
  getVoiceConnection,
} = require("@discordjs/voice");
const ytSearch = require("yt-search");
const {
  obterPlayer, tocarProxima, musicas, sessaoAtiva, encerrarSessao,
  vincularConexao, atualizarInatividade, LIMITE_DURACAO_SEG,
} = require("../musicPlayer");
const { obterCanal } = require("../musicConfig");
const { getGuildConfig } = require("../database/configManager");
const { canalBloqueado } = require("../utils/interactionPolicy");

const LIMITE_FILA = 50;
const INTERVALO_PROGRESSO_MS = 20_000;
const COR_MUSIC = 0xF5AA28;
const COOLDOWN_MUSIC_MS = 5000;
const TIMEOUT_BUSCA_MS = 15_000;
const LIMITE_BUSCAS = 8;
const LIMITE_BUSCAS_GUILD = 3;
const cooldownsMusic = new Map();
const buscasGuild = new Map();
let buscasAtivas = 0;

function verificarCooldownMusic(guildId, userId) {
  const chave = `${guildId}:${userId}`;
  const agora = Date.now();
  const expira = cooldownsMusic.get(chave) ?? 0;
  if (expira > agora) return expira - agora;
  const novo = agora + COOLDOWN_MUSIC_MS;
  cooldownsMusic.set(chave, novo);
  setTimeout(() => {
    if (cooldownsMusic.get(chave) === novo) cooldownsMusic.delete(chave);
  }, COOLDOWN_MUSIC_MS + 1000).unref?.();
  return 0;
}

function privado(content) {
  return { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

function cortar(valor, limite) {
  const texto = String(valor ?? "").toWellFormed();
  if (texto.length <= limite) return texto;
  // Não deixa um par substituto UTF-16 incompleto ao limitar o título.
  const parte = texto.slice(0, limite - 1);
  return parte.replace(/[\uD800-\uDBFF]$/u, "") + "…";
}

// A biblioteca yt-search não oferece cancelamento via signal nesta integração.
// A resposta deixa de esperar em 15s, mas a vaga fica ocupada até a busca real acabar.
function pesquisarVideo(consulta, guildId, signal) {
  if (signal.aborted) return Promise.reject(new Error("Busca cancelada"));
  const totalGuild = buscasGuild.get(guildId) ?? 0;
  if (buscasAtivas >= LIMITE_BUSCAS || totalGuild >= LIMITE_BUSCAS_GUILD) {
    return Promise.reject(Object.assign(new Error("Muitas buscas simultâneas. Tente novamente em instantes."), { usuario: true }));
  }
  buscasAtivas++;
  buscasGuild.set(guildId, totalGuild + 1);
  const operacao = Promise.resolve().then(() => {
    if (signal.aborted) throw new Error("Busca cancelada");
    return ytSearch(consulta);
  }).finally(() => {
    buscasAtivas--;
    const restantes = buscasGuild.get(guildId) - 1;
    if (restantes) buscasGuild.set(guildId, restantes);
    else buscasGuild.delete(guildId);
  });
  return new Promise((resolve, reject) => {
    let timer;
    function limpar() {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancelar);
    }
    function cancelar() {
      limpar();
      reject(new Error("Busca cancelada"));
    }
    timer = setTimeout(() => {
      limpar();
      reject(Object.assign(new Error("A pesquisa no YouTube demorou demais. Tente novamente."), { usuario: true }));
    }, TIMEOUT_BUSCA_MS);
    timer.unref?.();
    signal.addEventListener("abort", cancelar, { once: true });
    operacao.then(resultado => { limpar(); resolve(resultado); }, erro => { limpar(); reject(erro); });
    if (signal.aborted) cancelar();
  });
}

// Textos da pesquisa são dados externos, não Markdown de confiança.
function textoPainel(valor, limite, fallback = "—") {
  const texto = String(valor ?? "").toWellFormed().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  let saida = "";
  for (const caractere of texto) {
    const parte = /[\\`*_~|\[\]()<>#!]/u.test(caractere) ? "\\" + caractere : caractere;
    if (saida.length + parte.length > limite - 1) return saida + "…";
    saida += parte;
  }
  return saida || fallback;
}

function formatarTempo(segundos) {
  if (!Number.isFinite(segundos) || segundos < 0) return "—";
  const total = Math.floor(segundos);
  const minutos = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const seg = String(total % 60).padStart(2, "0");
  const horas = Math.floor(total / 3600);
  return horas ? `${horas}:${minutos}:${seg}` : `${minutos}:${seg}`;
}

function duracaoFaixa(musica) {
  const duracao = musica?.duracao;
  return Number.isFinite(duracao) && duracao > 0 && duracao <= LIMITE_DURACAO_SEG ? duracao : null;
}

function barraProgresso(dados) {
  const total = duracaoFaixa(dados.atual);
  const recurso = dados.faixa?.resource;
  const reproduzido = recurso?.playbackDuration;
  if (total == null || !recurso || dados.player.state.resource !== recurso ||
      !Number.isFinite(reproduzido) || reproduzido < 0) return null;
  const atual = Math.min(total, reproduzido / 1000);
  const preenchido = Math.floor(atual / total * 12);
  return `\`${formatarTempo(atual)}\` ${"▰".repeat(preenchido)}${"▱".repeat(12 - preenchido)} \`${formatarTempo(total)}\``;
}

function criarBotoes(dados) {
  const status = dados.player.state.status;
  const tocando = status === AudioPlayerStatus.Playing;
  const pausada = status === AudioPlayerStatus.Paused;
  const podePular = !dados.baixando && !dados.encerrado &&
    (tocando || pausada || status === AudioPlayerStatus.AutoPaused ||
      status === AudioPlayerStatus.Buffering);
  const botoes = [
    pausada
      ? ["music_resume", "▶️", "Retomar", ButtonStyle.Success, dados.encerrado]
      : ["music_pause", "⏸️", "Pausar", ButtonStyle.Secondary, !tocando || dados.encerrado],
    ["music_skip", "⏭️", "Pular", ButtonStyle.Primary, !podePular],
    ["music_stop", "⏹️", "STOP", ButtonStyle.Danger, dados.encerrado],
  ];
  return new ActionRowBuilder().addComponents(...botoes.map(([id, emoji, label, style, disabled]) =>
    new ButtonBuilder().setCustomId(id).setEmoji(emoji).setLabel(label).setStyle(style).setDisabled(Boolean(disabled))));
}

function obterStatus(dados) {
  if (dados.encerrado) return "⏹️ SESSÃO ENCERRADA";
  if (dados.aguardandoDownload) return "⏳ AGUARDANDO VAGA DE DOWNLOAD";
  if (dados.baixando) return "⏳ PREPARANDO ÁUDIO";
  if (dados.player.state.status === AudioPlayerStatus.Playing) return "▶️ REPRODUZINDO AGORA";
  if (dados.player.state.status === AudioPlayerStatus.Paused) return "⏸️ PAUSADA";
  if (dados.player.state.status === AudioPlayerStatus.AutoPaused) return "⏸️ PAUSADA AUTOMATICAMENTE";
  if (dados.player.state.status === AudioPlayerStatus.Buffering) return "⏳ CARREGANDO ÁUDIO";
  if (dados.limpando || dados.fila.length) return "⏳ PREPARANDO PRÓXIMA FAIXA";
  return "🎵 AGUARDANDO MÚSICA";
}

function formatarFila(fila) {
  if (!fila.length) return "A fila está vazia.";
  const linhas = fila.slice(0, 10).map((m, i) => {
    const duracao = duracaoFaixa(m);
    return `**${String(i + 1).padStart(2, "0")}** · ${textoPainel(m.title, 65, "Música")}${duracao == null ? "" : `  ·  \`${formatarTempo(duracao)}\``}`;
  });
  // Reserva espaço para o contador e nunca corta uma sequência Markdown.
  const exibidas = [];
  for (const linha of linhas) {
    if ([...exibidas, linha].join("\n").length > 960) break;
    exibidas.push(linha);
  }
  const restantes = fila.length - exibidas.length;
  if (restantes) exibidas.push(`*+ ${restantes} ${restantes === 1 ? "música" : "músicas"} na fila*`);
  return exibidas.join("\n");
}

function criarEmbed(dados) {
  const atual = dados.encerrado ? null : dados.atual;
  const embed = new EmbedBuilder().setColor(dados.encerrado ? 0x747F8D : COR_MUSIC)
    .setTitle("🎧 NTMC Music");
  const partes = [`**${obterStatus(dados)}**`];
  if (atual) {
    const title = textoPainel(atual.title, 220, "Música");
    const url = urlVideo(atual.url);
    partes.push(url ? `**[${title}](${url})**` : `**${title}**`);
    if (atual.canal) partes.push(textoPainel(atual.canal, 120));
    const progresso = barraProgresso(dados);
    const duracao = duracaoFaixa(atual);
    if (progresso) partes.push(progresso);
    else if (duracao != null) partes.push(`Duração: \`${formatarTempo(duracao)}\``);
    if (url) {
      const id = new URL(url).searchParams.get("v");
      embed.setThumbnail(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
    }
    if (/^\d{17,20}$/.test(atual.solicitante ?? "")) {
      partes.push(`Pedido por <@${atual.solicitante}>`);
    }
  } else {
    partes.push(dados.encerrado ? "Reprodução encerrada e fila limpa." : "Adicione uma música com \`/music\` para começar.");
  }
  embed.setDescription(partes.join("\n"));
  if (!dados.encerrado) {
    const total = dados.fila.reduce((soma, m) => soma + (duracaoFaixa(m) ?? 0), 0);
    const completa = dados.fila.every(m => duracaoFaixa(m) != null);
    const quantidade = `${dados.fila.length}/${LIMITE_FILA}`;
    const tempo = total > 0 ? `${completa ? "" : "≥ "}${formatarTempo(total)}` : "—";
    embed.addFields(
      { name: "Na fila", value: quantidade, inline: true },
      { name: "Duração da fila", value: tempo, inline: true },
      { name: "📜 Próximas músicas", value: formatarFila(dados.fila) },
    );
    if (dados.ultimoErro) embed.addFields({ name: "⚠️ Aviso", value: textoPainel(dados.ultimoErro, 900) });
  }
  return embed.setFooter({ text: dados.encerrado ? "NTMC • Sessão finalizada" : "NTMC Music • Progresso aproximado a cada 20 s" });
}

function pararProgresso(dados) {
  clearTimeout(dados.timerProgresso);
  dados.timerProgresso = null;
}

function desligarAtualizacaoPainel(dados) {
  pararProgresso(dados);
  if (dados.listenerEstadoPainel) dados.player.off("stateChange", dados.listenerEstadoPainel);
  dados.listenerEstadoPainel = null;
}

// Apenas uma edição periódica pendente. A próxima é agendada depois da conclusão
// da anterior: uma resposta lenta do Discord não acumula ticks de progresso.
function agendarProgresso(dados, painel) {
  if (!sessaoAtiva(dados) || dados.painel !== painel ||
      dados.player.state.status !== AudioPlayerStatus.Playing || !dados.faixa?.resource) {
    pararProgresso(dados);
    return;
  }
  if (dados.timerProgresso || dados.atualizandoProgresso) return;
  dados.timerProgresso = setTimeout(async () => {
    dados.timerProgresso = null;
    if (!sessaoAtiva(dados) || dados.painel !== painel ||
        dados.player.state.status !== AudioPlayerStatus.Playing || !dados.faixa?.resource) return;
    dados.atualizandoProgresso = true;
    try { await dados.atualizarPainel?.(); } catch { /* O painel será recriado no próximo pedido. */ }
    finally {
      dados.atualizandoProgresso = false;
      if (sessaoAtiva(dados) && dados.painel) agendarProgresso(dados, dados.painel);
    }
  }, INTERVALO_PROGRESSO_MS);
  dados.timerProgresso.unref?.();
}

// Edições do mesmo painel são serializadas. Uma edição antiga nunca reativa
// os botões depois que a sessão terminou ou o painel foi substituído.
function enfileirarEdicao(dados, tarefa) {
  const anterior = dados.operacaoPainel ?? Promise.resolve();
  const operacao = anterior.then(tarefa, tarefa);
  dados.operacaoPainel = operacao.catch(() => {});
  return operacao;
}

function configurarAtualizadorPainel(dados) {
  if (!dados.listenerEstadoPainel) {
    dados.listenerEstadoPainel = (anterior, estado) => {
      if (!sessaoAtiva(dados) || !dados.painel || anterior.status === estado.status) return;
      if (estado.status !== AudioPlayerStatus.Playing) pararProgresso(dados);
      // O motor já atualiza Idle após finalizar a faixa. Aqui acompanhamos
      // o buffering e a pausa automática, além das transições para Playing.
      if (estado.status !== AudioPlayerStatus.Idle) {
        void Promise.resolve(dados.atualizarPainel?.()).catch(() => {});
      }
    };
    dados.player.on("stateChange", dados.listenerEstadoPainel);
  }
  dados.atualizarPainel = () => {
    const painel = dados.painel;
    return enfileirarEdicao(dados, async () => {
      if (dados.encerrado || !painel || dados.painel !== painel) return;
      try {
        await painel.edit({ content: null, embeds: [criarEmbed(dados)], components: [criarBotoes(dados)], allowedMentions: { parse: [] } });
        if (dados.painel === painel) agendarProgresso(dados, painel);
      } catch (error) {
        if (dados.painel === painel) {
          desligarAtualizacaoPainel(dados);
          dados.collector?.stop("painel_indisponivel");
          dados.collector = null;
          dados.painel = null;
        }
        throw error;
      }
    });
  };
}

function encerrarPainelAnterior(dados) {
  const painel = dados.painel;
  desligarAtualizacaoPainel(dados);
  dados.collector?.stop("substituido");
  dados.collector = null;
  dados.painel = null;
  dados.atualizarPainel = null;
  if (!painel) return Promise.resolve();
  return enfileirarEdicao(dados, () => painel.edit({
    embeds: [dados.encerrado ? criarEmbed(dados) : new EmbedBuilder()
      .setColor(0x747F8D).setTitle("🎧 NTMC Music")
      .setDescription("**PAINEL SUBSTITUÍDO**\nUse o novo painel de música deste servidor.")
      .setFooter({ text: "NTMC • Painel inativo" })],
    components: [], allowedMentions: { parse: [] },
  }).catch(() => {}));
}

function criarCollector(dados, guildId) {
  if (!dados.painel || dados.encerrado) return;
  dados.collector?.stop("substituido");
  const collector = dados.painel.createMessageComponentCollector({ componentType: ComponentType.Button });
  dados.collector = collector;
  collector.on("collect", async i => {
    const versao = dados.versao;
    const controleAtivo = () => !dados.encerrado && dados.versao === versao && dados.collector === collector;
    try {
      if (i.guildId !== guildId) return i.reply(privado("❌ Este painel não pertence a este servidor."));
      if (!controleAtivo()) return i.reply(privado("⚠️ Este painel não está mais ativo."));
      const config = await getGuildConfig(guildId);
      if (canalBloqueado(config, i.channelId)) return i.reply(privado("🚫 O uso do bot está bloqueado neste canal."));
      if (!controleAtivo()) return i.reply(privado("⚠️ Este painel não está mais ativo."));
      const conexao = getVoiceConnection(guildId);
      if (!conexao || (dados.conexao && dados.conexao !== conexao)) return i.reply(privado("❌ O bot não está conectado a um canal de voz."));
      const membro = await i.guild.members.fetch(i.user.id).catch(() => null);
      if (!controleAtivo() || (dados.conexao && getVoiceConnection(guildId) !== conexao)) {
        return i.reply(privado("⚠️ Este painel não está mais ativo."));
      }
      if (!membro?.voice?.channelId || membro.voice.channelId !== conexao.joinConfig.channelId) {
        return i.reply(privado("❌ Você precisa estar no mesmo canal de voz que o bot para usar estes controles."));
      }
      const player = dados.player;
      let resposta;
      switch (i.customId) {
        case "music_pause":
          if (player.state.status !== AudioPlayerStatus.Playing) return i.reply(privado("A música não está tocando."));
          player.pause();
          resposta = "⏸️ Música pausada.";
          break;
        case "music_resume":
          if (![AudioPlayerStatus.Paused, AudioPlayerStatus.AutoPaused].includes(player.state.status)) return i.reply(privado("A música não está pausada."));
          player.unpause();
          resposta = "▶️ Música retomada.";
          break;
        case "music_skip":
          if (dados.baixando) return i.reply(privado("⏳ A música ainda está sendo preparada. Aguarde ela começar para pular."));
          return i.reply(privado(player.stop() ? "⏭️ Música pulada." : "⚠️ Não há música tocando para pular."));
        case "music_prev":
          return i.reply(privado("⚠️ Histórico ainda não disponível."));
        case "music_stop":
          // Invalida a sessão sincronicamente antes de responder ao clique.
          void encerrarSessao(dados).catch(error => console.error("Erro ao encerrar música:", error));
          return i.reply(privado("⏹️ Reprodução parada e fila limpa."));
        default:
          return i.reply(privado("⚠️ Controle desconhecido."));
      }
      // Responde antes de uma edição do painel potencialmente lenta.
      await i.reply(privado(resposta));
      if (controleAtivo()) void Promise.resolve(dados.atualizarPainel?.()).catch(() => {});
    } catch (error) {
      console.error("Erro nos controles de música:", error);
      if (!i.replied && !i.deferred) await i.reply(privado("❌ Ocorreu um erro ao usar este controle.")).catch(() => {});
    }
  });
  collector.on("end", () => { if (dados.collector === collector) dados.collector = null; });
}

async function garantirPainel(interaction, dados, guildId) {
  if (!sessaoAtiva(dados)) return;
  if (dados.criandoPainel) {
    await dados.criandoPainel;
    if (!sessaoAtiva(dados)) return;
    if (dados.painel?.channelId === interaction.channelId) return;
    return garantirPainel(interaction, dados, guildId);
  }
  const operacao = (async () => {
    if (dados.painel && dados.painel.channelId !== interaction.channelId) await encerrarPainelAnterior(dados);
    if (!sessaoAtiva(dados)) return;
    if (dados.painel) {
      configurarAtualizadorPainel(dados);
      try { await dados.atualizarPainel(); } catch { /* Recria se a mensagem sumiu. */ }
      if (!sessaoAtiva(dados)) return;
      if (dados.painel) {
        if (!dados.collector) criarCollector(dados, guildId);
        return;
      }
    }
    const painel = await interaction.channel.send({ embeds: [criarEmbed(dados)], components: [criarBotoes(dados)], allowedMentions: { parse: [] } });
    if (!sessaoAtiva(dados)) {
      await painel.edit({ embeds: [criarEmbed(dados)], components: [] }).catch(() => {});
      return;
    }
    dados.painel = painel;
    configurarAtualizadorPainel(dados);
    criarCollector(dados, guildId);
    agendarProgresso(dados, painel);
  })();
  dados.criandoPainel = operacao;
  try { await operacao; }
  finally { if (dados.criandoPainel === operacao) dados.criandoPainel = null; }
}

async function conectar(interaction, dados, canal) {
  if (!sessaoAtiva(dados)) throw new Error("Sessão encerrada");
  let conexao = getVoiceConnection(dados.guildId);
  if (conexao && conexao.joinConfig.channelId !== canal.id) {
    throw Object.assign(new Error("O bot já está tocando música em outro canal de voz."), { usuario: true });
  }
  if (dados.conectando) return dados.conectando;
  if (!conexao) {
    conexao = joinVoiceChannel({ channelId: canal.id, guildId: dados.guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator, selfDeaf: true });
  }
  vincularConexao(dados, conexao);
  const operacao = (async () => {
    try {
      await entersState(conexao, VoiceConnectionStatus.Ready,
        AbortSignal.any([dados.controller.signal, AbortSignal.timeout(30_000)]));
      if (!sessaoAtiva(dados) || getVoiceConnection(dados.guildId) !== conexao) throw new Error("Sessão encerrada");
      return conexao;
    } catch (error) {
      if (!sessaoAtiva(dados)) throw new Error("Sessão encerrada");
      if (dados.conexao === conexao) void encerrarSessao(dados, "falha de conexão");
      throw Object.assign(new Error("Não consegui entrar no canal de voz. Verifique minhas permissões e tente novamente."), { usuario: true });
    }
  })();
  dados.conectando = operacao;
  try { return await operacao; }
  finally { if (dados.conectando === operacao) dados.conectando = null; }
}

function urlVideo(valor) {
  try {
    const url = new URL(valor);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname) && url.pathname === "/watch") {
      const id = url.searchParams.get("v");
      if (/^[\w-]{11}$/.test(id ?? "")) return `https://www.youtube.com/watch?v=${id}`;
    }
    if (url.hostname === "youtu.be" && /^\/[\w-]{11}$/.test(url.pathname)) return `https://www.youtube.com/watch?v=${url.pathname.slice(1)}`;
  } catch {}
  return null;
}

module.exports = {
  data: new SlashCommandBuilder().setName("music").setDescription("Toca e controla músicas no canal de voz")
    .addStringOption(option => option.setName("nome").setDescription("Nome da música ou link do YouTube").setRequired(true)),

  async execute(interaction) {
    const guildId = interaction.guild.id;
    const sessaoAnterior = musicas.get(guildId);
    const canalConfigurado = await obterCanal(guildId);
    if (!canalConfigurado) return interaction.reply(privado("❌ O canal de música ainda não foi configurado por um administrador."));
    if (interaction.channelId !== canalConfigurado) return interaction.reply(privado(`❌ Você só pode usar o comando /music no canal <#${canalConfigurado}>.`));
    const canal = interaction.member.voice?.channel;
    if (!canal) return interaction.reply(privado("❌ Entre em um canal de voz primeiro!"));
    if (sessaoAnterior && !sessaoAtiva(sessaoAnterior)) return interaction.reply(privado("⚠️ A sessão anterior foi encerrada. Envie o pedido novamente."));
    const dados = obterPlayer(guildId);
    if (dados.fila.length >= LIMITE_FILA) return interaction.reply(privado(`❌ A fila já atingiu o limite de **${LIMITE_FILA} músicas**.`));
    const restante = verificarCooldownMusic(guildId, interaction.user.id);
    if (restante > 0) return interaction.reply(privado(`⏳ Aguarde **${Math.ceil(restante / 1000)}s** antes de adicionar outra música.`));
    dados.fecharPainel = () => encerrarPainelAnterior(dados);
    dados.pedidos++;
    atualizarInatividade(dados);
    const cancelada = () => !sessaoAtiva(dados);
    const responder = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
    const respostaCancelada = () => responder("⚠️ A sessão de música foi encerrada. Envie o pedido novamente.");
    const continuaNaCall = () => (interaction.member.voice?.channelId ?? interaction.member.voice?.channel?.id) === canal.id;
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (cancelada()) return respostaCancelada();
      const resultado = await pesquisarVideo(interaction.options.getString("nome"), guildId, dados.controller.signal);
      if (cancelada()) return respostaCancelada();
      const video = resultado.videos?.[0];
      if (!video) return responder("❌ Não encontrei essa música no YouTube.");
      const url = urlVideo(video.url);
      if (!url) return responder("❌ O resultado não é um vídeo válido do YouTube.");
      const duracao = Number(video.seconds ?? video.duration?.seconds);
      if (!Number.isFinite(duracao) || duracao <= 0 || duracao > LIMITE_DURACAO_SEG) return responder("❌ Escolha um vídeo gravado de até 30 minutos (sem transmissões ao vivo).");
      if (!continuaNaCall()) return responder("❌ Você mudou de canal de voz durante a busca. Envie o pedido novamente.");
      const config = await getGuildConfig(guildId);
      if (cancelada()) return respostaCancelada();
      if (canalBloqueado(config, interaction.channelId) || config.music?.channelId !== interaction.channelId) return responder("🚫 O canal de música foi bloqueado ou alterado durante a busca.");
      const conexao = await conectar(interaction, dados, canal);
      if (cancelada()) return respostaCancelada();
      if (!continuaNaCall() || conexao.joinConfig.channelId !== canal.id) return responder("❌ Você mudou de canal de voz. Envie o pedido novamente.");
      await garantirPainel(interaction, dados, guildId);
      if (cancelada()) return respostaCancelada();
      if (!continuaNaCall() || getVoiceConnection(guildId) !== conexao || conexao.joinConfig.channelId !== canal.id) return responder("❌ A conexão de voz mudou. Envie o pedido novamente.");
      if (dados.fila.length >= LIMITE_FILA) return responder(`❌ A fila atingiu o limite de **${LIMITE_FILA} músicas** enquanto seu pedido estava sendo processado.`);
      const title = cortar(video.title || "Música", 160);
      dados.fila.push({ title, url, duracao, canal: cortar(video.author?.name, 120), solicitante: interaction.user.id });
      atualizarInatividade(dados);
      void tocarProxima(guildId, dados).catch(error => console.error("Erro ao iniciar reprodução:", error));
      void Promise.resolve(dados.atualizarPainel?.()).catch(() => {});
      return responder(`🎵 **${textoPainel(title, 220, "Música")}** foi adicionada à fila!`);
    } catch (error) {
      if (!interaction.deferred && !interaction.replied) throw error;
      if (error.usuario) return responder("❌ " + error.message);
      if (cancelada()) return respostaCancelada();
      console.error("Erro no /music:", error);
      return responder("❌ Não consegui adicionar essa música.");
    } finally {
      dados.pedidos--;
      atualizarInatividade(dados);
    }
  },
};
