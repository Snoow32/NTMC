const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, MessageFlags } = require("discord.js");
const { fetchComTimeout } = require("../../utils/fetchComTimeout");
const { tentarIniciarClip, finalizarClip } = require("../../utils/pubgClipLimiter");
const { prepararClipe, limiteAnexo } = require("../../utils/pubgClipMedia");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const allowedMentions = { parse: [] };
const MiB = 1024 * 1024;

function textoSeguro(valor, limite = 120) {
  if (typeof valor !== "string" || !valor.trim()) return "Desconhecido";
  const limpo = valor.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, limite);
  return limpo ? limpo.replace(/[\\`*_~|<>\[\]()]/g, "\\$&") : "Desconhecido";
}

async function lerJSON(resposta, limite) {
  const tamanho = Number(resposta.headers.get("content-length"));
  if (tamanho > limite) {
    await resposta.body?.cancel().catch(() => {});
    throw new Error("Resposta acima do limite");
  }
  if (!resposta.body) throw new Error("Resposta sem conteúdo");
  const blocos = [];
  let total = 0;
  for await (const bloco of resposta.body) {
    total += bloco.byteLength;
    if (total > limite) throw new Error("Resposta acima do limite");
    blocos.push(Buffer.from(bloco));
  }
  return JSON.parse(Buffer.concat(blocos).toString("utf8"));
}

function selecionarMorte(dados, nome) {
  if (!dados || typeof dados !== "object") return null;
  const eventos = Array.isArray(dados) ? dados.flat() : Object.values(dados).flat();
  let melhor = null;
  for (const evento of eventos) {
    if (evento?.Event !== "LogPlayerDeath" || typeof evento.Victim !== "string" ||
        evento.Victim.toLowerCase() !== nome.toLowerCase()) continue;
    // O provedor pode retornar ID numérico ou string com prefixo v.
    const id = typeof evento.VideoID === "string" ? evento.VideoID.replace(/^v/i, "") :
      Number.isSafeInteger(evento.VideoID) && evento.VideoID > 0 ? String(evento.VideoID) : "";
    if (!/^\d{1,20}$/.test(id) || /^0+$/.test(id)) continue;
    const tempo = typeof evento.TimeDiff === "string" && /^(\d{1,4}):([0-5]?\d):([0-5]?\d)$/.exec(evento.TimeDiff);
    if (!tempo) continue;
    const [h, m, s] = tempo.slice(1).map(Number);
    const segundos = h * 3600 + m * 60 + s;
    const data = typeof evento.TimeEvent === "string" ? Date.parse(evento.TimeEvent) : NaN;
    if (!Number.isFinite(data)) continue;
    if (melhor && melhor.data >= data) continue;
    melhor = { evento, videoId: id, data, inicio: Math.max(0, segundos - 15), fim: segundos + 30,
      link: `https://www.twitch.tv/videos/${id}?t=${h}h${m}m${s}s`, tempo: `${h}h${m}m${s}s` };
  }
  return melhor;
}

