const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { criarCacheApis, cacheApis, limparCacheApis, erroHTTP } = require("../utils/apiCache");
const { buscarJogadorPubg, consultarPubg, BASE } = require("../services/pubgApi");
const { obterTemporadaAtual, limparCacheTemporada } = require("../services/pubgSeason");
const { consultarStatus } = require("../services/apiStatus");
const { buscarPerfil } = require("../services/csProfile");
const { consultarPremier } = require("../services/csPremier");
const raiz = path.join(__dirname, "..");
const tick = () => new Promise(r => setImmediate(r));
function portao() { let resolve, reject; const promise = new Promise((r,j)=>{resolve=r;reject=j;}); return {promise, resolve, reject}; }
const get = (c, key, loader, opts) => c.consultar("pubg", "teste", key, loader, opts);
const envNames = ["PUBG_API_KEY", "STEAM_API_KEY", "FACEIT_API_KEY", "LEETIFY_API_KEY"];
const env = Object.fromEntries(envNames.map(k=>[k,process.env[k]]));
const fetchOriginal = global.fetch;
beforeEach(()=>{ limparCacheApis(); for(const k of envNames) process.env[k]="chave-teste"; });
afterEach(()=>{ global.fetch=fetchOriginal; for(const k of envNames) { if(env[k]===undefined) delete process.env[k]; else process.env[k]=env[k]; } limparCacheApis(); });

