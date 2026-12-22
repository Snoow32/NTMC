const { consultarJSON, ErroPerfil } = require("./csHttp");

function chave(nome) {
  const valor = process.env[nome]?.trim();
  if (!valor) throw new ErroPerfil(`A equipe do bot precisa configurar ${nome}.`);
  return valor;
}

function numero(valor) {
  if (typeof valor !== "number" && typeof valor !== "string") return null;
  const texto = String(valor).trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(texto) && Number.isFinite(Number(texto)) ? Number(texto) : null;
}

function combate(kills, deaths) {
  if (!Number.isSafeInteger(kills) || !Number.isSafeInteger(deaths)) {
    throw new ErroPerfil("A plataforma não retornou eliminações e mortes suficientes para calcular o K/D.");
  }
  return [
    ["⚔️ K/D", deaths ? (kills / deaths).toFixed(2) : "Indefinido (0 mortes)"],
    ["🎯 Eliminações", kills.toLocaleString("pt-BR")],
    ["💀 Mortes", deaths.toLocaleString("pt-BR")],
  ];
}

async function faceit(nick) {
  const headers = { Authorization: "Bearer " + chave("FACEIT_API_KEY") };
  const base = "https://open.faceit.com/data/v4/players";
  const jogador = await consultarJSON(base + "?" + new URLSearchParams({ nickname: nick }), headers);
  if (!jogador.player_id) throw new ErroPerfil("Confira o apelido exato da FACEIT.");
  const jogo = jogador.games?.cs2;
  if (!jogo) throw new ErroPerfil("Este jogador não tem CS2 vinculado à FACEIT.");
  const dados = await consultarJSON(base + "/" + encodeURIComponent(jogador.player_id) + "/stats/cs2", headers);
  const s = dados.lifetime || {};
  const kd = numero(s["Average K/D Ratio"]);
  if (numero(s.Matches) === 0 || kd === null) {
    throw new ErroPerfil("A FACEIT ainda não informa o K/D médio de CS2 deste perfil.");
  }
  const nome = jogador.nickname || nick;
  return {
    plataforma: "faceit", nome, cor: 0xff5500, fonte: "FACEIT • CS2 • Histórico disponível",
    url: "https://www.faceit.com/pt/players/" + encodeURIComponent(nome),
    campos: [
      ["⚔️ K/D médio", kd.toFixed(2)], ["🎮 Partidas", numero(s.Matches)],
      ["🏆 Vitórias", numero(s.Wins)], ["Nível", numero(jogo.skill_level)],
      ["Elo", numero(jogo.faceit_elo)], ["HS médio", pct(s["Average Headshots %"])], ["Aproveitamento", razao(numero(s.Wins), numero(s.Matches))],
    ],
  };
}

async function steamAPI(rota, params) {
  const query = new URLSearchParams({ ...params, key: chave("STEAM_API_KEY") });
  try {
    return await consultarJSON("https://api.steampowered.com/" + rota + "/?" + query);
  } catch (erro) {
    erro.etapa = rota.split("/")[1];
    throw erro;
  }
}

