const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Readable, PassThrough } = require("node:stream");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const http = require("node:http");
const {
  validarUrlSteam, ipPublico, criarLookupPublico, criarClienteSteam,
} = require("../utils/steamNewsHttp");

const imagem = "https://clan.akamai.steamstatic.com/images/test.png";
const pagina = "https://store.steampowered.com/news/app/578080/view/123";
const api = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/";
const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const silencio = { log() {}, warn() {}, error() {} };

function resposta({ status = 200, headers = {}, partes = [png] } = {}) {
  const r = Readable.from(partes);
  r.statusCode = status;
  r.headers = { "content-type": "image/png", ...headers };
  return r;
}

const clienteCom = (r) => criarClienteSteam(async () => r);

test("aceita URLs HTTPS da Steam apenas para a categoria correta", () => {
  assert.equal(validarUrlSteam(imagem, "imagem").href, imagem);
  assert.equal(validarUrlSteam(pagina, "pagina").href, pagina);
  assert.equal(validarUrlSteam(api, "api").href, api);
  assert.equal(validarUrlSteam(imagem, "pagina"), null);
  assert.equal(validarUrlSteam(pagina, "imagem"), null);
});

test("bloqueia URLs externas, credenciais, HTTP, portas e IPs literais", async () => {
  const rejeitadas = [
    "http://clan.akamai.steamstatic.com/images/test.png",
    "https://clan.akamai.steamstatic.com:8443/images/test.png",
    "https://clan.akamai.steamstatic.com.evil.test/image.png",
    "https://clan.akamai.steamstatic.com@evil.test/image.png",
    "https://user:pass@clan.akamai.steamstatic.com/image.png",
    "https://127.0.0.1/a.png", "https://169.254.169.254/a.png",
    "https://2130706433/a.png", "https://[::1]/a.png",
    "file:///etc/passwd", "https://example.org/a.png",
  ];
  let chamadas = 0;
  const baixar = criarClienteSteam(async () => { chamadas++; return resposta(); });
  for (const url of rejeitadas) {
    assert.equal(validarUrlSteam(url, "imagem"), null);
    await assert.rejects(baixar(url, "imagem"), /nao permitida/);
  }
  assert.equal(chamadas, 0);
});

