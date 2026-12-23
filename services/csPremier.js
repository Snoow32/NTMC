const { cacheApis, erroHTTP } = require("../utils/apiCache");

const cores = [
  "#bec9d6", "#84dcff", "#658aff", "#b18aff", "#ff63ef", "#ff5764", "#ffce57",
];

function pontos(n) {
  if (typeof n !== "number" && typeof n !== "string") return null;
  if (!/^\d+$/.test(String(n))) return null;
  const valor = Number(n);
  return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}
function corPremier(n) {
  return cores[Math.min(6,Math.floor(n/5000))];
}
function extrairPremier(dados, id) {
  if (!dados || (dados.steam64_id != null && dados.steam64_id !== id)) return null;
  const atual = pontos(dados.ranks?.premier);
  let melhor = atual;
  const recentes = Array.isArray(dados.recent_matches) ? dados.recent_matches : [];
  for (const m of recentes) {
    if (m?.data_source !== "matchmaking" || Number(m.rank_type) !== 11) continue;
    const valor = pontos(m.rank);
    if (valor && valor > (melhor ?? 0)) melhor = valor;
  }
  return melhor ? {atual, melhor} : null;
}

// Tabela independente, sem alterar as configurações dos servidores.
function registrarMelhor(db, id, valor) {
  db.exec(`CREATE TABLE IF NOT EXISTS ntmc_cs_premier_peak (
    steam_id TEXT PRIMARY KEY, pontos INTEGER NOT NULL
  )`);
  db.prepare(`INSERT INTO ntmc_cs_premier_peak (steam_id,pontos) VALUES (?,?)
    ON CONFLICT(steam_id) DO UPDATE SET pontos=excluded.pontos
    WHERE excluded.pontos > ntmc_cs_premier_peak.pontos`).run(id,valor);
  return db.prepare("SELECT pontos FROM ntmc_cs_premier_peak WHERE steam_id=?").get(id).pontos;
}

async function consultarPremier(id) {
  const key = process.env.LEETIFY_API_KEY?.trim();
  if (!key || !/^7656119\d{10}$/.test(id)) return null;
  try {
    const rating = await cacheApis.consultar("leetify", "premier", [id, key], async () => {
      const resposta = await fetch("https://api-public.cs-prod.leetify.com/v3/profile?steam64_id="+id,{
        headers: {Authorization:"Bearer "+key, Accept:"application/json"},
        signal: AbortSignal.timeout(4500), redirect:"error",
      });
      if (!resposta.ok) {
        const erro = erroHTTP(resposta, "Leetify HTTP");
        await resposta.body?.cancel().catch(()=>{});
        throw erro;
      }
      return extrairPremier(await resposta.json(),id);
    });
    if (!rating) return null;
    try {
      rating.melhor = registrarMelhor(require("../database/database"),id,rating.melhor);
    } catch (e) {
      console.warn("[cs premier] Sem persistência:",e.code ?? e.name);
    }
    return {...rating,url:"https://leetify.com/public/profile/"+id};
  } catch (e) {
    console.warn("[cs premier] Consulta indisponível:",e.status ?? e.name);
    return null;
  }
}
module.exports = {consultarPremier,corPremier,extrairPremier,registrarMelhor};
