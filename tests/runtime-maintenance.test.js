const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { EventEmitter } = require("node:events");
const { validarAmbiente, carregarAmbiente, erroSeguro } = require("../utils/runtimeConfig");
const { carregarComandos, carregarEventos, serializarComandos } = require("../utils/moduleLoader");
const { criarCicloVida } = require("../utils/lifecycle");
const { registrarComandos } = require("../deploy-commands");
const { criarCliente } = require("../index");
const raiz = path.resolve(__dirname, "..");
const env = { DISCORD_TOKEN: "token.falso.teste", CLIENT_ID: "123456789012345678" };
const comando = nome => ({ data: { name: nome, toJSON: () => ({ name: nome }) }, execute() {} });
const pendente = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

function pastaTemporaria(t, arquivos = []) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "ntmc-runtime-"));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  for (const arquivo of arquivos) {
    const destino = path.join(pasta, arquivo);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, "module.exports = {};\n");
  }
  return pasta;
}

test("inicialização exige apenas o token, sem exigir CLIENT_ID ou APIs opcionais", () => {
  const r = validarAmbiente({ DISCORD_TOKEN: env.DISCORD_TOKEN });
  assert.equal(r.token, env.DISCORD_TOKEN);
  assert.equal(r.clientId, undefined);
  assert.deepEqual(r.ausentes, ["PUBG_API_KEY", "STEAM_API_KEY", "FACEIT_API_KEY", "LEETIFY_API_KEY"]);
});
test("não inclui chaves opcionais configuradas no aviso", () => {
  assert.deepEqual(validarAmbiente({ ...env, PUBG_API_KEY: "privado", STEAM_API_KEY: "privado", FACEIT_API_KEY: "privado", LEETIFY_API_KEY: "privado" }).ausentes, []);
});
for (const token of [undefined, "", "   ", "Bot segredo", "token\nsegredo"]) {
  test(`rejeita token inválido (${JSON.stringify(token)}) sem imprimir seu conteúdo`, () => {
    assert.throws(() => validarAmbiente({ DISCORD_TOKEN: token }), error => error.name === "ErroConfiguracao" && /DISCORD_TOKEN/.test(error.message) && !error.message.includes("segredo"));
  });
}
for (const id of [undefined, "123", "não-numérico", "000000000000000000", "123456789012345678901"]) {
  test(`deploy rejeita CLIENT_ID inválido (${JSON.stringify(id)})`, () => {
    assert.throws(() => validarAmbiente({ ...env, CLIENT_ID: id }, { deploy: true }), /CLIENT_ID/);
  });
}
test("deploy aceita ID numérico sem converter para Number", () => {
  assert.equal(validarAmbiente(env, { deploy: true }).clientId, env.CLIENT_ID);
});
test("carrega .env relativo à raiz e não exige arquivo quando o host fornece variáveis", () => {
  const chamadas = [];
  carregarAmbiente(raiz, { config: options => { chamadas.push(options); return { error: { code: "ENOENT" } }; } });
  assert.deepEqual(chamadas, [{ path: path.join(raiz, ".env"), quiet: true }]);
});
test("erro de acesso ao .env interrompe startup sem exibir detalhes do arquivo", () => {
  assert.throws(() => carregarAmbiente(raiz, { config: () => ({ error: Object.assign(new Error("segredo"), { code: "EACCES" }) }) }), error => /\.env/.test(error.message) && !error.message.includes("segredo"));
});
test("erros externos não imprimem mensagem, stack, URL ou token", () => {
  const erro = Object.assign(new Error("https://api.example/?key=credencial"), { code: "ECONNRESET", status: 503 });
  assert.equal(erroSeguro(erro), "Error / ECONNRESET / 503");
  erro.code = "token.falso.teste";
  assert.equal(erroSeguro(erro), "Error / 503");
});
test("carregador lê apenas comandos raiz, ordenados, e ignora diretórios e outros arquivos", t => {
  const p = pastaTemporaria(t, ["z.js", "a.js", "pubg/profile.js", "pasta.js/sub.js", "README.md"]);
  const nomes = [];
  const comandos = carregarComandos(p, arquivo => { const nome = path.basename(arquivo, ".js"); nomes.push(nome); return comando(nome); });
  assert.deepEqual(nomes, ["a", "z"]);
  assert.deepEqual(serializarComandos(comandos), [{ name: "a" }, { name: "z" }]);
});
test("carregador rejeita comando inválido em vez de registrar uma lista parcial", t => {
  const p = pastaTemporaria(t, ["a.js", "b.js"]);
  assert.throws(() => carregarComandos(p, arquivo => arquivo.endsWith("a.js") ? comando("a") : {}), /Comando inválido: b\.js/);
});
test("carregador rejeita nomes duplicados", t => {
  const p = pastaTemporaria(t, ["a.js", "b.js"]);
  assert.throws(() => carregarComandos(p, () => comando("a")), /duplicado/);
});
test("carregador rejeita diretório vazio e evita PUT global vazio", t => {
  assert.throws(() => carregarComandos(pastaTemporaria(t)), /Nenhum comando/);
  assert.throws(() => serializarComandos(new Map()), /Nenhum comando/);
});
test("falha de import informa arquivo sem revelar mensagem externa", t => {
  const p = pastaTemporaria(t, ["a.js"]);
  assert.throws(() => carregarComandos(p, () => { throw new Error("credencial privada"); }), e => /commands|a\.js/.test(e.message) && !e.message.includes("credencial privada"));
});
test("eventos podem compartilhar o mesmo nome e preservar once", t => {
  const p = pastaTemporaria(t, ["a.js", "b.js"]);
  const eventos = carregarEventos(p, arquivo => ({ name: "guildAuditLogEntryCreate", once: arquivo.endsWith("a.js"), execute() {} }));
  assert.deepEqual(eventos.map(e => [e.evento.name, e.evento.once]), [["guildAuditLogEntryCreate", true], ["guildAuditLogEntryCreate", false]]);
});
test("carregador rejeita evento sem execute e diretório sem eventos", t => {
  assert.throws(() => carregarEventos(pastaTemporaria(t, ["a.js"]), () => ({ name: "ready" })), /Evento inválido/);
  assert.throws(() => carregarEventos(pastaTemporaria(t)), /Nenhum evento/);
});
test("serialização rejeita builder que falha ou retorna nome divergente", () => {
  for (const toJSON of [() => { throw new Error("segredo"); }, () => ({ name: "b" })]) {
    assert.throws(() => serializarComandos(new Map([["a", { data: { toJSON } }]])), /serializar/);
  }
});
function discordFake({ falha } = {}) {
  const chamadas = [];
  class REST {
    constructor(options) { chamadas.push(["version", options.version]); }
    setToken(token) { chamadas.push(["token", token]); return this; }
    async put(route, payload) { chamadas.push(["put", route, payload]); if (falha) throw falha; }
  }
  return { chamadas, discord: { REST, Routes: { applicationCommands: id => `/applications/${id}/commands` } } };
}
test("deploy registra globalmente uma única vez com o corpo completo", async () => {
  const d = discordFake();
  const total = await registrarComandos({ env, discord: d.discord, carregar: () => new Map([["a", comando("a")], ["b", comando("b")]]) });
  assert.equal(total, 2);
  assert.deepEqual(d.chamadas, [["version", "10"], ["token", env.DISCORD_TOKEN], ["put", `/applications/${env.CLIENT_ID}/commands`, { body: [{ name: "a" }, { name: "b" }] }]]);
});
test("deploy inválido não instancia REST, não carrega comandos e não registra nada", async () => {
  const d = discordFake();
  await assert.rejects(registrarComandos({ env: {}, discord: d.discord, carregar: () => assert.fail("não deve carregar") }), /DISCORD_TOKEN/);
  await assert.rejects(registrarComandos({ env, discord: d.discord, carregar: () => new Map() }), /Nenhum comando/);
  assert.deepEqual(d.chamadas, []);
});
test("falha de REST é propagada para o ponto de entrada sinalizar erro", async () => {
  const falha = Object.assign(new Error("falha simulada"), { status: 403 });
  const d = discordFake({ falha });
  await assert.rejects(registrarComandos({ env, discord: d.discord, carregar: () => new Map([["a", comando("a")]]) }), e => e === falha);
});
test("cliente preserva coleção, intents e política de menções da etapa 02", () => {
  class Client { constructor(options) { this.options = options; } login() { assert.fail("não deve conectar"); } }
  const intents = { Guilds: 1, GuildMessages: 2, MessageContent: 3, GuildMembers: 4, GuildModeration: 5, GuildVoiceStates: 6 };
  const c = criarCliente({ Client, GatewayIntentBits: intents, Collection: Map });
  assert.deepEqual(c.options.allowedMentions, { parse: [], repliedUser: false });
  assert.deepEqual(c.options.intents, [1, 2, 3, 4, 5, 6]);
  assert.ok(c.commands instanceof Map);
});
test("scripts npm separam deploy de startup e executam testes reais", () => {
  const { scripts, engines } = require("../package.json");
  assert.equal(scripts.start, "node index.js");
  assert.equal(scripts.deploy, "node deploy-commands.js");
  assert.equal(scripts.test, "node --test");
  assert.equal(scripts.check, "node scripts/check.js");
  assert.equal(engines.node, ">=22.12.0");
});
function ciclo(opcoes = {}) {
  const ordem = [], saidas = [], logs = [];
  const c = criarCicloVida({ client: { async destroy() { ordem.push("discord"); } },
    pararMonitor: async () => { ordem.push("monitor"); }, pararMusicas: async () => { ordem.push("musica"); },
    pararClipes: async () => { ordem.push("clip"); }, fecharBanco: async () => { ordem.push("sqlite"); },
    sair: codigo => saidas.push(codigo), logger: { log: msg => logs.push(msg), error: msg => logs.push(msg) }, ...opcoes });
  return { c, ordem, saidas, logs };
}
test("encerramento para serviços antes de destruir Discord e fechar SQLite", async () => {
  const a = ciclo();
  assert.equal(await a.c.encerrar(), 0);
  assert.deepEqual(a.ordem, ["monitor", "musica", "clip", "discord", "sqlite"]);
  assert.deepEqual(a.saidas, [0]);
});
test("encerramento é idempotente e não aceita eventos novos", async () => {
  const a = ciclo();
  const executar = a.c.envolverEvento({ execute: () => assert.fail("novo evento") }, "novo.js");
  const p = a.c.encerrar("SIGINT");
  assert.equal(a.c.encerrar("SIGTERM"), p);
  assert.equal(executar(), undefined);
  await p;
  assert.equal(a.c.encerrando, true);
  assert.deepEqual(a.saidas, [0]);
});
test("aguarda operação em curso antes de fechar Discord e SQLite", async () => {
  const a = ciclo(), tarefa = pendente();
  const executar = a.c.envolverEvento({ execute: () => tarefa.promise }, "teste.js");
  executar();
  const p = a.c.encerrar();
  await tick();
  assert.deepEqual(a.ordem, ["monitor", "musica", "clip"]);
  tarefa.resolve();
  await p;
  assert.deepEqual(a.ordem.slice(-2), ["discord", "sqlite"]);
});
test("erros nos eventos são tratados e não travam o encerramento", async () => {
  const a = ciclo();
  await a.c.envolverEvento({ execute: () => { throw new Error("credencial"); } }, "teste.js")();
  assert.ok(a.logs.some(l => l.includes("teste.js")));
  assert.ok(!a.logs.some(l => l.includes("credencial")));
  assert.equal(await a.c.encerrar(), 0);
});
test("falha em um serviço não impede outros encerramentos e resulta em código 1", async () => {
  const a = ciclo({ pararMusicas: async () => { throw new Error("falha"); } });
  assert.equal(await a.c.encerrar(), 1);
  assert.deepEqual(a.ordem, ["monitor", "clip", "discord", "sqlite"]);
  assert.deepEqual(a.saidas, [1]);
});
test("prazo global encerra com código 1 sem fechar SQLite enquanto há operações pendentes", async () => {
  const a = ciclo({ prazo: 30, pararMusicas: () => new Promise(() => {}) });
  assert.equal(await a.c.encerrar(), 1);
  assert.ok(!a.ordem.includes("sqlite"));
  assert.deepEqual(a.saidas, [1]);
  assert.ok(a.logs.some(l => /Prazo/.test(l)));
});
test("SIGINT e SIGTERM compartilham o mesmo encerramento", async () => {
  const a = ciclo(), proc = new EventEmitter();
  a.c.registrarSinais(proc);
  proc.emit("SIGINT"); proc.emit("SIGTERM");
  await a.c.encerrar();
  assert.deepEqual(a.saidas, [0]);
});
test("falha de login pode encerrar com código 1 mesmo se limpeza for bem-sucedida", async () => {
  const a = ciclo();
  assert.equal(await a.c.encerrar("falha de login", 1), 1);
  assert.deepEqual(a.ordem.slice(-2), ["discord", "sqlite"]);
});
test("processo Node real termina com sucesso pelo handler de encerramento", () => {
  const r = spawnSync(process.execPath, ["-e", `const {criarCicloVida}=require('./utils/lifecycle');const c=criarCicloVida({client:{destroy(){}},pararMonitor(){},pararMusicas(){},pararClipes(){},fecharBanco(){console.log('DB_FECHADO')}});c.registrarSinais();process.emit('SIGINT');`], { cwd: raiz, encoding: "utf8", timeout: 5000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DB_FECHADO/);
  assert.match(r.stdout, /NTMC encerrado com segurança/);
});
test("CLI sem token retorna código 1 antes de carregar Discord ou SQLite", t => {
  const p = pastaTemporaria(t, ["mock.cjs"]), mock = path.join(p, "mock.cjs");
  fs.writeFileSync(mock, `const Module=require('node:module');const original=Module._load;Module._load=function(n,...args){if(n==='dotenv')return {config:()=>({})};if(n==='discord.js'||n==='better-sqlite3')throw new Error('NAO_DEVERIA_CARREGAR');return original.call(this,n,...args);};`);
  const ambiente = { ...process.env, DISCORD_TOKEN: "", CLIENT_ID: "" };
  for (const entry of ["index.js", "deploy-commands.js"]) {
    const r = spawnSync(process.execPath, ["--require", mock, entry], { cwd: raiz, env: ambiente, encoding: "utf8", timeout: 5000 });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /DISCORD_TOKEN/);
    assert.doesNotMatch(r.stderr, /NAO_DEVERIA_CARREGAR/);
  }
});

