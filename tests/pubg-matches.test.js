const { limparCacheApis } = require("../utils/apiCache");
const {test,afterEach,beforeEach}=require("node:test");
const assert=require("node:assert/strict");
const {resumir}=require("../services/pubgMatchesCard");
const {execute}=require("../commands/pubg/matches");
const original=global.fetch, key=process.env.PUBG_API_KEY;
let dados;
beforeEach(()=>{
  limparCacheApis();
  process.env.PUBG_API_KEY="teste";
  dados=[{modo:"squad-fpp",kills:2,dano:320,posicao:1}];
  global.fetch=async url=>{
    if(url.includes("/players?")) return Response.json({data:[{id:"abc",attributes:{name:"Teste"},relationships:{matches:{data:dados.map((_,id)=>({id:String(id)}))}}}]});
    assert.ok(url.startsWith("https://api.pubg.com/shards/steam/matches/"));
    const n=Number(url.split("/").pop()), p=dados[n];
    if(!p)return new Response(null,{status:503});
    return Response.json({data:{attributes:{createdAt:new Date(2026,2,5,12,n),gameMode:p.modo}},
      included:[{type:"participant",attributes:{stats:{playerId:"abc",kills:p.kills,damageDealt:p.dano,winPlace:p.posicao}}}]});
  };
});
afterEach(()=>{global.fetch=original;if(key===undefined)delete process.env.PUBG_API_KEY;else process.env.PUBG_API_KEY=key;});
function run(modo="squad-fpp",editReply=async x=>x){
  return execute({options:{getString:k=>k==="nick"?"Teste":modo},deferReply:async()=>{},editReply});
}
test("10 mais recentes em ordem crescente",()=>{
 const r=resumir("A","Squad FPP",Array.from({length:13},(_,i)=>({data:new Date(2026,1,13-i),kills:13-i,dano:100,posicao:13-i})));
 assert.deepEqual(r.jogos.map(x=>x.kills),[4,5,6,7,8,9,10,11,12,13]);
 assert.equal(r.melhor,"4º");
});
test("resumo de referência",()=>{
 const r=resumir("A","Squad FPP",[181,882,1163,1100,75,125,225,100,229,78].map((dano,i)=>({dano,data:new Date(),posicao:i+1,kills:4})));
 assert.equal(r.kills,40);assert.equal(Math.round(r.media),416);assert.equal(r.porJogo,"4,0");
});
test("PNG avulso com uma partida",async()=>{
 const r=await run();assert.equal(r.embeds,undefined);assert.equal(r.content,undefined);
 const b=r.files[0].attachment;assert.equal(b.toString("ascii",1,4),"PNG");assert.equal(b.readUInt32BE(16),1440);assert.equal(b.readUInt32BE(20),900);
});
test("dupla sem dano exclui squad",async()=>{
 dados.push({modo:"duo-fpp",kills:0,dano:0,posicao:9});
 const r=await run("duo-fpp");assert.match(r.files[0].description,/0 de dano médio/);
});
test("consulta incompleta",async()=>{
 dados.push(null);assert.match((await run()).files[0].description,/Histórico parcial/);
});
test("sem partidas",async()=>{dados=[];assert.match((await run()).content,/não tem partidas/);});
test("outro modo",async()=>assert.match((await run("duo-fpp")).content,/Nenhuma partida/));
test("anexo recusado",async()=>{
 const r=await run("squad-fpp",async x=>{if(x.files)throw Error("teste");return x;});
 assert.match(r.content,/320 dano/);
});
