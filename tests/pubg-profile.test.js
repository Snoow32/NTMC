const { limparCacheApis } = require("../utils/apiCache");
const {test,afterEach,beforeEach} = require("node:test");
const assert = require("node:assert/strict");
const {montarPerfil} = require("../services/pubgCard");
const {execute} = require("../commands/pubg/profile");
const {limparCacheTemporada} = require("../services/pubgSeason");
const original = global.fetch, key = process.env.PUBG_API_KEY;
const stats = {roundsPlayed:120,kills:324,wins:12,headshotKills:81,damageDealt:42120,top10s:54,assists:98,longestKill:487};
let respostas;
beforeEach(()=>{
  limparCacheApis();
  limparCacheTemporada();
  process.env.PUBG_API_KEY="teste";
  respostas=[
    {data:[{id:"account.exemplo",attributes:{name:"Snoow"}}]},
    {data:[{id:"division.bro.official.pc-32",attributes:{isCurrentSeason:true,isOffseason:false}}]},
    {data:{attributes:{gameModeStats:{"squad-fpp":stats,"duo-fpp":{...stats,kills:216}}}}}
  ];
  global.fetch=async()=>{ const r=respostas.shift();return r instanceof Response?r:Response.json(r); };
});
afterEach(()=>{
  global.fetch=original;
  if(key==null) delete process.env.PUBG_API_KEY; else process.env.PUBG_API_KEY=key;
});
function rodar(modo,editReply=async r=>r){
  return execute({options:{getString:n=>n==="nick"?"Snoow":modo},deferReply:async()=>{},editReply});
}
for(const [modo,valor] of [["squad-fpp","3.00"],["duo-fpp","2.00"]]){
  test(modo+" envia PNG avulso com estatísticas do modo",async()=>{
    const r=await rodar(modo);
    assert.equal(r.embeds,undefined);assert.equal(r.content,undefined);
    const f=r.files[0];
    assert.ok(f.description.includes("K/D ESTIMADO "+valor));
    assert.ok(f.description.includes("DANO MÉDIO 351"));
    assert.ok(f.description.includes("account.exemplo"));
    assert.equal(f.attachment.toString("ascii",1,4),"PNG");
    assert.equal(f.attachment.readUInt32BE(16),1280);
    assert.equal(f.attachment.readUInt32BE(20),730);
    if(modo==="squad-fpp" && process.env.PUBG_PREVIEW) require("node:fs").writeFileSync(process.env.PUBG_PREVIEW,f.attachment);
  });
}
test("sem partidas",()=>{
  const p=montarPerfil("x","duo-fpp","s","id",{kills:0,wins:0,roundsPlayed:0});
  assert.equal(p.semPartidas,true);assert.equal(p.campos[0][1],"—");
  assert.doesNotMatch(JSON.stringify(p),/Infinity|NaN/);
});
test("modo indisponível",async()=>{
  respostas[2].data.attributes.gameModeStats={};
  assert.match((await rodar("squad-fpp")).content,/Não há estatísticas/);
});
test("jogador não encontrado",async()=>{
  respostas[0]=new Response(null,{status:404});
  assert.match((await rodar("duo-fpp")).content,/não encontrado/);
});
test("anexo recusado",async()=>{
  const r=await rodar("squad-fpp",async d=>{if(d.files)throw Error("teste");return d;});
  assert.match(r.content,/HEADSHOTS 25,0%/);assert.match(r.content,/487 m/);
});
test("limite da API",async()=>{
  respostas[0]=new Response(null,{status:429});
  assert.match((await rodar("duo-fpp")).content,/Limite/);
});