test("consultas repetidas reutilizam dados sem renovar o TTL", async()=>{
  let t=0,n=0; const c=criarCacheApis({agora:()=>t}); const loader=async()=>++n;
  assert.equal(await get(c,"x",loader,{ttlMs:100}),1); t=99;
  assert.equal(await get(c,"x",loader,{ttlMs:100}),1); t=100;
  assert.equal(await get(c,"x",loader,{ttlMs:100}),2);
});
test("TTL começa após a conclusão da consulta",async()=>{
  let t=0,n=0;const c=criarCacheApis({agora:()=>t});
  const loader=async()=>{t+=100;return ++n;};
  await get(c,"x",loader,{ttlMs:20}); t=119; assert.equal(await get(c,"x",loader,{ttlMs:20}),1);
  t=120;assert.equal(await get(c,"x",loader,{ttlMs:20}),2);
});
test("dez consultas simultâneas idênticas fazem uma única chamada",async()=>{
  const c=criarCacheApis();let n=0;const p=portao();
  const calls=Array.from({length:10},()=>get(c,"x",async()=>{n++;return p.promise;}));
  await tick();assert.equal(n,1);p.resolve({x:1});assert.deepEqual(await Promise.all(calls),Array(10).fill({x:1}));
});
test("consumidores não alteram os objetos armazenados nem os de outros consumidores",async()=>{
  const c=criarCacheApis();const [a,b]=await Promise.all([get(c,"x",async()=>({lista:[1]})),get(c,"x",async()=>{throw Error("não consultar");})]);
  a.lista.push(2);assert.deepEqual(b,{lista:[1]});assert.deepEqual(await get(c,"x",async()=>null),{lista:[1]});
});
test("falhas HTTP e rejeições não entram no cache",async()=>{
  const c=criarCacheApis();let n=0;const loader=async()=>{if(++n===1)throw Object.assign(Error("HTTP"),{status:503});return 9;};
  await assert.rejects(get(c,"x",loader),{status:503});assert.equal(await get(c,"x",loader),9);assert.equal(n,2);
});
test("null e respostas rejeitadas pelo validador não ficam armazenados",async()=>{
  const c=criarCacheApis();let n=0;await get(c,"a",async()=>null);await get(c,"a",async()=>++n);
  await get(c,"b",async()=>({parcial:true}),{cachear:()=>false});assert.equal(await get(c,"b",async()=>++n),2);
});
test("erro no validador não quebra uma resposta que já foi obtida",async()=>{
  const c=criarCacheApis();assert.equal(await get(c,"a",async()=>7,{cachear:()=>{throw Error("validador");}}),7);
  assert.equal(c.estado().entradas,0);
});
test("limite de entradas descarta a menos recentemente usada",async()=>{
  const c=criarCacheApis({maxEntradas:2});await get(c,"a",async()=>1);await get(c,"b",async()=>2);
  await get(c,"a",async()=>99);await get(c,"c",async()=>3);assert.equal(c.estado().entradas,2);
  assert.equal(await get(c,"a",async()=>99),1);assert.equal(await get(c,"b",async()=>99),99);
});
test("orçamento total de bytes e limite individual são respeitados",async()=>{
  const c=criarCacheApis({maxBytes:110,maxItemBytes:100});
  await get(c,"a",async()=>"a".repeat(70));await get(c,"b",async()=>"b".repeat(70));
  assert.equal(c.estado().entradas,1);assert.ok(c.estado().bytes<=110);
  await get(c,"grande",async()=>"x".repeat(200));assert.equal(c.estado().entradas,1);
  assert.equal(await get(c,"grande",async()=>"novo"),"novo");
});
test("expiração remove memória contabilizada sem timer de fundo",async()=>{
  let t=0;const c=criarCacheApis({agora:()=>t});await get(c,"a",async()=>"a",{ttlMs:10});
  assert.ok(c.estado().bytes>0);t=11;assert.equal(c.estado().bytes,0);
});
test("invalidar escopo não repovoa o cache com consulta antiga",async()=>{
  const c=criarCacheApis();const p=portao();const antiga=get(c,"x",()=>p.promise);await tick();c.limpar("teste");
  assert.equal(await get(c,"x",async()=>"nova"),"nova");p.resolve("antiga");assert.equal(await antiga,"antiga");
  assert.equal(await get(c,"x",async()=>"errada"),"nova");
});
test("identidades diferentes não compartilham credenciais nem plataformas",async()=>{
  const c=criarCacheApis();const x=["conta","chave-a"],y=["conta","chave-b"];
  assert.equal(await get(c,x,async()=>1),1);assert.equal(await get(c,y,async()=>2),2);
  assert.equal(await c.consultar("steam","teste",x,async()=>3),3);
  assert.equal(await c.consultar("pubg","outro",x,async()=>4),4);
});
test("limitador mantém a vaga até terminar o carregamento do corpo",async()=>{
  const c=criarCacheApis({limites:{pubg:2}});const ps=[portao(),portao(),portao()];let iniciou=0;
  const jobs=ps.map((p,i)=>get(c,i,async()=>{iniciou++;return p.promise;}));await tick();
  assert.equal(iniciou,2);assert.deepEqual(c.estado().grupos.pubg,{ativos:2,fila:1});
  ps[0].resolve(0);await jobs[0];await tick();assert.equal(iniciou,3);
  ps[1].resolve(1);ps[2].resolve(2);await Promise.all(jobs);await tick();assert.equal(c.estado().grupos.pubg.ativos,0);
});
test("fila cheia responde com 429 local sem iniciar chamada extra",async()=>{
  const c=criarCacheApis({limites:{pubg:1},maxFila:1});const p=portao();const a=get(c,1,()=>p.promise);const b=get(c,2,async()=>2);
  await assert.rejects(get(c,3,async()=>{throw Error("não chamar");}),{status:429});p.resolve(1);assert.deepEqual(await Promise.all([a,b]),[1,2]);
  assert.equal(await get(c,3,async()=>3),3);
});
test("consulta em fila tem espera limitada e é removida quando expira",async()=>{
  const c=criarCacheApis({limites:{pubg:1},esperaMs:15});const p=portao();const a=get(c,1,()=>p.promise);
  await assert.rejects(get(c,2,async()=>{throw Error("não chamar");}),{status:429});
  assert.equal(c.estado().grupos.pubg.fila,0);p.resolve(1);await a;assert.equal(await get(c,2,async()=>2),2);
});
test("429 ativa pausa do provedor sem bloquear os outros e permite cache hit",async()=>{
  let t=0;const c=criarCacheApis({agora:()=>t});await get(c,"ok",async()=>1);
  await assert.rejects(get(c,"rate",async()=>{throw Object.assign(Error("429"),{status:429,retryAfterMs:3000});}),{status:429});
  await assert.rejects(get(c,"outro",async()=>{throw Error("não chamar");}),{status:429});
  assert.equal(await get(c,"ok",async()=>99),1);assert.equal(await c.consultar("steam","teste","outro",async()=>2),2);
  t=3000;assert.equal(await get(c,"outro",async()=>3),3);
});
test("429 rejeita também chamadas pendentes na fila",async()=>{
  const c=criarCacheApis({limites:{pubg:1}});const p=portao();const a=get(c,1,()=>p.promise);const b=get(c,2,async()=>{throw Error("não chamar");});
  const resultados=Promise.allSettled([a,b]);p.reject(Object.assign(Error("429"),{status:429}));
  const r=await resultados;assert.deepEqual(r.map(x=>x.reason.status),[429,429]);assert.equal(c.estado().grupos.pubg.fila,0);
});
test("Retry-After numérico e data HTTP são interpretados; sem vazar o corpo",()=>{
  assert.equal(erroHTTP(new Response(null,{status:429,headers:{"Retry-After":"4"}})).retryAfterMs,4000);
  const e=erroHTTP(new Response("SEGREDO",{status:429,headers:{"Retry-After":new Date(Date.now()+10000).toUTCString()}}));
  assert.ok(e.retryAfterMs>=8000&&e.retryAfterMs<=10000);assert.doesNotMatch(e.message,/SEGREDO/);
});