test("bloqueia IPv4 privado, loopback, link-local, reservado e IPv6", () => {
  for (const ip of ["0.1.2.3", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.169.254",
    "172.16.0.1", "192.168.1.1", "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.1",
    "203.0.113.1", "224.0.0.1", "255.255.255.255", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(ipPublico(ip), false, ip);
  }
  assert.equal(ipPublico("8.8.8.8"), true);
});

test("lookup entrega ao socket o endereco publico ja validado", async () => {
  let chamadas = 0;
  const lookup = criarLookupPublico((host, options, cb) => {
    chamadas++;
    assert.equal(host, "clan.akamai.steamstatic.com");
    assert.deepEqual(options, { family: 4, all: true });
    cb(null, [{ address: "8.8.8.8", family: 4 }]);
  });
  await new Promise((resolve, reject) => lookup("clan.akamai.steamstatic.com", { family: 4 }, (err, ip, family) => {
    if (err) return reject(err);
    assert.equal(ip, "8.8.8.8"); assert.equal(family, 4); resolve();
  }));
  assert.equal(chamadas, 1);
});

test("lookup rejeita resposta DNS que mistura IP publico e privado", async () => {
  const lookup = criarLookupPublico((host, options, cb) => cb(null, [
    { address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 },
  ]));
  await assert.rejects(new Promise((resolve, reject) => lookup("steam", {}, (err, ip) => err ? reject(err) : resolve(ip))), /DNS Steam/);
});

test("segue redirecionamento relativo permitido", async () => {
  const urls = [];
  const baixar = criarClienteSteam(async url => {
    urls.push(url.href);
    return urls.length === 1 ? resposta({ status: 302, headers: { location: "/images/novo.png" } }) : resposta();
  });
  const result = await baixar(imagem, "imagem");
  assert.equal(result.mime, "image/png");
  assert.deepEqual(result.buffer, png);
  assert.deepEqual(urls, [imagem, "https://clan.akamai.steamstatic.com/images/novo.png"]);
});

test("redirecionamento externo e privado nao chega ao transporte", async () => {
  for (const location of ["https://example.org/a", "https://127.0.0.1/a", "http://clan.akamai.steamstatic.com/a"]) {
    let chamadas = 0;
    const r = resposta({ status: 302, headers: { location } });
    const baixar = criarClienteSteam(async () => { chamadas++; return r; });
    await assert.rejects(baixar(imagem, "imagem"), /Destino de redirecionamento/);
    assert.equal(chamadas, 1);
    assert.equal(r.destroyed, true);
  }
});

test("limita a cadeia a tres redirecionamentos e API nao redireciona", async () => {
  let chamadas = 0;
  const baixar = criarClienteSteam(async () => { chamadas++; return resposta({ status: 302, headers: { location: "/loop" } }); });
  await assert.rejects(baixar(imagem, "imagem"), /Redirecionamento/);
  assert.equal(chamadas, 4);
  chamadas = 0;
  await assert.rejects(baixar(api, "api"), /Redirecionamento/);
  assert.equal(chamadas, 1);
});

test("preserva o status HTTP 429 e fecha a resposta", async () => {
  const r = resposta({ status: 429 });
  await assert.rejects(clienteCom(r)(api, "api"), { status: 429 });
  assert.equal(r.destroyed, true);
});

test("rejeita MIME incorreto e codificacao inesperada antes de ler", async () => {
  for (const headers of [{ "content-type": "text/html" }, { "content-type": "image/svg+xml" }, { "content-encoding": "gzip" }]) {
    let lido = false;
    const r = resposta({ headers, partes: (function* () { lido = true; yield png; })() });
    await assert.rejects(clienteCom(r)(imagem, "imagem"), /nao permitid/);
    assert.equal(lido, false); assert.equal(r.destroyed, true);
  }
});

test("Content-Length excessivo e rejeitado antes da leitura", async () => {
  let lido = false;
  const r = resposta({ headers: { "content-length": "100" }, partes: (function* () { lido = true; yield png; })() });
  await assert.rejects(clienteCom(r)(imagem, "imagem", { maxBytes: 20 }), /acima do limite/);
  assert.equal(lido, false); assert.equal(r.destroyed, true);
});

test("interrompe corpo em streaming sem Content-Length ao exceder limite", async () => {
  const r = resposta({ partes: [Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8)] });
  await assert.rejects(clienteCom(r)(imagem, "imagem", { maxBytes: 15 }), /durante a leitura/);
  assert.equal(r.destroyed, true);
});

test("aceita corpo no limite exato, rejeita vazio e truncado", async () => {
  assert.deepEqual((await clienteCom(resposta({ headers: { "content-length": String(png.length) } }))(imagem, "imagem", { maxBytes: png.length })).buffer, png);
  await assert.rejects(clienteCom(resposta({ partes: [] }))(imagem, "imagem"), /vazio ou incompleto/);
  await assert.rejects(clienteCom(resposta({ headers: { "content-length": String(png.length + 1) } }))(imagem, "imagem"), /vazio ou incompleto/);
});

test("timeout cancela leitura de corpo lento e fecha stream", async () => {
  const r = new PassThrough();
  r.statusCode = 200; r.headers = { "content-type": "image/png" };
  r.write(png);
  const keepAlive = setTimeout(() => r.end(), 1000);
  try {
    await assert.rejects(clienteCom(r)(imagem, "imagem", { timeoutMs: 30 }), e => e.name === "TimeoutError");
    assert.equal(r.destroyed, true);
  } finally { clearTimeout(keepAlive); r.destroy(); }
});

