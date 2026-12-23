const { createHash } = require("node:crypto");
const { serialize, deserialize } = require("node:v8");

const LIMITES = Object.freeze({ pubg: 3, partidas: 6, steam: 3, faceit: 3, leetify: 3, "status-discord": 1, "status-steam": 1, "status-pubg": 1 });
const MiB = 1024 * 1024;

function erroLimite() {
  return Object.assign(new Error("Limite de consultas atingido. Tente novamente em instantes."), { status: 429 });
}

// Não armazena cabeçalhos, URLs com credenciais ou corpos de erro.
function erroHTTP(resposta, mensagem = "Falha HTTP") {
  const erro = Object.assign(new Error(mensagem), { status: resposta.status });
  if (resposta.status === 429) {
    const valor = resposta.headers?.get?.("retry-after");
    if (valor != null && String(valor).trim()) {
      const segundos = Number(valor);
      const ms = Number.isFinite(segundos) ? segundos * 1000 : Date.parse(valor) - Date.now();
      if (Number.isFinite(ms)) erro.retryAfterMs = Math.max(1000, ms);
    }
    if (erro.retryAfterMs == null) {
      const reset = resposta.headers?.get?.("x-ratelimit-reset");
      if (reset != null && String(reset).trim()) {
        const ms = Number(reset) * 1000 - Date.now();
        if (Number.isFinite(ms) && ms > 0) erro.retryAfterMs = ms;
      }
    }
  }
  return erro;
}

function criarCacheApis({
  agora = Date.now, maxEntradas = 256, maxBytes = 16 * MiB, maxItemBytes = 2 * MiB,
  limites = LIMITES, maxFila = 32, esperaMs = 8000,
} = {}) {
  const cache = new Map();
  const pendentes = new Map();
  const grupos = new Map(Object.entries(limites).map(([nome, limite]) => [nome, { limite, ativos: 0, fila: [], bloqueadoAte: 0 }]));
  let bytes = 0;

  function remover(chave) {
    const item = cache.get(chave);
    if (!item) return;
    bytes -= item.buffer.length;
    cache.delete(chave);
  }
  function expirar() {
    const t = agora();
    for (const [chave, item] of cache) if (item.expiraEm <= t) remover(chave);
  }
  function guardar(chave, escopo, buffer, ttlMs) {
    if (ttlMs <= 0 || buffer.length > maxItemBytes || buffer.length > maxBytes || maxEntradas < 1) return;
    expirar();
    remover(chave);
    while (cache.size >= maxEntradas || bytes + buffer.length > maxBytes) remover(cache.keys().next().value);
    cache.set(chave, { escopo, buffer, expiraEm: agora() + ttlMs });
    bytes += buffer.length;
  }
  function grupoDe(nome) {
    const grupo = grupos.get(nome);
    if (!grupo) throw new Error("Grupo de API desconhecido");
    return grupo;
  }
  function drenar(grupo) {
    if (grupo.bloqueadoAte > agora()) {
      for (const job of grupo.fila.splice(0)) {
        clearTimeout(job.timer);
        job.reject(erroLimite());
      }
      return;
    }
    while (grupo.ativos < grupo.limite && grupo.fila.length) {
      const job = grupo.fila.shift();
      clearTimeout(job.timer);
      grupo.ativos++;
      // A vaga inclui o consumo/validação do corpo, não só os cabeçalhos.
      Promise.resolve().then(job.carregar).then(job.resolve, erro => {
        if (erro?.status === 429) {
          const atraso = Number.isFinite(erro.retryAfterMs) ? erro.retryAfterMs : 15000;
          // Evita que um cabeçalho inválido bloqueie o bot indefinidamente.
          grupo.bloqueadoAte = Math.max(grupo.bloqueadoAte, agora() + Math.min(15 * 60000, Math.max(1000, atraso)));
        }
        job.reject(erro);
      }).finally(() => { grupo.ativos--; drenar(grupo); });
    }
  }
  function executar(nome, carregar) {
    const grupo = grupoDe(nome);
    if (grupo.bloqueadoAte > agora() || (grupo.ativos >= grupo.limite && grupo.fila.length >= maxFila)) {
      return Promise.reject(erroLimite());
    }
    return new Promise((resolve, reject) => {
      const job = { carregar, resolve, reject, timer: null };
      job.timer = setTimeout(() => {
        const i = grupo.fila.indexOf(job);
        if (i !== -1) { grupo.fila.splice(i, 1); reject(erroLimite()); }
      }, esperaMs);
      grupo.fila.push(job);
      drenar(grupo);
    });
  }

  async function consultar(grupo, escopo, identidade, carregar, { ttlMs = 120000, cachear = valor => valor != null } = {}) {
    grupoDe(grupo);
    const chave = createHash("sha256").update(JSON.stringify([grupo, escopo, identidade])).digest("hex");
    expirar();
    const item = cache.get(chave);
    if (item) {
      // LRU: renovar posição, mas não renovar a validade dos dados.
      cache.delete(chave); cache.set(chave, item);
      return deserialize(item.buffer);
    }
    let consulta = pendentes.get(chave);
    if (!consulta) {
      consulta = { escopo, promessa: null };
      const atual = consulta;
      // O carregador só começa depois de registrar a consulta compartilhada.
      atual.promessa = executar(grupo, async () => {
        const valor = await carregar();
        const buffer = serialize(valor);
        // Uma falha apenas na validação do cache não muda a resposta do comando.
        let valido = false;
        try { valido = cachear(valor); } catch { /* não armazena */ }
        if (pendentes.get(chave) === atual && valido) guardar(chave, escopo, buffer, ttlMs);
        return buffer;
      }).finally(() => { if (pendentes.get(chave) === atual) pendentes.delete(chave); });
      pendentes.set(chave, atual);
    }
    // Cada consumidor recebe uma cópia independente, inclusive em consultas simultâneas.
    return deserialize(await consulta.promessa);
  }
  function limpar(escopo) {
    for (const [chave, item] of cache) if (escopo == null || item.escopo === escopo) remover(chave);
    for (const [chave, item] of pendentes) if (escopo == null || item.escopo === escopo) pendentes.delete(chave);
    if (escopo == null) for (const grupo of grupos.values()) grupo.bloqueadoAte = 0;
    // Operações em andamento mantêm suas vagas até finalizar. Não repovoam o cache invalidado.
  }
  function estado() {
    expirar();
    return { entradas: cache.size, bytes, pendentes: pendentes.size,
      grupos: Object.fromEntries([...grupos].map(([nome, g]) => [nome, { ativos: g.ativos, fila: g.fila.length }])) };
  }
  return { consultar, limpar, estado };
}

const cacheApis = criarCacheApis();
module.exports = { criarCacheApis, cacheApis, erroHTTP, limparCacheApis: () => cacheApis.limpar() };
