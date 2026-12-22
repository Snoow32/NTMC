const path = require("node:path");
let Canvas, arte;
const pasta = path.join(__dirname, "../assets/pubg");
const ouro = "#ffbb0b", branco = "#fffaf0", cinza = "#c1c3bc";

async function recursos() {
  if (!arte) {
    try { Canvas = require("@napi-rs/canvas"); }
    catch (e) {
      if (e.code !== "MODULE_NOT_FOUND") throw e;
      Canvas = require("canvas");
    }
    const arquivo = path.join(pasta,"BarlowCondensed_700Bold.ttf");
    if (Canvas.registerFont) Canvas.registerFont(arquivo,{family:"NTMCPubg",weight:"bold"});
    else Canvas.GlobalFonts.registerFromPath(arquivo,"NTMCPubg");
    arte = Canvas.loadImage(path.join(pasta,"survivor.png")).catch(e => { arte = null; throw e; });
  }
  return arte;
}

async function criarCartao(perfil) {
  const imagem = await recursos();
  const [[kdLabel,kdValor],...outros] = perfil.campos;
  const linhas = 3;
  const h = 730;
  const tela = Canvas.createCanvas(1280,h);
  const c = tela.getContext("2d");
  function bloco(x,y,w,altura,cor) {
    c.fillStyle=cor; c.fillRect(x,y,w,altura);
  }
  function texto(t,x,y,tamanho,cor,max,align="left") {
    c.font = 'bold ' + tamanho + 'px "NTMCPubg"';
    c.fillStyle=cor; c.textAlign=align;
    c.fillText(t,x,y,max);
  }
  function faixa(x,y,w,altura,cor) {
    c.fillStyle=cor; c.beginPath(); c.moveTo(x,y); c.lineTo(x+w,y);
    c.lineTo(x+w-16,y+altura); c.lineTo(x-16,y+altura); c.closePath(); c.fill();
  }
  bloco(0,0,1280,h,"#171816");
  const lado=422;
  c.drawImage(imagem,0,0,lado,lado);
  const sombra=c.createLinearGradient(0,245,0,422);
  sombra.addColorStop(0,"rgba(16,17,15,0)"); sombra.addColorStop(1,"#10110f");
  bloco(0,245,lado,177,sombra);
  bloco(0,422,lado,h-422,"#10110f");
  bloco(lado,0,5,h,ouro);
  const base = (h+365)/2;
  texto(kdLabel,211,base-57,36,ouro,350,"center");
  texto(kdValor,211,base+67,152,branco,380,"center");
  bloco(0,h-8,427,8,ouro);
  faixa(480,34,213,45,ouro);
  texto(perfil.modo.toUpperCase(),578,67,30,"#171816",182,"center");
  texto("PUBG: BATTLEGROUNDS",716,67,31,cinza,316);
  for(let i=0;i<3;i++) faixa(1104+i*15,41,9,29,ouro);
  texto("NTMC",1241,69,37,branco,92,"right");
  let nome=String(perfil.nome).replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g," ").trim();
  if(Array.from(nome).length>32) nome=Array.from(nome).slice(0,31).join("")+"…";
  texto(nome,465,164,84,branco,766);
  for(let r=0;r<linhas;r++) {
    const linha=outros.slice(3*r,3*r+3);
    const y=194+r*150;
    bloco(466,y,774,137,r%2 ? "#242522" : "#2e302d");
    bloco(466,y,5,137,r%2 ? "#ac9b70" : ouro);
    linha.forEach(([label,v],i)=>{
      const x=466+774/linha.length*i;
      if(i) bloco(x,y+25,2,87,"#51534c");
      texto(label,x+26,y+45,31,cinza,210);
      texto(v,x+25,y+109,61,label==="DANO MÉDIO" || label==="VITÓRIAS" ? ouro : branco,210);
    });
  }
  const temporada = perfil.seasonId.replace(/^division\.bro\.official\.pc[-.]/i,"");
  const nota = "STEAM    /    TEMPORADA " + temporada + "    /    " +
    (perfil.semPartidas ? "SEM PARTIDAS" : "PERFIL DE COMBATE");
  texto(nota,466,h-34,28,cinza,770);
  return tela.toBuffer("image/png");
}
function montarPerfil(nome, modo, seasonId, accountId, stats) {
  const n = stats.roundsPlayed;
  const k = stats.kills, v = stats.wins;
  const valido = x => Number.isFinite(x) && x >= 0;
  const inteiro = x => valido(x) ? Math.round(x).toLocaleString("pt-BR") : "—";
  const taxa = (a,b) => valido(a) && b > 0 ? (100*a/b).toFixed(1).replace(".",",")+"%" : "—";
  // Mesma estimativa do perfil anterior, com divisor mínimo de 1.
  const kd = n > 0 && valido(k) && valido(v) ? (k / Math.max(1,n-v)).toFixed(2) : "—";
  return {
    nome, modo: modo === "squad-fpp" ? "Squad FPP" : "Dupla FPP",
    seasonId, accountId, semPartidas: n === 0,
    campos: [
      ["K/D ESTIMADO", kd],
      ["ELIMINAÇÕES", inteiro(k)],
      ["DANO MÉDIO", n > 0 && valido(stats.damageDealt) ? inteiro(stats.damageDealt/n) : "—"],
      ["HEADSHOTS", taxa(stats.headshotKills,k)],
      ["PARTIDAS", inteiro(n)],
      ["VITÓRIAS", inteiro(v)],
      ["TAXA DE VITÓRIA", taxa(v,n)],
      ["TOP 10", inteiro(stats.top10s)],
      ["ASSISTÊNCIAS", inteiro(stats.assists)],
      ["KILL MAIS LONGA", k > 0 && valido(stats.longestKill) ? inteiro(stats.longestKill)+" m" : "—"],
    ],
  };
}
module.exports = { criarCartao, montarPerfil };
