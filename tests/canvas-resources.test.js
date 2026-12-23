const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const raiz = path.join(__dirname, "..");

// Executa os módulos reais com backend simulado para testar cache, desenho e falhas
// sem depender de DLLs, fontes, arquivos externos ou conexão com o Discord.
function carregar(arquivo, deps) {
  const caminho = path.join(raiz, arquivo);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(caminho, "utf8"), {
    module, exports: module.exports, __dirname: path.dirname(caminho),
    require(nome) {
      assert.ok(Object.hasOwn(deps, nome), `Dependência inesperada: ${nome}`);
      const valor = deps[nome];
      if (valor instanceof Error) throw valor;
      return valor;
    },
    console: { warn() {}, error() {}, log() {} },
    Buffer, URL, Intl,
  }, { filename: caminho });
  return module.exports;
}

function backend({ falharImagem = () => false, falharFonte = false, estilo = "napi" } = {}) {
  const imagens = [], fontes = [], telas = [];
  const engine = {
    async loadImage(arquivo) {
      imagens.push(arquivo);
      if (falharImagem(arquivo)) throw Error("imagem inválida");
      return { arquivo };
    },
    createCanvas(w, h) {
      const chamadas = [];
      const ctx = new Proxy({}, {
        get(obj, prop) {
          if (Object.hasOwn(obj, prop)) return obj[prop];
          if (prop === "createLinearGradient") return () => ({ addColorStop() {} });
          if (prop === "measureText") return () => ({ width: 0 });
          return (...args) => chamadas.push([prop, ...args]);
        },
      });
      const tela = { w, h, ctx, chamadas, getContext: () => ctx, toBuffer: () => Buffer.from("canvas simulado") };
      telas.push(tela);
      return tela;
    },
  };
  if (estilo === "napi") engine.GlobalFonts = { registerFromPath(arquivo, familia) {
    fontes.push({ arquivo, familia });
    return !falharFonte;
  } };
  else engine.registerFont = (arquivo, opcoes) => {
    fontes.push({ arquivo, familia: opcoes.family });
    if (falharFonte) throw Error("fonte inválida");
  };
  return { engine, imagens, fontes, telas };
}

function ambiente({ existe = () => true, napi = backend(), alternativa = backend({ estilo: "canvas" }) } = {}) {
  const r = carregar("services/canvasResources.js", {
    "node:path": path, "node:fs": { existsSync: existe },
    "@napi-rs/canvas": napi.engine ?? napi,
    canvas: alternativa.engine ?? alternativa,
  });
  return { r, napi, alternativa };
}

const erroBackend = () => Object.assign(new Error("backend ausente"), { code: "MODULE_NOT_FOUND" });
const base = x => path.basename(x);

