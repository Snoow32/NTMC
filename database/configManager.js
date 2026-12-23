const { isDeepStrictEqual } = require("node:util");
const db = require("./database");

// Mesmo contrato publico e schema do configManager anterior.
function criarConfigServidor() {
  return {
    auditLog: { active: false, channelId: null, deleteAfter: 0 },
    welcome: { channelId: null },
    autoRole: {
      user: { roleId: null, active: false },
      bot: { roleId: null, active: false },
    },
    music: { channelId: null },
    blockChannels: [],
    autoKick: [],
    pubgRank: [],
    pubgNews: { active: false, channelId: null, lastNewsId: null },
  };
}

const chavesProibidas = new Set(["__proto__", "constructor", "prototype"]);
function validarChave(chave) {
  if (chavesProibidas.has(chave)) throw new TypeError("Chave de configuração inválida.");
}
function mergeDeep(original, novosDados) {
  for (const [chave, valor] of Object.entries(novosDados ?? {})) {
    validarChave(chave);
    if (valor !== null && typeof valor === "object" && !Array.isArray(valor)) {
      if (!Object.hasOwn(original, chave) || !original[chave] ||
          typeof original[chave] !== "object" || Array.isArray(original[chave])) {
        original[chave] = {};
      }
      mergeDeep(original[chave], valor);
    } else {
      original[chave] = valor;
    }
  }
  return original;
}
function normalizarConfig(config) {
  const normalizada = mergeDeep(criarConfigServidor(), config || {});
  for (const lista of ["blockChannels", "autoKick", "pubgRank"]) {
    if (!Array.isArray(normalizada[lista])) normalizada[lista] = [];
  }
  return normalizada;
}
const bool = n => n === 1;
const inteiroBool = v => v ? 1 : 0;
const textoOuNulo = v => v || null;

// Consultas e gravacoes preparadas; nenhuma migracao de schema necessaria.
const buscarGuild = db.prepare("SELECT * FROM guild_settings WHERE guild_id = ?");
const listarGuilds = db.prepare("SELECT * FROM guild_settings ORDER BY guild_id");
const inserirGuildPadrao = db.prepare("INSERT OR IGNORE INTO guild_settings (guild_id) VALUES (?)");
const apagarGuilds = db.prepare("DELETE FROM guild_settings");
const marcarAtualizacao = db.prepare("UPDATE guild_settings SET updated_at = CURRENT_TIMESTAMP WHERE guild_id = ?");
const campos = [
  "audit_active", "audit_channel_id", "audit_delete_after", "welcome_channel_id",
  "autorole_user_role_id", "autorole_user_active", "autorole_bot_role_id", "autorole_bot_active",
  "music_channel_id", "pubg_news_active", "pubg_news_channel_id", "pubg_news_last_news_id",
];
// IS NOT trata NULL corretamente. Uma atualizacao sem alteracoes nao grava a linha.
const atualizarGuild = db.prepare(`
  INSERT INTO guild_settings (guild_id, ${campos.join(", ")}, updated_at)
  VALUES (?, ${campos.map(() => "?").join(", ")}, CURRENT_TIMESTAMP)
  ON CONFLICT(guild_id) DO UPDATE SET
    ${campos.map(c => `${c} = excluded.${c}`).join(", ")}, updated_at = CURRENT_TIMESTAMP
  WHERE ${campos.map(c => `guild_settings.${c} IS NOT excluded.${c}`).join(" OR ")}
`);
function valoresPrincipais(config) {
  const segundos = Number(config.auditLog.deleteAfter);
  return [
    inteiroBool(config.auditLog.active), textoOuNulo(config.auditLog.channelId),
    Number.isFinite(segundos) ? Math.max(0, Math.trunc(segundos)) : 0,
    textoOuNulo(config.welcome.channelId),
    textoOuNulo(config.autoRole.user.roleId), inteiroBool(config.autoRole.user.active),
    textoOuNulo(config.autoRole.bot.roleId), inteiroBool(config.autoRole.bot.active),
    textoOuNulo(config.music.channelId), inteiroBool(config.pubgNews.active),
    textoOuNulo(config.pubgNews.channelId), textoOuNulo(config.pubgNews.lastNewsId),
  ];
}
function configDaLinha(row) {
  const config = criarConfigServidor();
  config.auditLog = { active: bool(row.audit_active), channelId: row.audit_channel_id, deleteAfter: row.audit_delete_after };
  config.welcome.channelId = row.welcome_channel_id;
  config.autoRole.user = { roleId: row.autorole_user_role_id, active: bool(row.autorole_user_active) };
  config.autoRole.bot = { roleId: row.autorole_bot_role_id, active: bool(row.autorole_bot_active) };
  config.music.channelId = row.music_channel_id;
  config.pubgNews = { active: bool(row.pubg_news_active), channelId: row.pubg_news_channel_id, lastNewsId: row.pubg_news_last_news_id };
  return config;
}

