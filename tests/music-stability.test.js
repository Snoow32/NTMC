const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const raiz = path.join(__dirname, "..");
const URL_VIDEO = "https://www.youtube.com/watch?v=abcdefghijk";
const silencio = { log() {}, warn() {}, error() {} };
const playerStatus = { Idle: "idle", Playing: "playing", Paused: "paused", AutoPaused: "autopaused" };
const voiceStatus = { Ready: "ready", Destroyed: "destroyed", Disconnected: "disconnected", Connecting: "connecting" };
const musica = title => ({ title, url: URL_VIDEO });
const video = (title = "Teste", seconds = 180, url = URL_VIDEO) => ({ videos: [{ title, seconds, url }] });
function pendente() {
  let resolve, reject;
  const promise = new Promise((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
async function drenar() { for (let i = 0; i < 4; i++) await new Promise(setImmediate); }
async function ate(condicao, mensagem = "Condição não atingida") {
  for (let i = 0; i < 40; i++) { if (condicao()) return; await new Promise(setImmediate); }
  assert.fail(mensagem);
}

function ambiente() {
  const conexoes = new Map(), processos = [], pastas = [], removidas = [], paineis = [], buscas = [];
  let agora = 0, idTimer = 0, idPasta = 0, joins = 0;
  const timers = new Map();
  const hooks = {};
  function setTimer(fn, ms) {
    const t = { id: ++idTimer, unref() { return this; }, em: agora + ms, fn };
    timers.set(t.id, t); return t;
  }
  function clearTimer(t) { if (t) timers.delete(t.id); }
  function avancar(ms) {
    const fim = agora + ms;
    for (;;) {
      const prox = [...timers.values()].sort((a, b) => a.em - b.em)[0];
      if (!prox || prox.em > fim) break;
      agora = prox.em; timers.delete(prox.id); prox.fn();
    }
    agora = fim;
  }
  class Player extends EventEmitter {
    constructor() { super(); this.state = { status: playerStatus.Idle }; this.played = []; }
    play(resource) {
      if (hooks.play) hooks.play(resource);
      this.played.push(resource); this.state = { status: playerStatus.Playing, resource };
    }
    stop() {
      if (this.state.status === playerStatus.Idle) return false;
      const old = this.state; this.state = { status: playerStatus.Idle };
      this.emit(playerStatus.Idle, old, this.state); return true;
    }
    pause() { this.state.status = playerStatus.Paused; return true; }
    unpause() { this.state.status = playerStatus.Playing; return true; }
  }
  class Conexao extends EventEmitter {
    constructor(guildId, channelId = "call", status = voiceStatus.Ready) {
      super(); this.guildId = guildId; this.joinConfig = { channelId }; this.state = { status }; this.destruida = 0;
    }
    mudar(status) { const old = this.state; this.state = { status }; this.emit("stateChange", old, this.state); }
    subscribe(player) { this.player = player; }
    destroy() { this.destruida++; if (conexoes.get(this.guildId) === this) conexoes.delete(this.guildId); this.mudar(voiceStatus.Destroyed); }
  }
  function criarConexao(guildId, channelId, status) {
    const c = new Conexao(guildId, channelId, status); conexoes.set(guildId, c); return c;
  }
  const voice = {
    AudioPlayerStatus: playerStatus, VoiceConnectionStatus: voiceStatus, NoSubscriberBehavior: { Pause: "pause" },
    createAudioPlayer: () => new Player(), createAudioResource: file => ({ file, playStream: { destruido: false, destroy() { this.destruido = true; } } }),
    getVoiceConnection: guildId => conexoes.get(guildId),
    joinVoiceChannel(o) { joins++; return criarConexao(o.guildId, o.channelId, hooks.connectStatus); },
    async entersState(c, status, signal) {
      if (hooks.enters) return hooks.enters(c, status, signal);
      if (c.state.status === status) return c;
      return new Promise((resolve, reject) => {
        const clean = () => { c.off("stateChange", on); signal.removeEventListener("abort", abort); };
        const on = (_, next) => { if (next.status === status) { clean(); resolve(c); } };
        const abort = () => { clean(); reject(new Error("cancelado")); };
        c.on("stateChange", on); signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    },
  };
  const fsFake = {
    async mkdtemp() { const dir = `/tmp/music-${++idPasta}`; pastas.push(dir); if (hooks.mkdtemp) await hooks.mkdtemp(dir); return dir; },
    async readdir(dir) { return hooks.readdir ? hooks.readdir(dir) : ["musica.mp3"]; },
    async stat(dir) { return hooks.stat ? hooks.stat(dir) : { size: 1234, isFile: () => true }; },
    async rm(dir) { removidas.push(dir); if (hooks.rm) await hooks.rm(dir); },
  };
  function execFile(bin, args, options, cb) {
    if (hooks.execFile) { const filho = hooks.execFile(bin, args, options, cb); processos.push(filho); return filho; }
    const filho = new EventEmitter();
    filho.bin = bin; filho.args = args; filho.options = options; filho.kills = [];
    filho.kill = sig => { filho.kills.push(sig ?? "SIGTERM"); return true; };
    filho.fechar = (code = 0, error = null) => { cb(error); filho.emit("close", code, null); };
    processos.push(filho); return filho;
  }
  class Builder {
    setName() { return this; } setDescription(v) { this.desc = v; return this; } addStringOption(fn) { fn(new Builder()); return this; }
    setRequired() { return this; } setColor() { return this; } setTitle() { return this; } setCustomId() { return this; }
    setEmoji() { return this; } setStyle() { return this; } addComponents(...v) { this.components = v; return this; }
    addFields(...v) { (this.fields ??= []).push(...v); return this; }
  }
  const discord = { SlashCommandBuilder: Builder, ActionRowBuilder: Builder, ButtonBuilder: Builder, EmbedBuilder: Builder,
    ButtonStyle: {}, MessageFlags: { Ephemeral: 64 }, ComponentType: { Button: 2 } };
  class Collector extends EventEmitter {
    stop() { if (!this.stopped) { this.stopped = true; this.emit("end"); } }
    async clicar(i) { await this.listeners("collect")[0](i); }
  }
  function novoPainel(channelId, msg) {
    const p = { channelId, inicial: msg, edits: [], collectors: [], async edit(opcoes) {
      this.edits.push(opcoes); if (hooks.edit) await hooks.edit(this, opcoes); return this;
    }, createMessageComponentCollector() { const c = new Collector(); this.collectors.push(c); return c; } };
    paineis.push(p); return p;
  }
  function carregar(arq, deps, extra = "") {
    const modulo = { exports: {} }, arquivo = path.join(raiz, arq);
    vm.runInNewContext(fs.readFileSync(arquivo, "utf8") + "\n" + extra, {
      module: modulo, exports: modulo.exports, __dirname: path.dirname(arquivo),
      require(nome) { assert.ok(Object.hasOwn(deps, nome), "Dependência inesperada: " + nome); return deps[nome]; },
      process: { env: {}, platform: process.platform }, console: silencio, AbortController, AbortSignal, URL,
      setTimeout: setTimer, clearTimeout: clearTimer,
    }, { filename: arquivo }); return modulo.exports;
  }
  const service = carregar("musicPlayer.js", { dotenv: { config() {} }, "node:path": path, "node:os": { tmpdir: () => "/tmp" },
    "node:fs/promises": fsFake, "node:child_process": { execFile }, "@discordjs/voice": voice });
  const command = carregar("commands/music.js", {
    "discord.js": discord, "@discordjs/voice": voice, "yt-search": consulta => { buscas.push(consulta); return hooks.search ? hooks.search(consulta) : Promise.resolve(video(consulta)); },
    "../musicPlayer": service, "../musicConfig": { obterCanal: async () => "texto" },
    "../database/configManager": { getGuildConfig: async () => hooks.config ? hooks.config() : ({ music: { channelId: "texto" }, blockChannels: [] }) },
    "../utils/interactionPolicy": { canalBloqueado: (config, channelId) => config.blockChannels?.includes(channelId) },
  }, "module.exports._test = { criarEmbed, configurarAtualizadorPainel, encerrarPainelAnterior, criarCollector, garantirPainel, pesquisarVideo };");
  function sessao(guildId = "guild") {
    const dados = service.obterPlayer(guildId), conexao = criarConexao(guildId);
    service.vincularConexao(dados, conexao); return { dados, conexao };
  }
  let userId = 0;
  function interaction(guildId = "guild", nome = "música", channelId = "texto") {
    const i = {
      guildId, guild: { id: guildId, voiceAdapterCreator: {}, members: { fetch: async () => ({ voice: { channelId: "call" } }) } }, channelId,
      member: { voice: { channelId: "call", channel: { id: "call" } } }, user: { id: `u${++userId}` },
      options: { getString: () => nome }, responses: [], deferred: false, replied: false,
      async deferReply() { this.deferred = true; }, async reply(r) { this.responses.push(r.content); this.replied = true; },
      async editReply(r) { this.responses.push(r.content); this.replied = true; },
      channel: { async send(msg) { const p = novoPainel(channelId, msg); if (hooks.send) await hooks.send(p, msg); return p; } },
    }; return i;
  }
  async function clique(dados, id, i = interaction(dados.guildId)) { i.customId = id; await dados.collector.clicar(i); return i; }
  function iniciar(dados, ...titulos) { dados.fila.push(...titulos.map(musica)); return service.tocarProxima(dados.guildId, dados); }
  return { service, command, hooks, timers, avancar, processos, pastas, removidas, conexoes, paineis, buscas,
    sessao, criarConexao, interaction, clique, iniciar, novoPainel, get joins() { return joins; } };
}

async function tocar(a, d, titulo = "A") {
  const indice = a.processos.length;
  const p = a.iniciar(d, titulo); await ate(() => a.processos.length > indice);
  a.processos[indice].fechar(); await p; return d.faixa.resource;
}

test("prepara e toca MP3 mantendo opções e duração protegidas", async () => {
  const a = ambiente(), { dados: d, conexao } = a.sessao();
  const resource = await tocar(a, d);
  assert.equal(d.tocando, true); assert.equal(d.baixando, false);
  assert.equal(conexao.player, d.player); assert.equal(d.player.state.resource, resource);
  assert.ok(a.processos[0].args.includes("--no-playlist"));
  assert.ok(a.processos[0].args.includes("duration <= 1800 & !is_live"));
  assert.equal(a.processos[0].options.timeout, 300000);
  assert.equal(a.removidas.length, 0);
});

test("Idle libera só a faixa antiga e inicia próxima; evento duplicado é ignorado", async () => {
  const a = ambiente(), { dados: d } = a.sessao();
  const r1 = await tocar(a, d); d.fila.push(musica("B"));
  d.player.stop(); await ate(() => a.processos.length === 2);
  a.processos[1].fechar(); await ate(() => d.tocando);
  const r2 = d.faixa.resource;
  d.player.emit("idle", { resource: r1 });
  d.player.emit("error", Object.assign(new Error("antiga"), { resource: r1 }));
  await drenar(); assert.equal(d.faixa.resource, r2); assert.equal(d.atual.title, "B");
  assert.deepEqual(a.removidas, [a.pastas[0]]);
});

test("erro e Idle da mesma faixa não iniciam duas próximas", async () => {
  const a = ambiente(), { dados: d } = a.sessao();
  const r1 = await tocar(a, d); d.fila.push(musica("B"), musica("C"));
  d.player.emit("error", Object.assign(new Error("falha"), { resource: r1 }));
  d.player.stop(); await ate(() => a.processos.length === 2);
  a.processos[1].fechar(); await ate(() => d.tocando);
  assert.equal(d.atual.title, "B"); assert.equal(d.fila.length, 1); assert.equal(a.processos.length, 2);
});

test("STOP durante limpeza antiga não interfere na nova sessão", async () => {
  const a = ambiente(), { dados: antiga } = a.sessao();
  const r1 = await tocar(a, antiga); const limpeza = pendente();
  a.hooks.rm = dir => dir === a.pastas[0] ? limpeza.promise : undefined;
  antiga.player.stop(); await ate(() => antiga.limpando);
  await a.service.encerrarSessao(antiga);
  const { dados: nova } = a.sessao(); const r2 = await tocar(a, nova, "nova");
  limpeza.resolve(); antiga.player.emit("idle", { resource: r1 }); await drenar();
  assert.equal(nova.faixa.resource, r2); assert.equal(nova.tocando, true); assert.equal(a.service.musicas.get("guild"), nova);
});

test("STOP durante download aborta processo mas não libera vaga antes de close", async () => {
  const a = ambiente(), { dados: d1 } = a.sessao("a"), { dados: d2 } = a.sessao("b"), { dados: d3 } = a.sessao("c");
  const p1 = a.iniciar(d1,"A"), p2 = a.iniciar(d2,"B"), p3 = a.iniciar(d3,"C");
  await ate(() => a.processos.length === 2);
  assert.equal(d3.aguardandoDownload, true);
  await a.service.encerrarSessao(d1); await drenar();
  assert.equal(a.processos.length,2); assert.equal(a.processos[0].kills.length,1);
  a.processos[0].fechar(1); await p1; await ate(() => a.processos.length === 3);
  a.processos[1].fechar(); a.processos[2].fechar(); await Promise.all([p2,p3]);
  assert.equal(d1.player.played.length,0); assert.equal(d3.tocando,true);
});

test("STOP de sessão na fila global remove espera sem iniciar download", async () => {
  const a = ambiente(), d1 = a.sessao("a").dados, d2 = a.sessao("b").dados, d3 = a.sessao("c").dados;
  const p1 = a.iniciar(d1,"A"), p2 = a.iniciar(d2,"B"), p3 = a.iniciar(d3,"C");
  await ate(() => a.processos.length === 2); await a.service.encerrarSessao(d3); await p3;
  a.processos[0].fechar(); a.processos[1].fechar(); await Promise.all([p1,p2]); await drenar();
  assert.equal(a.processos.length,2); assert.equal(a.pastas.length,2);
});

test("STOP antes de mkdtemp terminar não inicia yt-dlp e limpa pasta própria", async () => {
  const a = ambiente(), d = a.sessao().dados, bloqueio = pendente(); a.hooks.mkdtemp = () => bloqueio.promise;
  const p = a.iniciar(d,"A"); await ate(() => a.pastas.length === 1);
  await a.service.encerrarSessao(d); bloqueio.resolve(); await p;
  assert.equal(a.processos.length,0); assert.deepEqual(a.removidas,a.pastas);
});

test("STOP com faixa em reprodução limpa recurso, conexão e Map", async () => {
  const a = ambiente(), { dados:d, conexao } = a.sessao(); const r = await tocar(a,d);
  await a.service.encerrarSessao(d);
  assert.equal(a.service.musicas.has("guild"),false); assert.equal(conexao.destruida,1); assert.equal(r.playStream.destruido,true);
  assert.deepEqual(a.removidas,a.pastas); assert.equal(d.player.state.status,"idle");
});

test("STOP antigo não destrói conexão substituta", async () => {
  const a = ambiente(), { dados:d, conexao } = a.sessao();
  const nova = a.criarConexao("guild"); await a.service.encerrarSessao(d);
  assert.equal(nova.destruida,0); assert.equal(conexao.destruida,0); assert.equal(a.conexoes.get("guild"),nova);
});

test("falha de download limpa e avança para próxima música", async () => {
  const a = ambiente(), d = a.sessao().dados; const p = a.iniciar(d,"A","B");
  await ate(() => a.processos.length === 1); a.processos[0].fechar(1,new Error("download")); await p;
  await ate(() => a.processos.length === 2); a.processos[1].fechar(); await ate(() => d.tocando);
  assert.equal(d.atual.title,"B"); assert.deepEqual(a.removidas,[a.pastas[0]]);
});

test("MP3 vazio ou acima do limite não é reproduzido", async () => {
  for (const size of [0, 100*1024*1024+1]) {
    const a = ambiente(), d = a.sessao().dados; a.hooks.stat = () => ({ size, isFile: () => true });
    const p = a.iniciar(d,"A"); await ate(() => a.processos.length === 1); a.processos[0].fechar(); await p;
    assert.equal(d.player.played.length,0); assert.deepEqual(a.removidas,a.pastas); assert.equal(d.baixando,false);
  }
});

test("falha ao iniciar recurso não deixa estado tocando ou pasta órfã", async () => {
  const a = ambiente(), d = a.sessao().dados; a.hooks.play = () => { throw new Error("play"); };
  const p = a.iniciar(d,"A"); await ate(() => a.processos.length === 1); a.processos[0].fechar(); await p;
  assert.equal(d.tocando,false); assert.equal(d.faixa,null); assert.deepEqual(a.removidas,a.pastas);
});

test("timeout de download solicita encerramento e força kill se não fechar", async () => {
  const a = ambiente(), d = a.sessao().dados; const p = a.iniciar(d,"A"); await ate(() => a.processos.length===1);
  a.avancar(300000); assert.deepEqual(a.processos[0].kills,["SIGTERM"]);
  a.avancar(3000); assert.deepEqual(a.processos[0].kills,["SIGTERM","SIGKILL"]);
  a.processos[0].fechar(1); await p; assert.equal(d.faixa,null);
});

test("sessão vazia é removida após 5 minutos sem encerrar faixa ativa", async () => {
  const a = ambiente(), { dados:d, conexao } = a.sessao();
  a.avancar(299999); assert.equal(a.service.musicas.has("guild"),true);
  a.avancar(1); await drenar(); assert.equal(a.service.musicas.has("guild"),false); assert.equal(conexao.destruida,1);
  const nova = a.sessao().dados; await tocar(a,nova); nova.player.pause(); a.avancar(600000);
  assert.equal(a.service.musicas.get("guild"),nova); assert.equal(nova.tocando,true);
});

test("inatividade começa depois que última faixa termina", async () => {
  const a = ambiente(), { dados:d } = a.sessao(); await tocar(a,d); a.avancar(240000); d.player.stop(); await drenar();
  a.avancar(299999); assert.equal(a.service.musicas.has("guild"),true);
  a.avancar(1); assert.equal(a.service.musicas.has("guild"),false);
});

test("conexão recuperada durante tolerância não encerra sessão", async () => {
  const a = ambiente(), { dados:d, conexao } = a.sessao(); await tocar(a,d);
  conexao.mudar("disconnected"); a.avancar(10000); conexao.mudar("ready"); a.avancar(15000);
  assert.equal(a.service.musicas.get("guild"),d); assert.equal(conexao.destruida,0);
});

test("conexão perdida por 15s encerra sessão e libera recursos", async () => {
  const a = ambiente(), { dados:d, conexao } = a.sessao(); await tocar(a,d);
  conexao.mudar("disconnected"); a.avancar(15000); await drenar();
  assert.equal(a.service.musicas.has("guild"),false); assert.equal(conexao.destruida,1); assert.deepEqual(a.removidas,a.pastas);
});

test("dois /music concorrentes compartilham conexão e painel", async () => {
  const a = ambiente(), bloqueio = pendente(); a.hooks.send = () => bloqueio.promise;
  const i1 = a.interaction("guild","A"), i2 = a.interaction("guild","B");
  const p1 = a.command.execute(i1), p2 = a.command.execute(i2);
  await ate(() => a.paineis.length===1); assert.equal(a.joins,1); bloqueio.resolve(); await Promise.all([p1,p2]);
  await ate(() => a.processos.length===1); assert.equal(a.paineis.length,1); assert.equal(a.paineis[0].collectors.length,1);
  assert.match(i1.responses.at(-1),/adicionada/); assert.match(i2.responses.at(-1),/adicionada/);
  a.processos[0].fechar(); await drenar();
});

test("STOP durante busca impede pedido antigo de recriar conexão ou adicionar faixa", async () => {
  const a = ambiente(), i = a.interaction(); const busca = pendente(); a.hooks.search = () => busca.promise;
  const p = a.command.execute(i); await ate(() => a.buscas.length===1); const d = a.service.musicas.get("guild");
  await a.service.encerrarSessao(d); await p; busca.resolve(video("antiga")); await drenar();
  assert.equal(a.joins,0); assert.equal(a.service.musicas.has("guild"),false); assert.match(i.responses.at(-1),/encerrada/);
});

test("STOP durante conexão não permite que continuação antiga adicione música", async () => {
  const a = ambiente(); a.hooks.connectStatus="connecting"; const i = a.interaction();
  const p = a.command.execute(i); await ate(() => a.joins===1); const d=a.service.musicas.get("guild");
  await a.service.encerrarSessao(d); await p; assert.equal(a.paineis.length,0); assert.equal(a.processos.length,0);
  assert.match(i.responses.at(-1),/encerrada/);
});

test("pesquisa vencida responde em 15s sem liberar slot da busca ainda ativa", async () => {
  const a = ambiente(); const buscas = [pendente(),pendente(),pendente()]; let indice=0;
  a.hooks.search = () => buscas[indice++].promise;
  const pedidos = Array.from({length:3},()=>a.interaction()); const ps=pedidos.map(i=>a.command.execute(i));
  await ate(()=>a.buscas.length===3); a.avancar(15000); await Promise.all(ps);
  pedidos.forEach(i=>assert.match(i.responses.at(-1),/demorou demais/));
  const quarto=a.interaction(); await a.command.execute(quarto); assert.match(quarto.responses.at(-1),/Muitas buscas/);
  buscas.forEach(b=>b.resolve(video())); await drenar(); assert.equal(a.joins,0);
  a.hooks.search=()=>Promise.resolve(video()); const quinto=a.interaction(); await a.command.execute(quinto); assert.match(quinto.responses.at(-1),/adicionada/);
});

test("rejeita vídeos longos, sem duração ou URL externa", async () => {
  for (const retorno of [video("longa",1801),video("live",0),video("externa",180,"https://example.com/x")]) {
    const a=ambiente(); a.hooks.search=()=>Promise.resolve(retorno); const i=a.interaction(); await a.command.execute(i);
    assert.match(i.responses.at(-1),/Escolha um vídeo|vídeo válido/); assert.equal(a.joins,0);
  }
});

test("mudança de canal de voz durante pesquisa impede entrada", async () => {
  const a=ambiente(), b=pendente(), i=a.interaction(); a.hooks.search=()=>b.promise;
  const p=a.command.execute(i); await ate(()=>a.buscas.length===1); i.member.voice.channelId="outra"; b.resolve(video()); await p;
  assert.equal(a.joins,0); assert.match(i.responses.at(-1),/mudou de canal/);
});

test("bloqueio aplicado durante busca continua sendo respeitado", async () => {
  const a=ambiente(); a.hooks.config=()=>({music:{channelId:"texto"},blockChannels:["texto"]}); const i=a.interaction(); await a.command.execute(i);
  assert.equal(a.joins,0); assert.match(i.responses.at(-1),/bloqueado/);
});

test("painel antigo em criação não ganha controles após STOP", async () => {
  const a=ambiente(), b=pendente(), i=a.interaction(); a.hooks.send=()=>b.promise;
  const p=a.command.execute(i); await ate(()=>a.paineis.length===1); const d=a.service.musicas.get("guild");
  await a.service.encerrarSessao(d); b.resolve(); await p;
  assert.equal(a.paineis[0].collectors.length,0); assert.equal(a.paineis[0].edits.at(-1).components.length,0); assert.equal(a.processos.length,0);
});

test("edição do painel em andamento não restaura botões após STOP", async () => {
  const a=ambiente(), i=a.interaction(); await a.command.execute(i); await ate(()=>a.processos.length===1);
  const d=a.service.musicas.get("guild"), painel=d.painel; await drenar();
  const b=pendente(); a.hooks.edit=(_,op)=>op.components?.length ? b.promise : undefined;
  const edit=d.atualizarPainel(); await drenar(); const stop=a.service.encerrarSessao(d); b.resolve(); await Promise.all([edit,stop]);
  assert.equal(painel.edits.at(-1).components.length,0); assert.equal(painel.collectors[0].stopped,true);
  a.processos[0].fechar(1); await drenar();
});

test("clique antigo aguardando membro não atua após encerramento da sessão", async () => {
  const a=ambiente(), i=a.interaction(); await a.command.execute(i); await ate(()=>a.processos.length===1); a.processos[0].fechar();
  const d=a.service.musicas.get("guild"); await ate(()=>d.tocando);
  const b=pendente(), clicar=a.interaction(); clicar.guild.members.fetch=()=>b.promise;
  const p=a.clique(d,"music_pause",clicar); await drenar(); await a.service.encerrarSessao(d);
  b.resolve({voice:{channelId:"call"}}); await p; assert.match(clicar.responses.at(-1),/não está mais ativo/);
  assert.equal(d.player.state.status,"idle");
});

test("botão STOP preserva mensagem e invalida player", async () => {
  const a=ambiente(), i=a.interaction(); await a.command.execute(i); await ate(()=>a.processos.length===1);
  const d=a.service.musicas.get("guild"); const resposta=await a.clique(d,"music_stop");
  assert.match(resposta.responses.at(-1),/fila limpa/); assert.equal(a.service.musicas.has("guild"),false);
  a.processos[0].fechar(1); await drenar();
});

test("painel limita campo de dez títulos longos a 1024 caracteres", () => {
  const a=ambiente(), d=a.sessao().dados; d.fila=Array.from({length:10},()=>musica("X".repeat(300)));
  const e=a.command._test.criarEmbed(d); assert.ok(e.fields.find(f=>f.name.includes("Próximas")).value.length<=1024);
});


test("subprocesso Node real encerra pelo evento close antes da preparação do recurso", async () => {
  const a = ambiente(), d = a.sessao().dados;
  const execFileReal = require("node:child_process").execFile;
  a.hooks.execFile = (_bin, _args, opts, cb) => execFileReal(process.execPath, ["-e", "process.exit(0)"], opts, cb);
  await a.iniciar(d, "A");
  assert.equal(d.tocando, true);
  assert.equal(a.processos[0].exitCode, 0);
});

test("subprocesso Node real cancelado não produz recurso", async () => {
  const a = ambiente(), d = a.sessao().dados;
  const execFileReal = require("node:child_process").execFile;
  a.hooks.execFile = (_bin, _args, opts, cb) => execFileReal(process.execPath, ["-e", "setInterval(()=>{},1000)"], opts, cb);
  const p = a.iniciar(d, "A"); await ate(() => a.processos.length === 1);
  await a.service.encerrarSessao(d); await p;
  assert.equal(d.player.played.length, 0);
  assert.deepEqual(a.removidas, a.pastas);
});

test("painel apagado é recriado no próximo pedido", async () => {
  const a = ambiente(); await a.command.execute(a.interaction("guild", "A"));
  await ate(() => a.processos.length === 1); const antigo = a.paineis[0];
  a.hooks.edit = p => { if (p === antigo) throw new Error("mensagem apagada"); };
  const i = a.interaction("guild", "B"); await a.command.execute(i);
  assert.equal(a.paineis.length, 2); assert.equal(antigo.collectors[0].stopped, true);
  assert.match(i.responses.at(-1), /adicionada/);
  a.processos[0].fechar(); await drenar();
});

test("pause, resume e skip preservam o comportamento dos controles", async () => {
  const a = ambiente(); await a.command.execute(a.interaction("guild", "A"));
  await ate(() => a.processos.length === 1); const d = a.service.musicas.get("guild");
  a.processos[0].fechar(); await ate(() => d.tocando);
  assert.match((await a.clique(d, "music_pause")).responses.at(-1), /pausada/);
  assert.equal(d.player.state.status, "paused");
  assert.match((await a.clique(d, "music_resume")).responses.at(-1), /retomada/);
  assert.equal(d.player.state.status, "playing");
  assert.match((await a.clique(d, "music_skip")).responses.at(-1), /pulada/);
  await drenar(); assert.equal(d.faixa, null);
});

test("fila local cheia é recusada antes de pesquisar no YouTube", async () => {
  const a = ambiente(), d = a.sessao().dados;
  d.fila = Array.from({ length: 50 }, () => musica("A"));
  const i = a.interaction(); await a.command.execute(i);
  assert.match(i.responses.at(-1), /50/); assert.equal(a.buscas.length, 0);
});


test("shutdown global cancela download, impede novas sessões e aguarda a limpeza", async () => {
  const a = ambiente(), d = a.sessao("a").dados, e = a.sessao("b").dados;
  const p = a.iniciar(d, "A");
  await ate(() => a.processos.length === 1);
  await tocar(a, e, "B");
  let finalizou = false;
  const fim = a.service.encerrarMusicas().then(() => { finalizou = true; });
  await drenar();
  assert.equal(a.service.musicas.size, 0);
  assert.equal(a.processos[0].kills.length, 1);
  assert.equal(finalizou, false);
  assert.throws(() => a.service.obterPlayer("c"), /encerramento/);
  a.processos[0].fechar(1);
  await Promise.all([p, fim]);
  assert.equal(finalizou, true);
  assert.equal(a.removidas.length, 2);
});

test("shutdown aguarda download de sessão já retirada do Map por STOP", async () => {
  const a = ambiente(), d = a.sessao().dados;
  const p = a.iniciar(d, "A"); await ate(() => a.processos.length === 1);
  await a.service.encerrarSessao(d);
  assert.equal(a.service.musicas.size, 0);
  let finalizou = false;
  const fim = a.service.encerrarMusicas().then(() => { finalizou = true; });
  await drenar(); assert.equal(finalizou, false);
  a.processos[0].fechar(1); await Promise.all([p, fim]);
  assert.equal(finalizou, true); assert.equal(a.removidas.length, 1);
});