test("o backend e os recursos são carregados somente quando solicitados", () => {
  const { r, napi } = ambiente();
  assert.equal(napi.fontes.length, 0);
  assert.equal(napi.imagens.length, 0);
  assert.equal(r.obterCanvas(), napi.engine);
  assert.equal(r.obterCanvas(), napi.engine);
  assert.equal(napi.fontes.length, 0);
});
test("consultas concorrentes do PUBG compartilham a mesma promise e a mesma arte", async () => {
  const { r, napi } = ambiente();
  const a = r.obterRecursos("pubg"), b = r.obterRecursos("pubg");
  assert.equal(a, b);
  const [x,y] = await Promise.all([a,b]);
  assert.equal(x,y);
  assert.equal(await r.obterRecursos("pubg"), x);
  assert.equal(napi.imagens.length, 1);
  assert.equal(napi.fontes.length, 1);
  assert.equal(x.familia, "NTMCPubg");
});
test("PUBG e CS2 possuem artes e famílias próprias no mesmo backend", async () => {
  const { r, napi } = ambiente();
  const [a,b] = await Promise.all([r.obterRecursos("pubg"), r.obterRecursos("cs")]);
  assert.equal(a.Canvas,b.Canvas);
  assert.notEqual(a.imagem,b.imagem);
  assert.deepEqual(napi.imagens.map(base).sort(), ["operator.png", "survivor.png"]);
  assert.deepEqual(napi.fontes.map(x=>x.familia).sort(), ["NTMCDisplay", "NTMCPubg"]);
});
test("prioriza PNG quando os dois formatos estão disponíveis", async () => {
  const { r, napi } = ambiente();
  await r.obterRecursos("pubg");
  assert.deepEqual(napi.imagens.map(base), ["survivor.png"]);
});
test("aceita WEBP quando PNG não existe", async () => {
  const { r, napi } = ambiente({ existe: p=>!p.endsWith(".png") });
  await r.obterRecursos("cs");
  assert.deepEqual(napi.imagens.map(base), ["operator.webp"]);
});
test("tenta WEBP quando o PNG existe mas não pode ser decodificado", async () => {
  const napi = backend({ falharImagem: p=>p.endsWith(".png") });
  const { r } = ambiente({ napi });
  const x = await r.obterRecursos("pubg");
  assert.equal(base(x.imagem.arquivo), "survivor.webp");
  assert.deepEqual(napi.imagens.map(base), ["survivor.png", "survivor.webp"]);
});
test("falha de arte não fica em cache e não registra a fonte novamente", async () => {
  let falhar = true;
  const napi = backend({ falharImagem: ()=>falhar });
  const { r } = ambiente({ napi });
  await assert.rejects(r.obterRecursos("pubg"), /Arte local/);
  falhar = false;
  assert.equal(base((await r.obterRecursos("pubg")).imagem.arquivo), "survivor.png");
  assert.equal(napi.fontes.length, 1);
  assert.equal(napi.imagens.length, 3);
});
test("arte ausente permite recuperação sem reiniciar o processo", async () => {
  let disponivel = false;
  const { r } = ambiente({ existe: p=>p.endsWith(".ttf") || disponivel });
  await assert.rejects(r.obterRecursos("cs"), /Arte local/);
  disponivel = true;
  assert.ok((await r.obterRecursos("cs")).imagem);
});
test("fonte ausente usa sans-serif sem impedir a imagem", async () => {
  const { r, napi } = ambiente({ existe: p=>!p.endsWith(".ttf") });
  assert.equal((await r.obterRecursos("pubg")).familia, "sans-serif");
  assert.equal(napi.fontes.length, 0);
});
test("registro de fonte recusado usa a fonte alternativa", async () => {
  const { r } = ambiente({ napi: backend({ falharFonte: true }) });
  assert.equal((await r.obterRecursos("cs")).familia, "sans-serif");
});
test("usa node-canvas quando o backend preferido não está disponível", async () => {
  const { r, alternativa } = ambiente({ napi: erroBackend() });
  assert.equal(r.obterCanvas(), alternativa.engine);
  assert.equal((await r.obterRecursos("pubg")).familia,"NTMCPubg");
  assert.equal(alternativa.fontes.length,1);
});
test("falha nativa no carregamento também permite backend alternativo", async () => {
  const { r, alternativa } = ambiente({ napi: Object.assign(Error("DLL"), { code: "ERR_DLOPEN_FAILED" }) });
  assert.equal((await r.obterRecursos("cs")).Canvas, alternativa.engine);
});
test("ausência dos dois backends gera erro controlado", async () => {
  const { r } = ambiente({ napi: erroBackend(), alternativa: erroBackend() });
  await assert.rejects(r.obterRecursos("pubg"), /Nenhum backend/);
});
test("rejeita temas e caminhos não autorizados", () => {
  const { r } = ambiente();
  for (const tema of ["../", "__proto__", "constructor", "outro"]) assert.throws(()=>r.obterRecursos(tema), /Tema/);
});
test("normaliza nomes com controles, quebras e caracteres bidirecionais", () => {
  const { r } = ambiente();
  assert.equal(r.normalizarNome("  Nome\nTeste\u202e\u0000  "), "Nome Teste");
  assert.equal(r.normalizarNome(null), "");
});
test("limita nomes longos sem quebrar grafemas e emojis compostos", () => {
  const { r } = ambiente();
  const emoji = "👩‍💻";
  assert.equal(r.normalizarNome(emoji.repeat(40)), emoji.repeat(31)+"…");
  assert.equal(r.normalizarNome("a".repeat(32)), "a".repeat(32));
});
test("funções compartilhadas preservam largura máxima, alinhamento e geometria", () => {
  const { r, napi } = ambiente();
  const tela = napi.engine.createCanvas(500,500);
  const { bloco,texto,faixa } = r.criarDesenho(tela.ctx,"NTMCPubg","#abc");
  bloco(1,2,3,4,"#fff");
  texto(42,5,6,20,"#def",99,"center");
  assert.equal(tela.ctx.font,'bold 20px "NTMCPubg"');
  assert.equal(tela.ctx.textAlign,"center");
  faixa(30,20,100,40);
  assert.equal(tela.ctx.fillStyle,"#abc");
  assert.deepEqual(tela.chamadas.filter(c=>["fillRect","fillText","lineTo"].includes(c[0])),[
    ["fillRect",1,2,3,4], ["fillText","42",5,6,99], ["lineTo",130,20], ["lineTo",114,60], ["lineTo",14,60],
  ]);
});

