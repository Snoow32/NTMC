const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Testes locais: executam os arquivos reais com Discord e SQLite simulados.
// Não precisam de token, conexão de rede, canvas ou dependências npm.
const raiz = path.join(__dirname, "..");
const ADMIN = 8n;
const MANAGE = 8192n;
const EPHEMERAL = 64;
const discord = {
  PermissionFlagsBits: { Administrator: ADMIN, ManageMessages: MANAGE },
  Events: { InteractionCreate: "interactionCreate", GuildMemberAdd: "guildMemberAdd" },
  MessageFlags: { Ephemeral: EPHEMERAL },
};
const consoleSilencioso = { log() {}, warn() {}, error() {} };

function carregar(arquivo, dependencias, extra = "") {
  const caminho = path.join(raiz, arquivo);
  const modulo = { exports: {} };
  vm.runInNewContext(fs.readFileSync(caminho, "utf8") + "\n" + extra, {
    module: modulo,
    exports: modulo.exports,
    require(nome) {
      assert.ok(Object.hasOwn(dependencias, nome), `Dependência inesperada: ${nome}`);
      return dependencias[nome];
    },
    __dirname: path.dirname(caminho),
    process: { env: {} },
    console: consoleSilencioso,
    setTimeout,
  }, { filename: caminho });
  return modulo.exports;
}

const policy = carregar("utils/interactionPolicy.js", { "discord.js": discord });

function permissoes(bits) {
  if (bits === null) return null;
  // Simula o comportamento de PermissionsBitField.has do Discord.js:
  // Administrator também implica as demais permissões.
  return { has: flag => (bits & ADMIN) === ADMIN || (bits & flag) === flag };
}

async function despachar({ comando = "stats", sub = null, bits = 0n,
  modal = null, bloqueado = false, dm = false, erroBanco = false,
  componente = false } = {}) {
  const chamadas = { config: 0, slash: 0, modal: 0, respostas: [] };
  const evento = carregar("events/interactionCreate.js", {
    "discord.js": discord,
    "../utils/interactionPolicy": policy,
    "../database/configManager": {
      async getGuildConfig(id) {
        assert.equal(id, "guild");
        chamadas.config++;
        if (erroBanco) throw Error("Banco indisponível");
        return { blockChannels: bloqueado ? ["channel"] : [] };
      },
    },
  });
  const handler = {
    async execute() { chamadas.slash++; },
    async handleModalSubmit() { chamadas.modal++; },
  };
  await evento.execute({
    commandName: comando,
    customId: modal,
    guildId: dm ? null : "guild",
    channelId: "channel",
    inGuild: () => !dm,
    isModalSubmit: () => modal !== null,
    isChatInputCommand: () => modal === null && !componente,
    memberPermissions: permissoes(bits),
    options: { getSubcommand: () => sub },
    client: { commands: new Map([[comando, handler], ["mod", handler]]) },
    async reply(r) { chamadas.respostas.push(r); return r; },
  });
  return chamadas;
}

function recusado(r, padrao) {
  assert.equal(r.slash, 0);
  assert.equal(r.modal, 0);
  assert.equal(r.respostas.length, 1);
  assert.equal(r.respostas[0].flags, EPHEMERAL);
  assert.match(r.respostas[0].content, padrao);
}

const restritos = [
  ...["welcome", "logs", "autorole", "music", "pubg-news"].map(s => ["config", s]),
  ...["ban", "kick", "block", "unblock"].map(s => ["mod", s]),
  ["say", null],
  ...["add", "remove", "reset"].map(s => ["rank", s]),
];
for (const [comando, sub] of restritos) {
  test(`/${comando}${sub ? " " + sub : ""}: exige administrador em execução`, async () => {
    const negado = await despachar({ comando, sub, bits: MANAGE });
    recusado(negado, /administradores/);
    assert.equal(negado.config, 0);
    const aceito = await despachar({ comando, sub, bits: ADMIN });
    assert.equal(aceito.slash, 1);
    assert.equal(aceito.respostas.length, 0);
  });
}

