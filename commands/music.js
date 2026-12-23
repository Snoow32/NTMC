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
  const texto = String(valor ?? "");
  return texto.length <= limite ? texto : texto.slice(0, limite - 1) + "…";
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

function criarBotoes() {
  const botoes = [
    ["music_prev", "⏮️", ButtonStyle.Secondary],
    ["music_pause", "⏸️", ButtonStyle.Secondary],
    ["music_resume", "▶️", ButtonStyle.Success],
    ["music_skip", "⏭️", ButtonStyle.Primary],
    ["music_stop", "⏹️", ButtonStyle.Danger],
  ];
  return new ActionRowBuilder().addComponents(...botoes.map(([id, emoji, style]) =>
    new ButtonBuilder().setCustomId(id).setEmoji(emoji).setStyle(style)));
}

function obterStatus(dados) {
  if (dados.encerrado) return "⏹️ Parada";
  if (dados.aguardandoDownload) return "⏳ Aguardando vaga de download";
  if (dados.baixando) return "⏳ Preparando";
  if (dados.player.state.status === AudioPlayerStatus.Playing) return "▶️ Tocando";
  if (dados.player.state.status === AudioPlayerStatus.Paused) return "⏸️ Pausada";
  if (dados.player.state.status === AudioPlayerStatus.AutoPaused) return "⏸️ Pausada automaticamente";
  return "⏹️ Parada";
}

function criarEmbed(dados) {
  const embed = new EmbedBuilder().setColor("#9146FF").setTitle("🎶 Player de música")
    .setDescription(dados.atual
      ? `**Agora:**\n[${cortar(dados.atual.title, 160)}](${dados.atual.url})`
      : "Nenhuma música tocando no momento.")
    .addFields({ name: "Status", value: obterStatus(dados), inline: true });
  if (dados.fila.length) {
    // Dez títulos cabem no limite de 1024 caracteres do campo, inclusive numeração.
    const lista = dados.fila.slice(0, 10).map((m, i) => `**${i + 1}.** ${cortar(m.title, 90)}`).join("\n");
    embed.addFields({ name: "📜 Próximas músicas", value: cortar(lista, 1024) });
  } else embed.addFields({ name: "📜 Fila", value: "Nenhuma música na fila." });
  if (dados.ultimoErro) embed.addFields({ name: "Aviso", value: dados.ultimoErro });
  return embed;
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
  dados.atualizarPainel = () => {
    const painel = dados.painel;
    return enfileirarEdicao(dados, async () => {
      if (dados.encerrado || !painel || dados.painel !== painel) return;
      try {
        await painel.edit({ content: null, embeds: [criarEmbed(dados)], components: [criarBotoes()] });
      } catch (error) {
        if (dados.painel === painel) {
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
  dados.collector?.stop("substituido");
  dados.collector = null;
  dados.painel = null;
  dados.atualizarPainel = null;
  if (!painel) return Promise.resolve();
  return enfileirarEdicao(dados, () => painel.edit(dados.encerrado
    ? { embeds: [criarEmbed(dados)], components: [] }
    : { components: [] }).catch(() => {}));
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
    const painel = await interaction.channel.send({ embeds: [criarEmbed(dados)], components: [criarBotoes()], allowedMentions: { parse: [] } });
    if (!sessaoAtiva(dados)) {
      await painel.edit({ embeds: [criarEmbed(dados)], components: [] }).catch(() => {});
      return;
    }
    dados.painel = painel;
    configurarAtualizadorPainel(dados);
    criarCollector(dados, guildId);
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
      dados.fila.push({ title, url });
      atualizarInatividade(dados);
      void tocarProxima(guildId, dados).catch(error => console.error("Erro ao iniciar reprodução:", error));
      void Promise.resolve(dados.atualizarPainel?.()).catch(() => {});
      return responder(`🎵 **${title}** foi adicionada à fila!`);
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
