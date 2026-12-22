const { corPremier } = require("./csPremier");
const path = require("node:path");
let Canvas, arte;
const pasta = path.join(__dirname, "../assets/cs");
const laranja = "#ffa221", branco = "#fffaf0", cinza = "#afbece";

async function recursos() {
  if (!arte) {
    try { Canvas = require("@napi-rs/canvas"); }
    catch (e) {
      if (e.code !== "MODULE_NOT_FOUND") throw e;
      Canvas = require("canvas");
    }
    const arquivo = path.join(pasta,"BarlowCondensed_700Bold.ttf");
    if (Canvas.registerFont) Canvas.registerFont(arquivo,{family:"NTMCDisplay",weight:"bold"});
    else Canvas.GlobalFonts.registerFromPath(arquivo,"NTMCDisplay");
    arte = Canvas.loadImage(path.join(pasta,"operator.png")).catch(e => { arte = null; throw e; });
  }
  return arte;
}

async function criarCartao(perfil) {
  const imagem = await recursos();
  const campos = perfil.campos.filter(([,v]) => v != null)
    .map(([k,v]) => [k.replace(/^[^a-zA-ZÀ-ÿ]+/u,"").toUpperCase(), typeof v === "number" ? v.toLocaleString("pt-BR") : String(v)]);
  const [kd,...outros] = campos;
  const linhas = Math.ceil(outros.length / 3);
  const extra = perfil.premier ? 129 : 0;
  const h = extra + 280 + Math.max(2, linhas) * 150;
  const tela = Canvas.createCanvas(1280,h);
  const c = tela.getContext("2d");
  function bloco(x,y,w,altura,cor) {
    c.fillStyle=cor; c.fillRect(x,y,w,altura);
  }
  function texto(t,x,y,tamanho,cor,max,align="left") {
    c.font = 'bold ' + tamanho + 'px "NTMCDisplay"';
    c.fillStyle=cor; c.textAlign=align;
    c.fillText(t,x,y,max);
  }
  function faixa(x,y,w,altura,cor) {
    c.fillStyle=cor; c.beginPath(); c.moveTo(x,y); c.lineTo(x+w,y);
    c.lineTo(x+w-16,y+altura); c.lineTo(x-16,y+altura); c.closePath(); c.fill();
  }
  bloco(0,0,1280,h,"#101722");
  const lado=422;
  c.drawImage(imagem,0,0,lado,lado);
  const sombra=c.createLinearGradient(0,245,0,422);
  sombra.addColorStop(0,"rgba(9,16,28,0)"); sombra.addColorStop(1,"#09101c");
  bloco(0,245,lado,177,sombra);
  bloco(0,422,lado,h-422,"#09101c");
  bloco(lado,0,5,h,laranja);
  const base = (h+365)/2;
  texto(kd[0],211,base-57,36,laranja,350,"center");
  texto(kd[1].startsWith("Indefinido") ? "—" : kd[1],211,base+67,152,branco,380,"center");
  bloco(0,h-8,427,8,laranja);
  const plataforma = {steam:"STEAM OFICIAL",faceit:"FACEIT",gamersclub:"GAMERS CLUB"}[perfil.plataforma];
  faixa(480,34,213,45,laranja);
  texto(plataforma,578,67,30,"#101722",182,"center");
  texto("COUNTER-STRIKE 2",716,67,31,cinza,316);
  for(let i=0;i<3;i++) faixa(1104+i*15,41,9,29,laranja);
  texto("NTMC",1241,69,37,branco,92,"right");
  let nome=String(perfil.nome).replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g," ").trim();
  if(Array.from(nome).length>32) nome=Array.from(nome).slice(0,31).join("")+"…";
  texto(nome,465,164,84,branco,766);
  if (perfil.premier) {
    bloco(466,194,774,115,"#192436");
    bloco(466,194,5,115,laranja);
    texto("ESPECIAL",493,251,41,branco,180);
    texto("PREMIER",495,282,25,cinza,168);
    function selo(x,rotulo,valor) {
      const cor = valor ? corPremier(valor) : "#929eae";
      texto(rotulo,x+116,225,24,cinza,220,"center");
      c.save();
      c.translate(x+10,236);
      c.transform(1,0,-0.19,1,0,0);
      const brilho = c.createLinearGradient(0,0,226,0);
      brilho.addColorStop(0,cor+"99");
      brilho.addColorStop(0.42,cor+"47");
      brilho.addColorStop(1,cor+"21");
      bloco(0,0,226,60,brilho);
      bloco(0,0,10,60,cor); bloco(13,0,6,60,cor); bloco(22,0,3,60,cor);
      bloco(0,0,4,60,"#ffffff80");
      const pontos = valor ? valor.toLocaleString("en-US") : "—";
      texto(pontos,126,49,51,"#070c18",181,"center");
      texto(pontos,125,46,51,cor,181,"center");
      c.restore();
    }
    selo(715,"ATUAL",perfil.premier.atual);
    selo(977,"MELHOR OBSERVADO",perfil.premier.melhor);
  }
  for(let r=0;r<linhas;r++) {
    const linha=outros.slice(3*r,3*r+3);
    const y=194+extra+r*150+(linhas===1 ? 60 : 0);
    bloco(466,y,774,137,r%2 ? "#1b2736" : "#202e40");
    bloco(466,y,5,137,r%2 ? "#829ab3" : laranja);
    linha.forEach(([label,v],i)=>{
      const x=466+774/linha.length*i;
      if(i) bloco(x,y+25,2,87,"#3b495a");
      texto(label,x+26,y+45,31,cinza,210);
      texto(v,x+25,y+109,61,label==="HS" || label==="ELO" ? laranja : branco,210);
    });
  }
  const nota = perfil.leetify ? "Gamers Club via Leetify  •  Histórico parcial desde 27/09/2023" :
    perfil.plataforma==="steam" ? "Totais da Steam  •  Podem incluir CS:GO e vários modos" : "FACEIT  •  Estatísticas acumuladas de CS2";
  texto(nota,466,h-34,28,cinza,770);
  return tela.toBuffer("image/png");
}
module.exports = { criarCartao };