test("busca PUBG compartilhada entre módulos, com chave e nick separados",async()=>{
  let n=0;global.fetch=async url=>{n++;return Response.json({data:[{id:"account."+n,attributes:{name:new URL(url).searchParams.get("filter[playerNames]")}}]});};
  const a=await buscarJogadorPubg("Teste","A");assert.deepEqual(await buscarJogadorPubg("Teste","A"),a);
  assert.notEqual((await buscarJogadorPubg("Teste","B")).id,a.id);await buscarJogadorPubg("Outro","A");assert.equal(n,3);
});
test("PUBG não guarda jogador ausente nem resposta 404",async()=>{
  let n=0;global.fetch=async()=>{n++;return n===1?new Response(null,{status:404}):Response.json({data:n===2?[]:[{id:"a",attributes:{name:"A"}}]});};
  await assert.rejects(buscarJogadorPubg("A","key"),{status:404});assert.equal(await buscarJogadorPubg("A","key"),null);
  assert.equal((await buscarJogadorPubg("A","key")).id,"a");assert.equal(n,3);
});
test("temporada mantém coalescência, chave separada e limpeza específica",async()=>{
  let n=0;global.fetch=async()=>Response.json({data:[{id:"s"+(++n),attributes:{isCurrentSeason:true,isOffseason:false}}]});
  assert.deepEqual(await Promise.all([obterTemporadaAtual("A"),obterTemporadaAtual("A")]),["s1","s1"]);
  assert.equal(await obterTemporadaAtual("B"),"s2");limparCacheTemporada();assert.equal(await obterTemporadaAtual("A"),"s3");
});
test("status compartilhado preserva a medição original e não bloqueia outros serviços",async()=>{
  let n=0;global.fetch=async url=>{n++;return url.includes("discordstatus")?new Response(null,{status:429}):Response.json({ok:true});};
  await assert.rejects(consultarStatus("discord"),{status:429});const a=await consultarStatus("pubg");assert.deepEqual(await consultarStatus("pubg"),a);
  await consultarStatus("steam");assert.equal(n,3);
});

