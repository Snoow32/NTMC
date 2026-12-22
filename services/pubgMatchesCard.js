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
    if (Canvas.registerFont) Canvas.registerFont(arquivo,{family:"NTMCHistory",weight:"bold"});
    else Canvas.GlobalFonts.registerFromPath(arquivo,"NTMCHistory");
    arte = Canvas.loadImage(path.join(pasta,"survivor.png")).catch(e => { arte = null; throw e; });
  }
  return arte;
}

const calendario = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit",
});
const numero = n => Math.round(n).toLocaleString("pt-BR");
const lugar = p => p > 0 ? p + "º" : "—";

function resumir(nome, modo, partidas, parcial = false) {
  const jogos = [...partidas].sort((a,b)=>a.data-b.data).slice(-10);
  if (!jogos.length) throw new Error("Histórico vazio");
  const kills = jogos.reduce((s,p)=>s+p.kills,0);
  const media = jogos.reduce((s,p)=>s+p.dano,0)/jogos.length;
  const posicoes = jogos.map(p=>p.posicao).filter(n=>n>0);
  const melhor = posicoes.length ? lugar(Math.min(...posicoes)) : "—";
  const porJogo = (kills/jogos.length).toFixed(1).replace(".",",");
  const titulo = jogos.length === 1 ? "1 PARTIDA" : jogos.length + " PARTIDAS";
  const resumo = [nome,modo,titulo,parcial?"Histórico parcial":"Mais antiga para mais recente",
    kills+" eliminações",porJogo+" por partida",numero(media)+" de dano médio","Melhor posição "+melhor,
    ...jogos.map((p,i)=>`P${i+1} · ${calendario.format(p.data)} · ${numero(p.dano)} dano · ${p.kills} elim. · ${lugar(p.posicao)}`)].join("\n");
  return {nome,modo,jogos,media,kills,porJogo,melhor,titulo,resumo,parcial};
}

async function criarCartao(h) {
  const arte = await recursos();
  const tela = Canvas.createCanvas(1440,900);
  const c = tela.getContext("2d");
  function bloco(x,y,w,a,cor) {
    c.fillStyle=cor; c.fillRect(x,y,w,a);
  }
  function texto(t,x,y,tam,cor,max,align="left") {
    c.font='bold '+tam+'px "NTMCHistory"';
    c.fillStyle=cor; c.textAlign=align;
    c.fillText(String(t),x,y,max);
  }
  function faixa(x,y,w,a) {
    c.fillStyle=ouro; c.beginPath(); c.moveTo(x,y); c.lineTo(x+w,y);
    c.lineTo(x+w-16,y+a); c.lineTo(x-16,y+a); c.closePath(); c.fill();
  }
  const fundo="#171816", escuro="#10110f", painel="#292b28";
  bloco(0,0,1440,900,fundo);
  bloco(0,0,390,900,escuro);
  c.drawImage(arte,0,0,390,390);
  const sombra=c.createLinearGradient(0,250,0,390);
  sombra.addColorStop(0,"rgba(16,17,15,0)"); sombra.addColorStop(1,escuro);
  bloco(0,250,390,140,sombra);
  bloco(390,0,5,900,ouro);
  bloco(0,892,390,8,ouro);
  texto("DANO MÉDIO",195,453,39,ouro,340,"center");
  texto(numero(h.media),195,604,182,branco,340,"center");
  bloco(49,662,292,2,"#3a3c37");
  texto("MELHOR COLOCAÇÃO",195,727,33,cinza,338,"center");
  texto(h.melhor,195,833,113,ouro,330,"center");

  faixa(445,35,201,44);
  texto(h.modo.toUpperCase(),538,68,31,fundo,166,"center");
  texto("PUBG: BATTLEGROUNDS",671,68,31,cinza,340);
  for(let i=0;i<3;i++) faixa(1265+15*i,41,9,29);
  texto("NTMC",1400,70,38,branco,92,"right");
  texto(h.nome,430,162,83,branco,570);
  texto(h.parcial?"HISTÓRICO PARCIAL":"HISTÓRICO RECENTE",1399,151,33,h.parcial?ouro:cinza,370,"right");
  bloco(432,191,968,117,painel);
  bloco(432,191,5,117,ouro);
  const indicadores=[["PARTIDAS",h.jogos.length],["ELIMINAÇÕES",h.kills],["ELIM. / PARTIDA",h.porJogo],["MAIOR DANO",numero(Math.max(...h.jogos.map(p=>p.dano)))]];
  indicadores.forEach(([k,v],i)=>{
    const x=432+i*242;
    if(i) bloco(x,213,2,73,"#484943");
    texto(k,x+25,230,29,cinza,207);
    texto(v,x+25,290,61,i===1?ouro:branco,205);
  });

  texto("DANO POR PARTIDA",432,369,36,branco,405);
  const linha = (x1,x2,y,cor)=>{
    c.save(); c.strokeStyle=cor; c.lineWidth=3; c.setLineDash([9,7]);
    c.beginPath(); c.moveTo(x1,y); c.lineTo(x2,y); c.stroke(); c.restore();
  };
  linha(1170,1222,357,branco);
  texto("MÉDIA "+numero(h.media),1400,367,29,cinza,165,"right");
  const inicio=549, fim=1400, base=632;
  const passo=(fim-inicio)/h.jogos.length;
  const escala=202/Math.max(1,...h.jogos.map(p=>p.dano));
  const yMedia=base-h.media*escala;
  for(let i=0;i<4;i++) bloco(inicio,base-61*i,fim-inicio,1,"#383a35");
  bloco(432,712,968,52,painel);
  bloco(432,766,968,52,"#222420");
  texto("ELIM.",448,749,29,cinza,98);
  texto("POSIÇÃO",448,803,28,cinza,94);
  const largura=Math.min(88,passo*0.57);
  h.jogos.forEach((p,i)=>{
    const x=inicio+passo*(i+0.5);
    const altura=p.dano*escala;
    bloco(x-largura/2,base-altura,largura,altura,ouro);
    texto("P"+(i+1),x,664,30,branco,70,"center");
    texto(calendario.format(p.data),x,695,25,cinza,74,"center");
    texto(p.kills,x,750,34,branco,70,"center");
    texto(lugar(p.posicao),x,804,34,p.posicao===1?ouro:branco,70,"center");
  });
  if(h.media>0) {
    linha(inicio,fim,yMedia,branco);
    texto(numero(h.media),inicio-15,yMedia+9,29,branco,93,"right");
  }
  h.jogos.forEach((p,i)=>{
    const x=inicio+passo*(i+0.5), y=base-p.dano*escala-10;
    const w=Math.min(79,passo-4);
    if(yMedia>=y-27 && yMedia<=y+4) bloco(x-w/2,y-28,w,32,fundo);
    texto(numero(p.dano),x,y,31,branco,w,"center");
  });
  texto("STEAM    /    HORÁRIO DE BRASÍLIA",432,872,26,cinza,410);
  if(h.jogos.length>1) texto("P1 MAIS ANTIGA    /    P"+h.jogos.length+" MAIS RECENTE",1400,872,26,cinza,513,"right");
  return tela.toBuffer("image/png");
}
module.exports={resumir,criarCartao};