const stats = { roundsPlayed: 20, kills: 80, wins: 2, headshotKills: 12, damageDealt: 5000, top10s: 5, assists: 10, longestKill: 100 };
function cards() {
  const a = ambiente();
  const deps = { "./canvasResources": a.r, "./csPremier": { corPremier: ()=>"#abcdef" } };
  return { ...a,
    pubg: carregar("services/pubgCard.js",deps),
    historico: carregar("services/pubgMatchesCard.js",deps),
    rank: carregar("services/pubgRankCard.js",deps),
    cs: carregar("services/csCard.js",deps),
  };
}
test("os três serviços PUBG compartilham arte e fonte e preservam dimensões", async () => {
  const a = cards();
  const p = a.pubg.montarPerfil("Jogador","squad-fpp","season","id",stats);
  const h = a.historico.resumir("Jogador","Squad FPP",[{data:new Date(),kills:2,dano:300,posicao:1}]);
  await Promise.all([a.pubg.criarCartao(p), a.historico.criarCartao(h), a.rank.criarRanking([{nick:"Jogador",kills:1,vitorias:1,pontos:11}],{kill:1,vitoria:10,limite:10})]);
  assert.equal(a.napi.imagens.length,1);
  assert.equal(a.napi.fontes.length,1);
  assert.deepEqual(a.napi.telas.map(t=>[t.w,t.h]),[[1280,730],[1440,900],[1440,640]]);
  assert.equal(p.campos[0][1], "4.44");
});
test("CS2 preserva tamanho e área adicional de Premier", async () => {
  const a = cards();
  const p = { nome:"Jogador",plataforma:"steam",campos:[["K/D","1.2"],["Kills",120]] };
  await a.cs.criarCartao(p);
  await a.cs.criarCartao({...p,premier:{atual:9000,melhor:10000}});
  assert.deepEqual(a.napi.telas.map(t=>[t.w,t.h]),[[1280,580],[1280,709]]);
  assert.equal(a.napi.imagens.length,1);
});
test("ranking rejeita entradas fora do limite antes de carregar a arte", async () => {
  const a = cards();
  for (const dados of [[], Array(11).fill({})]) await assert.rejects(a.rank.criarRanking(dados,{}), /1 a 10/);
  assert.equal(a.napi.imagens.length,0);
});
test("ranking e histórico usam nomes limitados na imagem", async () => {
  const a = cards(), nome = "Z".repeat(100);
  const h = a.historico.resumir(nome,"Squad FPP",[{data:new Date(),kills:1,dano:100,posicao:1}]);
  await a.historico.criarCartao(h);
  await a.rank.criarRanking([{nick:nome,kills:1,vitorias:0,pontos:1}],{kill:1,vitoria:10,limite:10});
  for (const tela of a.napi.telas) {
    const textos = tela.chamadas.filter(c=>c[0]==="fillText").map(c=>c[1]);
    assert.ok(textos.includes("Z".repeat(31)+"…"));
    assert.ok(!textos.includes(nome));
  }
  assert.ok(h.resumo.includes(nome)); // fallback textual não é modificado
});