test("limite tambem funciona com resposta HTTP real em loopback de teste", async () => {
  // Somente o transporte injetado do teste usa localhost; a URL e a politica de producao permanecem intactas.
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "image/png" });
    res.write(Buffer.alloc(16));
    res.end(Buffer.alloc(16));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const baixar = criarClienteSteam((url, signal) => new Promise((resolve, reject) => {
      http.get({ hostname: "127.0.0.1", port: server.address().port, path: "/", signal }, resolve).on("error", reject);
    }));
    await assert.rejects(baixar(imagem, "imagem", { maxBytes: 20 }), /durante a leitura/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

// Executa os modulos reais com Discord, banco e Steam simulados.
const raiz = path.join(__dirname, "..");
function carregar(arquivo, deps, extra = "", timers = {}) {
  const caminho = path.join(raiz, arquivo), modulo = { exports: {} };
  vm.runInNewContext(fs.readFileSync(caminho, "utf8") + "\n" + extra, {
    module: modulo, exports: modulo.exports, console: silencio, Buffer, URL, AbortSignal,
    require(nome) { assert.ok(Object.hasOwn(deps, nome), `Dependencia inesperada: ${nome}`); return deps[nome]; },
    setInterval: timers.setInterval ?? (() => 1), clearInterval: timers.clearInterval ?? (() => {}),
  }, { filename: caminho });
  return modulo.exports;
}
class Embed {
  constructor() { this.data = {}; }
  setColor(v) { this.data.color = v; return this; }
  setTitle(v) { this.data.title = v; return this; }
  setDescription(v) { this.data.description = v; return this; }
  setFooter(v) { this.data.footer = v; return this; }
  setURL(v) { this.data.url = v; return this; }
  setTimestamp(v) { this.data.timestamp = v; return this; }
  setImage(v) { this.data.image = v; return this; }
}
class Attachment { constructor(buffer, options) { this.buffer = buffer; this.name = options.name; } }
const flags = { AttachFiles: 1n, ViewChannel: 2n, SendMessages: 4n, EmbedLinks: 8n, Administrator: 16n, ManageRoles: 32n };
const noticia = (gid = "2", overrides = {}) => ({ gid, title: `Noticia ${gid}`, contents: `[img src="${imagem}"][/img]Texto da Steam`, url: pagina, date: 1700000000, ...overrides });
function ambiente({ noticias = [noticia("2"), noticia("1")], configs, baixar, canais = {}, timers } = {}) {
  const db = new Map(Object.entries(configs ?? { g1: { active: true, channelId: "c1", lastNewsId: "1" } }));
  const chamadas = { api: 0, imagem: 0, pagina: 0, updates: [], sends: [] };
  const database = {
    async getGuildConfig(id) { return { pubgNews: structuredClone(db.get(id)) }; },
    async updateGuildConfig(id, dados) {
      chamadas.updates.push([id, structuredClone(dados.pubgNews)]);
      db.set(id, { ...db.get(id), ...dados.pubgNews });
    },
  };
  const steam = async (url, tipo) => {
    chamadas[tipo]++;
    if (baixar) return baixar(String(url), tipo);
    if (tipo === "api") return { buffer: Buffer.from(JSON.stringify({ appnews: { newsitems: noticias } })), mime: "application/json" };
    if (tipo === "imagem") return { buffer: png, mime: "image/png" };
    return { buffer: Buffer.from("<html></html>"), mime: "text/html" };
  };
  const discord = { EmbedBuilder: Embed, AttachmentBuilder: Attachment, PermissionFlagsBits: flags };
  const svc = carregar("services/pubgNews.js", {
    "discord.js": discord, "../utils/steamNewsHttp": { baixarSteam: steam, validarUrlSteam }, "../database/configManager": database,
  }, "module.exports.criarCacheImagens = criarCacheImagens;", timers);
  const channels = new Map();
  for (const [guildId, cfg] of db) channels.set(cfg.channelId, {
    id: cfg.channelId, guildId, guild: { members: { me: {} } }, isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    async send(payload) { chamadas.sends.push({ guildId, payload }); }, ...canais[cfg.channelId],
  });
  const client = { guilds: { cache: new Map([...db.keys()].map(id => [id, { id }])) }, channels: { async fetch(id) { return channels.get(id); } } };
  return { svc, db, database, chamadas, channels, client, discord };
}

test("converte placeholder Steam e preserva embed com anexo", async () => {
  const a = ambiente();
  const n = noticia("2", { contents: '[img src="{STEAM_CLAN_IMAGE}/123/a.png"][/img]Texto' });
  const p = await a.svc.criarPacoteNoticia(n);
  assert.equal(a.chamadas.imagem, 1);
  assert.equal(p.embed.data.image, "attachment://pubg-news-2.png");
  assert.equal(p.embed.data.description, "Texto");
  assert.equal(p.files[0].name, "pubg-news-2.png");
});

test("URL externa nao e baixada e noticia continua com seu link", async () => {
  const a = ambiente();
  const n = noticia("2", { contents: '[img]https://example.org/img.png[/img]Texto', url: "https://example.org/artigo" });
  const p = await a.svc.criarPacoteNoticia(n);
  assert.equal(a.chamadas.imagem, 0); assert.equal(a.chamadas.pagina, 0);
  assert.equal(p.files.length, 0); assert.equal(p.embed.data.url, n.url);
});

test("usa capa da pagina quando primeira imagem falha", async () => {
  const capa = "https://clan.fastly.steamstatic.com/images/capa.png";
  const a = ambiente({ baixar: async (url, tipo) => {
    if (tipo === "pagina") return { buffer: Buffer.from(`<meta property="og:image" content="${capa}">`) };
    if (url === imagem) throw Error("HTTP 404");
    assert.equal(url, capa); return { buffer: png, mime: "image/png" };
  } });
  const p = await a.svc.criarPacoteNoticia(noticia());
  assert.equal(p.files.length, 1); assert.equal(a.chamadas.imagem, 2); assert.equal(a.chamadas.pagina, 1);
});

test("MIME falso e imagem indisponivel nao impedem embed", async () => {
  const a = ambiente({ baixar: async (url, tipo) => tipo === "imagem" ? { buffer: Buffer.from("<html>not png</html>"), mime: "image/png" } : { buffer: Buffer.from("<html/>") } });
  const p = await a.svc.criarPacoteNoticia(noticia());
  assert.equal(p.files.length, 0); assert.equal(p.embed.data.image, undefined);
});

test("limita titulo e rodape e ignora timestamp invalido", () => {
  const { svc } = ambiente();
  const e = svc.criarEmbedNoticia(noticia("2", { title: "a".repeat(300), feedlabel: "b".repeat(2100), date: 1e30 }));
  assert.equal(e.data.title.length, 256); assert.equal(e.data.footer.text.length, 2048); assert.equal(e.data.timestamp, undefined);
});

test("sem AttachFiles envia sem imagem e nao faz download", async () => {
  const a = ambiente({ canais: { c1: { permissionsFor: () => ({ has: () => false }) } } });
  await a.svc.enviarNoticiaPubg(a.channels.get("c1"), noticia(), "Noticia");
  assert.equal(a.chamadas.imagem, 0); assert.equal(a.chamadas.sends[0].payload.files.length, 0);
});

test("recusa explicita de tamanho tenta uma vez sem anexo", async () => {
  const env = ambiente(); const enviados = [];
  const canal = { async send(p) { enviados.push(p); if (p.files.length) throw Object.assign(Error("Too large"), { status: 413 }); } };
  await env.svc.enviarNoticiaPubg(canal, noticia(), "Noticia");
  assert.equal(enviados.length, 2); assert.equal(enviados[1].files.length, 0);
  assert.equal(enviados[1].embeds[0].data.image, undefined); assert.equal(enviados[1].allowedMentions.parse.length, 0);
});

test("erro incerto no envio nao dispara segunda tentativa imediata", async () => {
  const { svc } = ambiente(); let n = 0;
  await assert.rejects(svc.enviarNoticiaPubg({ async send() { n++; throw Error("rede"); } }, noticia(), "Noticia"), /rede/);
  assert.equal(n, 1);
});

test("monitor compartilha verificacao simultanea e cache entre servidores", async () => {
  const a = ambiente({ configs: { g1: { active: true, channelId: "c1", lastNewsId: "1" }, g2: { active: true, channelId: "c2", lastNewsId: "1" } } });
  const p1 = a.svc.verificarPubgNews(a.client), p2 = a.svc.verificarPubgNews(a.client);
  assert.equal(p1, p2); await Promise.all([p1, p2]);
  assert.equal(a.chamadas.api, 1); assert.equal(a.chamadas.imagem, 1); assert.equal(a.chamadas.sends.length, 2);
  const [x, y] = a.chamadas.sends.map(s => s.payload);
  assert.notEqual(x.embeds[0], y.embeds[0]); assert.notEqual(x.files[0], y.files[0]);
  assert.equal(a.db.get("g1").lastNewsId, "2"); assert.equal(a.db.get("g2").lastNewsId, "2");
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.api, 2); assert.equal(a.chamadas.sends.length, 2);
});

