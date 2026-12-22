const {
  EmbedBuilder,
  AttachmentBuilder,
} = require("discord.js");

const {
  fetchComTimeout,
} = require("../utils/fetchComTimeout");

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

// Máximo permitido para a imagem.
const MAX_IMAGEM_BYTES =
  20 * 1024 * 1024;

let monitorIniciado = false;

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

  return validarUrlHttp(
    url,
  );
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

async function buscarImagemPaginaSteam(
  noticia,
) {
  const urlNoticia =
    validarUrlHttp(
      noticia?.url,
    );

  if (!urlNoticia) {
    return null;
  }

  try {
    const url =
      new URL(
        urlNoticia,
      );

    const host =
      url.hostname
        .toLowerCase();

    // A API da Steam pode retornar a notícia
    // através do domínio akamaihd.net.
    const dominioSteam =
      host ===
        "steamcommunity.com" ||

      host.endsWith(
        ".steamcommunity.com",
      ) ||

      host ===
        "store.steampowered.com" ||

      host.endsWith(
        ".steampowered.com",
      ) ||

      host ===
        "steamstore-a.akamaihd.net";

    if (
      !dominioSteam
    ) {
      return null;
    }

    const resposta =
      await fetchComTimeout(
        urlNoticia,
        {
          redirect:
            "follow",

          headers: {
            "User-Agent":
              "Mozilla/5.0 NTMC-Discord-Bot/1.0",

            Accept:
              "text/html,application/xhtml+xml",
          },
        },
      );

    if (
      !resposta.ok
    ) {
      console.warn(
        `⚠️ Página da notícia respondeu HTTP ${resposta.status}`,
      );

      return null;
    }

    const html =
      await resposta.text();

    return extrairImagemMetaSteam(
      html,
    );
  } catch (
    error
  ) {
    console.warn(
      "⚠️ Não consegui buscar a imagem da página da Steam:",
      error.message,
    );

    return null;
  }
}

// ==================================================
// EXTENSÃO PELO MIME
// ==================================================

function extensaoPorMime(
  mime,
) {
  const tipos = {
    "image/jpeg":
      "jpg",

    "image/jpg":
      "jpg",

    "image/png":
      "png",

    "image/webp":
      "webp",

    "image/gif":
      "gif",

    "image/avif":
      "avif",
  };

  return (
    tipos[mime] ??
    null
  );
}

// ==================================================
// BAIXA IMAGEM DA NOTÍCIA
// ==================================================