test("permissões ausentes não autorizam comando administrativo", async () => {
  recusado(await despachar({ comando: "say", bits: null }), /administradores/);
});

test("/clear exige Gerenciar Mensagens e aceita administradores", async () => {
  recusado(await despachar({ comando: "clear" }), /Gerenciar Mensagens/);
  for (const bits of [MANAGE, ADMIN]) {
    assert.equal((await despachar({ comando: "clear", bits })).slash, 1);
  }
});

for (const [comando, sub] of [["rank", "top"], ["rank", "list"], ["pubg", "profile"], ["cs", "profile"], ["stats", null], ["comandos", null], ["music", null]]) {
  test(`/${comando}${sub ? " " + sub : ""} continua acessível a membros comuns`, async () => {
    assert.equal((await despachar({ comando, sub })).slash, 1);
  });
}

test("/autokick não recebe nova política nesta etapa", async () => {
  const r = await despachar({ comando: "autokick", sub: "list", bits: ADMIN });
  assert.equal(r.slash, 1);
  assert.equal(policy.erroPermissao({ isModalSubmit: () => false, commandName: "autokick" }), null);
});

test("canal bloqueado impede comandos mesmo de administradores", async () => {
  recusado(await despachar({ comando: "say", bits: ADMIN, bloqueado: true }), /bloqueado/);
  recusado(await despachar({ comando: "stats", bloqueado: true }), /bloqueado/);
});

test("/mod unblock continua disponível em canal bloqueado somente a administradores", async () => {
  recusado(await despachar({ comando: "mod", sub: "unblock", bloqueado: true }), /administradores/);
  assert.equal((await despachar({ comando: "mod", sub: "unblock", bits: ADMIN, bloqueado: true })).slash, 1);
});

for (const modal of ["mod_ban", "mod_kick"]) {
  test(`modal ${modal}: revalida administrador e bloqueio no envio`, async () => {
    recusado(await despachar({ modal }), /administradores/);
    recusado(await despachar({ modal, bits: ADMIN, bloqueado: true }), /bloqueado/);
    assert.equal((await despachar({ modal, bits: ADMIN })).modal, 1);
  });
}

test("modal desconhecido e botão não são consumidos pelo dispatcher", async () => {
  for (const opcoes of [{ modal: "outro_modal" }, { componente: true }]) {
    const r = await despachar(opcoes);
    assert.deepEqual(r, { config: 0, slash: 0, modal: 0, respostas: [] });
  }
});

test("comandos e modais continuam proibidos em mensagens diretas", async () => {
  recusado(await despachar({ comando: "say", bits: ADMIN, dm: true }), /servidores/);
  recusado(await despachar({ modal: "mod_ban", bits: ADMIN, dm: true }), /servidores/);
});

test("falha ao verificar configuração não executa comandos nem modais", async () => {
  recusado(await despachar({ comando: "say", bits: ADMIN, erroBanco: true }), /erro/);
  recusado(await despachar({ modal: "mod_ban", bits: ADMIN, erroBanco: true }), /erro/);
});

test("verificação de bloqueio preserva comparação exata de canais", () => {
  assert.equal(policy.canalBloqueado({ blockChannels: ["a"] }, "a"), true);
  assert.equal(policy.canalBloqueado({ blockChannels: ["a"] }, "b"), false);
  assert.equal(policy.canalBloqueado({}, "a"), false);
  assert.equal(policy.canalBloqueado({ blockChannels: "a" }, "a"), false);
});

