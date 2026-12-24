const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { spawnSync } = require("node:child_process");
const { criarStatusStore } = require("../database/botStatusStore");
const { criarNotificadorStatus, mensagemStatus } = require("../services/botStatus");
const { criarCicloVida } = require("../utils/lifecycle");
const raiz = path.resolve(__dirname, "..");
const schema = fs.readFileSync(path.join(raiz, "database/schema.sql"), "utf8");
let Better;
try { Better = require("better-sqlite3"); }
catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }
const abrir = nome => Better ? new Better(nome) : new (require("node:sqlite").DatabaseSync)(nome);
const discord = { ChannelType: { GuildText: 0 }, PermissionFlagsBits: { Administrator: 8n, ViewChannel: 1024n, SendMessages: 2048n }, MessageFlags: { Ephemeral: 64 } };
const tick = () => new Promise(resolve => setImmediate(resolve));
const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));
function portao() { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; }
function banco(t, persistente = false) {
  const pasta = persistente ? fs.mkdtempSync(path.join(os.tmpdir(), "ntmc-status-test-")) : null;
  const nome = pasta ? path.join(pasta, "teste.db") : ":memory:";
  const conexoes = [];
  function conectar() { const db = abrir(nome); conexoes.push(db); db.exec(schema); return db; }
  t.after(() => { for (const db of conexoes) db.close(); if (pasta) fs.rmSync(pasta, { recursive: true, force: true }); });
  const db = conectar();
  return { db, conectar, store: criarStatusStore(db) };
}
function ambiente(t, opcoes = {}) {
  const b = banco(t);
  const enviados = [], logs = [], buscas = [], ordem = [];
  const guilds = new Map([["g1", {}], ["g2", {}]]);
  const canais = new Map();
  const canal = (id, guildId, props = {}) => {
    const c = { id, guildId, type: 0, guild: { members: { me: {} } }, permissionsFor: () => ({ has: () => true }),
      async send(payload) { enviados.push({ id, payload }); ordem.push(`send:${id}:${payload.content.split("\n")[0]}`); }, ...props };
    canais.set(id, c); return c;
  };
  canal("c1", "g1"); canal("c2", "g2"); canal("c3", "g1");
  const client = new EventEmitter();
  client.guilds = { cache: guilds };
  client.channels = { async fetch(id) { buscas.push(id); return canais.get(id); } };
  client.user = { id: "bot" };
  client.destroy = async () => { ordem.push("discord"); };
  const svc = criarNotificadorStatus({ client, store: b.store, discord, logger: { warn: m => logs.push(m) }, ...opcoes });
  svc.iniciar();
  t.after(() => svc.encerrar("teste", 0));
  function interacao(estado = "enable", id = "c1", guildId = "g1", admin = true) {
    const respostas = [], c = canais.get(id) ?? { id, guildId };
    const interaction = { guildId, client, memberPermissions: { has: flag => admin && flag === 8n },
      options: { getChannel: (nome, required) => { assert.equal(nome, "channel"); assert.equal(required, true); return c; },
        getString: (nome, required) => { assert.equal(nome, "status"); assert.equal(required, true); return estado; } },
      async reply(r) { respostas.push(r); return r; }, async deferReply(r) { this.deferred = true; respostas.push(r); },
      async editReply(r) { respostas.push(r); return r; } };
    return { interaction, respostas, run: () => svc.configurar(interaction) };
  }
  return { ...b, client, svc, canal, canais, guilds, enviados, logs, buscas, ordem, interacao };
}
function conteudos(a) { return a.enviados.map(r => r.payload.content); }