test("cache limitado descarta itens antigos", async () => {
  const a = ambiente(); const cache = a.svc.criarCacheImagens(png.length);
  await cache(noticia("2")); await cache(noticia("2")); await cache(noticia("3")); await cache(noticia("2"));
  assert.equal(a.chamadas.imagem, 3);
});

test("cache de falhas evita repetir download no mesmo ciclo", async () => {
  const a = ambiente({ baixar: async () => { throw Error("indisponivel"); } });
  const cache = a.svc.criarCacheImagens();
  assert.equal(await cache(noticia()), null); assert.equal(await cache(noticia()), null);
  assert.equal(a.chamadas.imagem, 1); assert.equal(a.chamadas.pagina, 1);
});

test("noticias novas sao publicadas em ordem e cursor avanca apos envio", async () => {
  const a = ambiente({ noticias: [noticia("3"), noticia("2"), noticia("1")] });
  await a.svc.verificarPubgNews(a.client);
  assert.deepEqual(a.chamadas.sends.map(s => s.payload.embeds[0].data.title), ["📰 Noticia 2", "📰 Noticia 3"]);
  assert.deepEqual(a.chamadas.updates.map(u => u[1].lastNewsId), ["2", "3"]);
});

test("falha de publicacao preserva cursor e libera verificacao", async () => {
  const a = ambiente({ canais: { c1: { async send() { throw Error("erro"); } } } });
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.db.get("g1").lastNewsId, "1"); assert.equal(a.chamadas.updates.length, 0);
  a.channels.get("c1").send = async () => {};
  await a.svc.verificarPubgNews(a.client); assert.equal(a.db.get("g1").lastNewsId, "2");
});

