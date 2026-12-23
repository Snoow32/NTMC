const {
  EmbedBuilder,
  AttachmentBuilder,
  PermissionFlagsBits,
} = require("discord.js");

const { baixarSteam, validarUrlSteam } = require("../utils/steamNewsHttp");

const {
  getGuildConfig,
  updateGuildConfig,
} = require("../database/configManager");

// ==================================================
// CONFIGURAÇÃO
// ==================================================

const PUBG_APP_ID = 578080;

// 30 minutos
const INTERVALO_VERIFICACAO =
  30 * 60 * 1000;

// Quantidade máxima de notícias consultadas.
const LIMITE_NOTICIAS = 50;

// Limita a memoria retida em cada verificacao, sem cache permanente.
const MAX_CACHE_IMAGENS = 32 * 1024 * 1024;
let monitorIniciado = false;
let monitorEncerrado = false;
let timerMonitor = null;
let verificacaoEmAndamento = null;
const travasGuild = new Map();

// ==================================================
// VALIDA URL HTTP / HTTPS
// ==================================================

function validarUrlHttp(
  valor,
) {
  if (!valor) {
    return null;
  }

  try {
    const url =
      new URL(
        String(valor)
          .trim(),
      );

    if (
      url.protocol !== "http:" &&
      url.protocol !== "https:"
    ) {
      return null;
    }

    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

// ==================================================
// CONVERTE URL DE IMAGEM DA STEAM
// ==================================================

function converterImagemSteam(
  valor,
) {
  if (!valor) {
    return null;
  }

  let url =
    String(valor)
      .trim()

      // HTML
      .replace(
        /&amp;/gi,
        "&",
      )

      // Steam pode retornar:
      //
      // https\://site.com/img.png
      //
      // Converte novamente para:
      //
      // https://site.com/img.png
      .replace(
        /\\\//g,
        "/",
      )
      .replace(
        /\\:/g,
        ":",
      );

  // ==========================================
  // {STEAM_CLAN_IMAGE}
  // ==========================================

  if (
    url.includes(
      "{STEAM_CLAN_IMAGE}",
    )
  ) {
    url =
      url.replace(
        "{STEAM_CLAN_IMAGE}",
        "https://clan.akamai.steamstatic.com/images",
      );
  }

  // ==========================================
  // {STEAM_CLAN_LOC_IMAGE}
  // ==========================================

  if (
    url.includes(
      "{STEAM_CLAN_LOC_IMAGE}",
    )
  ) {
    url =
      url.replace(
        "{STEAM_CLAN_LOC_IMAGE}",
        "https://clan.akamai.steamstatic.com/images",
      );
  }

  // ==========================================
  // //site.com/imagem.png
  // ==========================================

  if (
    url.startsWith("//")
  ) {
    url =
      `https:${url}`;
  }

  return validarUrlSteam(url, "imagem")?.href ?? null;
}

// ==================================================
// EXTRAI PRIMEIRA IMAGEM DA NOTÍCIA
// ==================================================

function extrairImagemSteam(
  texto,
) {
  if (!texto) {
    return null;
  }

  const conteudo =
    String(texto);

  // ==========================================
  // FORMATO:
  //
  // [img src="URL"][/img]
  //
  // Este é o formato encontrado no PUBG.
  // ==========================================

  const imagemSrc =
    conteudo.match(
      /\[img\s+src=["']([^"']+)["'][^\]]*\]\s*\[\/img\]/i,
    );

  if (
    imagemSrc?.[1]
  ) {
    const url =
      converterImagemSteam(
        imagemSrc[1],
      );

    if (url) {
      return url;
    }
  }

  // ==========================================
  // FORMATO:
  //
  // [img]URL[/img]
  // ==========================================

  const imagemBbcode =
    conteudo.match(
      /\[img\]([\s\S]*?)\[\/img\]/i,
    );

  if (
    imagemBbcode?.[1]
  ) {
    const url =
      converterImagemSteam(
        imagemBbcode[1],
      );

    if (url) {
      return url;
    }
  }

  // ==========================================
  // FORMATO:
  //
  // [img=URL]
  // ==========================================

  const imagemParametro =
    conteudo.match(
      /\[img=([^\]]+)\]/i,
    );

  if (
    imagemParametro?.[1]
  ) {
    const url =
      converterImagemSteam(
        imagemParametro[1],
      );

    if (url) {
      return url;
    }
  }

  // ==========================================
  // HTML:
  //
  // <img src="URL">
  // ==========================================

  const imagemHtml =
    conteudo.match(
      /<img[^>]+src=["']([^"']+)["'][^>]*>/i,
    );

  if (
    imagemHtml?.[1]
  ) {
    const url =
      converterImagemSteam(
        imagemHtml[1],
      );

    if (url) {
      return url;
    }
  }

  // ==========================================
  // PLACEHOLDER SOLTO
  // ==========================================

  const steamClan =
    conteudo.match(
      /\{STEAM_CLAN_(?:LOC_)?IMAGE\}\/[^\s\[\]"'<>]+/i,
    );

  if (
    steamClan?.[0]
  ) {
    const url =
      converterImagemSteam(
        steamClan[0],
      );

    if (url) {
      return url;
    }
  }

  // ==========================================
  // URL NORMAL
  // ==========================================

  const urlImagem =
    conteudo.match(
      /https?:\\?\/\\?\/[^\s\[\]"'<>]+\.(?:png|jpg|jpeg|webp|gif)(?:\?[^\s\[\]"'<>]*)?/i,
    );

  if (
    urlImagem?.[0]
  ) {
    const url =
      converterImagemSteam(
        urlImagem[0],
      );

    if (url) {
      return url;
    }
  }

  return null;
}

// ==================================================
// EXTRAI OG:IMAGE / TWITTER:IMAGE
// ==================================================

function extrairImagemMetaSteam(
  html,
) {
  if (!html) {
    return null;
  }

  const conteudo =
    String(html);

  const padroes = [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["'][^>]*>/i,

    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["'][^>]*>/i,

    /<meta[^>]+(?:name|property)=["']twitter:image["'][^>]+content=["']([^"']+)["'][^>]*>/i,

    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']twitter:image["'][^>]*>/i,
  ];

  for (
    const padrao
    of padroes
  ) {
    const match =
      conteudo.match(
        padrao,
      );

    if (
      !match?.[1]
    ) {
      continue;
    }

    const url =
      converterImagemSteam(
        match[1],
      );

    if (url) {
      return url;
    }
  }

  return null;
}

// ==================================================
// BUSCA CAPA NA PÁGINA DA NOTÍCIA
// ==================================================

async function buscarImagemPaginaSteam(noticia) {
  const url = validarUrlSteam(noticia?.url, "pagina");
  if (!url) return null;
  try {
    const { buffer } = await baixarSteam(url, "pagina");
    return extrairImagemMetaSteam(buffer.toString("utf8"));
  } catch (error) {
    console.warn("PUBG News: nao foi possivel buscar a capa da pagina:", error.message);
    return null;
  }
}

// A assinatura do arquivo deve corresponder ao MIME anunciado.
function extensaoImagem(buffer, mime) {
  if (buffer.length < 12) return null;
  if (["image/jpeg", "image/jpg"].includes(mime) &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (mime === "image/png" && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (mime === "image/gif" && ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))) return "gif";
  if (mime === "image/webp" && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (mime === "image/avif" && buffer.toString("ascii", 4, 8) === "ftyp") {
    const tamanhoBox = Math.min(buffer.readUInt32BE(0), buffer.length);
    if (["avif", "avis"].includes(buffer.toString("ascii", 8, 12))) return "avif";
    for (let i = 16; i + 4 <= tamanhoBox; i += 4) {
      if (["avif", "avis"].includes(buffer.toString("ascii", i, i + 4))) return "avif";
    }
  }
  return null;
}

async function baixarImagemNoticia(urlImagem, noticiaId) {
  if (!urlImagem) return null;
  try {
    const { buffer, mime } = await baixarSteam(urlImagem, "imagem");
    const extensao = extensaoImagem(buffer, mime);
    if (!extensao) throw new Error("Assinatura da imagem invalida");
    const idSeguro = String(noticiaId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
    return { buffer, nome: `pubg-news-${idSeguro}.${extensao}` };
  } catch (error) {
    console.warn("PUBG News: imagem ignorada:", error.message);
    return null;
  }
}

async function prepararImagem(noticia) {
  const primeira = extrairImagemSteam(noticia.contents);
  let imagem = await baixarImagemNoticia(primeira, noticia.gid);
  if (!imagem) {
    const capa = await buscarImagemPaginaSteam(noticia);
    if (capa && capa !== primeira) imagem = await baixarImagemNoticia(capa, noticia.gid);
  }
  return imagem;
}

// Cache LRU por ciclo: guarda bytes (nao objetos Discord) e falhas de imagem.
// Cada servidor recebe um EmbedBuilder e AttachmentBuilder independentes.
function criarCacheImagens(limite = MAX_CACHE_IMAGENS) {
  const itens = new Map();
  let bytes = 0;
  return async (noticia) => {
    const id = String(noticia.gid ?? "");
    if (itens.has(id)) {
      const imagem = itens.get(id);
      itens.delete(id);
      itens.set(id, imagem);
      return imagem;
    }
    const imagem = await prepararImagem(noticia);
    const tamanho = imagem?.buffer.length ?? 0;
    if (!id || tamanho > limite) return imagem;
    while (itens.size && (bytes + tamanho > limite || itens.size >= LIMITE_NOTICIAS)) {
      const [chave, anterior] = itens.entries().next().value;
      bytes -= anterior?.buffer.length ?? 0;
      itens.delete(chave);
    }
    itens.set(id, imagem);
    bytes += tamanho;
    return imagem;
  };
}

// ==================================================
// LIMPA TEXTO DA STEAM
// ==================================================

function limparTextoSteam(
  texto,
) {
  if (!texto) {
    return "Nova publicação do PUBG disponível na Steam.";
  }

  let resultado =
    String(texto);

  // ==========================================
  // REMOVE:
  //
  // [img src="URL"][/img]
  // ==========================================

  resultado =
    resultado.replace(
      /\[img\s+src=["'][^"']+["'][^\]]*\]\s*\[\/img\]/gi,
      "",
    );

  // ==========================================
  // [img]URL[/img]
  // ==========================================

  resultado =
    resultado.replace(
      /\[img\][\s\S]*?\[\/img\]/gi,
      "",
    );

  // ==========================================
  // [img=URL]
  // ==========================================

  resultado =
    resultado.replace(
      /\[img=[^\]]+\]/gi,
      "",
    );

  // ==========================================
  // [url=URL]Texto[/url]
  // ==========================================

  resultado =
    resultado.replace(
      /\[url=[^\]]+\]([\s\S]*?)\[\/url\]/gi,
      "$1",
    );

  // ==========================================
  // [dynamiclink href="URL"]Texto[/dynamiclink]
  // ==========================================

  resultado =
    resultado.replace(
      /\[dynamiclink[^\]]*\]([\s\S]*?)\[\/dynamiclink\]/gi,
      "$1",
    );

  // ==========================================
  // [url]URL[/url]
  // ==========================================

  resultado =
    resultado.replace(
      /\[url\][\s\S]*?\[\/url\]/gi,
      "",
    );

  // ==========================================
  // REMOVE DEMAIS TAGS BBCODE
  //
  // Exemplos:
  //
  // [p]
  // [p align="center"]
  // [table equalcells="1"]
  // [h2]
  // [b]
  // ==========================================

  resultado =
    resultado.replace(
      /\[\/?[a-z0-9*]+[^\]]*\]/gi,
      "",
    );

  // ==========================================
  // REMOVE HTML
  // ==========================================

  resultado =
    resultado.replace(
      /<[^>]*>/g,
      "",
    );

  // ==========================================
  // ENTIDADES HTML
  // ==========================================

  resultado =
    resultado
      .replace(
        /&amp;/gi,
        "&",
      )
      .replace(
        /&quot;/gi,
        '"',
      )
      .replace(
        /&#39;/gi,
        "'",
      )
      .replace(
        /&lt;/gi,
        "<",
      )
      .replace(
        /&gt;/gi,
        ">",
      )
      .replace(
        /&nbsp;/gi,
        " ",
      );

  // ==========================================
  // NORMALIZA ESPAÇOS
  // ==========================================

  resultado =
    resultado
      .replace(
        /\r/g,
        "",
      )
      .replace(
        /\n{3,}/g,
        "\n\n",
      )
      .replace(
        /[ \t]{2,}/g,
        " ",
      )
      .trim();

  if (!resultado) {
    return "Nova publicação do PUBG disponível na Steam.";
  }

  // ==========================================
  // LIMITA TAMANHO DO EMBED
  // ==========================================

  if (
    resultado.length >
    1200
  ) {
    return (
      resultado.slice(
        0,
        1197,
      ) +
      "..."
    );
  }

  return resultado;
}

// ==================================================
// BUSCA NOTÍCIAS NA STEAM
// ==================================================

async function buscarNoticiasPubg(
  count =
    LIMITE_NOTICIAS,

  maxlength =
    1400,
) {
  const url =
    new URL(
      "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/",
    );

  url.searchParams.set(
    "appid",
    String(
      PUBG_APP_ID,
    ),
  );

  url.searchParams.set(
    "count",
    String(
      count,
    ),
  );

  url.searchParams.set(
    "maxlength",
    String(
      maxlength,
    ),
  );

  url.searchParams.set(
    "format",
    "json",
  );

  const { buffer } = await baixarSteam(url, "api");
  const dados = JSON.parse(buffer.toString("utf8"));
  const noticias = dados.appnews?.newsitems;
  if (!Array.isArray(noticias)) return [];
  const vistos = new Set();
  return noticias.filter(noticia => {
    const valor = noticia?.gid;
    if (typeof valor !== "string" && !Number.isSafeInteger(valor)) return false;
    const id = String(valor);
    if (!id.trim() || vistos.has(id)) return false;
    vistos.add(id);
    return true;
  });
}

// ==================================================
// BUSCA A NOTÍCIA MAIS RECENTE COMPLETA
// ==================================================

async function buscarUltimaNoticiaPubg() {
  const noticias =
    await buscarNoticiasPubg(
      1,

      // maxlength = 0
      // retorna o conteúdo completo.
      0,
    );

  return (
    noticias[0] ??
    null
  );
}

// ==================================================
// CRIA EMBED
// ==================================================

function criarEmbedNoticia(
  noticia,
) {
  const embed =
    new EmbedBuilder()

      .setColor(
        "#f2a900",
      )

      .setTitle(
        `📰 ${noticia.title || "Nova notícia do PUBG"}`.slice(0, 256),
      )

      .setDescription(
        limparTextoSteam(
          noticia.contents,
        ),
      )

      .setFooter({
        text:
          noticia.feedlabel
            ? `PUBG • ${noticia.feedlabel}`.slice(0, 2048)
            : "PUBG • Steam News",
      });

  // ==========================================
  // LINK
  // ==========================================

  const urlNoticia =
    validarUrlHttp(
      noticia.url,
    );

  if (urlNoticia && urlNoticia.length <= 2048) {
    embed.setURL(
      urlNoticia,
    );
  } else if (
    noticia.url
  ) {
    console.warn(
      "⚠️ PUBG News recebeu URL inválida ou longa demais.",
    );
  }

  // ==========================================
  // DATA
  // ==========================================

  const data = new Date(Number(noticia.date) * 1000);
  if (noticia.date != null && noticia.date !== "" && Number.isFinite(data.getTime())) {
    embed.setTimestamp(data);
  }

  return embed;
}

// ==================================================
// MONTA EMBED + IMAGEM
// ==================================================

async function criarPacoteNoticia(noticia, { obterImagem = prepararImagem, permitirImagem = true } = {}) {
  const embed = criarEmbedNoticia(noticia);
  const imagem = permitirImagem ? await obterImagem(noticia) : null;
  if (!imagem) return { embed, files: [] };
  embed.setImage(`attachment://${imagem.nome}`);
  return {
    embed,
    files: [new AttachmentBuilder(imagem.buffer, { name: imagem.nome })],
  };
}

// Usado tanto pelo monitor quanto pelo /config pubg-news.
// Nao repete envios com resultado incerto (erro de rede, timeout, etc.).
async function enviarNoticiaPubg(canal, noticia, content, obterImagem = prepararImagem) {
  const membroBot = canal.guild?.members?.me;
  const podeAnexar = membroBot && typeof canal.permissionsFor === "function"
    ? Boolean(canal.permissionsFor(membroBot)?.has(PermissionFlagsBits.AttachFiles))
    : true;
  const { embed, files } = await criarPacoteNoticia(noticia, {
    obterImagem, permitirImagem: podeAnexar,
  });
  const payload = { content, allowedMentions: { parse: [] }, embeds: [embed], files };
  try {
    return await canal.send(payload);
  } catch (error) {
    // Apenas recusas explicitas: corpo grande ou permissao ausente.
    if (!files.length || !(error.status === 413 || Number(error.code) === 40005 || Number(error.code) === 50013)) throw error;
    console.warn("PUBG News: anexo recusado; tentando publicar sem imagem.");
    return canal.send({ ...payload, embeds: [criarEmbedNoticia(noticia)], files: [] });
  }
}

// Serializa a configuracao manual e cada publicacao do mesmo servidor.
// Nao bloqueia outros servidores; falhas nao envenenam a fila.
function comTravaPubgNews(guildId, tarefa) {
  const anterior = travasGuild.get(guildId) ?? Promise.resolve();
  const atual = anterior.then(tarefa);
  const segura = atual.catch(() => {});
  travasGuild.set(guildId, segura);
  segura.then(() => {
    if (travasGuild.get(guildId) === segura) travasGuild.delete(guildId);
  });
  return atual;
}

async function salvarUltimoId(guildId, noticiaId) {
  await updateGuildConfig(guildId, { pubgNews: { lastNewsId: String(noticiaId) } });
}

function mesmaConfig(atual, esperada) {
  return Boolean(atual?.active && atual.channelId === esperada.channelId &&
    String(atual.lastNewsId ?? "") === String(esperada.lastNewsId ?? ""));
}

async function processarGuild(client, guild, noticias, obterImagem, pubgNews) {
  if (monitorEncerrado || !pubgNews?.active || !pubgNews.channelId || !noticias.length) return;
  const maisRecente = noticias[0];
  const indice = noticias.findIndex(n => String(n.gid) === String(pubgNews.lastNewsId));
  if (indice === 0) return;
  if (!pubgNews.lastNewsId || indice === -1) {
    // Mantem a politica original: baseline ausente/antigo nao gera enxurrada de noticias.
    await comTravaPubgNews(guild.id, async () => {
      const { pubgNews: atual } = await getGuildConfig(guild.id);
      if (!monitorEncerrado && mesmaConfig(atual, pubgNews)) await salvarUltimoId(guild.id, maisRecente.gid);
    });
    return;
  }
  const canal = await client.channels.fetch(pubgNews.channelId);
  if (!canal || !canal.isTextBased() || typeof canal.send !== "function" || canal.guildId !== guild.id) {
    console.warn(`PUBG News: canal invalido no servidor ${guild.id}.`);
    return;
  }
  const esperada = { ...pubgNews };
  for (const noticia of noticias.slice(0, indice).reverse()) {
    try {
      const enviado = await comTravaPubgNews(guild.id, async () => {
        const { pubgNews: atual } = await getGuildConfig(guild.id);
        if (monitorEncerrado || !mesmaConfig(atual, esperada)) return false;
        await enviarNoticiaPubg(canal, noticia, "📰 **Nova notícia do PUBG!**", obterImagem);
        // Avanca o cursor somente quando a mensagem for enviada.
        await salvarUltimoId(guild.id, noticia.gid);
        return true;
      });
      if (!enviado) break;
      esperada.lastNewsId = String(noticia.gid);
    } catch (error) {
      console.error(`Erro ao publicar PUBG News no servidor ${guild.id}:`, error.message);
      break;
    }
  }
}

async function executarVerificacao(client) {
  // Captura o cursor antes da consulta externa. Uma ativacao manual durante a
  // consulta nao pode fazer o monitor voltar a um baseline mais antigo.
  const servidores = [];
  for (const guild of client.guilds.cache.values()) {
    if (monitorEncerrado) return;
    try {
      const { pubgNews } = await getGuildConfig(guild.id);
      if (pubgNews?.active && pubgNews.channelId) servidores.push([guild, { ...pubgNews }]);
    } catch (error) {
      console.error(`Erro ao consultar configuracao de PUBG News no servidor ${guild.id}:`, error.message);
    }
  }
  if (monitorEncerrado || !servidores.length) return;
  let noticias;
  try {
    noticias = await buscarNoticiasPubg(LIMITE_NOTICIAS, 1400);
  } catch (error) {
    console.error("Erro ao consultar noticias do PUBG na Steam:", error.message);
    return;
  }
  if (monitorEncerrado || !noticias.length) return;
  const obterImagem = criarCacheImagens();
  for (const [guild, pubgNews] of servidores) {
    if (monitorEncerrado) return;
    try {
      await processarGuild(client, guild, noticias, obterImagem, pubgNews);
    } catch (error) {
      console.error(`Erro ao processar PUBG News no servidor ${guild.id}:`, error.message);
    }
  }
}

// Single flight: tick, inicializacao ou chamada manual compartilham o ciclo.
function verificarPubgNews(client) {
  if (monitorEncerrado) return Promise.resolve();
  if (!verificacaoEmAndamento) {
    verificacaoEmAndamento = executarVerificacao(client).finally(() => {
      verificacaoEmAndamento = null;
    });
  }
  return verificacaoEmAndamento;
}

// ==================================================
// INICIA MONITOR
// ==================================================

async function iniciarMonitorPubgNews(
  client,
) {
  if (
    monitorIniciado || monitorEncerrado
  ) {
    return;
  }

  monitorIniciado =
    true;

  // Primeira verificação ao iniciar.
  await verificarPubgNews(client).catch(error => {
    console.error("Erro na primeira verificacao de PUBG News:", error.message);
  });

  // O ready pode terminar depois de um pedido de encerramento.
  if (monitorEncerrado) return;
  // Depois, a cada 30 minutos.
  timerMonitor = setInterval(
    () => {
      verificarPubgNews(
        client,
      ).catch(
        (error) => {
          console.error(
            "Erro inesperado no monitor de PUBG News:",
            error,
          );
        },
      );
    },

    INTERVALO_VERIFICACAO,
  );

  timerMonitor.unref?.();

  console.log(
    "📰 Monitor de notícias do PUBG iniciado (verificação a cada 30 minutos).",
  );
}

// Impede novos ciclos e aguarda o ciclo atual, inclusive gravação do cursor.
function pararMonitorPubgNews() {
  monitorEncerrado = true;
  if (timerMonitor !== null) clearInterval(timerMonitor);
  timerMonitor = null;
  return verificacaoEmAndamento ?? Promise.resolve();
}

// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  buscarNoticiasPubg,
  buscarUltimaNoticiaPubg,
  criarEmbedNoticia,
  criarPacoteNoticia,
  enviarNoticiaPubg,
  comTravaPubgNews,
  verificarPubgNews,
  iniciarMonitorPubgNews,
  pararMonitorPubgNews,
};