// SQLite real, sem acessar database/bot.db.
test("schema aditivo abre um banco antigo preservando configurações, listas e Premier", t => {
  const db = abrir(":memory:"); t.after(() => db.close());
  db.exec(schema.slice(0, schema.indexOf("-- Notificações de status")));
  db.exec(`INSERT INTO guild_settings (guild_id, welcome_channel_id) VALUES ('g1', 'w');
    INSERT INTO blocked_channels VALUES ('g1','c'); INSERT INTO autokick_rules VALUES ('g1','a','b',1);
    INSERT INTO pubg_rank_players (guild_id,account_id,nick) VALUES ('g1','p','Nick');
    CREATE TABLE ntmc_cs_premier_peak (steam_id TEXT PRIMARY KEY, pontos INTEGER NOT NULL); INSERT INTO ntmc_cs_premier_peak VALUES ('s',20000);`);
  db.exec(schema); db.exec(schema);
  assert.equal(db.prepare("SELECT welcome_channel_id FROM guild_settings").get().welcome_channel_id, "w");
  for (const tabela of ["blocked_channels", "autokick_rules", "pubg_rank_players", "ntmc_cs_premier_peak"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n, 1);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.deepEqual(criarStatusStore(db).listar(), []);
});
test("canal por servidor persiste em arquivo e substitui somente sua própria configuração", t => {
  const a = banco(t, true); a.store.ativar("g1", "c1"); a.store.ativar("g2", "c2");
  const b = criarStatusStore(a.conectar()); assert.equal(b.canal("g1"), "c1");
  b.ativar("g1", "c3"); assert.equal(a.store.canal("g1"), "c3"); assert.equal(a.store.canal("g2"), "c2");
  b.desativar("g1"); assert.equal(a.store.canal("g1"), null); assert.equal(a.store.listar().length, 1);
});
test("registro de execução distingue primeiro início, encerramento limpo e interrupção", t => {
  const a = banco(t, true); assert.equal(a.store.iniciar(100, "a").previa, null);
  assert.equal(a.store.finalizar("a", false, 150), 1);
  const b = criarStatusStore(a.conectar()); assert.equal(b.iniciar(200, "b").previa.state, "clean");
  const c = b.iniciar(300, "c"); assert.equal(c.previa.state, "running"); assert.equal(c.previa.started_at, 200);
  assert.equal(b.finalizar("c", true, 350), 1);
  assert.equal(b.iniciar(400, "d").previa.state, "failed");
});
test("uma execução antiga não sobrescreve o marcador de uma nova execução", t => {
  const { store } = banco(t); store.iniciar(1, "a"); store.iniciar(2, "b");
  assert.equal(store.finalizar("a", false, 3), 0);
  assert.equal(store.iniciar(4, "c").previa.run_id, "b");
});
test("notificações independem do configManager e não regravam as tabelas antigas", t => {
  const { db, store } = banco(t); db.exec("INSERT INTO guild_settings (guild_id) VALUES ('g1'); INSERT INTO blocked_channels VALUES ('g1','blocked')");
  store.ativar("g1", "c1"); store.iniciar(1, "a"); store.finalizar("a", false, 2);
  assert.equal(db.prepare("SELECT channel_id FROM blocked_channels").get().channel_id, "blocked");
  assert.equal(db.prepare("SELECT updated_at FROM guild_settings").all().length, 1);
});

test("Enable envia teste privado da configuração e salva somente após envio", async t => {
  const a = ambiente(t); const i = a.interacao();
  a.canais.get("c1").send = async payload => { assert.equal(a.store.canal("g1"), null); a.enviados.push({ id: "c1", payload }); };
  await i.run(); assert.equal(a.store.canal("g1"), "c1"); assert.match(i.respostas[1], /ativadas/);
  assert.equal(i.respostas[0].flags, 64); assert.match(conteudos(a)[0], /Online.*\nTeste/);
  assert.deepEqual(a.enviados[0].payload.allowedMentions, { parse: [], repliedUser: false });
});
test("Disable remove o canal salvo mesmo selecionando outro canal, sem mandar aviso", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); a.store.ativar("g2", "c2");
  await a.interacao("disable", "c3").run(); await a.svc.conectado();
  assert.equal(a.store.canal("g1"), null); assert.equal(a.store.canal("g2"), "c2"); assert.deepEqual(a.enviados.map(x => x.id), ["c2"]);
});
test("membro comum não ativa nem desativa notificações", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1");
  for (const estado of ["enable", "disable"]) { const i = a.interacao(estado, "c3", "g1", false); await i.run(); assert.match(i.respostas[0].content, /administradores/); }
  assert.equal(a.store.canal("g1"), "c1"); assert.equal(a.buscas.length, 0);
});
test("canal de outro servidor é rejeitado antes do envio", async t => {
  const a = ambiente(t); await a.interacao("enable", "c2", "g1").run();
  assert.equal(a.store.canal("g1"), null); assert.equal(a.buscas.length, 0);
});
test("canal inválido ou sem permissão mantém configuração anterior", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1");
  for (const props of [{ type: 2 }, { permissionsFor: () => ({ has: () => false }) }, { guildId: "g2" }]) {
    a.canal("c3", "g1", props); await a.interacao("enable", "c3").run(); assert.equal(a.store.canal("g1"), "c1");
  }
  assert.equal(a.enviados.length, 0);
});
test("falha de envio não ativa novo canal nem expõe mensagem bruta", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1");
  a.canais.get("c3").send = async () => { throw Object.assign(Error("TOKEN_SUPER_SECRETO"), { code: 50013 }); };
  const i = a.interacao("enable", "c3"); await i.run(); assert.equal(a.store.canal("g1"), "c1"); assert.match(i.respostas[1], /mantida/);
  assert.doesNotMatch(JSON.stringify([a.logs, i.respostas]), /TOKEN_SUPER_SECRETO/);
});
test("Disable concorrente não permite que Enable atrasado reative o recurso", async t => {
  const a = ambiente(t); const p = portao(), iniciou = portao(); a.canais.get("c1").send = async () => { iniciou.resolve(); await p.promise; };
  const ativar = a.interacao().run(); await iniciou.promise;
  await a.interacao("disable").run(); p.resolve(); await ativar;
  assert.equal(a.store.canal("g1"), null);
});
test("o início envia um aviso por servidor ativo, apenas uma vez", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); a.store.ativar("g2", "c2");
  await Promise.all([a.svc.conectado(), a.svc.conectado()]); assert.deepEqual(a.enviados.map(r => r.id).sort(), ["c1", "c2"]);
  assert.ok(conteudos(a).every(c => /Online/.test(c) && !/anterior/.test(c)));
});
test("sem canais ativos, não realiza consultas ao Discord", async t => {
  const a = ambiente(t); await a.svc.conectado(); await a.svc.erroCliente(); await a.svc.encerrar("SIGINT", 0);
  assert.deepEqual(a.buscas, []); assert.deepEqual(a.enviados, []);
});
test("aviso ignora servidor que o bot deixou e canal que mudou de guild", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c2"); a.store.ativar("g2", "c2"); a.guilds.delete("g2");
  await a.svc.conectado(); assert.deepEqual(a.enviados, []); assert.deepEqual(a.buscas, ["c2"]);
});
test("falha em um canal não impede envio aos outros servidores", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); a.store.ativar("g2", "c2");
  a.canais.get("c1").send = async () => { throw Error("falha"); };
  await a.svc.conectado(); assert.deepEqual(a.enviados.map(r => r.id), ["c2"]);
});
test("mudança de canal durante fetch impede aviso no canal antigo", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); const p = portao(), entrou = portao();
  a.client.channels.fetch = async id => { entrou.resolve(); await p.promise; return a.canais.get(id); };
  const online = a.svc.conectado(); await entrou.promise; a.store.ativar("g1", "c3"); p.resolve(); await online;
  assert.equal(a.enviados.length, 0);
});
test("fetch travado não impede encerramento e não inicia envio tardio", async t => {
  const a = ambiente(t, { prazoAviso: 45, prazoCanal: 15 }); a.store.ativar("g1", "c1"); const p = portao();
  a.client.channels.fetch = async () => p.promise;
  await a.svc.conectado(); assert.equal(a.enviados.length, 0);
  await a.svc.encerrar("SIGINT", 0); p.resolve(a.canais.get("c1")); await tick();
  assert.equal(a.enviados.length, 0);
});
test("erro do cliente tem intervalo mínimo e não expõe dados internos", async t => {
  let agora = 1000; const a = ambiente(t, { agora: () => agora, intervaloErro: 60000 }); a.store.ativar("g1", "c1");
  await a.svc.conectado(); await a.svc.erroCliente(); await a.svc.erroCliente(); agora += 60000; await a.svc.erroCliente();
  assert.equal(conteudos(a).filter(c => /Instabilidade/.test(c)).length, 2);
});
test("erro em tarefa de inicialização gera aviso próprio", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado();
  await a.svc.erroInicializacao(); assert.match(conteudos(a).at(-1), /Falha na inicialização/);
});
test("queda breve de gateway não dispara alerta; queda longa avisa e recuperação também", async t => {
  const a = ambiente(t, { atrasoGateway: 20 }); a.store.ativar("g1", "c1"); await a.svc.conectado();
  a.svc.gatewayDesconectado({}, 0); await a.svc.gatewayRestabelecido(0); await esperar(30);
  assert.equal(a.enviados.length, 1);
  a.svc.gatewayDesconectado({}, 0); a.svc.gatewayDesconectado({}, 0); await esperar(35); await a.svc.gatewayRestabelecido(0);
  assert.match(conteudos(a)[1], /Conexão instável/); assert.match(conteudos(a)[2], /Conexão restabelecida/); assert.equal(a.enviados.length, 3);
});
test("aviso de recuperação é enviado mesmo se o aviso de queda não chegou", async t => {
  const a = ambiente(t, { atrasoGateway: 10 }); a.store.ativar("g1", "c1"); await a.svc.conectado();
  const enviar = a.canais.get("c1").send; a.canais.get("c1").send = async () => { throw Error("offline"); };
  a.svc.gatewayDesconectado({}, 0); await esperar(25); a.canais.get("c1").send = enviar;
  await a.svc.gatewayRestabelecido(0); assert.match(conteudos(a).at(-1), /restabelecida/);
});
test("restart após crash informa interrupção; restart limpo não gera falso aviso", async t => {
  const a = banco(t, true); a.store.ativar("g1", "c1"); a.store.iniciar(1, "antiga");
  const modelo = ambiente(t); const novo = criarNotificadorStatus({ client: modelo.client, discord, store: criarStatusStore(a.conectar()) });
  novo.iniciar(); await novo.conectado(); assert.match(conteudos(modelo).at(-1), /anterior não terminou normalmente/);
  await novo.encerrar("SIGINT", 0); novo.finalizar(false);
  const terceiro = criarNotificadorStatus({ client: modelo.client, discord, store: criarStatusStore(a.conectar()) });
  terceiro.iniciar(); await terceiro.conectado(); assert.doesNotMatch(conteudos(modelo).at(-1), /anterior/);
  await terceiro.encerrar("SIGINT", 0); terceiro.finalizar(false);
});
test("encerramento suprime avisos posteriores e envia uma única notificação", async t => {
  const a = ambiente(t, { atrasoGateway: 10 }); a.store.ativar("g1", "c1"); await a.svc.conectado();
  a.svc.gatewayDesconectado({}, 0); await Promise.all([a.svc.encerrar("SIGINT", 0), a.svc.encerrar("SIGTERM", 0)]);
  await a.svc.erroCliente(); await a.svc.gatewayRestabelecido(0); await esperar(20);
  assert.equal(a.enviados.length, 2); assert.match(conteudos(a).at(-1), /Encerrando/);
});
test("fatal antes de autenticar não tenta enviar e registra falha para próximo início", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.encerrar("falha de login", 1); a.svc.finalizar(true);
  assert.equal(a.enviados.length, 0); assert.equal(a.store.iniciar(5, "novo").previa.state, "failed");
});

