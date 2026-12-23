const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const media = require("../utils/pubgClipMedia");
const limiterPath = require.resolve("../utils/pubgClipLimiter");
const MiB = 1024 * 1024;
const raiz = path.join(__dirname, "..");
function novoLimiter() { delete require.cache[limiterPath]; return require(limiterPath); }
const configs = { ytDlp: "yt-dlp", ffmpegDir: "bin/ffmpeg", ffmpeg: "ffmpeg", ffprobe: "ffprobe" };
const probe = (over = {}) => JSON.stringify({ format: { duration: "45", format_name: "mov,mp4" }, streams: [
  { codec_type: "video", codec_name: "h264", pix_fmt: "yuv420p", width: 854, height: 480 },
  { codec_type: "audio", codec_name: "aac" }], ...over });

async function comPasta(fn) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), "ntmc-clip-test-"));
  try { return await fn(pasta); } finally { await fs.rm(pasta, { recursive: true, force: true }); }
}
function fakeMedia(pasta, { entrada = 1024, saida = 1024, nome = "entrada.mp4", info = probe(), infoFinal = probe(), falha = null } = {}) {
  const chamadas = [];
  let probes = 0;
  const executar = async (bin, args, opts) => {
    chamadas.push({ bin, args, opts });
    if (falha === bin) throw Object.assign(new Error("erro simulado"), { code: "ENOENT" });
    if (bin === "yt-dlp" && nome) { const arq = await fs.open(path.join(pasta, nome), "w"); try { await arq.truncate(entrada); } finally { await arq.close(); } }
    if (bin === "ffprobe") return probes++ ? infoFinal : info;
    if (bin === "ffmpeg") { const arq = await fs.open(path.join(pasta, "clip.mp4"), "w"); try { await arq.truncate(saida); } finally { await arq.close(); } }
    return "";
  };
  return { chamadas, executar };
}
function preparar(pasta, executar, extra = {}) {
  return media.prepararClipe({ pasta, videoId: "123456789", inicio: 85, fim: 130, limite: 8 * MiB, caminhos: configs, executar, ...extra });
}

