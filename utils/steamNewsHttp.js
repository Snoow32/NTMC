const https = require("node:https");
const dns = require("node:dns");
const { BlockList, isIP } = require("node:net");

const MiB = 1024 * 1024;
const TIPOS = {
  api: {
    hosts: new Set(["api.steampowered.com"]),
    mimes: new Set(["application/json"]),
    limite: 4 * MiB,
  },
  pagina: {
    hosts: new Set([
      "steamcommunity.com", "www.steamcommunity.com",
      "store.steampowered.com", "steamstore-a.akamaihd.net",
    ]),
    mimes: new Set(["text/html", "application/xhtml+xml"]),
    limite: 4 * MiB,
  },
  imagem: {
    hosts: new Set([
      "clan.akamai.steamstatic.com", "clan.fastly.steamstatic.com",
      "clan.cloudflare.steamstatic.com", "shared.akamai.steamstatic.com",
      "shared.fastly.steamstatic.com", "shared.cloudflare.steamstatic.com",
      "cdn.akamai.steamstatic.com", "cdn.fastly.steamstatic.com",
      "cdn.cloudflare.steamstatic.com", "community.akamai.steamstatic.com",
      "community.fastly.steamstatic.com", "community.cloudflare.steamstatic.com",
      "store.akamai.steamstatic.com", "store.fastly.steamstatic.com",
      "store.cloudflare.steamstatic.com", "steamcdn-a.akamaihd.net",
      "steamcommunity-a.akamaihd.net", "steamuserimages-a.akamaihd.net",
      "images.steamusercontent.com", "media.steampowered.com",
    ]),
    mimes: new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "image/avif"]),
    limite: 20 * MiB,
  },
};

// A lista e de hosts exatos, nao de sufixos nem de dominios fornecidos pela API.
// A URL exibida no embed nao precisa passar por esta lista: ela nao e baixada.
function validarUrlSteam(valor, tipo) {
  try {
    const url = new URL(String(valor));
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !TIPOS[tipo]?.hosts.has(url.hostname)) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

const redesBloqueadas = new BlockList();
for (const [rede, prefixo] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) redesBloqueadas.addSubnet(rede, prefixo, "ipv4");

function ipPublico(ip) {
  return isIP(ip) === 4 && !redesBloqueadas.check(ip, "ipv4");
}

// O lookup usado PELO SOCKET valida e devolve o mesmo IP que sera usado na
// conexao. Nao fazemos uma consulta DNS separada seguida de outro lookup.
// IPv4 apenas: evita caminhos IPv6/mapeados sem politica de rede equivalente.
function criarLookupPublico(resolver = dns.lookup) {
  return (hostname, options, callback) => {
    resolver(hostname, { family: 4, all: true }, (erro, enderecos) => {
      if (erro) return callback(erro);
      if (!enderecos?.length || enderecos.some(item => item.family !== 4 || !ipPublico(item.address))) {
        return callback(new Error("DNS Steam apontou para endereco nao permitido"));
      }
      if (options?.all) return callback(null, enderecos);
      return callback(null, enderecos[0].address, 4);
    });
  };
}

const lookup = criarLookupPublico();
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function solicitar(url, signal, accept) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: "GET", signal, lookup, family: 4, autoSelectFamily: false,
      agent: false, // sem reutilizar sockets fora desta politica de lookup
      headers: {
        "User-Agent": "NTMC-Discord-Bot/1.0",
        Accept: accept,
        "Accept-Encoding": "identity",
      },
    }, resolve);
    req.on("error", reject);
    req.end();
  });
}

// Interrompe antes de acumular um corpo excessivo, mesmo sem Content-Length.
async function lerCorpo(resposta, limite, signal) {
  const informado = resposta.headers["content-length"];
  if (informado !== undefined && (!/^\d+$/.test(String(informado)) || Number(informado) > limite)) {
    throw new Error("Conteudo Steam acima do limite ou tamanho invalido");
  }
  const partes = [];
  let total = 0;
  for await (const parte of resposta) {
    signal.throwIfAborted();
    const buffer = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
    total += buffer.length;
    if (total > limite) throw new Error("Conteudo Steam acima do limite durante a leitura");
    partes.push(buffer);
  }
  signal.throwIfAborted();
  if (!total || (informado !== undefined && total !== Number(informado))) {
    throw new Error("Conteudo Steam vazio ou incompleto");
  }
  return Buffer.concat(partes, total);
}

// A injeção de transporte permite testes locais sem acesso a Steam.
function criarClienteSteam(transporte = solicitar) {
  return async function baixarSteam(valor, tipo, { timeoutMs = 8000, maxBytes } = {}) {
    const regra = TIPOS[tipo];
    let url = validarUrlSteam(valor, tipo);
    if (!regra || !url) throw new Error("URL Steam nao permitida");
    const limite = maxBytes === undefined ? regra.limite : Math.min(maxBytes, regra.limite);
    if (!Number.isSafeInteger(limite) || limite < 1) throw new Error("Limite Steam invalido");
    const signal = AbortSignal.timeout(timeoutMs);
    for (let salto = 0; ; salto++) {
      signal.throwIfAborted();
      const resposta = await transporte(url, signal, [...regra.mimes].join(", "));
      // Fecha a resposta em qualquer saida antecipada ou timeout do corpo.
      const abortar = () => resposta.destroy(signal.reason);
      signal.addEventListener("abort", abortar, { once: true });
      try {
        signal.throwIfAborted();
        const status = resposta.statusCode;
        if (REDIRECTS.has(status)) {
          if (tipo === "api" || salto >= 3 || !resposta.headers.location) {
            throw new Error("Redirecionamento Steam nao permitido");
          }
          url = validarUrlSteam(new URL(resposta.headers.location, url), tipo);
          if (!url) throw new Error("Destino de redirecionamento Steam nao permitido");
          continue;
        }
        if (status !== 200) throw Object.assign(new Error(`Steam respondeu HTTP ${status}`), { status });
        const mime = String(resposta.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (!regra.mimes.has(mime)) throw new Error("Tipo de conteudo Steam nao permitido");
        const codificacao = String(resposta.headers["content-encoding"] || "identity").toLowerCase().trim();
        if (codificacao !== "identity") throw new Error("Codificacao de conteudo Steam nao permitida");
        return { buffer: await lerCorpo(resposta, limite, signal), mime };
      } finally {
        signal.removeEventListener("abort", abortar);
        resposta.destroy();
      }
    }
  };
}

module.exports = {
  validarUrlSteam, ipPublico, criarLookupPublico, criarClienteSteam,
  baixarSteam: criarClienteSteam(),
};