test("baseline ausente ou antigo atualiza sem inundar canal e desativado e ignorado", async () => {
  const a = ambiente({ configs: { g1: { active: true, channelId: "c1", lastNewsId: null }, g2: { active: true, channelId: "c2", lastNewsId: "old" }, g3: { active: false, channelId: "c3", lastNewsId: "1" } } });
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.sends.length, 0); assert.equal(a.chamadas.imagem, 0);
  assert.equal(a.db.get("g1").lastNewsId, "2"); assert.equal(a.db.get("g2").lastNewsId, "2"); assert.equal(a.db.get("g3").lastNewsId, "1");
});

test("canal de outro servidor nunca recebe a noticia", async () => {
  const a = ambiente({ canais: { c1: { guildId: "outro" } } });
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.sends.length, 0); assert.equal(a.chamadas.updates.length, 0);
});

test("trava por servidor serializa e libera apos erro", async () => {
  const { svc } = ambiente(); const ordem = [];
  const p = svc.comTravaPubgNews("g", async () => { ordem.push(1); await Promise.resolve(); ordem.push(2); throw Error("falha"); });
  const q = svc.comTravaPubgNews("g", async () => ordem.push(3));
  await assert.rejects(p, /falha/); await q;
  assert.deepEqual(ordem, [1, 2, 3]);
});