// Usa os pontos de entrada reais numa árvore temporária; nunca abre o bot.db
// nem lê o .env do projeto do usuário. REST/Gateway/serviços são simulados.
function fixtureCli(t) {
  const arquivos = ["index.js", "deploy-commands.js", "package.json", "utils/runtimeConfig.js", "utils/moduleLoader.js", "utils/lifecycle.js", "database/botStatusStore.js", "services/botStatus.js"];
  const p = pastaTemporaria(t);
  function escrever(rel, codigo) {
    const arq = path.join(p, rel);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, codigo);
  }
  for (const rel of arquivos) escrever(rel, fs.readFileSync(path.join(raiz, rel)));
  escrever("commands/um.js", `module.exports={data:{name:'um',toJSON:()=>({name:'um'})},execute(){}};`);
  escrever("events/ready.js", `module.exports={name:'ready',once:true,async execute(){console.log('READY');}};`);
  escrever("database/database.js", `const ativo=process.env.NTMC_TEST_FAIL.startsWith('status');
    module.exports={open:true,prepare(sql){return {get(){if(ativo&&sql.startsWith('SELECT channel_id'))return {channel_id:'c'}},all(){return ativo&&sql.includes('bot_status_channels')?[{guild_id:'g',channel_id:'c'}]:[]},run(...args){if(sql.startsWith('UPDATE bot_status_runtime'))console.log('STATUS_FIM '+args[0]);return {changes:1}}}},exec(){},close(){this.open=false;console.log('DB_FECHADO')}};`);
  escrever("services/pubgNews.js", `module.exports={pararMonitorPubgNews(){console.log('MONITOR_PARADO')}};`);
  escrever("musicPlayer.js", `module.exports={encerrarMusicas(){console.log('MUSICA_PARADA')}};`);
  escrever("utils/pubgClipLimiter.js", `module.exports={cancelarClipes(){console.log('CLIP_PARADO')}};`);
  escrever("node_modules/dotenv/index.js", `module.exports={config:()=>({})};`);
  escrever("node_modules/discord.js/index.js", `
    const {EventEmitter}=require('node:events');
    class Client extends EventEmitter {
      async login(token){
        console.log('LOGIN');
        if(process.env.NTMC_TEST_FAIL==='login') throw Object.assign(new Error(token),{code:'TokenInvalid'});
        if(process.env.NTMC_TEST_FAIL.startsWith('status')) {
          this.guilds={cache:new Map([['g',{}]])};this.user={id:'bot'};
          this.channels={fetch:async()=>({guildId:'g',type:0,permissionsFor:()=>({has:()=>true}),send:async payload=>console.log('AVISO '+payload.content.split('\\n')[0])})};
        }
        this.emit('ready',this);
        setImmediate(()=>{if(process.env.NTMC_TEST_FAIL==='status-fatal')throw Error('SEGREDO');process.emit('SIGINT')});
      }
      async destroy(){console.log('DISCORD_FECHADO')}
    }
    class REST {
      setToken(token){this.token=token;return this}
      async put(route, payload){console.log('PUT_GLOBAL '+payload.body.length);if(process.env.NTMC_TEST_FAIL==='rest')throw Object.assign(new Error(this.token),{status:403})}
    }
    module.exports={Client, REST, Routes:{applicationCommands:id=>'/applications/'+id+'/commands'}, GatewayIntentBits:{}, Collection:Map, Events:{ClientReady:"ready"}, ChannelType:{GuildText:0}, PermissionFlagsBits:{}, MessageFlags:{Ephemeral:64}};
  `);
  return p;
}
function rodarCli(p, arquivo, falha = "") {
  return spawnSync(process.execPath, [arquivo], { cwd: p, env: { ...process.env, ...env, NTMC_TEST_FAIL: falha }, encoding: "utf8", timeout: 5000 });
}
test("CLI inicia Gateway sem deploy e encerra Discord antes de SQLite", t => {
  const r = rodarCli(fixtureCli(t), "index.js");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /LOGIN/); assert.match(r.stdout, /READY/);
  assert.doesNotMatch(r.stdout, /PUT_GLOBAL/);
  for (const log of ["MONITOR_PARADO", "MUSICA_PARADA", "CLIP_PARADO"]) assert.ok(r.stdout.includes(log));
  assert.ok(r.stdout.indexOf("DISCORD_FECHADO") < r.stdout.indexOf("DB_FECHADO"));
});
test("CLI de deploy registra comandos sem iniciar Gateway e termina com código 0", t => {
  const r = rodarCli(fixtureCli(t), "deploy-commands.js");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /PUT_GLOBAL 1/); assert.doesNotMatch(r.stdout, /LOGIN/);
  assert.match(r.stdout, /Comandos registrados com sucesso/);
});
test("CLI de deploy com falha REST termina com código 1 e não revela o token", t => {
  const r = rodarCli(fixtureCli(t), "deploy-commands.js", "rest");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /403/); assert.ok(!r.stderr.includes(env.DISCORD_TOKEN));
  assert.doesNotMatch(r.stdout, /Comandos registrados com sucesso|LOGIN/);
});
test("CLI de login com falha encerra serviços e retorna código 1 sem revelar token", t => {
  const r = rodarCli(fixtureCli(t), "index.js", "login");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /TokenInvalid/); assert.ok(!r.stderr.includes(env.DISCORD_TOKEN));
  assert.match(r.stdout, /DB_FECHADO/); assert.doesNotMatch(r.stdout, /PUT_GLOBAL/);
});

for (const modo of ["status", "status-fatal"]) {
  test(`CLI real integra notificações de status (${modo}) antes de desconectar`, t => {
    const r = rodarCli(fixtureCli(t), "index.js", modo);
    const fatal = modo === "status-fatal";
    assert.equal(r.status, fatal ? 1 : 0, r.stdout + r.stderr);
    assert.match(r.stdout, /AVISO .*Online/);
    const aviso = r.stdout.indexOf(fatal ? "Erro crítico" : "Encerrando**");
    assert.ok(aviso >= 0 && aviso < r.stdout.indexOf("DISCORD_FECHADO"), r.stdout);
    assert.match(r.stdout, fatal ? /STATUS_FIM failed/ : /STATUS_FIM clean/);
    assert.doesNotMatch(r.stderr, /SEGREDO/);
  });
}
