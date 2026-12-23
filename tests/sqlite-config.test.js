const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const arquivo = require.resolve("../database/configManager");
const schema = fs.readFileSync(path.join(__dirname, "../database/schema.sql"), "utf8");

// No projeto, testa o driver real melhor-sqlite3. Em ambientes sem npm,
// usa o SQLite nativo do Node 22.16+ com uma pequena adaptacao de transacoes.
// Em ambos, SQL, constraints, arquivos, rollback e WAL sao reais.
let Better;
try { require.resolve("better-sqlite3"); Better = require("better-sqlite3"); }
catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; }
if (!Better) console.log("[sqlite-config] Driver de teste: node:sqlite (fallback; SQL real)");
else console.log("[sqlite-config] Driver de teste: better-sqlite3");
function abrir(nome) {
  const real = Better ? new Better(nome, { timeout: 5000 }) : new (require("node:sqlite").DatabaseSync)(nome);
  real.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
  return real;
}
function facade(real) {
  const chamadas = [];
  let savepoint = 0;
  function transacao(fn, modo) {
    return (...args) => {
      const interna = real.isTransaction;
      const sp = `teste_${++savepoint}`;
      real.exec(interna ? `SAVEPOINT ${sp}` : `BEGIN ${modo}`);
      try {
        const valor = fn(...args);
        real.exec(interna ? `RELEASE ${sp}` : "COMMIT");
        return valor;
      } catch (erro) {
        real.exec(interna ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : "ROLLBACK");
        throw erro;
      }
    };
  }
  return {
    chamadas,
    get inTransaction() { return Better ? real.inTransaction : real.isTransaction; },
    prepare(sql) {
      const stmt = real.prepare(sql);
      return Object.fromEntries(["get", "all", "run"].map(m => [m, (...args) => {
        chamadas.push({ m, sql });
        return stmt[m](...args);
      }]));
    },
    transaction(fn) {
      if (Better) return real.transaction(fn);
      const executar = transacao(fn, "DEFERRED");
      executar.immediate = transacao(fn, "IMMEDIATE");
      return executar;
    },
  };
}
function montar(t, persistente = false) {
  const pasta = persistente ? fs.mkdtempSync(path.join(os.tmpdir(), "ntmc-sqlite-test-")) : null;
  const nome = pasta ? path.join(pasta, "test.db") : ":memory:";
  const real = abrir(nome);
  real.exec(schema);
  const db = facade(real);
  const mod = new Module(arquivo, module);
  mod.filename = arquivo;
  mod.paths = module.paths;
  const requireOriginal = mod.require.bind(mod);
  mod.require = id => id === "./database" ? db : requireOriginal(id);
  mod._compile(fs.readFileSync(arquivo, "utf8"), arquivo);
  t.after(() => { real.close(); if (pasta) fs.rmSync(pasta, { recursive: true, force: true }); });
  return {
    api: mod.exports, real, db, nome,
    mudancas: () => real.prepare("SELECT total_changes() AS n").get().n,
    linha: id => real.prepare("SELECT * FROM guild_settings WHERE guild_id=?").get(id),
    contar: tabela => real.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n,
    ids: (tabela, guildId = "g") => real.prepare(`SELECT rowid FROM ${tabela} WHERE guild_id=? ORDER BY rowid`).all(guildId).map(r => r.rowid),
  };
}
const regra = (u, a, active = true) => ({ usuarioId: u, alvoId: a, active });
const jogador = (id, nick) => ({ accountId: id, nick, addedAt: "2026-01-01", addedBy: "admin" });
const amostra = () => ({
  auditLog: { active: true, channelId: "log", deleteAfter: 600 },
  welcome: { channelId: "welcome" },
  autoRole: { user: { roleId: "user-role", active: true }, bot: { roleId: "bot-role", active: true } },
  music: { channelId: "music" }, blockChannels: ["c1", "c2", "c3"],
  autoKick: [regra("u1", "a1"), regra("u2", "a2", false)],
  pubgRank: [jogador("p1", "Alpha"), jogador("p2", "Bravo"), jogador("p3", "Charlie")],
  pubgNews: { active: true, channelId: "news", lastNewsId: "n1" },
});
const padrao = () => ({
  auditLog: { active: false, channelId: null, deleteAfter: 0 }, welcome: { channelId: null },
  autoRole: { user: { roleId: null, active: false }, bot: { roleId: null, active: false } },
  music: { channelId: null }, blockChannels: [], autoKick: [], pubgRank: [],
  pubgNews: { active: false, channelId: null, lastNewsId: null },
});
async function preencher(s) { await s.api.updateGuildConfig("g", amostra()); }