test("limita dois clipes globais e um por servidor", () => {
  const l = novoLimiter();
  assert.equal(l.tentarIniciarClip("g1", "u1").permitido, true);
  assert.equal(l.tentarIniciarClip("g1", "u2").motivo, "guild_busy");
  assert.equal(l.tentarIniciarClip("g2", "u2").permitido, true);
  assert.equal(l.tentarIniciarClip("g3", "u3").motivo, "global_busy");
  assert.equal(l.obterStatusClipLimiter().ativos, 2);
});
test("cooldown de 30 segundos continua global por usuário", () => {
  const l = novoLimiter();
  const a = l.tentarIniciarClip("g1", "u1");
  assert.equal(l.finalizarClip("g1", a.reserva), true);
  const b = l.tentarIniciarClip("g2", "u1");
  assert.equal(b.motivo, "cooldown"); assert.ok(b.restante > 0 && b.restante <= 30);
});
test("liberação antiga, duplicada ou sem reserva não libera outro clipe", () => {
  const l = novoLimiter();
  const a = l.tentarIniciarClip("g", "u1"); assert.equal(l.finalizarClip("g", a.reserva), true);
  const b = l.tentarIniciarClip("g", "u2");
  assert.equal(l.finalizarClip("g", a.reserva), false); assert.equal(l.finalizarClip("g"), false);
  assert.equal(l.obterStatusClipLimiter().ativos, 1);
  assert.equal(l.finalizarClip("g", b.reserva), true); assert.equal(l.finalizarClip("g", b.reserva), false);
});
test("usa caminho do .env e FFmpeg/FFprobe de bin/ffmpeg", () => {
  const c = media.caminhosMidia({ YT_DLP_PATH: "./meu-bin/yt-dlp.exe" }, "win32", raiz);
  assert.equal(c.ytDlp, path.resolve("./meu-bin/yt-dlp.exe"));
  assert.equal(c.ffmpeg, path.join(raiz, "bin", "ffmpeg", "ffmpeg.exe"));
  assert.equal(c.ffprobe, path.join(raiz, "bin", "ffmpeg", "ffprobe.exe"));
  assert.equal(media.caminhosMidia({}, "linux", raiz).ytDlp, path.join(raiz, "bin", "yt-dlp"));
});
test("respeita limite dinâmico e teto local com fallback conservador", () => {
  assert.equal(media.limiteAnexo(2 * MiB), 2 * MiB); assert.equal(media.limiteAnexo(100 * MiB), 24 * MiB);
  for (const x of [undefined, 0, -1, NaN, Infinity]) assert.equal(media.limiteAnexo(x), 8 * MiB);
});
test("plano de bitrate adapta qualidade a um limite menor", () => {
  const grande = media.planoConversao(8 * MiB, 45), pequeno = media.planoConversao(2 * MiB, 45);
  assert.ok(pequeno.video < grande.video && pequeno.altura < grande.altura);
  assert.ok((pequeno.video + pequeno.audio) * 1000 * 45 / 8 <= 2 * MiB * .85);
  assert.throws(() => media.planoConversao(1, 45), { code: "LIMITE_ANEXO" });
});
test("download limitado ao trecho, resolução controlada e URL fixa", () => comPasta(async pasta => {
  const a = fakeMedia(pasta); const r = await preparar(pasta, a.executar);
  assert.equal(r.convertido, false); assert.equal(r.arquivo, path.join(pasta, "entrada.mp4"));
  assert.deepEqual(a.chamadas.map(c => c.bin), ["yt-dlp", "ffprobe"]);
  const args = a.chamadas[0].args;
  assert.equal(args[args.indexOf("--download-sections") + 1], "*85-130");
  assert.equal(args[args.indexOf("-f") + 1], "b[height<=480]/b[height<=720]");
  assert.deepEqual(args.slice(-2), ["--", "https://www.twitch.tv/videos/123456789"]);
  for (const flag of ["--ignore-config", "--no-playlist", "--no-cache-dir", "--ffmpeg-location"]) assert.ok(args.includes(flag));
}));
test("vídeo maior que o anexo é convertido com bitrate e threads limitados", () => comPasta(async pasta => {
  const a = fakeMedia(pasta, { entrada: 9 * MiB }); const r = await preparar(pasta, a.executar);
  assert.equal(r.convertido, true); assert.equal(r.arquivo, path.join(pasta, "clip.mp4"));
  assert.deepEqual(a.chamadas.map(c => c.bin), ["yt-dlp", "ffprobe", "ffmpeg", "ffprobe"]);
  const args = a.chamadas[2].args;
  assert.ok(args.includes("libx264") && args.includes("+faststart") && args.includes("yuv420p"));
  assert.equal(args[args.indexOf("-threads") + 1], "2"); assert.equal(args[args.indexOf("-t") + 1], "45");
}));
test("converte arquivo incompatível mesmo quando pequeno", () => comPasta(async pasta => {
  const a = fakeMedia(pasta, { nome: "entrada.webm", info: probe({ format: { duration: "44", format_name: "webm" } }) });
  assert.equal((await preparar(pasta, a.executar)).convertido, true);
}));
test("recusa saída final acima do limite do Discord", () => comPasta(async pasta => {
  const a = fakeMedia(pasta, { entrada: 9 * MiB, saida: 9 * MiB }); await assert.rejects(preparar(pasta, a.executar), { code: "LIMITE_ANEXO" });
}));
test("recusa arquivo ausente, vazio ou metadata inválida", () => comPasta(async pasta => {
  await assert.rejects(preparar(pasta, fakeMedia(pasta, { nome: null }).executar), { code: "VIDEO_NAO_GERADO" });
  await assert.rejects(preparar(pasta, fakeMedia(pasta, { entrada: 0 }).executar), { code: "VIDEO_INVALIDO" });
  await assert.rejects(preparar(pasta, fakeMedia(pasta, { info: "not-json" }).executar), { code: "VIDEO_INVALIDO" });
}));
test("não aceita arquivo final incompatível ou com duração excessiva", () => comPasta(async pasta => {
  const a = fakeMedia(pasta, { entrada: 9 * MiB, infoFinal: probe({ format: { duration: "99", format_name: "mp4" } }) });
  await assert.rejects(preparar(pasta, a.executar), { code: "VIDEO_INVALIDO" });
}));
test("limite de pasta impede continuar após download excessivo", () => comPasta(async pasta => {
  const a = fakeMedia(pasta, { entrada: media.LIMITE_DISCO + 1 });
  await assert.rejects(preparar(pasta, a.executar), { code: "LIMITE_DISCO" }); assert.equal(a.chamadas.length, 1);
}));
test("watchdog interrompe transferência que excede o limite de pasta", () => comPasta(async pasta => {
  const executar = async (_bin, _args, { signal }) => {
    const arq = await fs.open(path.join(pasta, "parcial.part"), "w");
    try { await arq.truncate(media.LIMITE_DISCO + 1); } finally { await arq.close(); }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 3000);
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      signal.addEventListener("abort", abort, { once: true }); if (signal.aborted) abort();
    });
  };
  await assert.rejects(preparar(pasta, executar), { code: "LIMITE_DISCO" });
}));
test("rejeita VOD e intervalo inválidos antes de iniciar processo", () => comPasta(async pasta => {
  const a = fakeMedia(pasta);
  for (const extra of [{ videoId: "123?x=1" }, { videoId: "--config" }, { inicio: -1 }, { fim: 131 }, { fim: 85 }])
    await assert.rejects(preparar(pasta, a.executar, extra), { code: "TRECHO_INVALIDO" });
  assert.equal(a.chamadas.length, 0);
}));
test("sinal cancelado impede iniciar download", () => comPasta(async pasta => {
  const a = fakeMedia(pasta); const c = new AbortController(); c.abort();
  await assert.rejects(preparar(pasta, a.executar, { signal: c.signal }), { name: "AbortError" }); assert.equal(a.chamadas.length, 0);
}));
test("subprocesso real: captura saída limitada e aguarda close", async () => {
  assert.equal(await media.executarProcesso(process.execPath, ["-e", "process.stdout.write('ok')"], { capturar: true }), "ok");
  await assert.rejects(media.executarProcesso(process.execPath, ["-e", "process.exit(2)"]), { code: "PROCESSO_FALHOU" });
});
test("subprocesso real: cancela após timeout", async () => {
  const signal = AbortSignal.timeout(250);
  await assert.rejects(media.executarProcesso(process.execPath, ["-e", "setInterval(()=>{},1000)"], { signal }), { name: "TimeoutError" });
});
test("subprocesso real: limita stdout capturado", async () => {
  await assert.rejects(media.executarProcesso(process.execPath, ["-e", "process.stdout.write('x'.repeat(200000))"], { capturar: true }), { code: "SAIDA_EXCESSIVA" });
});

