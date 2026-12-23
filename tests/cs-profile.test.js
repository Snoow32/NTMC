const { limparCacheApis } = require("../utils/apiCache");
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { buscarPerfil } = require("../services/csProfile");
const id = "76561198000000001";
const original = global.fetch;
const nomes = ["STEAM_API_KEY", "FACEIT_API_KEY", "LEETIFY_API_KEY"];
const anterior = { ...process.env };
let respostas, chamadas;
beforeEach(() => {
  limparCacheApis();
  for (const nome of nomes) process.env[nome] = "teste";
  chamadas = [];
  respostas = [];
  global.fetch = async (url, op) => {
    chamadas.push({ url: new URL(url), op });
    const dado = respostas.shift();
    return dado instanceof Response ? dado : Response.json(dado);
  };
});
afterEach(() => {
  global.fetch = original;
  for (const nome of nomes) {
    if (anterior[nome] == null) delete process.env[nome];
    else process.env[nome] = anterior[nome];
  }
});
const jogador = { player_id: "123", games: { cs2: {} } };
const steam = (k,d) => ({playerstats:{stats:[{name:"total_kills",value:k},{name:"total_deaths",value:d}]}});
test("FACEIT usa a média informada", async () => {
  respostas.push(jogador, {lifetime:{"Average K/D Ratio":"1.23","K/D Ratio":"432"}});
  assert.equal((await buscarPerfil("faceit","abc")).campos[0][1],"1.23");
  assert.equal(chamadas[1].url.pathname,"/data/v4/players/123/stats/cs2");
});
test("FACEIT sem média não inventa zero", async () => {
  respostas.push(jogador, {lifetime:{}});
  await assert.rejects(buscarPerfil("faceit","abc"), /médio/);
});
test("Steam resolve URL personalizada e preserva IDs grandes", async () => {
  respostas.push({response:{success:1,steamid:id}},steam(27,20));
  assert.equal((await buscarPerfil("steam","https://steamcommunity.com/id/teste/")).campos[0][1],"1.35");
  assert.equal(chamadas[1].url.searchParams.get("steamid"),id);
});
test("Steam sem mortes", async () => {
  respostas.push(steam(3,0));
  assert.match((await buscarPerfil("steam",id)).campos[0][1],/0 mortes/);
});
test("Steam sem estatísticas", async () => {
  respostas.push({});
  await assert.rejects(buscarPerfil("steam",id),/privacidade/);
});
const partida = (chave, fonte, k, d) => ({id:chave, data_source:fonte, finished_at:"2025-04-01",
  stats:[{steam64_id:"outro",total_kills:90,total_deaths:1},{steam64_id:id,total_kills:k,total_deaths:d}]});
test("GC soma somente partidas distintas do jogador na GC", async () => {
  const a = partida("a","gamersclub",20,10);
  respostas.push([a,a,partida("b","gamers_club",10,15),partida("c","faceit",1,20)]);
  const p = await buscarPerfil("gamersclub","https://steamcommunity.com/profiles/"+id);
  assert.equal(p.campos[0][1],"1.20");
  assert.match(p.fonte,/2 partida/);
  assert.equal(chamadas.length,1);
});
test("GC sem partidas correspondentes", async () => {
  respostas.push([partida("c","matchmaking",5,3)]);
  await assert.rejects(buscarPerfil("gamersclub",id),/Nenhuma partida/);
});
test("limite da API", async () => {
  respostas.push(new Response(null,{status:429}));
  await assert.rejects(buscarPerfil("steam",id),/Limite/);
});
test("chave ausente", async () => {
  delete process.env.FACEIT_API_KEY;
  await assert.rejects(buscarPerfil("faceit","abc"),/FACEIT_API_KEY/);
  assert.equal(chamadas.length,0);
});

const profile = require("../commands/cs/profile");
function executar(plataforma, editReply = async dados => dados) {
  return profile.execute({
    options: { getString: nome => nome === "nick" ? id : plataforma },
    deferReply: async () => {},
    editReply,
  });
}
function validarImagem(r) {
  assert.equal(r.embeds, undefined);
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].name, "ntmc-cs2.png");
  if (!r.files[0].description.includes(" • gamersclub • ")) assert.equal(r.content, undefined);
  assert.equal(r.files[0].attachment.subarray(1,4).toString(), "PNG");
  assert.equal(r.files[0].attachment.readUInt32BE(16),1280);
  assert.ok(r.files[0].attachment.length < 10*1024*1024);
}
test("Steam padrão com nome público, HS e saldo", async () => {
  delete process.env.LEETIFY_API_KEY;
  const dados = steam(94310,74939);
  dados.playerstats.stats.push({name:"total_kills_headshot",value:36768});
  respostas.push(dados,{response:{players:[{steamid:id,personaname:"Snoow"}]}});
  const r = await executar(null);
  validarImagem(r);
  assert.ok(chamadas.every(a=>a.url.hostname==="api.steampowered.com"));
  assert.match(r.files[0].description,/Snoow.*39,0%.*19.371/);
});
test("FACEIT com K/D médio e nome longo", async () => {
  respostas.push({...jogador,nickname:"A".repeat(45)}, {lifetime:{"Average K/D Ratio":"1.28",Matches:"10",Wins:"6"}});
  const r = await executar("faceit");
  validarImagem(r);
  assert.match(r.files[0].description,/60,0%/);
});
test("GC com zero mortes preserva atribuição", async () => {
  respostas.push([partida("a","gamersclub",12,0)]);
  const r = await executar("gamersclub");
  validarImagem(r);
  assert.match(r.content,/View on Leetify/);
  assert.match(r.files[0].description,/0 mortes/);
});
test("Steam sem nome e sem permissão para anexos", async () => {
  respostas.push(steam(25,20),{});
  const r=await executar(null,async dados=>{
    if(dados.files) throw new Error("Sem anexos");
    return dados;
  });
  assert.match(r.content,/1.25/);
  assert.ok(r.content.includes(id));
});

