const { createHash, randomBytes } = require('node:crypto');
const { fetchComTimeout } = require('../utils/fetchComTimeout');
const API = 'https://discord.com/api/v10';
const idValido = v => typeof v === 'string' && /^[1-9]\d{16,19}$/.test(v) && BigInt(v) <= 18446744073709551615n;
const ADMINISTRATOR = 8n, MANAGE_GUILD = 32n;
// Discord serializa as permissoes como strings decimais. BigInt evita
// perda de precisao em flags acima do limite de Number.
function bits(v) {
  return typeof v === 'string' && /^\d{1,80}$/.test(v) ? BigInt(v) : null;
}
function podeGerenciar(v) {
  const p = bits(v);
  return p !== null && (p & (ADMINISTRATOR | MANAGE_GUILD)) !== 0n;
}
const nonce = () => randomBytes(32).toString('base64url');
const challenge = v => createHash('sha256').update(v).digest('base64url');
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function jsonLimitado(response) {
  const max = 4 * 1024 * 1024;
  if (!response.body || Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel().catch(() => {});
    throw new HttpError(502, 'Resposta inválida do Discord.');
  }
  const reader = response.body.getReader();
  let total = 0;
  const partes = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new HttpError(502, 'Resposta do Discord excedeu o limite.');
      partes.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
function criarDiscord({ clientId, clientSecret, botToken, redirectUri }, fetcher = fetchComTimeout, agora = Date.now) {
  let emCurso = 0, pausa = 0, verificacaoBot;
  async function requisitar(path, { token, bot = false, form, payload } = {}) {
    if (agora() < pausa || emCurso >= 8) throw new HttpError(503, 'Discord ocupado. Tente novamente em instantes.');
    emCurso++;
    try {
      const headers = { Accept: 'application/json', 'User-Agent': 'DiscordBot (https://github.com/Snoow32/NTMC, 1.0)' };
      if (bot) headers.Authorization = `Bot ${botToken}`;
      else if (token) headers.Authorization = `Bearer ${token}`;
      if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      if (payload !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetcher(API + path, { headers, method: form || payload !== undefined ? 'POST' : 'GET', body: payload !== undefined ? JSON.stringify(payload) : form, redirect: 'error' });
      if (res.status === 429) {
        const espera = Number(res.headers.get('retry-after'));
        pausa = agora() + Math.min(86400, Math.max(1, Number.isFinite(espera) && espera > 0 ? espera : 5)) * 1000;
        await res.body?.cancel().catch(() => {});
        throw new HttpError(503, 'Limite de consultas do Discord. Tente novamente mais tarde.');
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (!bot && token && res.status === 401) throw new HttpError(401, 'Sessão do Discord expirada. Entre novamente.');
        if (bot && [403,404].includes(res.status)) throw new HttpError(403, 'Servidor indisponível para o NTMC.');
        throw new HttpError(502, 'Não foi possível consultar o Discord.');
      }
      return await jsonLimitado(res);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(502, 'Não foi possível comunicar com o Discord.');
    } finally { emCurso--; }
  }
  function urlLogin(state, verifier) {
    const url = new URL('https://discord.com/oauth2/authorize');
    url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', scope: 'identify guilds', redirect_uri: redirectUri, state, code_challenge: challenge(verifier), code_challenge_method: 'S256' });
    return url.toString();
  }
  async function trocar(code, verifier) {
    const r = await requisitar('/oauth2/token', { form: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }) });
    const scopes = typeof r?.scope === 'string' ? r.scope.split(/\s+/) : [];
    if (typeof r?.access_token !== 'string' || !r.access_token || typeof r.token_type !== 'string' || r.token_type.toLowerCase() !== 'bearer' || !Number.isFinite(r.expires_in) || r.expires_in <= 0 || !scopes.includes('identify') || !scopes.includes('guilds')) throw new HttpError(401, 'Autorização incompleta. Entre novamente.');
    return { token: r.access_token, expires: agora() + Math.min(r.expires_in * 1000, 3600000) };
  }
  async function usuario(token) {
    const r = await requisitar('/users/@me', { token });
    if (!idValido(r?.id) || r.bot) throw new HttpError(401, 'Conta Discord inválida.');
    return { id: r.id, name: String(r.global_name || r.username || 'Discord').slice(0, 100), avatar: /^[a-f0-9]+$/.test(r.avatar || '') ? r.avatar : null };
  }
  function verificarBot() {
    if (!verificacaoBot) verificacaoBot = requisitar('/users/@me', { bot: true }).then(r => {
      if (r?.id !== clientId || r.bot !== true) throw new HttpError(502, 'CLIENT_ID e DISCORD_TOKEN não correspondem à mesma aplicação.');
    }).catch(e => { verificacaoBot = null; throw e; });
    return verificacaoBot;
  }
  async function guild(token, guildId, userId) {
    if (!idValido(guildId)) throw new HttpError(400, 'Servidor inválido.');
    await verificarBot();
    const r = await requisitar(`/guilds/${guildId}`, { bot: true });
    const negado = () => new HttpError(403, 'Acesso restrito ao dono ou a membros com Administrador ou Gerenciar Servidor.');
    if (r?.id !== guildId || !idValido(r.owner_id) || !idValido(userId)) throw negado();
    if (r.owner_id === userId) return { ...r, dashboardAccess: { kind: 'owner' } };
    // OAuth fornece uma lista de candidatos, nao uma autorizacao persistente.
    // Consulta individual pelo bot confirma a associacao e os cargos atuais.
    const member = await requisitar(`/guilds/${guildId}/members/${userId}`, { bot: true });
    if (member?.user?.id !== userId || member.user.bot || member.pending === true ||
        !Array.isArray(member.roles) || member.roles.some(id => !idValido(id)) ||
        (member.communication_disabled_until && Date.parse(member.communication_disabled_until) > agora())) throw negado();
    if (!Array.isArray(r.roles) || !r.roles.some(role => role?.id === guildId)) throw new HttpError(502, 'Não foi possível verificar as permissões do membro.');
    let permissions = 0n;
    for (const role of r.roles) {
      if (role?.id !== guildId && !member.roles.includes(role?.id)) continue;
      const p = bits(role.permissions);
      if (p === null) throw new HttpError(502, 'Não foi possível verificar as permissões do membro.');
      permissions |= p;
    }
    const kind = (permissions & ADMINISTRATOR) !== 0n ? 'admin' :
      (permissions & MANAGE_GUILD) !== 0n ? 'manager' : null;
    if (!kind) throw negado();
    return { ...r, dashboardAccess: { kind, permissions, roleIds: member.roles } };
  }
  async function servidores(token, userId) {
    // Filtra candidatos pelo OAuth e confirma a permissao atual pelo bot.
    const candidatos = [], vistos = new Set();
    let after = null;
    for (let pagina = 0; pagina < 10; pagina++) {
      const r = await requisitar('/users/@me/guilds?limit=200' + (after ? '&after=' + after : ''), { token });
      if (!Array.isArray(r) || r.length > 200 || r.some(g => !idValido(g?.id))) throw new HttpError(502, 'Lista de servidores inválida.');
      for (const g of r) if ((g.owner === true || podeGerenciar(g.permissions)) && !vistos.has(g.id)) { candidatos.push(g.id); vistos.add(g.id); }
      if (r.length < 200) break;
      const max = r.reduce((a,g) => BigInt(g.id) > BigInt(a) ? g.id : a, r[0].id);
      if (after && BigInt(max) <= BigInt(after) || pagina === 9) throw new HttpError(502, 'Não foi possível obter a lista completa de servidores.');
      after = max;
    }
    const resultado = [];
    let index = 0;
    await Promise.all(Array.from({ length: Math.min(4, candidatos.length) }, async () => {
      while (index < candidatos.length) {
        const id = candidatos[index++];
        try { resultado.push(resumoGuild(await guild(token, id, userId))); }
        catch (e) { if (e.status !== 403) throw e; }
      }
    }));
    return resultado.sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  async function recursos(g) {
    // CLIENT_ID é também o ID do bot. O endpoint confirma que está no servidor.
    const [channels, member] = await Promise.all([
      requisitar(`/guilds/${g.id}/channels`, { bot: true }),
      requisitar(`/guilds/${g.id}/members/${clientId}`, { bot: true }),
    ]);
    if (!Array.isArray(channels) || !Array.isArray(g.roles) || !Array.isArray(member?.roles) || member.user?.id !== clientId) throw new HttpError(502, 'Não consegui verificar canais e cargos do bot.');
    return { guild: g, channels: channels.filter(c => idValido(c?.id) && c.guild_id === g.id), roles: g.roles, member, botId: clientId };
  }
  function resumoMembro(m) {
    if (!idValido(m?.user?.id) || typeof m.user.username !== 'string') throw new HttpError(502, 'Resposta de membro inválida.');
    return { id: m.user.id, name: String(m.nick || m.user.global_name || m.user.username).slice(0, 100), username: m.user.username.slice(0, 100) };
  }
  async function membro(guildId, userId) {
    if (!idValido(guildId) || !idValido(userId)) throw new HttpError(400, 'Membro inválido.');
    const r = await requisitar(`/guilds/${guildId}/members/${userId}`, { bot: true });
    if (r?.user?.id !== userId) throw new HttpError(502, 'Resposta de membro inválida.');
    return resumoMembro(r);
  }
  async function buscarMembros(guildId, query) {
    if (!idValido(guildId) || typeof query !== 'string' || query.trim().length < 2 || query.length > 100) throw new HttpError(400, 'Informe ao menos dois caracteres do nome ou o ID do membro.');
    query = query.trim();
    if (idValido(query)) {
      try { return [await membro(guildId, query)]; }
      catch (e) { if (e.status === 403) return []; throw e; }
    }
    const params = new URLSearchParams({ query, limit: '20' });
    const r = await requisitar(`/guilds/${guildId}/members/search?${params}`, { bot: true });
    if (!Array.isArray(r) || r.length > 20) throw new HttpError(502, 'Lista de membros inválida.');
    return r.map(resumoMembro);
  }
  async function enviarMensagem(channelId, content) {
    if (!idValido(channelId) || typeof content !== 'string' || !content.trim() || content.length > 2000) throw new HttpError(400, 'Mensagem ou canal inválido.');
    let r;
    try {
      // Sem retries automáticos: uma falha de rede pode ocorrer após a publicação.
      r = await requisitar(`/channels/${channelId}/messages`, { bot: true, payload: {
        content, allowed_mentions: { parse: [], replied_user: false },
      } });
    } catch (e) {
      if (e.status === 403) throw new HttpError(403, 'O NTMC não conseguiu enviar ao canal. Verifique as permissões.');
      if (e.status === 502) throw new HttpError(502, 'Não foi possível confirmar o envio. Confira o canal antes de tentar novamente.');
      throw e;
    }
    if (!idValido(r?.id) || r.channel_id !== channelId || r.author?.id !== clientId) throw new HttpError(502, 'Não foi possível confirmar o envio. Confira o canal antes de tentar novamente.');
    return r.id;
  }
  return { urlLogin, trocar, usuario, guild, servidores, recursos, enviarMensagem, membro, buscarMembros };
}
function resumoGuild(g) {
  return { id: g.id, name: String(g.name || 'Servidor').slice(0, 100), icon: /^(a_)?[a-f0-9]+$/.test(g.icon || '') ? g.icon : null, access: g.dashboardAccess?.kind ?? null };
}
module.exports = { criarDiscord, HttpError, idValido, nonce, challenge, resumoGuild };