// A ordem de rowid e a semantica das listas anteriores sao preservadas.
const listas = [
  {
    nome: "blockChannels", tabela: "blocked_channels", colunas: ["channel_id"],
    ler: r => r.channel_id,
    linhas: config => config.blockChannels.filter(Boolean).map(id => [String(id)]),
    incremental: true,
  },
  {
    nome: "autoKick", tabela: "autokick_rules", colunas: ["user_id", "target_id", "active"],
    ler: r => ({ usuarioId: r.user_id, alvoId: r.target_id, active: bool(r.active) }),
    linhas: config => config.autoKick.filter(r => r?.usuarioId && r?.alvoId)
      .map(r => [String(r.usuarioId), String(r.alvoId), inteiroBool(r.active)]),
    // Nao altera a semantica de gravacao de regras modificadas do auto-kick.
    incremental: false,
  },
  {
    nome: "pubgRank", tabela: "pubg_rank_players", colunas: ["account_id", "nick", "added_at", "added_by"],
    ler: r => ({ accountId: r.account_id, nick: r.nick, addedAt: r.added_at, addedBy: r.added_by }),
    linhas: config => config.pubgRank.filter(j => j?.accountId && j?.nick)
      .map(j => [String(j.accountId), String(j.nick), textoOuNulo(j.addedAt), textoOuNulo(j.addedBy)]),
    incremental: true,
  },
];
for (const l of listas) {
  const colunas = l.colunas.join(", ");
  l.buscar = db.prepare(`SELECT ${colunas} FROM ${l.tabela} WHERE guild_id = ? ORDER BY rowid`);
  l.buscarTudo = db.prepare(`SELECT guild_id, ${colunas} FROM ${l.tabela} ORDER BY guild_id, rowid`);
  l.apagar = db.prepare(`DELETE FROM ${l.tabela} WHERE guild_id = ?`);
  l.inserir = db.prepare(`INSERT INTO ${l.tabela} (guild_id, ${colunas}) VALUES (?, ${l.colunas.map(() => "?").join(", ")})`);
  if (l.incremental) l.apagarUm = db.prepare(`DELETE FROM ${l.tabela} WHERE guild_id = ? AND ${l.colunas[0]} = ?`);
}
function lerGuildConfigSync(guildId) {
  const row = buscarGuild.get(guildId);
  if (!row) return null;
  const config = configDaLinha(row);
  for (const l of listas) config[l.nome] = l.buscar.all(guildId).map(l.ler);
  return config;
}
const transacaoLeitura = db.transaction(lerGuildConfigSync);
const transacaoCriar = db.transaction(guildId => {
  inserirGuildPadrao.run(guildId);
  return lerGuildConfigSync(guildId);
});

// Evita tocar em listas inalteradas. Inclusoes no final e remocoes simples
// preservam a ordem sem regravar as outras linhas. Reordenacoes, edicoes e
// duplicatas usam a gravacao anterior, mantendo as restricoes e o rollback.
function sincronizarLista(guildId, l, antes, depois) {
  if (isDeepStrictEqual(antes, depois)) return false;
  if (l.incremental) {
    const chavesNovas = new Set(depois.map(r => r[0]));
    if (chavesNovas.size === depois.length) {
      const mantidas = antes.filter(r => chavesNovas.has(r[0]));
      if (isDeepStrictEqual(mantidas, depois.slice(0, mantidas.length))) {
        for (const r of antes) if (!chavesNovas.has(r[0])) l.apagarUm.run(guildId, r[0]);
        for (const r of depois.slice(mantidas.length)) l.inserir.run(guildId, ...r);
        return true;
      }
    }
  }
  l.apagar.run(guildId);
  for (const r of depois) l.inserir.run(guildId, ...r);
  return true;
}
function salvarGuildConfigSync(guildId, config, anterior) {
  const normalizada = normalizarConfig(config);
  const principal = atualizarGuild.run(guildId, ...valoresPrincipais(normalizada));
  let listaAlterada = false;
  for (const l of listas) {
    if (sincronizarLista(guildId, l, anterior ? l.linhas(anterior) : [], l.linhas(normalizada))) {
      listaAlterada = true;
    }
  }
  if (listaAlterada && principal.changes === 0) marcarAtualizacao.run(guildId);
  return normalizada;
}