test("link enviado preserva o SteamID64 e identifica a etapa HTTP 400", async () => {
  const steamid = "76561198132078985";
  respostas.push(Response.json({playerstats:{error:"Profile is not public"}},{status:400}));
  await assert.rejects(buscarPerfil("steam","https://steamcommunity.com/profiles/"+steamid),
    {status:400, etapa:"GetUserStatsForGame", motivo:"PRIVACIDADE"});
  assert.equal(chamadas[0].url.searchParams.get("steamid"),steamid);
});
test("400 sem detalhe não implica privacidade", async () => {
  respostas.push(new Response("",{status:400}));
  assert.match((await executar(null)).content,/HTTP 400.*identificar/);
});
test("não repassa o texto do provedor ao chat ou ao log", async () => {
  const logs=[], avisar=console.warn;
  try {
    console.warn=(...args)=>logs.push(args);
    respostas.push(Response.json({playerstats:{error:"User has no stats key=SEGREDO"}},{status:400}));
    const r=await executar("steam");
    assert.match(r.content,/não disponibilizou/);
    assert.doesNotMatch(JSON.stringify([r,logs]),/SEGREDO/);
    assert.match(JSON.stringify(logs),/SEM_STATS/);
  } finally { console.warn=avisar; }
});
test("erro lógico em HTTP 200", async () => {
  respostas.push(Response.json({playerstats:{error:"Profile is private"}}));
  assert.match((await executar(null)).content,/privacidade/);
});
test("400 na resolução da URL é identificado separadamente", async () => {
  respostas.push(new Response("Bad Request",{status:400}));
  await assert.rejects(buscarPerfil("steam","teste"),{etapa:"ResolveVanityURL",status:400});
});
const { extrairPremier, corPremier, registrarMelhor } = require("../services/csPremier");
test("as sete cores e os limites",()=>{
  const cores = [1,5000,10000,15000,20000,25000,30000].map(corPremier);
  assert.equal(new Set(cores).size,7);
  for(let i=1;i<=6;i++) assert.equal(corPremier(i*5000-1),cores[i-1]);
  assert.equal(corPremier(8723),cores[1]);
  assert.equal(corPremier(22756),cores[4]);
  assert.equal(corPremier(45000),cores[6]);
});
test("ignora outras modalidades, contas e valores inválidos",()=>{
  assert.equal(extrairPremier({ranks:{premier:0}},id),null);
  assert.equal(extrairPremier({steam64_id:"outro",ranks:{premier:8723}},id),null);
  assert.deepEqual(extrairPremier({ranks:{premier:22637},recent_matches:
    [{data_source:"matchmaking",rank_type:12,rank:30000},{data_source:"matchmaking",rank_type:11,rank:22756}]},id),
    {atual:22637,melhor:22756});
});
test("Steam sem dados no Leetify mantém a imagem",async()=>{
  respostas.push(steam(25,20),{},new Response(null,{status:404}));
  const r=await executar(null);
  validarImagem(r);
  assert.equal(r.files[0].attachment.readUInt32BE(20),580);
  assert.equal(chamadas.length,3);
});
test("Premier no PNG e recorde por conta em SQLite temporário",async()=>{
  const db=new (require("node:sqlite").DatabaseSync)(":memory:");
  const Module=require("node:module"), originalLoad=Module._load;
  try {
    Module._load=function(n,...args){
      return n==="../database/database"?db:originalLoad.call(this,n,...args);
    };
    respostas.push(steam(25,20),{}, {steam64_id:id,ranks:{premier:8723},
      recent_matches:[{rank_type:11,data_source:"matchmaking",rank:9999}]});
    const r=await executar(null);
    assert.match(r.files[0].description,/8723.*9999/);
    assert.equal(r.files[0].attachment.readUInt32BE(20),709);
    assert.match(r.content,/Leetify/);
    assert.equal(registrarMelhor(db,id,8000),9999);
    assert.equal(registrarMelhor(db,"outro",7000),7000);
    assert.equal(registrarMelhor(db,id,22756),22756);
  } finally {Module._load=originalLoad;db.close();}
});