async function clicar({ bloqueado = false, guildId = "guild", call = "voice", erroBanco = false } = {}) {
  const chamadas = { pausas: 0, conexoes: 0, respostas: [] };
  const callbacks = new Map();
  const collector = { on: (evento, fn) => callbacks.set(evento, fn), stop() {} };
  // A declaração do comando só precisa de um builder encadeável.
  const builder = new Proxy({}, { get: () => () => builder });
  class SlashCommandBuilder { constructor() { return builder; } }
  const { criarCollector } = carregar("commands/music.js", {
    "discord.js": { ...discord, SlashCommandBuilder, ComponentType: { Button: 2 } },
    "@discordjs/voice": {
      AudioPlayerStatus: { Playing: "playing" },
      getVoiceConnection() { chamadas.conexoes++; return { joinConfig: { channelId: "voice" } }; },
    },
    "yt-search": () => {},
    "../musicPlayer": {},
    "../musicConfig": {},
    "../database/configManager": {
      async getGuildConfig() {
        if (erroBanco) throw Error("Banco indisponível");
        return { blockChannels: bloqueado ? ["channel"] : [] };
      },
    },
    "../utils/interactionPolicy": policy,
  }, "module.exports.criarCollector = criarCollector;");
  criarCollector({
    painel: { createMessageComponentCollector: () => collector },
    player: { state: { status: "playing" }, pause() { chamadas.pausas++; } },
    atualizarPainel: async () => {},
  }, "guild");
  await callbacks.get("collect")({
    guildId, channelId: "channel", customId: "music_pause",
    guild: { members: { fetch: async () => ({ voice: { channelId: call } }) } },
    user: { id: "user" },
    async reply(r) { chamadas.respostas.push(r); },
  });
  return chamadas;
}

test("botão de música não controla o player em canal bloqueado", async () => {
  const r = await clicar({ bloqueado: true });
  assert.equal(r.pausas, 0);
  assert.equal(r.conexoes, 0);
  assert.match(r.respostas[0].content, /bloqueado/);
});

test("botão de música funciona no canal livre e na mesma call", async () => {
  const r = await clicar();
  assert.equal(r.pausas, 1);
  assert.match(r.respostas[0].content, /pausada/);
});

test("botão de música mantém proteção contra outra call e outro servidor", async () => {
  const outroCanal = await clicar({ call: "outra" });
  assert.equal(outroCanal.pausas, 0);
  assert.match(outroCanal.respostas[0].content, /mesmo canal/);
  const outroServidor = await clicar({ guildId: "outro" });
  assert.equal(outroServidor.pausas, 0);
  assert.match(outroServidor.respostas[0].content, /servidor/);
});

test("botão de música não atua se a consulta de configuração falhar", async () => {
  const r = await clicar({ erroBanco: true });
  assert.equal(r.pausas, 0);
  assert.equal(r.conexoes, 0);
  assert.match(r.respostas[0].content, /erro/);
});

test("cliente desativa notificações de menções por padrão", () => {
  let opcoes;
  class Client { constructor(o) { opcoes = o; } login() {} }
  carregar("index.js", {
    dotenv: { config() {} },
    fs: { existsSync: () => true, readdirSync: () => [] },
    path,
    "discord.js": { Client, GatewayIntentBits: {}, Collection: Map },
  });
  assert.deepEqual(Array.from(opcoes.allowedMentions.parse), []);
  assert.equal(opcoes.allowedMentions.repliedUser, false);
});

test("boas-vindas preserva menção exclusivamente ao novo membro", async () => {
  let enviada;
  const ctx = new Proxy({}, { get: () => () => {} });
  const evento = carregar("events/guildMemberAdd.js", {
    "discord.js": { ...discord, AttachmentBuilder: class {} },
    canvas: { createCanvas: (width, height) => ({ width, height, getContext: () => ctx, toBuffer: () => Buffer.alloc(0) }), loadImage: async () => ({}) },
    "../database/configManager": { getGuildConfig: async () => ({ welcome: { channelId: "welcome" } }) },
  });
  await evento.execute({ id: "novo", user: { displayName: "Jogador", displayAvatarURL: () => "avatar" },
    guild: { id: "guild", channels: { cache: new Map([["welcome", { send: async msg => { enviada = msg; } }]]) } },
  });
  assert.match(enviada.content, /<@novo>/);
  assert.deepEqual(Array.from(enviada.allowedMentions.users), ["novo"]);
  assert.deepEqual(Array.from(enviada.allowedMentions.parse), []);
  assert.equal(enviada.allowedMentions.repliedUser, false);
  assert.equal(enviada.files.length, 1);
});