async function baixarImagemNoticia(
  urlImagem,
  noticiaId,
) {
  if (!urlImagem) {
    return null;
  }

  try {
    const resposta =
      await fetchComTimeout(
        urlImagem,
        {
          redirect:
            "follow",

          headers: {
            "User-Agent":
              "Mozilla/5.0 NTMC-Discord-Bot/1.0",

            Accept:
              "image/*",
          },
        },
      );

    if (
      !resposta.ok
    ) {
      console.warn(
        `⚠️ Imagem respondeu HTTP ${resposta.status}`,
      );

      return null;
    }

    // ==========================================
    // MIME
    // ==========================================

    const mime =
      (
        resposta.headers
          .get(
            "content-type",
          ) ||
        ""
      )
        .split(";")[0]
        .trim()
        .toLowerCase();

    if (
      !mime.startsWith(
        "image/",
      )
    ) {
      console.warn(
        `⚠️ O arquivo encontrado não é imagem: ${mime}`,
      );

      return null;
    }

    // ==========================================
    // TAMANHO INFORMADO PELO SERVIDOR
    // ==========================================

    const tamanhoInformado =
      Number(
        resposta.headers
          .get(
            "content-length",
          ),
      );

    if (
      Number.isFinite(
        tamanhoInformado,
      ) &&
      tamanhoInformado >
        MAX_IMAGEM_BYTES
    ) {
      console.warn(
        `⚠️ Imagem ignorada: ${(
          tamanhoInformado /
          1024 /
          1024
        ).toFixed(
          2,
        )} MB`,
      );

      return null;
    }

    // ==========================================
    // BAIXA O ARQUIVO
    // ==========================================

    const arrayBuffer =
      await resposta
        .arrayBuffer();

    const buffer =
      Buffer.from(
        arrayBuffer,
      );

    // ==========================================
    // CONFERE TAMANHO REAL
    // ==========================================

    if (
      buffer.length >
      MAX_IMAGEM_BYTES
    ) {
      console.warn(
        `⚠️ Imagem ignorada: ${(
          buffer.length /
          1024 /
          1024
        ).toFixed(
          2,
        )} MB`,
      );

      return null;
    }

    // ==========================================
    // EXTENSÃO
    // ==========================================

    const extensao =
      extensaoPorMime(
        mime,
      );

    if (!extensao) {
      console.warn(
        `⚠️ Formato não suportado: ${mime}`,
      );

      return null;
    }

    const idSeguro =
      String(
        noticiaId ||
        Date.now(),
      )
        .replace(
          /[^a-zA-Z0-9_-]/g,
          "",
        );

    const nome =
      `pubg-news-${idSeguro}.${extensao}`;

    const attachment =
      new AttachmentBuilder(
        buffer,
        {
          name:
            nome,
        },
      );

    console.log(
      `🖼️ Imagem PUBG preparada: ${(
        buffer.length /
        1024 /
        1024
      ).toFixed(
        2,
      )} MB`,
    );

    return {
      attachment,
      nome,
    };
  } catch (
    error
  ) {
    console.warn(
      "⚠️ Não consegui baixar a imagem da notícia:",
      error.message,
    );

    return null;
  }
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

  const resposta =
    await fetchComTimeout(
      url,
      {
        headers: {
          "User-Agent":
            "NTMC-Discord-Bot/1.0",
        },
      },
    );

  if (
    !resposta.ok
  ) {
    throw new Error(
      `Steam News respondeu HTTP ${resposta.status}`,
    );
  }

  const dados =
    await resposta.json();

  const noticias =
    dados.appnews
      ?.newsitems;

  return Array.isArray(
    noticias,
  )
    ? noticias
    : [];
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
        `📰 ${
          noticia.title ||
          "Nova notícia do PUBG"
        }`,
      )

      .setDescription(
        limparTextoSteam(
          noticia.contents,
        ),
      )

      .setFooter({
        text:
          noticia.feedlabel
            ? `PUBG • ${noticia.feedlabel}`
            : "PUBG • Steam News",
      });

  // ==========================================
  // LINK
  // ==========================================

  const urlNoticia =
    validarUrlHttp(
      noticia.url,
    );

  if (
    urlNoticia
  ) {
    embed.setURL(
      urlNoticia,
    );
  } else if (
    noticia.url
  ) {
    console.warn(
      "⚠️ PUBG News recebeu URL inválida:",
      noticia.url,
    );
  }

  // ==========================================
  // DATA
  // ==========================================

  if (
    Number.isFinite(
      Number(
        noticia.date,
      ),
    )
  ) {
    embed.setTimestamp(
      new Date(
        Number(
          noticia.date,
        ) *
          1000,
      ),
    );
  }

  return embed;
}

// ==================================================
// MONTA EMBED + IMAGEM
// ==================================================

async function criarPacoteNoticia(
  noticia,
) {
  const embed =
    criarEmbedNoticia(
      noticia,
    );

  // ==========================================
  // PRIMEIRA TENTATIVA:
  //
  // conteúdo da própria notícia.
  //
  // Aqui conseguimos reconhecer:
  //
  // [img src="{STEAM_CLAN_IMAGE}/..."]
  // ==========================================

  let imagemUrl =
    extrairImagemSteam(
      noticia.contents,
    );

  // ==========================================
  // FALLBACK:
  //
  // tenta pegar og:image / twitter:image
  // da página da Steam.
  // ==========================================

  if (!imagemUrl) {
    imagemUrl =
      await buscarImagemPaginaSteam(
        noticia,
      );
  }

  if (!imagemUrl) {
    console.warn(
      `⚠️ Nenhuma imagem encontrada para a notícia ${noticia.gid}.`,
    );

    return {
      embed,
      files: [],
    };
  }

  console.log(
    "🖼️ Imagem encontrada:",
    imagemUrl,
  );

  // ==========================================
  // BAIXA
  // ==========================================

  const imagem =
    await baixarImagemNoticia(
      imagemUrl,
      noticia.gid,
    );

  if (!imagem) {
    return {
      embed,
      files: [],
    };
  }

  // ==========================================
  // USA O ARQUIVO ANEXADO COMO IMAGEM
  // DO EMBED.
  // ==========================================

  embed.setImage(
    `attachment://${imagem.nome}`,
  );

  return {
    embed,

    files: [
      imagem.attachment,
    ],
  };
}

// ==================================================
// SALVA ÚLTIMO ID PROCESSADO
// ==================================================

async function salvarUltimoId(
  guildId,
  noticiaId,
) {
  await updateGuildConfig(
    guildId,
    {
      pubgNews: {
        lastNewsId:
          String(
            noticiaId,
          ),
      },
    },
  );
}

// ==================================================
// PROCESSA UM SERVIDOR
// ==================================================