function cicloComStatus(a, extras = {}) {
  const saidas = [], logs = [];
  const ciclo = criarCicloVida({ client: a.client, notificacoes: a.svc,
    pararMonitor() { a.ordem.push("monitor"); }, pararMusicas() { a.ordem.push("musica"); }, pararClipes() { a.ordem.push("clip"); },
    fecharBanco() { a.ordem.push("sqlite"); }, sair: c => saidas.push(c), logger: { log: s => logs.push(s), error: s => logs.push(s) }, ...extras });
  return { ciclo, saidas, logs };
}
test("lifecycle publica encerramento antes de destruir Discord e registra parada limpa", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado(); const c = cicloComStatus(a);
  assert.equal(await c.ciclo.encerrar("SIGINT", 0), 0);
  const aviso = a.ordem.findIndex(s => /Encerrando/.test(s)); assert.ok(aviso >= 0 && aviso < a.ordem.indexOf("discord"));
  assert.ok(a.ordem.indexOf("discord") < a.ordem.indexOf("sqlite")); assert.equal(a.store.iniciar(5, "novo").previa.state, "clean");
});
for (const tipo of ["uncaughtException", "unhandledRejection"]) {
  test(`${tipo} alerta erro crítico, encerra com código 1 e não divulga exceção`, async t => {
    const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado(); const c = cicloComStatus(a); const proc = new EventEmitter();
    c.ciclo.registrarSinais(proc); proc.emit(tipo, Error("TOKEN_PRIVADO")); await c.ciclo.encerrar();
    assert.deepEqual(c.saidas, [1]); assert.match(conteudos(a).at(-1), /Erro crítico/); assert.doesNotMatch(JSON.stringify([a.enviados, c.logs]), /TOKEN_PRIVADO/);
    assert.equal(a.store.iniciar(5, "novo").previa.state, "failed");
  });
}
test("erro em serviço durante shutdown alerta antes de fechar Discord", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado(); const c = cicloComStatus(a, { pararMusicas() { throw Error("falhou"); } });
  assert.equal(await c.ciclo.encerrar("SIGINT"), 1);
  assert.match(conteudos(a).at(-1), /Falha no encerramento/); assert.ok(a.ordem.findIndex(s => /Falha no encerramento/.test(s)) < a.ordem.indexOf("discord"));
});
test("falha fatal durante parada normal não retorna sucesso", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado(); const p = portao();
  const c = cicloComStatus(a, { pararMusicas: () => p.promise }); const proc = new EventEmitter(); c.ciclo.registrarSinais(proc);
  const encerrando = c.ciclo.encerrar("SIGINT"); proc.emit("unhandledRejection", Error("falha")); p.resolve();
  assert.equal(await encerrando, 1); assert.match(conteudos(a).at(-1), /Falha no encerramento/);
});
test("prazo global deixa marcador de interrupção quando limpeza não termina", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado();
  const c = cicloComStatus(a, { prazo: 20, pararMusicas: () => new Promise(() => {}) });
  assert.equal(await c.ciclo.encerrar("SIGINT"), 1); assert.equal(a.store.iniciar(5, "novo").previa.state, "running");
});
test("erro comum de evento não alerta; falha de ready.js alerta", async t => {
  const a = ambiente(t); a.store.ativar("g1", "c1"); await a.svc.conectado(); const c = cicloComStatus(a);
  const evento = { execute() { throw Error("falha"); } };
  await c.ciclo.envolverEvento(evento, "interactionCreate.js")(); assert.equal(a.enviados.length, 1);
  await c.ciclo.envolverEvento(evento, "ready.js")(); assert.match(conteudos(a).at(-1), /Falha na inicialização/);
});
test("exceção real não tratada no Node termina com código 1", () => {
  const r = spawnSync(process.execPath, ["-e", `const {criarCicloVida}=require('./utils/lifecycle');const c=criarCicloVida({client:{destroy(){}},pararMonitor(){},pararMusicas(){},pararClipes(){},fecharBanco(){console.log('DB_FECHADO')},notificacoes:{encerrar(m,c){console.log('AVISO_FATAL_'+c)},finalizar(f){console.log('FALHA_'+f)}}});c.registrarSinais();setImmediate(()=>{throw Error('TOKEN_PRIVADO')});`], { cwd: raiz, encoding: "utf8", timeout: 5000 });
  assert.equal(r.status, 1, r.stderr); assert.match(r.stdout, /AVISO_FATAL_1/); assert.match(r.stdout, /FALHA_true/); assert.match(r.stdout, /DB_FECHADO/); assert.doesNotMatch(r.stderr, /TOKEN_PRIVADO/);
});