// Executa o comando de produção com Discord/PUBG Report simulados e fs real.
class Builder {
  constructor(file, options) { this.file = file; this.options = options; }
  setName() { return this; } setDescription(v) { this.description = v; return this; } addStringOption(fn) { fn(new Builder()); return this; }
  setRequired() { return this; } setTitle() { return this; } setColor() { return this; } addFields(...campos) { this.campos = campos; return this; }
  setFooter() { return this; } setTimestamp() { return this; }
}
const morte = (extra = {}) => ({ Event: "LogPlayerDeath", Victim: "Jogador", VideoID: "v123456789", TimeDiff: "01:02:03", TimeEvent: "2026-12-20T10:00:00Z", Killer: "Streamer", Map: "Erangel", Mode: "squad-fpp", MatchID: "match-id", ...extra });
const resposta = dados => new Response(JSON.stringify(dados), { headers: { "content-type": "application/json" } });
const jogador = { id: "account.abc123", attributes: { name: "Jogador" } };
function ambiente({ nick = "Jogador", apiKey = "teste", jogadores = [jogador], report = { stream: [morte()] }, httpStatus, falhaDefer, falhaUpload, falhaMidia, preparar, limite = 8 * MiB } = {}) {
  const l = novoLimiter(), chamadas = [], respostas = [], pastas = [], pedidos = [];
  const deps = {
    "discord.js": { SlashCommandBuilder: Builder, EmbedBuilder: Builder, AttachmentBuilder: Builder, MessageFlags: { Ephemeral: 64 } },
    "../../utils/fetchComTimeout": { async fetchComTimeout(url, opts) {
      chamadas.push({ url, opts });
      if (url.includes("api.pubg.com")) return httpStatus ? new Response("erro", { status: httpStatus }) : resposta({ data: jogadores });
      return resposta(report);
    } },
    "../../utils/pubgClipLimiter": l,
    "../../utils/pubgClipMedia": { limiteAnexo: media.limiteAnexo, async prepararClipe(o) {
      pedidos.push(o); if (preparar) return preparar(o); if (falhaMidia) throw Object.assign(new Error("erro"), { code: falhaMidia });
      const arquivo = path.join(o.pasta, "clip.mp4"); await fs.writeFile(arquivo, "video"); return { arquivo, tamanho: 5, convertido: false };
    } },
    "node:fs/promises": { ...fs, async mkdtemp(prefix) { const p = await fs.mkdtemp(prefix); pastas.push(p); return p; } },
    "node:os": os, "node:path": path,
  };
  const modulo = { exports: {} };
  const arquivo = path.join(raiz, "commands/pubg/clip.js");
  vm.runInNewContext(fsSync.readFileSync(arquivo, "utf8") + "\nmodule.exports._test = { selecionarMorte, lerJSON };", {
    module: modulo, require: n => { assert.ok(Object.hasOwn(deps, n), n); return deps[n]; }, process: { env: { PUBG_API_KEY: apiKey } },
    console: { warn() {} }, Buffer, Date,
  }, { filename: arquivo });
  const i = { guildId: "g", user: { id: "u" }, options: { getString: () => nick }, attachmentSizeLimit: limite,
    async deferReply() { if (falhaDefer) throw new Error("defer falhou"); }, async reply(r) { respostas.push(r); },
    async editReply(r) { respostas.push(r); if (r.files) { assert.ok(fsSync.existsSync(r.files[0].file)); if (falhaUpload) throw new Error("upload falhou"); } },
  };
  return { command: modulo.exports, l, i, chamadas, respostas, pastas, pedidos, async rodar() { await modulo.exports.execute(i); } };
}
test("escolhe morte válida mais recente e preserva 15s antes / 30s depois", () => {
  const { command } = ambiente(); const m = command._test.selecionarMorte({ a: [morte({ TimeEvent: "2026-12-19T10:00:00Z" }), morte(), morte({ TimeEvent: "2026-12-21T10:00:00Z", Victim: "Outro" })] }, "jogador");
  assert.equal(m.videoId, "123456789"); assert.equal(m.inicio, 3708); assert.equal(m.fim, 3753); assert.match(m.link, /\?t=1h2m3s$/);
});
test("aceita início do VOD em zero e não produz intervalo negativo", () => {
  const m = ambiente().command._test.selecionarMorte({ a: [morte({ TimeDiff: "00:00:00" })] }, "Jogador");
  assert.equal(m.inicio, 0); assert.equal(m.fim, 30);
});
test("ignora datas, VODs, horários e eventos malformados", () => {
  const { selecionarMorte } = ambiente().command._test;
  for (const e of [null, morte({ VideoID: "123?x=1" }), morte({ VideoID: "v0" }), morte({ TimeDiff: "01:99:00" }), morte({ TimeDiff: "-1:00:00" }), morte({ TimeEvent: "invalid" }), morte({ Event: "Other" }), morte({ Victim: 42 })])
    assert.equal(selecionarMorte({ a: [e] }, "Jogador"), null);
  assert.equal(selecionarMorte(null, "Jogador"), null);
});
test("seleciona morte anterior quando a mais nova tem dados inválidos", () => {
  const m = ambiente().command._test.selecionarMorte([morte(), morte({ TimeEvent: "2026-12-21T10:00:00Z", VideoID: "bad" })], "Jogador");
  assert.equal(m.videoId, "123456789");
});
test("JSON limita tamanho indicado e recebido", async () => {
  const { lerJSON } = ambiente().command._test;
  assert.equal((await lerJSON(resposta({ ok: true }), 100)).ok, true);
  await assert.rejects(lerJSON(new Response("{}", { headers: { "content-length": "1000" } }), 100), /limite/);
  await assert.rejects(lerJSON(new Response("x".repeat(101)), 100), /limite/);
});
test("comando envia MP4, link, campos e limpa pasta após upload", async () => {
  const a = ambiente({ limite: 2 * MiB }); await a.rodar();
  assert.equal(a.pedidos[0].limite, 2 * MiB); assert.equal(a.pedidos[0].videoId, "123456789");
  assert.equal(a.chamadas.length, 2); assert.equal(a.chamadas[0].opts.redirect, "error"); assert.equal(a.chamadas[1].opts.redirect, "error");
  assert.equal(a.respostas.at(-1).files[0].options.name, "pubg-clip.mp4"); assert.match(a.respostas.at(-1).embeds[0].description, /twitch\.tv\/videos\/123456789/);
  assert.equal(a.pastas.every(p => !fsSync.existsSync(p)), true); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
  for (const r of a.respostas) assert.equal(r.allowedMentions.parse.length, 0);
});
test("sem chave ou nick inválido não reserva vaga nem faz requisição", async () => {
  for (const opts of [{ apiKey: "" }, { nick: "Jogador,Outro" }, { nick: "  " }]) {
    const a = ambiente(opts); await a.rodar(); assert.equal(a.chamadas.length, 0); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
  }
});
test("falha de defer devolve vaga", async () => {
  const a = ambiente({ falhaDefer: true }); await assert.rejects(a.rodar(), /defer/); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
});
test("HTTP 429 e 404 não iniciam mídia e liberam vaga", async () => {
  for (const status of [429, 404]) { const a = ambiente({ httpStatus: status }); await a.rodar(); assert.equal(a.pedidos.length, 0); assert.equal(a.l.obterStatusClipLimiter().ativos, 0); assert.match(a.respostas.at(-1).content, status === 429 ? /Limite/ : /não encontrado/); }
});
test("rejeita conta inesperada e evita buscar VOD de outro jogador", async () => {
  for (const jogadores of [[{ ...jogador, id: "../private" }], [{ ...jogador, attributes: { name: "Outro" } }]]) {
    const a = ambiente({ jogadores }); await a.rodar(); assert.equal(a.chamadas.length, 1); assert.equal(a.pedidos.length, 0); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
  }
});
test("sem morte válida não baixa vídeo e libera vaga", async () => {
  const a = ambiente({ report: { stream: [morte({ VideoID: "bad" })] } }); await a.rodar(); assert.equal(a.pedidos.length, 0); assert.match(a.respostas.at(-1).content, /Nenhuma morte/); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
});
test("falhas de mídia preservam informações e link da Twitch, limpam pasta e vaga", async () => {
  for (const falhaMidia of ["ENOENT", "LIMITE_ANEXO", "LIMITE_DISCO", "PROCESSO_FALHOU"]) {
    const a = ambiente({ falhaMidia }); await a.rodar(); const ultima = a.respostas.at(-1);
    assert.match(ultima.content, /Streamer/); assert.match(ultima.content, /https:\/\/www\.twitch\.tv\/videos\/123456789/);
    assert.equal(a.pastas.every(p => !fsSync.existsSync(p)), true); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
  }
});
test("falha no upload também mantém link e não remove pasta antes do envio", async () => {
  const a = ambiente({ falhaUpload: true }); await a.rodar(); assert.match(a.respostas.at(-1).content, /Assista pela Twitch/);
  assert.equal(a.pastas.every(p => !fsSync.existsSync(p)), true); assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
});