async function processarGuild(
  client,
  guild,
  noticias,
) {
  const config =
    await getGuildConfig(
      guild.id,
    );

  const pubgNews =
    config.pubgNews;

  // ==========================================
  // DESATIVADO
  // ==========================================

  if (
    !pubgNews?.active ||
    !pubgNews?.channelId
  ) {
    return;
  }

  const noticiaMaisRecente =
    noticias[0];

  if (
    !noticiaMaisRecente
  ) {
    return;
  }

  // ==========================================
  // PRIMEIRA EXECUÇÃO
  //
  // Apenas cria baseline.
  // ==========================================

  if (
    !pubgNews.lastNewsId
  ) {
    await salvarUltimoId(
      guild.id,
      noticiaMaisRecente.gid,
    );

    return;
  }

  const ultimoId =
    String(
      pubgNews.lastNewsId,
    );

  // ==========================================
  // LOCALIZA ÚLTIMA NOTÍCIA ENVIADA
  // ==========================================

  const indiceUltima =
    noticias.findIndex(
      (noticia) =>
        String(
          noticia.gid,
        ) ===
        ultimoId,
    );

  // ==========================================
  // JÁ É A MAIS RECENTE
  // ==========================================

  if (
    indiceUltima ===
    0
  ) {
    return;
  }

  // ==========================================
  // BASELINE ANTIGO
  // ==========================================

  if (
    indiceUltima ===
    -1
  ) {
    console.warn(
      `📰 PUBG News: baseline antigo não encontrado no servidor ${guild.id}. Atualizando.`,
    );

    await salvarUltimoId(
      guild.id,
      noticiaMaisRecente.gid,
    );

    return;
  }

  // ==========================================
  // NOTÍCIAS NOVAS
  // ==========================================

  const novasNoticias =
    noticias
      .slice(
        0,
        indiceUltima,
      )
      .reverse();

  // ==========================================
  // BUSCA CANAL
  // ==========================================

  let canal;

  try {
    canal =
      await client.channels
        .fetch(
          pubgNews.channelId,
        );
  } catch (
    error
  ) {
    console.error(
      `Erro ao buscar canal de PUBG News no servidor ${guild.id}:`,
      error,
    );

    return;
  }

  if (
    !canal ||
    !canal.isTextBased()
  ) {
    console.error(
      `Canal de PUBG News inválido no servidor ${guild.id}.`,
    );

    return;
  }

  // ==========================================
  // PUBLICA
  // ==========================================

  for (
    const noticia
    of novasNoticias
  ) {
    try {
      const {
        embed,
        files,
      } =
        await criarPacoteNoticia(
          noticia,
        );

      await canal.send({
        content:
          "📰 **Nova notícia do PUBG!**",

        embeds: [
          embed,
        ],

        files,

        allowedMentions: {
          parse: [],
        },
      });

      // Salva somente depois de enviar.
      await salvarUltimoId(
        guild.id,
        noticia.gid,
      );
    } catch (
      error
    ) {
      console.error(
        `Erro ao publicar PUBG News no servidor ${guild.id}:`,
        error,
      );

      break;
    }
  }
}

// ==================================================
// VERIFICA TODOS OS SERVIDORES
// ==================================================

async function verificarPubgNews(
  client,
) {
  let noticias;

  try {
    // Para o monitor usamos resumo de 1400
    // caracteres para evitar buscar 50 notícias
    // completas a cada 30 minutos.
    noticias =
      await buscarNoticiasPubg(
        LIMITE_NOTICIAS,
        1400,
      );
  } catch (
    error
  ) {
    console.error(
      "Erro ao consultar notícias do PUBG na Steam:",
      error,
    );

    return;
  }

  if (
    noticias.length ===
    0
  ) {
    return;
  }

  for (
    const guild
    of client.guilds.cache.values()
  ) {
    try {
      await processarGuild(
        client,
        guild,
        noticias,
      );
    } catch (
      error
    ) {
      console.error(
        `Erro ao processar PUBG News no servidor ${guild.id}:`,
        error,
      );
    }
  }
}

// ==================================================
// INICIA MONITOR
// ==================================================

async function iniciarMonitorPubgNews(
  client,
) {
  if (
    monitorIniciado
  ) {
    return;
  }

  monitorIniciado =
    true;

  // Primeira verificação ao iniciar.
  await verificarPubgNews(
    client,
  );

  // Depois, a cada 30 minutos.
  setInterval(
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

  console.log(
    "📰 Monitor de notícias do PUBG iniciado (verificação a cada 30 minutos).",
  );
}

// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  buscarNoticiasPubg,
  buscarUltimaNoticiaPubg,
  criarEmbedNoticia,
  criarPacoteNoticia,
  verificarPubgNews,
  iniciarMonitorPubgNews,
};