// Persistencia e compatibilidade com os comandos atuais.
test("cria configurações padrão apenas na primeira leitura e mantém o contrato", async t => {
  const s = montar(t);
  assert.deepEqual(await s.api.getGuildConfig("g"), padrao());
  assert.equal(s.contar("guild_settings"), 1);
  const n = s.mudancas();
  assert.deepEqual(await s.api.getGuildConfig("g"), padrao());
  assert.equal(s.mudancas(), n);
});
test("salva e recupera todos os campos e listas na ordem original", async t => {
  const s = montar(t); await preencher(s);
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("merge parcial mantém os campos irmãos, cargos, canais e listas", async t => {
  const s = montar(t); await preencher(s);
  const esperado = amostra(); esperado.autoRole.user.active = false;
  await s.api.updateGuildConfig("g", { autoRole: { user: { active: false } } });
  assert.deepEqual(await s.api.getGuildConfig("g"), esperado);
});
test("lastNewsId altera uma única linha e não executa SQL de escrita nas listas", async t => {
  const s = montar(t); await preencher(s);
  const n = s.mudancas(); s.db.chamadas.length = 0;
  const rowids = ["blocked_channels", "autokick_rules", "pubg_rank_players"].map(x => s.ids(x));
  await s.api.updateGuildConfig("g", { pubgNews: { lastNewsId: "n2" } });
  assert.equal(s.mudancas() - n, 1);
  assert.equal(s.db.chamadas.filter(c => c.m === "run" && /blocked_channels|autokick_rules|pubg_rank_players/i.test(c.sql)).length, 0);
  assert.deepEqual(["blocked_channels", "autokick_rules", "pubg_rank_players"].map(x => s.ids(x)), rowids);
  assert.equal((await s.api.getGuildConfig("g")).pubgNews.lastNewsId, "n2");
});
test("atualização sem alterações não grava linhas nem modifica updated_at", async t => {
  const s = montar(t); await preencher(s);
  s.real.prepare("UPDATE guild_settings SET updated_at='2000-01-01' WHERE guild_id='g'").run();
  const n = s.mudancas();
  await s.api.updateGuildConfig("g", amostra());
  assert.equal(s.mudancas(), n);
  assert.equal(s.linha("g").updated_at, "2000-01-01");
});
test("adicionar canal bloqueado insere só o canal e atualiza a linha principal", async t => {
  const s = montar(t); await preencher(s);
  const n = s.mudancas(); const ids = s.ids("blocked_channels");
  await s.api.updateGuildConfigAtomic("g", c => c.blockChannels.push("c4"));
  assert.equal(s.mudancas() - n, 2);
  assert.deepEqual(s.ids("blocked_channels").slice(0, 3), ids);
  assert.deepEqual((await s.api.getGuildConfig("g")).blockChannels, ["c1", "c2", "c3", "c4"]);
});
test("remover canal bloqueado exclui só o canal e preserva ordem dos demais", async t => {
  const s = montar(t); await preencher(s); const n = s.mudancas(); const ids = s.ids("blocked_channels");
  await s.api.updateGuildConfig("g", { blockChannels: ["c1", "c3"] });
  assert.equal(s.mudancas() - n, 2);
  assert.deepEqual(s.ids("blocked_channels"), [ids[0], ids[2]]);
  assert.deepEqual((await s.api.getGuildConfig("g")).blockChannels, ["c1", "c3"]);
});
test("reordenação de canais mantém a ordem solicitada sem alterar outras listas", async t => {
  const s = montar(t); await preencher(s); const ids = s.ids("pubg_rank_players");
  await s.api.updateGuildConfig("g", { blockChannels: ["c3", "c2", "c1"] });
  assert.deepEqual((await s.api.getGuildConfig("g")).blockChannels, ["c3", "c2", "c1"]);
  assert.deepEqual(s.ids("pubg_rank_players"), ids);
});
test("adicionar jogador ao ranking grava apenas o novo jogador e a linha principal", async t => {
  const s = montar(t); await preencher(s); const n = s.mudancas(); const ids = s.ids("pubg_rank_players");
  await s.api.updateGuildConfigAtomic("g", c => c.pubgRank.push(jogador("p4", "Delta")));
  assert.equal(s.mudancas() - n, 2);
  assert.deepEqual(s.ids("pubg_rank_players").slice(0, 3), ids);
  assert.equal((await s.api.getGuildConfig("g")).pubgRank[3].nick, "Delta");
});
test("remover jogador preserva metadados e rowids dos outros jogadores", async t => {
  const s = montar(t); await preencher(s); const n = s.mudancas(); const ids = s.ids("pubg_rank_players");
  const novos = [amostra().pubgRank[0], amostra().pubgRank[2]];
  await s.api.updateGuildConfig("g", { pubgRank: novos });
  assert.equal(s.mudancas() - n, 2);
  assert.deepEqual(s.ids("pubg_rank_players"), [ids[0], ids[2]]);
  assert.deepEqual((await s.api.getGuildConfig("g")).pubgRank, novos);
});
test("editar ou trocar nicks no ranking preserva ordem e unicidade", async t => {
  const s = montar(t); await preencher(s);
  const novos = amostra().pubgRank;
  [novos[0].nick, novos[1].nick] = [novos[1].nick, novos[0].nick];
  novos[0].addedBy = "outro-admin";
  await s.api.updateGuildConfig("g", { pubgRank: novos });
  assert.deepEqual((await s.api.getGuildConfig("g")).pubgRank, novos);
});
test("nick duplicado sem distinguir maiúsculas faz rollback integral", async t => {
  const s = montar(t); await preencher(s);
  await assert.rejects(s.api.updateGuildConfig("g", { music: { channelId: "alterado" }, pubgRank: [jogador("p1", "Alpha"), jogador("p9", "alpha")] }), /UNIQUE|constraint/i);
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("canais duplicados não são descartados silenciosamente e causam rollback", async t => {
  const s = montar(t); await preencher(s);
  await assert.rejects(s.api.updateGuildConfig("g", { blockChannels: ["c1", "c1"] }), /UNIQUE|constraint/i);
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("regras de auto-kick mantêm ativação, desativação e ordem existentes", async t => {
  const s = montar(t); await preencher(s);
  const resultado = await s.api.updateGuildConfigAtomic("g", c => { c.autoKick[0].active = false; return "disabled"; });
  assert.equal(resultado.resultado, "disabled");
  const esperado = amostra(); esperado.autoKick[0].active = false;
  assert.deepEqual(resultado.config, esperado);
  assert.deepEqual(await s.api.getGuildConfig("g"), esperado);
});
test("normalização de IDs, flags, registros inválidos e segundos mantém comportamento antigo", async t => {
  const s = montar(t);
  await s.api.updateGuildConfig("g", { auditLog: { active: 1, deleteAfter: 4.9 }, blockChannels: [123, null, ""], autoKick: [null, { usuarioId: 10, alvoId: 20, active: 1 }], pubgRank: [{ nick: "inválido" }, { accountId: 8, nick: "Ok" }] });
  const c = await s.api.getGuildConfig("g");
  assert.equal(c.auditLog.deleteAfter, 4); assert.equal(c.auditLog.active, true);
  assert.deepEqual(c.blockChannels, ["123"]); assert.deepEqual(c.autoKick, [regra("10", "20")]);
  assert.deepEqual(c.pubgRank, [{ accountId: "8", nick: "Ok", addedAt: null, addedBy: null }]);
});
test("setGuildValue altera somente o caminho solicitado", async t => {
  const s = montar(t); await preencher(s);
  await s.api.setGuildValue("g", "pubgNews.lastNewsId", "n3");
  const esperado = amostra(); esperado.pubgNews.lastNewsId = "n3";
  assert.deepEqual(await s.api.getGuildConfig("g"), esperado);
});
test("bloqueia caminhos e merges capazes de alterar o protótipo", async t => {
  const s = montar(t);
  for (const p of ["__proto__.ntmcInseguro", "constructor.prototype.ntmcInseguro", "welcome.__proto__.ntmcInseguro"]) {
    await assert.rejects(s.api.setGuildValue("g", p, true), TypeError);
  }
  await assert.rejects(s.api.updateGuildConfig("g", JSON.parse('{"welcome":{"__proto__":{"ntmcInseguro":true}}}')), TypeError);
  assert.equal(({}).ntmcInseguro, undefined);
  assert.equal(s.contar("guild_settings"), 0);
});
test("modificador que lança exceção não persiste mudanças nem cria servidor", async t => {
  const s = montar(t);
  await assert.rejects(s.api.updateGuildConfigAtomic("g", c => { c.welcome.channelId = "novo"; throw Error("falha"); }), /falha/);
  assert.equal(s.contar("guild_settings"), 0);
});
test("modificador assíncrono é recusado, sem gravação nem rejeição não tratada", async t => {
  const s = montar(t); await preencher(s);
  await assert.rejects(s.api.updateGuildConfigAtomic("g", async c => { c.music.channelId = "x"; throw Error("falha async"); }), /síncrono/);
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("falha SQL depois de atualizar a linha principal desfaz toda a transação", async t => {
  const s = montar(t); await preencher(s);
  s.real.exec("CREATE TRIGGER rejeitar_canal BEFORE INSERT ON blocked_channels WHEN NEW.channel_id='erro' BEGIN SELECT RAISE(ABORT, 'teste rollback'); END;");
  await assert.rejects(s.api.updateGuildConfig("g", { music: { channelId: "novo" }, blockChannels: ["c1", "erro"] }), /teste rollback/);
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("atualizações consecutivas concorrentes preservam ambos os campos", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  await Promise.all([s.api.updateGuildConfig("g", { welcome: { channelId: "w2" } }), s.api.updateGuildConfig("g", { music: { channelId: "m2" } })]);
  const c = await s.api.getGuildConfig("g"); assert.equal(c.welcome.channelId, "w2"); assert.equal(c.music.channelId, "m2");
});

// Cache de leitura e invalidacao real via SQLite.
test("leitura quente usa uma consulta de versão, sem SELECTs das listas ou INSERT", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  s.db.chamadas.length = 0;
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
  assert.equal(s.db.chamadas.length, 1); assert.match(s.db.chamadas[0].sql, /pragma_data_version/);
});
test("configurações retornadas são cópias independentes do cache", async t => {
  const s = montar(t); await preencher(s);
  const c = await s.api.getGuildConfig("g"); c.blockChannels.push("fantasma"); c.autoKick[0].active = false;
  const d = await s.api.getGuildConfig("g"); d.pubgRank[0].nick = "alterado";
  assert.deepEqual(await s.api.getGuildConfig("g"), amostra());
});
test("gravação pela API invalida cache imediatamente, incluindo bloqueio de canal", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  await s.api.updateGuildConfigAtomic("g", c => c.blockChannels.push("novo"));
  assert.ok((await s.api.getGuildConfig("g")).blockChannels.includes("novo"));
});
test("SQL direto na mesma conexão invalida cache por total_changes", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  s.real.prepare("UPDATE guild_settings SET music_channel_id=? WHERE guild_id=?").run("direto", "g");
  assert.equal((await s.api.getGuildConfig("g")).music.channelId, "direto");
});
test("commit de segunda conexão WAL invalida cache e atualização lê o valor novo", async t => {
  const s = montar(t, true); await preencher(s); await s.api.getGuildConfig("g");
  const externa = abrir(s.nome);
  try {
    externa.prepare("UPDATE guild_settings SET welcome_channel_id=? WHERE guild_id=?").run("externo", "g");
    assert.equal((await s.api.getGuildConfig("g")).welcome.channelId, "externo");
    externa.prepare("UPDATE guild_settings SET music_channel_id=? WHERE guild_id=?").run("externo2", "g");
    await s.api.updateGuildConfig("g", { pubgNews: { lastNewsId: "n2" } });
    const c = await s.api.getGuildConfig("g");
    assert.equal(c.music.channelId, "externo2"); assert.equal(c.welcome.channelId, "externo");
  } finally { externa.close(); }
});
test("exclusão por outra conexão é detectada e leitura restaura padrão como antes", async t => {
  const s = montar(t, true); await preencher(s); await s.api.getGuildConfig("g");
  const externa = abrir(s.nome);
  try { externa.prepare("DELETE FROM guild_settings WHERE guild_id=?").run("g"); }
  finally { externa.close(); }
  assert.deepEqual(await s.api.getGuildConfig("g"), padrao());
  assert.equal(s.contar("blocked_channels"), 0);
});
test("rollback não deixa configurações provisórias no cache", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  let provisoria;
  s.real.exec("BEGIN IMMEDIATE");
  try {
    s.real.prepare("UPDATE guild_settings SET music_channel_id='provisorio' WHERE guild_id='g'").run();
    provisoria = await s.api.getGuildConfig("g");
    assert.equal(provisoria.music.channelId, "provisorio");
  } finally { s.real.exec("ROLLBACK"); }
  assert.equal((await s.api.getGuildConfig("g")).music.channelId, "music");
});
test("cache expira após 30 segundos", async t => {
  const s = montar(t); let agora = 1000; t.mock.method(Date, "now", () => agora);
  await preencher(s); await s.api.getGuildConfig("g");
  agora += 29_999; s.db.chamadas.length = 0; await s.api.getGuildConfig("g"); assert.equal(s.db.chamadas.length, 1);
  agora++; s.db.chamadas.length = 0; await s.api.getGuildConfig("g"); assert.ok(s.db.chamadas.some(c => /FROM guild_settings WHERE/.test(c.sql)));
});
test("cache LRU limita 256 entradas e mantém as usadas recentemente", async t => {
  const s = montar(t); const cfg = Object.fromEntries(Array.from({ length: 257 }, (_, i) => ["g" + i, {}]));
  await s.api.salvarTudo(cfg);
  for (let i = 0; i < 256; i++) await s.api.getGuildConfig("g" + i);
  await s.api.getGuildConfig("g0"); await s.api.getGuildConfig("g256");
  s.db.chamadas.length = 0; await s.api.getGuildConfig("g0"); assert.equal(s.db.chamadas.length, 1);
  s.db.chamadas.length = 0; await s.api.getGuildConfig("g1"); assert.ok(s.db.chamadas.some(c => /FROM guild_settings WHERE/.test(c.sql)));
});
test("entrada acima de 128 KiB não é armazenada no cache", async t => {
  const s = montar(t); const id = "x".repeat(140 * 1024);
  await s.api.updateGuildConfig("g", { blockChannels: [id] }); await s.api.getGuildConfig("g");
  s.db.chamadas.length = 0; assert.deepEqual((await s.api.getGuildConfig("g")).blockChannels, [id]);
  assert.ok(s.db.chamadas.some(c => /FROM guild_settings WHERE/.test(c.sql)));
});
test("orçamento de 4 MiB descarta entradas antigas antes de 256 servidores", async t => {
  const s = montar(t); const cfg = Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["g" + i, { blockChannels: ["x".repeat(112 * 1024)] }]));
  await s.api.salvarTudo(cfg);
  for (let i = 0; i < 40; i++) await s.api.getGuildConfig("g" + i);
  s.db.chamadas.length = 0; await s.api.getGuildConfig("g39"); assert.equal(s.db.chamadas.length, 1);
  s.db.chamadas.length = 0; await s.api.getGuildConfig("g0"); assert.ok(s.db.chamadas.some(c => /FROM guild_settings WHERE/.test(c.sql)));
});
test("cache não mistura configurações de servidores", async t => {
  const s = montar(t); await preencher(s); await s.api.updateGuildConfig("outra", { music: { channelId: "outra-call" } });
  assert.equal((await s.api.getGuildConfig("g")).music.channelId, "music");
  assert.equal((await s.api.getGuildConfig("outra")).music.channelId, "outra-call");
});

// Operacoes em lote e compatibilidade com a base existente.
test("carregarTudo usa quatro SELECTs, preserva listas e não grava no banco", async t => {
  const s = montar(t); await preencher(s); await s.api.updateGuildConfig("outra", { blockChannels: ["z", "a"], pubgRank: [jogador("p9", "Outro")] });
  const n = s.mudancas(); s.db.chamadas.length = 0;
  const todos = await s.api.carregarTudo();
  assert.deepEqual(todos.g, amostra()); assert.deepEqual(todos.outra.blockChannels, ["z", "a"]);
  assert.equal(s.db.chamadas.length, 4); assert.ok(s.db.chamadas.every(c => c.m === "all")); assert.equal(s.mudancas(), n);
});
test("salvarTudo mantém substituição integral, sem tocar nos recordes Premier", async t => {
  const s = montar(t); await preencher(s); await s.api.getGuildConfig("g");
  s.real.exec("CREATE TABLE ntmc_cs_premier_peak (steam_id TEXT PRIMARY KEY, pontos INTEGER NOT NULL); INSERT INTO ntmc_cs_premier_peak VALUES ('steam', 20000);");
  const todos = await s.api.salvarTudo({ outra: { music: { channelId: "nova" } } });
  assert.deepEqual(Object.keys(todos), ["outra"]); assert.equal(todos.outra.music.channelId, "nova");
  assert.equal(s.contar("autokick_rules"), 0); assert.equal(s.contar("pubg_rank_players"), 0);
  assert.equal(s.real.prepare("SELECT pontos FROM ntmc_cs_premier_peak").get().pontos, 20000);
  assert.deepEqual(await s.api.getGuildConfig("g"), padrao());
});
test("salvarTudo inválido restaura todas as configurações anteriores", async t => {
  const s = montar(t); await preencher(s);
  await assert.rejects(s.api.salvarTudo({ outra: { blockChannels: ["x", "x"] } }), /UNIQUE|constraint/i);
  assert.deepEqual(await s.api.carregarTudo(), { g: amostra() });
});
test("lê banco existente com configurações, chaves estrangeiras e integridade preservadas", async t => {
  const s = montar(t, true);
  s.real.exec("INSERT INTO guild_settings(guild_id,audit_active,audit_channel_id) VALUES ('existente',1,'log'); INSERT INTO blocked_channels VALUES ('existente','x'); INSERT INTO autokick_rules VALUES ('existente','u','a',1);");
  const antes = s.real.prepare("SELECT name,sql FROM sqlite_schema WHERE type IN ('table','index') ORDER BY name").all();
  const c = await s.api.getGuildConfig("existente"); assert.equal(c.auditLog.active, true); assert.deepEqual(c.blockChannels, ["x"]); assert.deepEqual(c.autoKick, [regra("u", "a")]);
  await s.api.updateGuildConfig("existente", { music: { channelId: "call" } });
  assert.deepEqual(s.real.prepare("SELECT name,sql FROM sqlite_schema WHERE type IN ('table','index') ORDER BY name").all(), antes);
  assert.equal(s.real.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.deepEqual(s.real.prepare("PRAGMA foreign_key_check").all(), []);
});