test("desativacao concorrente impede envio de noticias restantes", async () => {
  const a = ambiente({ noticias: [noticia("3"), noticia("2"), noticia("1")] });
  let desativacao, enviados = 0;
  a.channels.get("c1").send = async () => {
    enviados++;
    desativacao = a.svc.comTravaPubgNews("g1", () => a.database.updateGuildConfig("g1", { pubgNews: { active: false, lastNewsId: null } }));
  };
  await a.svc.verificarPubgNews(a.client); await desativacao;
  assert.equal(enviados, 1); assert.equal(a.db.get("g1").active, false); assert.equal(a.db.get("g1").lastNewsId, null);
});

function comandoConfig(a) {
  // Builder fluente: as definicoes permanecem iguais; executamos o handler real.
  class Builder { constructor() { const proxy = new Proxy(this, { get: () => (...args) => proxy }); return proxy; } }
  return carregar("commands/config.js", {
    "discord.js": { ...a.discord, SlashCommandBuilder: Builder, ChannelType: { GuildText: 0 }, MessageFlags: { Ephemeral: 64 } },
    "../database/configManager": a.database, "../musicConfig": { salvarCanal() {} },
    "../services/pubgNews": a.svc, "../utils/auditLogUtils": { MAX_DELETE_AFTER_SECONDS: 604800 },
  });
}
function interacaoConfig(a, status) {
  const respostas = [];
  const canal = a.channels.get("c1");
  const interaction = { guild: { id: "g1", members: { me: {} } }, options: {
    getSubcommand: () => "pubg-news", getChannel: () => canal, getString: () => status,
  }, async deferReply(v) { respostas.push(v); }, async editReply(v) { respostas.push(v); } };
  return { interaction, respostas };
}

test("/config pubg-news enable publica imediatamente e salva baseline", async () => {
  const a = ambiente(); const { interaction, respostas } = interacaoConfig(a, "enable");
  await comandoConfig(a).execute(interaction);
  assert.equal(respostas[0].flags, 64); assert.match(respostas[1], /ativadas/);
  assert.equal(a.chamadas.sends.length, 1); assert.equal(a.db.get("g1").lastNewsId, "2");
});

test("/config pubg-news disable nao consulta Steam e limpa cursor", async () => {
  const a = ambiente(); const { interaction, respostas } = interacaoConfig(a, "disable");
  await comandoConfig(a).execute(interaction);
  assert.match(respostas[1], /desativadas/); assert.equal(a.chamadas.api, 0);
  assert.equal(a.db.get("g1").active, false); assert.equal(a.db.get("g1").lastNewsId, null);
});

test("/config pubg-news sem permissoes nao altera configuracao", async () => {
  const a = ambiente({ canais: { c1: { permissionsFor: () => ({ has: () => false }) } } });
  const { interaction, respostas } = interacaoConfig(a, "enable");
  await comandoConfig(a).execute(interaction);
  assert.match(respostas[1], /permissões/); assert.equal(a.chamadas.api, 0); assert.equal(a.chamadas.updates.length, 0);
});

test("nenhum servidor ativo evita consulta desnecessaria a Steam", async () => {
  const a = ambiente({ configs: { g1: { active: false, channelId: "c1", lastNewsId: "1" } } });
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.api, 0); assert.equal(a.chamadas.imagem, 0);
});

test("configuracao nova durante consulta Steam nao regride baseline", async () => {
  let liberar, consultando;
  const inicio = new Promise(resolve => { consultando = resolve; });
  const respostaAntiga = new Promise(resolve => { liberar = resolve; });
  const a = ambiente({ configs: { g1: { active: true, channelId: "c1", lastNewsId: "antigo" } },
    baixar: async (url, tipo) => {
      assert.equal(tipo, "api"); consultando(); return respostaAntiga;
    },
  });
  const p = a.svc.verificarPubgNews(a.client);
  await inicio;
  await a.svc.comTravaPubgNews("g1", () => a.database.updateGuildConfig("g1", { pubgNews: { lastNewsId: "novo" } }));
  liberar({ buffer: Buffer.from(JSON.stringify({ appnews: { newsitems: [noticia("2"), noticia("1")] } })) });
  await p;
  assert.equal(a.db.get("g1").lastNewsId, "novo"); assert.equal(a.chamadas.sends.length, 0);
});