// Executa os comandos reais, substituindo somente a interface Discord e a renderização.
class Builder { constructor(){this.data={};} setName(){return this;} setDescription(v){this.data.description=v;return this;} addSubcommand(){return this;} setTitle(v){this.data.title=v;return this;} setColor(){return this;} setAuthor(){return this;} addFields(...v){this.data.fields=v;return this;} setThumbnail(){return this;} setFooter(){return this;} setTimestamp(){return this;} }
function carregar(arquivo, deps={}) {
  const alvo=path.join(raiz,arquivo);const req=createRequire(alvo);const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(alvo,"utf8"),{module,exports:module.exports,require:n=>Object.hasOwn(deps,n)?deps[n]:req(n),process,console,Buffer,Date,URL,URLSearchParams});
  return module.exports;
}
function interacao(nick="Teste",modo="squad-fpp") {return {options:{getString:k=>k==="nick"?nick:modo},deferReply:async()=>{},editReply:async r=>r};}
const stats={roundsPlayed:10,kills:20,wins:2,headshotKills:3,damageDealt:1000,top10s:4,assists:2,longestKill:100};
const jogador={id:"account.teste",attributes:{name:"Teste"},relationships:{matches:{data:[{id:"m1"}]}}};
function perfilPubg(){return carregar("commands/pubg/profile.js",{"../../services/pubgCard":{...require("../services/pubgCard"),criarCartao:async()=>Buffer.from("mock")}});}
function partidasPubg(){return carregar("commands/pubg/matches.js",{"../../services/pubgMatchesCard":{...require("../services/pubgMatchesCard"),criarCartao:async()=>Buffer.from("mock")}});}
function match(modo="squad-fpp", kills=4){return {data:{attributes:{gameMode:modo,createdAt:"2026-05-01T00:00:00Z"}},included:[{type:"participant",attributes:{stats:{playerId:jogador.id,kills,damageDealt:300,winPlace:2}}}]};}

test("/pubg profile usa 3 chamadas na primeira consulta e zero nas repetidas, mesmo mudando modo",async()=>{
  const calls=[];global.fetch=async url=>{calls.push(url);return Response.json(url.includes("/players?")?{data:[jogador]}:url.endsWith("/seasons")?{data:[{id:"s1",attributes:{isCurrentSeason:true}}]}:{data:{attributes:{gameModeStats:{"squad-fpp":stats,"duo-fpp":{...stats,kills:32}}}}});};
  const cmd=perfilPubg();const a=await cmd.execute(interacao());assert.match(a.files[0].description,/K\/D ESTIMADO 2,50|K\/D ESTIMADO 2.50/);
  const b=await cmd.execute(interacao("Teste","duo-fpp"));assert.match(b.files[0].description,/K\/D ESTIMADO 4[.,]00/);assert.equal(calls.length,3);
});
test("/pubg profile e /pubg matches compartilham jogador; partidas reutilizadas entre modos",async()=>{
  const calls=[];global.fetch=async url=>{calls.push(url);return Response.json(url.includes("/players?")?{data:[jogador]}:url.endsWith("/seasons")?{data:[{id:"s1",attributes:{isCurrentSeason:true}}]}:url.includes("/matches/")?match():{data:{attributes:{gameModeStats:{"squad-fpp":stats}}}});};
  await perfilPubg().execute(interacao());const cmd=partidasPubg();const a=await cmd.execute(interacao());assert.match(a.files[0].description,/4 eliminações/);
  const b=await cmd.execute(interacao("Teste","duo-fpp"));assert.match(b.content,/Nenhuma partida/);assert.equal(calls.length,4);
});
test("histórico parcial não impede nova tentativa do recurso que falhou",async()=>{
  let tentativas=0;global.fetch=async url=>url.includes("/players?")?Response.json({data:[jogador]}):++tentativas===1?new Response(null,{status:503}):Response.json(match());
  const cmd=partidasPubg();assert.match((await cmd.execute(interacao())).content,/histórico completo/);
  assert.match((await cmd.execute(interacao())).files[0].description,/4 eliminações/);assert.equal(tentativas,2);
});
function ranking(){let parcial=false;let jogadores=[{nick:"A",accountId:"idA"},{nick:"B",accountId:"idB"}];const calls=[];
  const cmd=carregar("commands/rank.js",{"discord.js":{SlashCommandBuilder:Builder,MessageFlags:{Ephemeral:64}},"../database/configManager":{getGuildConfig:async()=>({pubgRank:jogadores})},"../services/pubgSeason":{obterTemporadaAtual:async()=>"s1"},"../utils/fetchComTimeout":{fetchComTimeout:async url=>{calls.push(url);return Response.json({data:new URL(url).searchParams.get("filter[playerIds]").split(",").filter((_,i)=>!parcial||i===0).map(id=>({id,attributes:{stats:{kills:10,wins:1,roundsPlayed:5}}}))});}},"../services/pubgRankCard":{criarRanking:async()=>Buffer.from("mock")}});
  return {calls,set:j=>jogadores=j,setParcial:v=>parcial=v,run:()=>cmd.execute({options:{getSubcommand:()=>"top"},guild:{id:"server"},deferReply:async()=>{},reply:async r=>r,editReply:async r=>r})};}
