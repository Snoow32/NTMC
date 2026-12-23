const { obterCanvas, normalizarNome, criarDesenho } = require("./canvasResources");
const { fetchComTimeout } = require("../utils/fetchComTimeout");

const MAX_AVATAR = 2 * 1024 * 1024;
const CDN = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

async function baixarAvatar(endereco) {
  const url = new URL(endereco);
  if (url.protocol !== "https:" || !CDN.has(url.hostname) || url.username || url.password || url.port) {
    throw new Error("URL de avatar não autorizada");
  }
  const resposta = await fetchComTimeout(url.href, { redirect: "error" }, 8000);
  const tipo = (resposta.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const tamanho = Number(resposta.headers.get("content-length"));
  if (!resposta.ok || !["image/png", "image/jpeg", "image/webp"].includes(tipo) || tamanho > MAX_AVATAR || !resposta.body) {
    await resposta.body?.cancel().catch(() => {});
    throw new Error("Avatar indisponível ou inválido");
  }
  const leitor = resposta.body.getReader();
  const partes = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_AVATAR) throw new Error("Avatar acima do limite");
      partes.push(Buffer.from(value));
    }
    if (total === 0) throw new Error("Avatar vazio");
    return Buffer.concat(partes, total);
  } catch (erro) {
    await leitor.cancel().catch(() => {});
    throw erro;
  } finally {
    leitor.releaseLock();
  }
}

async function criarCartaoWelcome(usuario) {
  const Canvas = obterCanvas();
  const canvas = Canvas.createCanvas(450, 250);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 450, 250);
  const nome = normalizarNome(usuario.displayName || usuario.username) || "Visitante";
  let avatar;
  try {
    const dados = await baixarAvatar(usuario.displayAvatarURL({ extension: "png", size: 256 }));
    avatar = await Canvas.loadImage(dados);
  } catch (erro) {
    console.warn("[welcome] avatar indisponível", erro.code ?? erro.name);
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(225, 75, 60, 0, Math.PI * 2, true);
  ctx.closePath();
  ctx.clip();
  if (avatar) {
    ctx.drawImage(avatar, 165, 15, 120, 120);
  } else {
    ctx.fillStyle = "#3b414b";
    ctx.fillRect(165, 15, 120, 120);
    ctx.font = "bold 56px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    const inicial = normalizarNome(nome, 2).replace(/…$/, "").toUpperCase() || "?";
    ctx.fillText(inicial, 225, 95, 100);
  }
  ctx.restore();
  ctx.font = "32px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText("Bem-vindo(a),", 225, 165);
  // Mantém o tamanho original para nomes curtos e evita corte lateral.
  criarDesenho(ctx, "sans-serif").texto(`${nome}!`, 225, 215, 42, "#ffffff", 410, "center");
  return canvas.toBuffer("image/png");
}

module.exports = { criarCartaoWelcome, baixarAvatar };