// Toda mutacao le o SQLite diretamente, nunca o cache. BEGIN IMMEDIATE evita
// perder atualizacoes concorrentes entre processos e upgrades de snapshot WAL.
const transacaoAtualizarGuild = db.transaction((guildId, novosDados) => {
  const anterior = lerGuildConfigSync(guildId);
  const config = anterior ? structuredClone(anterior) : criarConfigServidor();
  mergeDeep(config, novosDados);
  return salvarGuildConfigSync(guildId, config, anterior);
});
const transacaoAtualizarGuildAtomic = db.transaction((guildId, modificador) => {
  const anterior = lerGuildConfigSync(guildId);
  const config = anterior ? structuredClone(anterior) : criarConfigServidor();
  const resultado = modificador(config);
  if (resultado && typeof resultado.then === "function") {
    // Rejeitar a Promise tambem evita uma rejeicao nao tratada fora da transacao.
    Promise.resolve(resultado).catch(() => {});
    throw new TypeError("O modificador de updateGuildConfigAtomic precisa ser síncrono.");
  }
  const configSalva = salvarGuildConfigSync(guildId, config, anterior);
  return { config: configSalva, resultado };
});
const transacaoSetGuildValue = db.transaction((guildId, partes, valor) => {
  const anterior = lerGuildConfigSync(guildId);
  const config = anterior ? structuredClone(anterior) : criarConfigServidor();
  let objeto = config;
  for (const chave of partes.slice(0, -1)) {
    if (!Object.hasOwn(objeto, chave) || !objeto[chave] || typeof objeto[chave] !== "object" || Array.isArray(objeto[chave])) {
      objeto[chave] = {};
    }
    objeto = objeto[chave];
  }
  objeto[partes.at(-1)] = valor;
  return salvarGuildConfigSync(guildId, config, anterior);
});
const transacaoSalvarTudo = db.transaction(configCompleta => {
  // API de substituicao integral mantida para migracoes. Nunca apaga Premier.
  apagarGuilds.run();
  for (const [guildId, config] of Object.entries(configCompleta || {})) {
    salvarGuildConfigSync(guildId, config, null);
  }
});
const transacaoCarregarTudo = db.transaction(() => {
  const guilds = new Map(listarGuilds.all().map(row => [row.guild_id, configDaLinha(row)]));
  for (const l of listas) {
    for (const row of l.buscarTudo.all()) guilds.get(row.guild_id)?.[l.nome].push(l.ler(row));
  }
  return Object.fromEntries(guilds);
});

// Cache apenas para leituras publicas. JSON isolado impede alteracoes acidentais
// por referencia. Limites: 256 entradas, 4 MiB serializados e 30 segundos.
// data_version detecta commits de outras conexoes; total_changes() detecta
// mudancas na conexao atual (inclusive SQL externo ao configManager).
const consultarVersao = db.prepare("SELECT data_version AS versao, total_changes() AS mudancas FROM pragma_data_version");
const TTL_MS = 30_000;
const MAX_ENTRADAS = 256;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ENTRADA_BYTES = 128 * 1024;
const cache = new Map();
let bytesCache = 0;
let versaoCache = null;
function mesmaVersao(a, b) {
  return a && b && a.versao === b.versao && a.mudancas === b.mudancas;
}
function sincronizarVersao() {
  const versao = consultarVersao.get();
  if (!mesmaVersao(versaoCache, versao)) {
    cache.clear();
    bytesCache = 0;
    versaoCache = versao;
  }
  return versao;
}
function removerCache(chave) {
  const entrada = cache.get(chave);
  if (entrada) {
    cache.delete(chave);
    bytesCache -= entrada.bytes;
  }
}
function guardarCache(chave, config) {
  const json = JSON.stringify(config);
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > MAX_ENTRADA_BYTES) return;
  removerCache(chave);
  while (cache.size >= MAX_ENTRADAS || bytesCache + bytes > MAX_BYTES) removerCache(cache.keys().next().value);
  cache.set(chave, { json, bytes, expira: Date.now() + TTL_MS });
  bytesCache += bytes;
}

async function getGuildConfig(guildId) {
  // Nao usa nem popula o cache se chamado dentro de uma transacao externa.
  if (db.inTransaction) return lerGuildConfigSync(guildId) || transacaoCriar.immediate(guildId);
  const antes = sincronizarVersao();
  const chave = guildId;
  const entrada = cache.get(chave);
  if (entrada && entrada.expira > Date.now()) {
    cache.delete(chave);
    cache.set(chave, entrada); // LRU
    return JSON.parse(entrada.json);
  }
  removerCache(chave);
  let config = transacaoLeitura(guildId);
  const criou = !config;
  // Mantem a criacao implicita do servidor apenas na primeira consulta.
  if (criou) config = transacaoCriar.immediate(guildId);
  const depois = sincronizarVersao();
  // Se outro processo escreveu durante a leitura, nao guarda snapshot antigo.
  if (mesmaVersao(antes, depois) || (criou && antes.versao === depois.versao)) guardarCache(chave, config);
  return config;
}
async function carregarTudo() { return transacaoCarregarTudo(); }
async function salvarTudo(config) {
  transacaoSalvarTudo.immediate(config || {});
  return carregarTudo();
}
async function updateGuildConfig(guildId, novosDados) {
  return transacaoAtualizarGuild.immediate(guildId, novosDados);
}
async function updateGuildConfigAtomic(guildId, modificador) {
  if (typeof modificador !== "function") throw new TypeError("O modificador precisa ser uma função.");
  return transacaoAtualizarGuildAtomic.immediate(guildId, modificador);
}
async function setGuildValue(guildId, caminho, valor) {
  if (typeof caminho !== "string" || !caminho.trim()) throw new TypeError("O caminho precisa ser uma string válida.");
  const partes = caminho.split(".");
  for (const parte of partes) validarChave(parte);
  return transacaoSetGuildValue.immediate(guildId, partes, valor);
}
module.exports = { carregarTudo, salvarTudo, getGuildConfig, updateGuildConfig, updateGuildConfigAtomic, setGuildValue };