test("shutdown cancela reservas de clipes e aguarda finally antes de liberar", async () => {
  const l = novoLimiter(), a = l.tentarIniciarClip("g1", "u1"), b = l.tentarIniciarClip("g2", "u2");
  let terminou = false;
  const fim = l.cancelarClipes().then(() => { terminou = true; });
  assert.equal(a.signal.aborted, true); assert.equal(b.signal.aborted, true);
  assert.equal(l.tentarIniciarClip("g3", "u3").motivo, "shutdown");
  l.finalizarClip("g1", a.reserva); await Promise.resolve();
  assert.equal(terminou, false);
  l.finalizarClip("g2", b.reserva); await fim;
  assert.equal(l.obterStatusClipLimiter().ativos, 0);
});

test("shutdown durante preparação do clipe cancela o sinal de rede e mídia e limpa pasta", async () => {
  let iniciou;
  const iniciado = new Promise(resolve => { iniciou = resolve; });
  const a = ambiente({ preparar: async o => {
    await fs.writeFile(path.join(o.pasta, "parcial.mp4"), "parcial");
    iniciou();
    return new Promise((_resolve, reject) => {
      const abortar = () => reject(o.signal.reason);
      o.signal.addEventListener("abort", abortar, { once: true });
      if (o.signal.aborted) abortar();
    });
  } });
  const p = a.rodar(); await iniciado;
  const signal = a.pedidos[0].signal;
  assert.equal(a.chamadas.every(c => c.opts.signal === signal), true);
  await Promise.all([a.l.cancelarClipes(), p]);
  assert.equal(signal.aborted, true);
  assert.equal(a.l.obterStatusClipLimiter().ativos, 0);
  assert.equal(a.pastas.every(p => !fsSync.existsSync(p)), true);
  assert.match(a.respostas.at(-1).content, /encerrando/);
});
