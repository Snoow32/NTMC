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
    if (Canvas.registerFont) Canvas.registerFont(arquivo,{family:"NTMCRank",weight:"bold"});
    else Canvas.GlobalFonts.registerFromPath(arquivo,"NTMCRank");
    arte = Canvas.loadImage(path.join(pasta,"survivor.png")).catch(e => { arte = null; throw e; });
  }
  return arte;
}

async function criarRanking(ranking, regras) {
  const arte = await recursos();
  const n = ranking.length;
  const lider = ranking[0];
  const passo = n <= 3 ? 108 : n <= 6 ? 92 : 82;
  const altura = Math.max(640, 364 + n * passo);
  const tela = Canvas.createCanvas(1440,altura);
  const c = tela.getContext("2d");
  function bloco(x,y,w,a,cor) {
    c.fillStyle=cor; c.fillRect(x,y,w,a);
  }
  function texto(t,x,y,tam,cor,max,align="left") {
    c.font='bold '+tam+'px "NTMCRank"';
    c.fillStyle=cor; c.textAlign=align;
    c.fillText(String(t),x,y,max);
  }
  function faixa(x,y,w,a) {
    c.fillStyle=ouro; c.beginPath(); c.moveTo(x,y); c.lineTo(x+w,y);
    c.lineTo(x+w-16,y+a); c.lineTo(x-16,y+a); c.closePath(); c.fill();
  }
  const fundo="#171816", escuro="#10110f", painel="#292b28";
  const fmt = n => n.toLocaleString("pt-BR");
  function trofeu(x,y) {
    c.save(); c.translate(x,y); c.fillStyle=ouro; c.strokeStyle=ouro; c.lineWidth=4;
    for (const lado of [-1,1]) {
      c.save(); c.scale(lado,1);
      c.beginPath(); c.moveTo(10,-12); c.lineTo(22,-12);
      c.quadraticCurveTo(22,1,9,3); c.stroke(); c.restore();
    }
    c.beginPath(); c.moveTo(-14,-17); c.lineTo(14,-17);
    c.bezierCurveTo(14,18,-14,18,-14,-17); c.fill();
    bloco(-2,5,4,10,ouro); bloco(-11,14,22,4,ouro); c.restore();
  }

  // O painel do líder mantém a mesma largura em rankings curtos ou completos.
  bloco(0,0,1440,altura,fundo);
  bloco(0,0,390,altura,escuro);
  c.drawImage(arte,0,0,390,390);
  const sombra=c.createLinearGradient(0,242,0,390);
  sombra.addColorStop(0,"rgba(16,17,15,0)"); sombra.addColorStop(1,escuro);
  bloco(0,242,390,148,sombra);
  bloco(390,0,5,altura,ouro);
  bloco(0,altura-8,390,8,ouro);
  const yLider = 396 + Math.max(0,altura-690)*0.13;
  trofeu(105,yLider-11);
  texto("1º LUGAR",143,yLider,39,ouro,199);
  texto(lider.nick,195,yLider+78,72,branco,346,"center");
  texto(fmt(lider.pontos),195,yLider+171,100,ouro,345,"center");
  texto("PONTOS",195,yLider+212,31,cinza,300,"center");
  if (altura>=820) {
    const extras = [["ELIMINAÇÕES",lider.kills],["VITÓRIAS",lider.vitorias]];
    if(altura>=980) extras.push(["VANTAGEM EM PONTOS",lider.pontos-ranking[1].pontos]);
    const topo=yLider+248;
    const espaco=(altura-topo-22)/extras.length;
    extras.forEach(([k,v],i)=>{
      const y=topo+i*espaco;
      bloco(36,y,318,2,"#41433c");
      texto(k,195,y+espaco*0.37,29,cinza,320,"center");
      texto(fmt(v),195,y+espaco*0.84,Math.min(63,espaco*0.51),branco,320,"center");
    });
  }

  faixa(447,32,213,46);
  texto("RANK TOP",545,66,33,fundo,170,"center");
  texto("PUBG: BATTLEGROUNDS",684,66,31,cinza,364);
  for(let i=0;i<3;i++) faixa(1265+15*i,40,9,29);
  texto("NTMC",1400,69,38,branco,92,"right");
  texto("Ranking do servidor",430,160,78,branco,696);
  texto(n+" / "+regras.limite+" JOGADORES",1398,151,32,cinza,240,"right");
  const colunas = [["POS.",485],["ELIMINAÇÕES",952],["VITÓRIAS",1140],["PONTOS",1320]];
  for(const [rotulo,x] of colunas) texto(rotulo,x,225,28,cinza,160,"center");
  texto("JOGADOR",558,225,28,cinza,282);
  const medalhas=[ouro,"#c3d1db","#e29860"];
  ranking.forEach((j,i)=>{
    const y=244+i*passo, h=passo-7, meio=y+h/2;
    const cor=medalhas[i]||cinza;
    bloco(432,y,968,h,i===0?"#3b321e":i%2?painel:"#222421");
    bloco(432,y,6,h,medalhas[i]||"#52554e");
    const tamanho=Math.min(47,h*0.55);
    if (i<3) {
      c.fillStyle=cor;
      c.beginPath();
      for(let p=0;p<6;p++) {
        const a=p*Math.PI/3;
        c.lineTo(485+31*Math.sin(a),meio-31*Math.cos(a));
      }
      c.closePath();c.fill();
    }
    texto(i+1,485,meio+12,36,i<3?escuro:cinza,53,"center");
    const base=meio+tamanho*0.35;
    texto(j.nick,558,base,tamanho,i===0?ouro:branco,289);
    texto(fmt(j.kills),952,base,tamanho,branco,150,"center");
    texto(fmt(j.vitorias),1140,base,tamanho,branco,135,"center");
    bloco(1228,y+16,2,h-32,"#545348");
    texto(fmt(j.pontos),1320,base+2,tamanho+6,i===0?ouro:branco,142,"center");
  });
  const rodape=altura-81;
  bloco(432,rodape-18,968,2,"#41433c");
  texto("TEMPORADA ATUAL    /    SQUAD FPP + DUPLA FPP",432,rodape+23,28,cinza,550);
  texto("+"+regras.kill+" POR ELIMINAÇÃO     +"+regras.vitoria+" POR VITÓRIA",1400,rodape+23,28,ouro,408,"right");
  return tela.toBuffer("image/png");
}
module.exports={criarRanking};