const avatarURL = "https://cdn.discordapp.com/avatars/1/abc.png?size=256";
const respostaImagem = (body = Buffer.from([1,2,3]), headers = {}) => new Response(body, { headers: { "content-type":"image/png", ...headers } });
function welcome(fetcher = async()=>respostaImagem(), a = ambiente()) {
  const chamadas = [];
  const w = carregar("services/welcomeCard.js", {
    "./canvasResources":a.r,
    "../utils/fetchComTimeout":{ fetchComTimeout:async (...args)=>{ chamadas.push(args); return fetcher(...args); } },
  });
  return {...a,w,chamadas};
}
const usuario = nome => ({displayName:nome,displayAvatarURL:()=>avatarURL});
test("avatar CDN usa timeout e não segue redirecionamentos", async () => {
  const a = welcome();
  assert.deepEqual(await a.w.baixarAvatar(avatarURL),Buffer.from([1,2,3]));
  assert.equal(a.chamadas[0][0],avatarURL);
  assert.equal(a.chamadas[0][1].redirect,"error");
  assert.equal(a.chamadas[0][2],8000);
});
test("rejeita protocolos, hosts, credenciais e portas de avatar externos", async () => {
  const a = welcome();
  for (const u of ["http://cdn.discordapp.com/avatar.png","https://example.com/avatar.png","https://cdn.discordapp.com.example.com/a","https://u:p@cdn.discordapp.com/a","https://cdn.discordapp.com:444/a"]) {
    await assert.rejects(a.w.baixarAvatar(u), /não autorizada/);
  }
  assert.equal(a.chamadas.length,0);
});
test("aceita CDN de mídia do Discord", async () => {
  const a = welcome();
  await a.w.baixarAvatar("https://media.discordapp.net/a.png");
  assert.equal(a.chamadas.length,1);
});
test("avatar rejeita tipo inválido e corpo vazio", async () => {
  const a = welcome(async()=>respostaImagem(Buffer.from("html"),{"content-type":"text/html"}));
  await assert.rejects(a.w.baixarAvatar(avatarURL), /inválido/);
  const b = welcome(async()=>respostaImagem(Buffer.alloc(0)));
  await assert.rejects(b.w.baixarAvatar(avatarURL), /vazio/);
});
test("avatar rejeita tamanho declarado excessivo e cancela o stream", async () => {
  let cancelado = false;
  const a = welcome(async()=>respostaImagem(new ReadableStream({cancel(){cancelado=true;}}), {"content-length":String(3*1024*1024)}));
  await assert.rejects(a.w.baixarAvatar(avatarURL), /inválido/);
  assert.equal(cancelado,true);
});
test("limita tamanho efetivo do avatar mesmo sem content-length", async () => {
  let cancelado = false;
  const a = welcome(async()=>respostaImagem(new ReadableStream({start(c){c.enqueue(new Uint8Array(2*1024*1024+1));},cancel(){cancelado=true;}})));
  await assert.rejects(a.w.baixarAvatar(avatarURL), /acima do limite/);
  assert.equal(cancelado,true);
});
test("welcome preserva dimensão, avatar circular e saudação", async () => {
  const a = welcome();
  await a.w.criarCartaoWelcome(usuario("Snoow"));
  const tela = a.napi.telas[0];
  assert.deepEqual([tela.w,tela.h],[450,250]);
  assert.ok(Buffer.isBuffer(a.napi.imagens[0]));
  assert.ok(tela.chamadas.some(c=>c[0]==="arc" && c[1]===225 && c[3]===60));
  assert.ok(tela.chamadas.some(c=>c[0]==="drawImage"));
  assert.ok(tela.chamadas.some(c=>c[0]==="fillText" && c[1]==="Snoow!" && c[4]===410));
});
test("welcome continua gerando cartão quando o download do avatar falha", async () => {
  const a = welcome(async()=>{throw Error("timeout");});
  await a.w.criarCartaoWelcome(usuario("Jogador"));
  const tela = a.napi.telas[0];
  assert.ok(!tela.chamadas.some(c=>c[0]==="drawImage"));
  assert.ok(tela.chamadas.some(c=>c[0]==="fillText" && c[1]==="J"));
  assert.ok(tela.chamadas.some(c=>c[0]==="fillText" && c[1]==="Jogador!"));
});
test("welcome usa alternativa visual quando os dados do avatar não decodificam", async () => {
  const a = welcome(async()=>respostaImagem(), ambiente({napi:backend({falharImagem:()=>true})}));
  await a.w.criarCartaoWelcome(usuario("Nome"));
  assert.ok(a.napi.telas[0].chamadas.some(c=>c[0]==="fillText" && c[1]==="N"));
});
test("welcome limita nomes longos sem modificar a menção do usuário", async () => {
  const a = welcome();
  await a.w.criarCartaoWelcome(usuario("👩‍💻".repeat(40)));
  assert.ok(a.napi.telas[0].chamadas.some(c=>c[0]==="fillText" && c[1]==="👩‍💻".repeat(31)+"…!"));
});