test("/rank top mantém duas requisições no primeiro lote e usa cache com ordem de IDs diferente",async()=>{
  const r=ranking();const a=await r.run();assert.match(a.files[0].description,/A • 40 pts/);r.set([{nick:"B",accountId:"idB"},{nick:"A novo",accountId:"idA"}]);const b=await r.run();assert.match(b.files[0].description,/A novo • 40 pts/);assert.equal(r.calls.length,2);
});
test("/rank top consulta novamente quando a composição muda e não exibe membros removidos",async()=>{
  const r=ranking();await r.run();r.set([{nick:"A",accountId:"idA"}]);const b=await r.run();assert.doesNotMatch(b.files[0].description,/B •/);assert.equal(r.calls.length,4);
});
test("/pubg status reutiliza medição do serviço usada também por /status",async()=>{
  let n=0;global.fetch=async()=>{n++;return new Response(null,{status:200});};
  await consultarStatus("pubg");const cmd=carregar("commands/pubg/status.js",{"discord.js":{SlashCommandBuilder:Builder,EmbedBuilder:Builder}});
  const r=await cmd.execute(interacao());assert.match(r.embeds[0].data.description,/cache de até 1 min/);assert.equal(n,1);
});
const steamId="76561198000000001";
test("perfil Steam repete dados sem nova consulta e preserva credenciais separadas",async()=>{
  let n=0;global.fetch=async url=>{n++;return Response.json(url.includes("GetUserStatsForGame")?{playerstats:{stats:[{name:"total_kills",value:10},{name:"total_deaths",value:5}]}}:{response:{players:[{steamid:steamId,personaname:"Teste"}]}});};
  const a=await buscarPerfil("steam",steamId);assert.equal(a.campos[0][1],"2.00");assert.deepEqual(await buscarPerfil("steam",steamId),a);assert.equal(n,2);
  process.env.STEAM_API_KEY="nova-chave";await buscarPerfil("steam",steamId);assert.equal(n,4);
});
test("FACEIT não cacheia erro lógico, mas reutiliza estatísticas válidas",async()=>{
  let n=0;global.fetch=async url=>{n++;return Response.json(url.includes("/stats/")?{lifetime:n===2?{}:{"Average K/D Ratio":"1.23",Matches:"3"}}:{player_id:"id",games:{cs2:{}},nickname:"A"});};
  await assert.rejects(buscarPerfil("faceit","A"),/médio/);const a=await buscarPerfil("faceit","A");assert.equal(a.campos[0][1],"1.23");await buscarPerfil("faceit","A");assert.equal(n,3);
});
test("Gamers Club mantém a consulta em cache e calcula apenas as partidas correspondentes",async()=>{
  let n=0;global.fetch=async()=>{n++;return Response.json([{id:"m1",data_source:"gamersclub",finished_at:"2026-01-01",stats:[{steam64_id:steamId,total_kills:20,total_deaths:10}]}]);};
  const a=await buscarPerfil("gamersclub",steamId);assert.equal(a.campos[0][1],"2.00");await buscarPerfil("gamersclub",steamId);assert.equal(n,1);
});
test("Premier cacheia apenas a resposta da API, consultando o recorde SQLite a cada uso",async()=>{
  // Node 22.12 pode exigir flag para node:sqlite. O projeto já depende de better-sqlite3.
  let db;
  try { db=new (require("node:sqlite").DatabaseSync)(":memory:"); }
  catch (e) {
    if (e.code !== "ERR_UNKNOWN_BUILTIN_MODULE") throw e;
    db=new (require("better-sqlite3"))(":memory:");
  }
  const Module=require("node:module"), load=Module._load;let n=0;
  try {Module._load=function(id,...args){return id==="../database/database"?db:load.call(this,id,...args);};
    global.fetch=async()=>{n++;return Response.json({steam64_id:steamId,ranks:{premier:12345}});};
    assert.equal((await consultarPremier(steamId)).melhor,12345);
    require("../services/csPremier").registrarMelhor(db,steamId,23456);
    assert.equal((await consultarPremier(steamId)).melhor,23456);assert.equal(n,1);
  }finally{Module._load=load;db.close();}
});
test("Steam mantém mensagens de rate limit inclusive no período de pausa",async()=>{
  let n=0;global.fetch=async()=>{n++;return new Response(null,{status:429,headers:{"Retry-After":"1"}});};
  await assert.rejects(buscarPerfil("steam",steamId),/Limite/);await assert.rejects(buscarPerfil("steam",steamId),/Limite/);assert.equal(n,1);
});