async function resolverSteam(nick) {
  const link = nick.match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(id|profiles)\/([\w-]+)\/?(?:[?#].*)?$/i);
  const tipo = link?.[1].toLowerCase();
  const valor = link?.[2] || nick;
  if (tipo !== "id" && /^7656119\d{10}$/.test(valor)) return valor;
  if (tipo === "profiles" || !/^[\w-]{2,64}$/.test(valor)) {
    throw new ErroPerfil("Use um SteamID64, link de perfil Steam ou o trecho após /id/.");
  }
  const { response } = await steamAPI("ISteamUser/ResolveVanityURL/v1", { vanityurl: valor });
  if (response?.success !== 1 || !/^7656119\d{10}$/.test(response.steamid)) {
    throw new ErroPerfil("Perfil Steam não encontrado. Use o link do perfil em vez do nome de exibição.");
  }
  return response.steamid;
}

function pct(n) {
  const v = numero(n);
  return v == null || v > 100 ? null : v.toFixed(1).replace(".", ",") + "%";
}

function razao(a, b) {
  return a != null && b > 0 ? pct(a / b * 100) : null;
}

function saldo(k,d) {
  return ["Saldo K−D", (k > d ? "+" : "") + (k-d).toLocaleString("pt-BR")];
}

async function steam(id) {
  const { playerstats } = await steamAPI("ISteamUserStats/GetUserStatsForGame/v2", { steamid: id, appid: "730" });
  if (!Array.isArray(playerstats?.stats)) throw new ErroPerfil("Estatísticas indisponíveis. Confira a privacidade dos detalhes de jogos na Steam.");
  const stats = new Map(playerstats.stats.map(s => [s.name, numero(s.value)]));
  const k = stats.get("total_kills"), d = stats.get("total_deaths");
  const hs = stats.get("total_kills_headshot");
  const campos = [...combate(k,d), ["HS", razao(hs,k)], ["Headshots", hs],
    ["MVPs", stats.get("total_mvps")], saldo(k,d),
    ["Precisão", razao(stats.get("total_shots_hit"), stats.get("total_shots_fired"))],
    ["Rodadas", stats.get("total_rounds_played")],
    ["K / rodada", stats.get("total_rounds_played") > 0 ? (k / stats.get("total_rounds_played")).toFixed(2) : null]];
  // A ausência de nome público não deve impedir o cartão.
  const resumo = await steamAPI("ISteamUser/GetPlayerSummaries/v2", {steamids: id}).catch(() => null);
  const jogador = resumo?.response?.players?.find(p => p.steamid === id);
  return {
    plataforma: "steam", nome: jogador?.personaname?.trim() || id,
    cor: 0x389edc, url: "https://steamcommunity.com/profiles/" + id,
    fonte: "Steam oficial • Totais do app 730, que podem incluir CS:GO e vários modos.",
    campos,
  };
}

async function gamersclub(id) {
  const historico = await consultarJSON(
    "https://api-public.cs-prod.leetify.com/v3/profile/matches?steam64_id=" + id,
    { Authorization: "Bearer " + chave("LEETIFY_API_KEY") },
  );
  if (!Array.isArray(historico)) throw new ErroPerfil("O Leetify não retornou o histórico esperado.");
  let kills = 0, deaths = 0, nome;
  const ids = new Set();
  for (const partida of historico) {
    const origem = String(partida?.data_source).toLowerCase().replace(/[ _-]/g, "");
    if (origem !== "gamersclub" || !partida.id || ids.has(partida.id)) continue;
    if (!(Date.parse(partida.finished_at) >= Date.parse("2023-09-27T00:00:00Z"))) continue;
    const p = partida.stats?.find(j => j.steam64_id === id);
    const k = numero(p?.total_kills), d = numero(p?.total_deaths);
    if (!Number.isSafeInteger(k) || !Number.isSafeInteger(d)) continue;
    ids.add(partida.id);
    kills += k;
    deaths += d;
    nome ||= p.name;
  }
  if (!ids.size) throw new ErroPerfil("Nenhuma partida Gamers Club identificada no histórico acessível pelo Leetify. Confira a conta Steam, a sincronização e a privacidade.");
  const url = "https://leetify.com/public/profile/" + id;
  return {
    plataforma: "gamersclub", nome: nome || id, cor: 0x3264ee, url, leetify: true,
    fonte: "Gamers Club • " + ids.size + " partida(s) disponíveis desde 27/09/2023. O histórico pode ser parcial.\n**[View on Leetify](" + url + ")**",
    campos: [...combate(kills, deaths), ["Partidas", ids.size], saldo(kills,deaths), ["K / partida", (kills/ids.size).toFixed(1)]],
  };
}

async function buscarPerfil(plataforma, nick) {
  if (!nick) throw new ErroPerfil("Informe o jogador.");
  if (plataforma === "faceit") return faceit(nick);
  if (!["steam", "gamersclub"].includes(plataforma)) throw new ErroPerfil("Plataforma desconhecida.");
  const id = await resolverSteam(nick);
  return plataforma === "steam" ? steam(id) : gamersclub(id);
}

module.exports = { buscarPerfil };