function eventoWelcome({ render = async()=>Buffer.from("imagem"), enviar = async()=>{}, config = { welcome:{channelId:"c"} } } = {}) {
  const chamadas = [];
  const cargos = [];
  const evento = carregar("events/guildMemberAdd.js", {
    "discord.js": { Events:{GuildMemberAdd:"guildMemberAdd"},AttachmentBuilder:class { constructor(buffer,opts){this.buffer=buffer;this.name=opts.name;} } },
    "../services/welcomeCard": { criarCartaoWelcome:render },
    "../database/configManager": { getGuildConfig:async()=>config },
  });
  const member = {id:"123",user:usuario("Jogador"),guild:{id:"g",roles:{cache:new Map([["role",{editable:true}]])},channels:{cache:new Map([["c",{send:async msg=>{chamadas.push(msg);return enviar(msg);}}]])}},roles:{add:async r=>cargos.push(r)}};
  return { chamadas,cargos,executar:()=>evento.execute(member) };
}
function conferirMencao(msg) {
  assert.match(msg.content,/<@123>/);
  assert.deepEqual(Array.from(msg.allowedMentions.parse),[]);
  assert.deepEqual(Array.from(msg.allowedMentions.users),["123"]);
  assert.equal(msg.allowedMentions.repliedUser,false);
}
test("evento envia cartão e menção exclusiva em caso de sucesso", async () => {
  const a = eventoWelcome();await a.executar();
  assert.equal(a.chamadas.length,1);
  assert.equal(a.chamadas[0].files[0].name,"welcome-image.png");
  conferirMencao(a.chamadas[0]);
});
test("evento envia apenas texto se o renderizador falhar", async () => {
  const a = eventoWelcome({render:async()=>{throw Error("Canvas ausente");}});await a.executar();
  assert.equal(a.chamadas.length,1);assert.equal(a.chamadas[0].files,undefined);conferirMencao(a.chamadas[0]);
});
test("evento tenta texto quando Discord rejeita a permissão de anexar", async () => {
  const a = eventoWelcome({enviar:async m=>{if(m.files)throw Object.assign(Error("Missing Permissions"),{code:50013});}});await a.executar();
  assert.equal(a.chamadas.length,2);assert.equal(a.chamadas[1].files,undefined);conferirMencao(a.chamadas[1]);
});
test("evento não duplica saudação após falha de rede ambígua", async () => {
  const a = eventoWelcome({enviar:async()=>{throw Error("ECONNRESET");}});
  await assert.rejects(a.executar(), /ECONNRESET/);assert.equal(a.chamadas.length,1);
});
test("auto-role continua funcional com welcome desativado e não chama Canvas", async () => {
  let renders = 0;
  const a = eventoWelcome({config:{autoRole:{user:{active:true,roleId:"role"}}},render:async()=>{renders++;}});
  await a.executar();assert.equal(a.cargos.length,1);assert.equal(renders,0);assert.equal(a.chamadas.length,0);
});

// Usa medidas realistas de um backend que cortaria fillText acima de maxWidth.
test("reduz a fonte quando o texto excede a largura, sem alterar os textos curtos", () => {
  const { r, napi } = ambiente();
  const tela = napi.engine.createCanvas(500,500);
  tela.ctx.measureText = valor => ({ width: valor.length * Number(tela.ctx.font.match(/([\d.]+)px/)[1]) });
  const { texto } = r.criarDesenho(tela.ctx,"sans-serif");
  texto("curto",0,0,20,"#fff",200);
  assert.equal(tela.ctx.font,"bold 20px sans-serif");
  texto("muito longo",0,0,40,"#fff",100);
  assert.ok(tela.ctx.measureText("muito longo").width <= 100);
  assert.ok(tela.chamadas.some(c=>c[0]==="fillText" && c[1]==="muito longo" && c[4]===100));
});
