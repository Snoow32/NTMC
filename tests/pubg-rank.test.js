const {test,beforeEach}=require("node:test");
const { limparCacheApis } = require("../utils/apiCache");
beforeEach(limparCacheApis);
const assert=require("node:assert/strict");
const fs=require("node:fs");
const arquivo=require.resolve("../commands/rank");
const carregar=require("node:module").createRequire(arquivo);
const {criarRanking}=require("../services/pubgRankCard");
const regras={kill:1,vitoria:10,limite:10};
class Builder {
  setName(){return this;}
  setDescription(){return this;}
  addSubcommand(){return this;}
}
function executar(linhas, falhar=false) {
  const jogadores=linhas.map(([nick],i)=>({accountId:"id"+i,nick}));
  const dependencias={
    "discord.js":{SlashCommandBuilder:Builder, MessageFlags:{Ephemeral:64}},
    "../database/configManager":{getGuildConfig:async()=>({pubgRank:jogadores})},
    "../services/pubgSeason":{obterTemporadaAtual:async()=>"temporada"},
    "../utils/fetchComTimeout":{fetchComTimeout:async url=>{
      const coluna=url.includes("squad-fpp")?1:3;
      return {ok:true,status:200,json:async()=>({data:linhas.map((l,i)=>({
        id:"id"+i,attributes:{stats:{kills:l[coluna],wins:l[coluna+1],roundsPlayed:100}}
      }))})};
    }},
  };
  const modulo={};
  require("node:vm").runInNewContext(fs.readFileSync(arquivo,"utf8"),{
    require:n=>dependencias[n]??carregar(n),module:modulo,console,process:{env:{PUBG_API_KEY:"teste"}}
  });
  return modulo.exports.execute({
    options:{getSubcommand:()=>"top"},guild:{id:"server"},
    deferReply:async()=>{},reply:async r=>r,editReply:async r=>{
      if(falhar&&r.files)throw Error("Anexo recusado");
      return r;
    }
  });
}
const amostra=[["M4grao",300,20,181,12],["ISnoow",500,25,169,12]];
test("soma Squad e Dupla e envia um PNG direto",async()=>{
 const r=await executar(amostra);
 assert.equal(r.embeds,undefined);
 assert.equal(r.files.length,1);
 assert.match(r.files[0].description,/1º ISnoow • 1039 pts • 669 eliminações • 37 vitórias\n2º M4grao • 801 pts/);
 assert.equal(r.files[0].attachment.toString("ascii",1,4),"PNG");
});
test("desempate por vitórias e depois nome para estatísticas iguais",async()=>{
 const r=await executar([["Zeta",10,2,0,0],["Alpha",10,2,0,0],["Bravo",0,3,0,0]]);
 assert.match(r.files[0].description,/1º Bravo.*\n2º Alpha.*\n3º Zeta/);
});
test("ranking vazio",async()=>assert.match((await executar([])).content,/não existem/));
test("limite de 10",async()=>assert.match((await executar(Array(11).fill(amostra[0]))).content,/limite/));
test("anexo recusado",async()=>assert.match((await executar(amostra,true)).content,/1039 pts/));
for(const n of [1,3,5,8,10])test("renderização com "+n+" jogadores",async()=>{
 const ranking=Array.from({length:n},(_,i)=>({
   nick:i===0?"Jogador_Com_Nome":("Player_"+(i+1)),kills:1500-i*120,vitorias:56-i*5,pontos:2060-i*170
 }));
 const png=await criarRanking(ranking,regras);
 assert.equal(png.readUInt32BE(16),1440);
 assert.ok(png.length<10*1024*1024);
 if(n===10&&process.env.RANK_PREVIEW)fs.writeFileSync(process.env.RANK_PREVIEW,png);
});