test("ranking não armazena lotes incompletos",async()=>{
  const r=ranking();r.setParcial(true);await r.run();r.setParcial(false);
  const a=await r.run();assert.match(a.files[0].description,/B • 40 pts/);assert.equal(r.calls.length,4);
  await r.run();assert.equal(r.calls.length,4);
});
test("/status compartilha status externo mas atualiza informações do servidor e do bot",async()=>{
  let n=0;global.fetch=async url=>{n++;return Response.json(url.includes("discordstatus")?{status:{indicator:"none"}}:{ok:true});};
  const cmd=carregar("commands/stats.js",{"discord.js":{SlashCommandBuilder:Builder,EmbedBuilder:Builder,ApplicationCommandOptionType:{Subcommand:1,SubcommandGroup:2},version:"teste"}});
  const guild={members:{me:{}},name:"Servidor A",ownerId:"1",memberCount:4,channels:{cache:new Map()},roles:{cache:new Map()},fetchOwner:async()=>({user:{username:"Dono"}})};
  const i={guild,client:{uptime:1000,commands:new Map(),user:{username:"NTMC",displayAvatarURL:()=>"https://example.com/a"}},deferReply:async()=>{},editReply:async r=>r};
  const a=await cmd.execute(i);assert.match(a.embeds[0].data.fields[1].value,/Operacional/);assert.match(a.embeds[0].data.fields[2].value,/Servidor A/);
  guild.name="Servidor B";i.client.uptime=5000;const b=await cmd.execute(i);assert.match(b.embeds[0].data.fields[2].value,/Servidor B/);assert.match(b.embeds[0].data.fields[0].value,/5s/);
  await consultarStatus("pubg");assert.equal(n,3);
});
test("PUBG HTTP 429 com Retry-After impede novas consultas autenticadas sem impedir partidas públicas",async()=>{
  let n=0;global.fetch=async url=>{n++;return url.includes("/matches/")?Response.json({ok:true}):new Response(null,{status:429,headers:{"Retry-After":"3"}});};
  await assert.rejects(buscarJogadorPubg("A","key"),{status:429});await assert.rejects(obterTemporadaAtual("key"),{status:429});
  assert.deepEqual(await consultarPubg(BASE+"/matches/m1",null),{ok:true});assert.equal(n,2);
});
test("JSON inválido não é armazenado nem impede uma nova consulta",async()=>{
  let n=0;global.fetch=async()=>++n===1?new Response("{",{status:200}):Response.json({data:[jogador]});
  await assert.rejects(buscarJogadorPubg("Teste","key"),SyntaxError);assert.equal((await buscarJogadorPubg("Teste","key")).id,jogador.id);assert.equal(n,2);
});