test("API ignora ids ausentes, inseguros e duplicados", async () => {
  const a = ambiente({ noticias: [noticia("2"), noticia("2"), null, noticia(3), noticia(9007199254740992), noticia("")] });
  const resultado = await a.svc.buscarNoticiasPubg();
  assert.equal(resultado.length, 2); assert.equal(resultado[0].gid, "2"); assert.equal(resultado[1].gid, 3);
});

test("falha temporaria na API libera o ciclo para proxima verificacao", async () => {
  let tentativas = 0;
  const a = ambiente({ baixar: async (url, tipo) => {
    if (tipo === "api") {
      if (++tentativas === 1) throw Object.assign(Error("HTTP 429"), { status: 429 });
      return { buffer: Buffer.from(JSON.stringify({ appnews: { newsitems: [noticia("2"), noticia("1")] } })) };
    }
    return { buffer: png, mime: "image/png" };
  } });
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.sends.length, 0);
  await a.svc.verificarPubgNews(a.client);
  assert.equal(a.chamadas.sends.length, 1);
});

test("transporte HTTPS real do modulo usa lookup protegido, IPv4 e sinal", async () => {
  const { EventEmitter } = require("node:events");
  let opcoes;
  const modulo = carregar("utils/steamNewsHttp.js", {
    "node:https": { request(url, options, cb) {
      opcoes = options;
      assert.equal(url.href, imagem);
      const req = new EventEmitter(); req.end = () => cb(resposta()); return req;
    } },
    "node:dns": { lookup(host, options, cb) { cb(null, [{ address: "127.0.0.1", family: 4 }]); } },
    "node:net": require("node:net"),
  }, "");
  // O sandbox vm usado acima precisa dos globais nativos para o sinal;
  // o transporte e o DNS sao simulados, nao se conecta a nenhuma rede externa.
  await modulo.baixarSteam(imagem, "imagem");
  assert.equal(opcoes.family, 4); assert.equal(opcoes.agent, false);
  assert.equal(opcoes.headers["Accept-Encoding"], "identity");
  assert.ok(opcoes.signal);
  await assert.rejects(new Promise((resolve, reject) => opcoes.lookup("clan.akamai.steamstatic.com", {}, (err, ip) => err ? reject(err) : resolve(ip))), /DNS Steam/);
});


test("shutdown limpa o intervalo do monitor e impede novos ciclos", async () => {
  let callback, removido;
  const timer = { unref() {} };
  const a = ambiente({ timers: { setInterval(fn) { callback = fn; return timer; }, clearInterval(t) { removido = t; } } });
  await a.svc.iniciarMonitorPubgNews(a.client);
  assert.equal(a.chamadas.api, 1);
  await a.svc.pararMonitorPubgNews();
  assert.equal(removido, timer);
  callback();
  await a.svc.verificarPubgNews(a.client);
  await a.svc.iniciarMonitorPubgNews(a.client);
  assert.equal(a.chamadas.api, 1);
});

test("shutdown durante primeira consulta aguarda o ciclo e não cria intervalo ou publica", async () => {
  let liberar, iniciou, intervalos = 0;
  const iniciado = new Promise(resolve => { iniciou = resolve; });
  const a = ambiente({ baixar: async (_url, tipo) => {
    assert.equal(tipo, "api");
    iniciou();
    return new Promise(resolve => { liberar = resolve; });
  }, timers: { setInterval() { intervalos++; return 1; } } });
  const p = a.svc.iniciarMonitorPubgNews(a.client);
  await iniciado;
  let encerrou = false;
  const parar = a.svc.pararMonitorPubgNews().then(() => { encerrou = true; });
  await Promise.resolve();
  assert.equal(encerrou, false);
  liberar({ buffer: Buffer.from(JSON.stringify({ appnews: { newsitems: [noticia("2"), noticia("1")] } })), mime: "application/json" });
  await Promise.all([p, parar]);
  assert.equal(intervalos, 0);
  assert.equal(a.chamadas.sends.length, 0);
});