module.exports = {
  // O comando público continua registrado pelo commands/pubg.js.
  data: new SlashCommandBuilder().setName("pubg-clip")
    .setDescription("Encontra quem matou você e envia o clipe")
    .addStringOption(option => option.setName("nick").setDescription("Seu nick exato no PUBG PC").setRequired(true)),

  async execute(interaction) {
    const nick = interaction.options.getString("nick", true).trim();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const apiKey = process.env.PUBG_API_KEY;
    const privado = content => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions });
    const editar = content => interaction.editReply({ content, allowedMentions });
    if (!apiKey) return privado("❌ A chave da API do PUBG não está configurada.");
    if (!nick || nick.length > 64 || /[,\u0000-\u001f\u007f]/.test(nick)) return privado("Informe o nick exato de um jogador do PUBG.");
    if (!guildId) return privado("Este comando só funciona em servidores.");
    const limite = tentarIniciarClip(guildId, userId);
    if (!limite.permitido) {
      if (limite.motivo === "shutdown") return privado("⚠️ O bot está encerrando. Tente novamente depois.");
      if (limite.motivo === "cooldown") return privado(`⏳ Aguarde **${limite.restante} segundos** antes de procurar outro clipe.`);
      if (limite.motivo === "guild_busy") return privado("🎬 Já existe um clipe sendo preparado neste servidor. Aguarde ele terminar.");
      return privado("⚙️ O bot já está processando o número máximo de clipes no momento. Tente novamente em alguns instantes.");
    }
    const { signal } = limite;
    let pastaTemp, encontrado, informacoes, deferido = false;
    const fallback = motivo => editar(`${motivo}\n\n${informacoes}\n\n▶️ **Assista pela Twitch:** ${encontrado.link}`);
    try {
      await interaction.deferReply();
      deferido = true;
      signal.throwIfAborted();
      await editar(`🔎 Procurando o jogador **${textoSeguro(nick)}** e verificando gravações recentes...`);
      const resposta = await fetchComTimeout(`https://api.pubg.com/shards/steam/players?filter[playerNames]=${encodeURIComponent(nick)}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/vnd.api+json" }, redirect: "error", signal,
      });
      if (!resposta.ok) {
        await resposta.body?.cancel().catch(() => {});
        if (resposta.status === 404) return await editar(`❌ Jogador **${textoSeguro(nick)}** não encontrado na Steam.`);
        if (resposta.status === 429) return await editar("Limite de consultas do PUBG atingido. Tente novamente em alguns minutos.");
        return await editar("❌ Não foi possível procurar o jogador na API do PUBG.");
      }
      const dados = await lerJSON(resposta, MiB);
      const jogadores = Array.isArray(dados?.data) ? dados.data : [];
      const jogador = jogadores.find(j => typeof j?.attributes?.name === "string" && j.attributes.name.toLowerCase() === nick.toLowerCase());
      if (!jogador) return await editar(`❌ Jogador **${textoSeguro(nick)}** não encontrado.`);
      const nomeReal = jogador.attributes.name;
      const accountId = jogador.id;
      if (typeof accountId !== "string" || !/^account\.[A-Za-z0-9_-]{1,128}$/.test(accountId)) throw new Error("ID de conta inválido");
      await editar(`✅ Jogador encontrado: **${textoSeguro(nomeReal)}**\n🔎 Procurando a morte mais recente com gravação disponível...`);
      const respostaReport = await fetchComTimeout(`https://api.pubg.report/v1/players/${encodeURIComponent(accountId)}/streams`, { redirect: "error", signal });
      if (!respostaReport.ok) {
        await respostaReport.body?.cancel().catch(() => {});
        return await editar("❌ O PUBG Report não respondeu enquanto eu procurava clipes. Tente novamente mais tarde.");
      }
      encontrado = selecionarMorte(await lerJSON(respostaReport, 8 * MiB), nomeReal);
      if (!encontrado) return await editar(`❌ Nenhuma morte com gravação válida encontrada para **${textoSeguro(nomeReal)}**.`);
      const { evento, videoId, inicio, fim, link, data } = encontrado;
      const assassino = textoSeguro(evento.Killer);
      const momento = textoSeguro(evento.TimeDiff);
      const dataHora = `<t:${Math.floor(data / 1000)}:F>`;
      informacoes = `**Jogador procurado:** ${textoSeguro(nomeReal)}\n**Quem matou:** ${assassino}\n**Momento no VOD:** ${momento}\n**Data/hora da morte:** ${dataHora}`;
      await editar(`🎯 **Clipe encontrado!**\n\n${informacoes}\n\n⌛ Baixando e preparando o clipe...`);
      signal.throwIfAborted();
      pastaTemp = await fs.mkdtemp(path.join(os.tmpdir(), "pubg-clip-"));
      const resultado = await prepararClipe({ pasta: pastaTemp, videoId, inicio, fim, limite: limiteAnexo(interaction.attachmentSizeLimit), signal });
      signal.throwIfAborted();
      const embed = new EmbedBuilder().setTitle("🎯 Último streamer que matou você").setColor("#9146FF")
        .setDescription(`**Jogador procurado:** ${textoSeguro(nomeReal)}\n**Quem matou:** ${assassino}\n**Mapa:** ${textoSeguro(evento.Map)}\n**Modo:** ${textoSeguro(evento.Mode)}\n\n[▶ Assistir à gravação original na Twitch](${link})`)
        .addFields({ name: "⏱️ Momento no VOD", value: momento, inline: true }, { name: "🕒 Data/hora da morte", value: dataHora, inline: true },
          { name: "🎮 Partida", value: textoSeguro(evento.MatchID, 160), inline: false })
        .setFooter({ text: "Dados fornecidos pelo PUBG Report" }).setTimestamp();
      const attachment = new AttachmentBuilder(resultado.arquivo, { name: "pubg-clip.mp4" });
      // Aguarda upload antes de apagar o arquivo temporário.
      return await interaction.editReply({ content: "🎬 **Aqui está o clipe encontrado!**", embeds: [embed], files: [attachment], allowedMentions });
    } catch (error) {
      if (!deferido) throw error;
      if (signal.aborted) return await editar("⚠️ O bot está encerrando. O processamento do clipe foi cancelado.");
      // Não registra URLs, dados do provedor nem stderr do yt-dlp/FFmpeg.
      console.warn("[pubg clip]", error.code ?? error.name);
      if (encontrado && informacoes) {
        if (error.code === "LIMITE_ANEXO") return await fallback("⚠️ O clipe foi encontrado, mas não coube no limite de tamanho permitido.");
        if (error.code === "ENOENT") return await fallback("⚠️ O clipe foi encontrado, mas não localizei o yt-dlp, FFmpeg ou FFprobe configurado.");
        return await fallback("❌ O clipe foi encontrado, mas não consegui preparar ou enviar o vídeo.");
      }
      return await editar("❌ Não consegui procurar ou preparar o clipe. Tente novamente.");
    } finally {
      try {
        if (pastaTemp) await fs.rm(pastaTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) { console.warn("[pubg clip] limpeza", error.code ?? error.name); }
      finally { finalizarClip(guildId, limite.reserva); }
    }
  },
};
