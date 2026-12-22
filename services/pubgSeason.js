const {
  fetchComTimeout,
} = require("../utils/fetchComTimeout");

// ==================================================
// CACHE DA TEMPORADA ATUAL
//
// A temporada é compartilhada por todos os comandos
// que precisarem dela.
//
// O cache dura 6 horas.
// ==================================================

const CACHE_TEMPORADA_MS =
  6 * 60 * 60 * 1000;

let cacheTemporada = {
  id: null,
  expiraEm: 0,
};

// ==================================================
// CONSULTA EM ANDAMENTO
//
// Evita isto:
//
// /pubg consulta temporada
// /rank consulta temporada
//
// acontecendo ao mesmo tempo e gerando duas
// requisições idênticas para a API.
// ==================================================

let consultaEmAndamento =
  null;

// ==================================================
// HEADERS DA API PUBG
// ==================================================

function criarHeaders(apiKey) {
  return {
    Authorization:
      `Bearer ${apiKey}`,

    Accept:
      "application/vnd.api+json",
  };
}

// ==================================================
// CONSULTA A API
// ==================================================

async function consultarTemporadaAtual(
  apiKey,
) {
  const resposta =
    await fetchComTimeout(
      "https://api.pubg.com/shards/steam/seasons",
      {
        headers:
          criarHeaders(
            apiKey,
          ),
      },
    );

  if (!resposta.ok) {
    throw new Error(
      `Erro ao buscar temporadas: HTTP ${resposta.status}`,
    );
  }

  const dados =
    await resposta.json();

  // ==========================================
  // PRIMEIRO:
  //
  // temporada atual e que não seja offseason
  //
  // SE NÃO EXISTIR:
  //
  // qualquer temporada marcada como atual
  // ==========================================

  const temporadaAtual =
    dados.data?.find(
      (temporada) =>
        temporada.attributes
          ?.isCurrentSeason ===
          true &&

        temporada.attributes
          ?.isOffseason ===
          false,
    ) ??
    dados.data?.find(
      (temporada) =>
        temporada.attributes
          ?.isCurrentSeason ===
          true,
    );

  if (!temporadaAtual) {
    throw new Error(
      "A API não informou uma temporada atual.",
    );
  }

  return temporadaAtual.id;
}

// ==================================================
// PEGA TEMPORADA ATUAL
// ==================================================

async function obterTemporadaAtual(
  apiKey,
) {
  if (!apiKey) {
    throw new Error(
      "PUBG_API_KEY não configurada.",
    );
  }

  const agora =
    Date.now();

  // ==========================================
  // CACHE AINDA VÁLIDO
  // ==========================================

  if (
    cacheTemporada.id &&
    agora <
      cacheTemporada.expiraEm
  ) {
    return cacheTemporada.id;
  }

  // ==========================================
  // OUTRO COMANDO JÁ ESTÁ CONSULTANDO
  //
  // Apenas esperamos a mesma Promise.
  // ==========================================

  if (consultaEmAndamento) {
    return consultaEmAndamento;
  }

  // ==========================================
  // NOVA CONSULTA
  // ==========================================

  consultaEmAndamento =
    (async () => {
      const seasonId =
        await consultarTemporadaAtual(
          apiKey,
        );

      cacheTemporada = {
        id:
          seasonId,

        expiraEm:
          Date.now() +
          CACHE_TEMPORADA_MS,
      };

      console.log(
        `🏆 Temporada atual do PUBG: ${seasonId}`,
      );

      return seasonId;
    })();

  try {
    return await consultaEmAndamento;
  } finally {
    consultaEmAndamento =
      null;
  }
}

// ==================================================
// LIMPA O CACHE (Caso futuramente for necessário)
// ==================================================

function limparCacheTemporada() {
  cacheTemporada = {
    id: null,
    expiraEm: 0,
  };
}

// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  obterTemporadaAtual,
  limparCacheTemporada,
};