// Builders locais coletam a definição real, sem carregar Discord/Canvas/banco do bot.
class Builder {
  constructor() { this.data = {}; this.options = []; }
  setName(v) { this.data.name = v; return this; }
  setDescription(v) { this.data.description = v; return this; }
  setDefaultMemberPermissions(v) { this.data.permissions = v; return this; }
  setRequired(v) { this.data.required = v; return this; }
  addChannelTypes(...v) { this.data.channelTypes = v; return this; }
  addChoices(...v) { this.data.choices = v; return this; }
  setMinValue() { return this; } setMaxValue() { return this; }
  add(kind, fn) { const b = new Builder(); fn(b); this.options.push({ kind, ...b.data, options: b.options }); return this; }
  addSubcommand(fn) { return this.add("subcommand", fn); }
  addChannelOption(fn) { return this.add("channel", fn); }
  addStringOption(fn) { return this.add("string", fn); }
  addIntegerOption(fn) { return this.add("integer", fn); }
  addBooleanOption(fn) { return this.add("boolean", fn); }
  addRoleOption(fn) { return this.add("role", fn); }
}
function carregarComando(arquivo) {
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(raiz, "commands", arquivo), "utf8"), {
    module: mod, require: n => n === "discord.js" ? { ...discord, SlashCommandBuilder: Builder } : {}, console,
  });
  return mod.exports;
}
test("definição slash de /status substitui /stats sem criar segundo arquivo raiz", () => {
  assert.equal(carregarComando("stats.js").data.data.name, "status");
  assert.equal(fs.existsSync(path.join(raiz, "commands/status.js")), false);
});
test("/config status declara canal de texto obrigatório, Enable/Disable e permissão admin", () => {
  const cmd = carregarComando("config.js"); assert.equal(cmd.data.data.permissions, 8n);
  const sub = cmd.data.options.find(o => o.name === "status");
  assert.deepEqual(JSON.parse(JSON.stringify(sub.options.map(o => [o.name, o.kind, o.required]))), [["channel", "channel", true], ["status", "string", true]]);
  assert.equal(sub.options[0].channelTypes[0], 0); assert.equal(sub.options[1].choices[0].value, "enable"); assert.equal(sub.options[1].choices[1].value, "disable");
});
test("/config status encaminha ao serviço configurado no cliente", async t => {
  const a = ambiente(t); a.client.ntmcStatus = a.svc; const i = a.interacao(); i.interaction.options.getSubcommand = () => "status";
  await carregarComando("config.js").execute(i.interaction); assert.equal(a.store.canal("g1"), "c1");
});
test("mensagens não expõem conteúdo arbitrário da execução anterior", () => {
  const msg = mensagemStatus("online", 1000, { state: "failed", reason: "TOKEN_PRIVADO @everyone" });
  assert.match(msg.content, /anterior/); assert.doesNotMatch(msg.content, /TOKEN_PRIVADO|@everyone/); assert.deepEqual(msg.allowedMentions.parse, []);
});

test("/comandos mostra /status a todos e /config status apenas a administradores", async () => {
  class Embed {
    setColor() { return this; } setAuthor() { return this; } setTitle() { return this; }
    setDescription() { return this; } addFields(fields) { this.fields = fields; return this; } setFooter() { return this; }
  }
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(raiz, "commands/comandos.js"), "utf8"), {
    module: mod, require: () => ({ ...discord, SlashCommandBuilder: Builder, EmbedBuilder: Embed }),
    process: { env: {} }, setTimeout: () => ({ unref() {} }), console,
  });
  for (const admin of [false, true]) {
    let resposta;
    await mod.exports.execute({ client: { commands: new Map([["status", {}], ["config", {}]]), user: { username: "NTMC", displayAvatarURL: () => "" } },
      memberPermissions: { has: () => admin }, reply: async r => { resposta = r; } });
    const campos = resposta.embeds[0].fields.map(f => f.value).join("\n");
    assert.match(campos, /`\/status`/); assert.doesNotMatch(campos, /`\/stats`/);
    if (admin) assert.match(campos, /`\/config status`/); else assert.doesNotMatch(campos, /config status/);
  }
});
