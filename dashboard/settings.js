const { isDeepStrictEqual } = require('node:util');
const { createHash } = require('node:crypto');
const { buscarJogadorPubg } = require('../services/pubgApi');
const RANK_LIMIT = 10;
const rankPublico = lista => lista.map(j => ({nick:j.nick,addedAt:j.addedAt}));
const rankDigest = lista => createHash('sha256').update(JSON.stringify(lista)).digest('hex');
const { HttpError, idValido, resumoGuild } = require('./discord');
const P = { admin: 8n, audit: 128n, view: 1024n, send: 2048n, embed: 16384n, attach: 32768n, roles: 268435456n };
const fail = (s, m) => { throw new HttpError(s, m); };
const has = (bits, flags) => (bits & P.admin) !== 0n || (bits & flags) === flags;
function base(r) {
  const everyone = r.roles.find(x => x.id === r.guild.id);
  if (!everyone) fail(502, 'Não foi possível verificar as permissões do bot.');
  return r.roles.filter(x => x.id === r.guild.id || r.member.roles.includes(x.id)).reduce((v,x) => v | BigInt(x.permissions), 0n);
}
function permissoes(r, channel) {
  let bits = base(r);
  if (has(bits, P.admin) || r.guild.owner_id === r.botId) return -1n;
  const overwrites = channel.permission_overwrites;
  if (!Array.isArray(overwrites)) fail(502, 'Não foi possível verificar as permissões do canal.');
  const aplicar = (allow, deny) => { bits = (bits & ~deny) | allow; };
  const all = overwrites.find(o => o.type === 0 && o.id === r.guild.id);
  if (all) aplicar(BigInt(all.allow), BigInt(all.deny));
  let a = 0n, d = 0n;
  for (const o of overwrites) if (o.type === 0 && r.member.roles.includes(o.id)) { a |= BigInt(o.allow); d |= BigInt(o.deny); }
  aplicar(a,d);
  const self = overwrites.find(o => o.type === 1 && o.id === r.botId);
  if (self) aplicar(BigInt(self.allow), BigInt(self.deny));
  return bits;
}
function acima(a,b) { return a.position > b.position || (a.position === b.position && BigInt(a.id) < BigInt(b.id)); }
function podeCargo(r, role) {
  return idValido(role?.id) && role.id !== r.guild.id && !role.managed && has(base(r), P.roles) && r.roles.some(x => r.member.roles.includes(x.id) && acima(x,role));
}
function texto(r, id, flags, opcional = false) {
  if (id === null && opcional) return null;
  if (!idValido(id)) fail(400, 'Selecione um canal de texto válido.');
  const c = r.channels.find(x => x.id === id && x.type === 0);
  if (!c) fail(400, 'O canal não pertence a este servidor ou não é um canal de texto.');
  if (flags && !has(permissoes(r,c), flags)) fail(400, 'O NTMC não tem as permissões necessárias nesse canal.');
  return id;
}
function objeto(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).length !== keys.length || keys.some(k => !Object.hasOwn(o,k))) fail(400, 'Dados de configuração inválidos.');
}
function boolean(v) { if (typeof v !== 'boolean') fail(400, 'Estado inválido.'); return v; }
function dadosPublicos(c, statusChannel) {
  // Lista explícita: auto-kick tem uma rota separada, exclusiva de administradores.
  return { welcome: c.welcome, auditLog: c.auditLog, autoRole: c.autoRole, music: c.music,
    pubgNews: { active: c.pubgNews.active, channelId: c.pubgNews.channelId },
    status: { channelId: statusChannel }, blockChannels: c.blockChannels,
    pubgRank: rankPublico(c.pubgRank) };
}
function criarSettings({ config, statusStore, buscarJogador = buscarJogadorPubg, apiKey = process.env.PUBG_API_KEY }) {
  async function ler(guildId, r) {
    const c = await config.getGuildConfig(guildId);
    return { guild: resumoGuild(r.guild), settings: dadosPublicos(c, statusStore.canal(guildId)),
      channels: r.channels.filter(x => x.type === 0).map(x => ({ id:x.id, name: String(x.name), send: has(permissoes(r,x),P.view|P.send), embed: has(permissoes(r,x),P.view|P.send|P.embed) })),
      roles: r.roles.filter(x => idValido(x.id) && x.id !== guildId).map(x => ({ id:x.id, name:String(x.name), assignable:podeCargo(r,x), privileged: has(BigInt(x.permissions), P.admin) })) };
  }
  async function salvar(guildId, section, body, r) {
    if (r.guild.id !== guildId) fail(403, 'Servidor inválido.');
    const send = P.view | P.send;
    // Cada edição altera apenas uma seção. O configManager faz merge dentro
    // de BEGIN IMMEDIATE, preservando mudanças concorrentes nas demais seções.
    switch (section) {
      case 'welcome':
      case 'music': {
        objeto(body,['channelId']);
        const channelId = texto(r,body.channelId,section === 'music' ? send|P.embed : send,true);
        await config.updateGuildConfig(guildId,{ [section]:{channelId} });
        break;
      }
      case 'auditLog': {
        const actor = r.guild.dashboardAccess;
        if (actor?.kind === 'manager' && !has(actor.permissions, P.audit)) fail(403,'Para configurar a auditoria, você também precisa de Ver Registro de Auditoria.');
        objeto(body,['active','channelId','deleteAfter']);
        const active = boolean(body.active);
        if (!Number.isInteger(body.deleteAfter) || body.deleteAfter < 0 || body.deleteAfter > 604800) fail(400,'Tempo de exclusão deve estar entre 0 e 604800 segundos.');
        const channelId = texto(r,body.channelId,active ? send|P.embed : 0n,!active);
        if (active && !has(base(r), P.audit)) fail(400,'O NTMC precisa da permissão Ver Registro de Auditoria.');
        await config.updateGuildConfig(guildId,{ auditLog:{active,channelId,deleteAfter:body.deleteAfter} });
        break;
      }
      case 'autoRoleUser':
      case 'autoRoleBot': {
        objeto(body,['active','roleId']);
        const actor = r.guild.dashboardAccess;
        if (actor?.kind === 'manager' && !has(actor.permissions, P.roles)) fail(403,'Para configurar cargos automáticos, você também precisa de Gerenciar Cargos.');
        const active = boolean(body.active), type = section === 'autoRoleUser' ? 'user' : 'bot';
        if (active) {
          const role = r.roles.find(x=>x.id === body.roleId);
          if (!podeCargo(r,role)) fail(400,'Cargo inválido, gerenciado, acima do bot ou sem permissão Gerenciar Cargos.');
          if (has(BigInt(role.permissions),P.admin)) fail(400,'Por segurança o painel não atribui cargos de administrador automaticamente.');
          if (actor && actor.kind !== 'owner') {
            if (!r.roles.some(x => actor.roleIds.includes(x.id) && acima(x,role))) fail(403,'O cargo automático precisa estar abaixo do seu cargo mais alto.');
            if (actor.kind === 'manager' && (BigInt(role.permissions) & ~actor.permissions) !== 0n) fail(403,'Você não pode atribuir automaticamente permissões que não possui.');
          }
          await config.updateGuildConfig(guildId,{autoRole:{[type]:{active,roleId:role.id}}});
        } else {
          // Desligar não exige que o cargo antigo ainda exista.
          await config.updateGuildConfig(guildId,{autoRole:{[type]:{active:false}}});
        }
        break;
      }
      case 'pubgNews': {
        objeto(body,['active','channelId']);
        const active = boolean(body.active), channelId = texto(r,body.channelId,active ? send|P.embed : 0n,!active);
        await config.updateGuildConfigAtomic(guildId,c => {
          // O monitor existente estabelece o baseline no próximo ciclo quando
          // lastNewsId é null. Não publicar histórico nem enviar imediatamente.
          if (!isDeepStrictEqual({active,channelId},{active:c.pubgNews.active,channelId:c.pubgNews.channelId})) c.pubgNews = { active,channelId,lastNewsId:null };
        });
        break;
      }
      case 'status': {
        objeto(body,['channelId']);
        const channelId = texto(r,body.channelId,send,true);
        if (channelId) statusStore.ativar(guildId,channelId);
        else statusStore.desativar(guildId);
        break;
      }
      case 'blockChannels': {
        objeto(body,['action','channelId']);
        if (!idValido(body.channelId) || !['add','remove'].includes(body.action)) fail(400,'Canal ou ação inválida.');
        if (body.action === 'add') texto(r,body.channelId,0n);
        await config.updateGuildConfigAtomic(guildId,c => {
          if (body.action === 'add' && !c.blockChannels.includes(body.channelId)) c.blockChannels.push(body.channelId);
          if (body.action === 'remove') c.blockChannels = c.blockChannels.filter(id=>id!==body.channelId);
        });
        break;
      }
      default: fail(404,'Configuração não encontrada.');
    }
  }
  async function validarSay(guildId, body, r) {
    if (r.guild.id !== guildId || !['owner','admin'].includes(r.guild.dashboardAccess?.kind)) fail(403, 'Somente donos e administradores podem enviar mensagens como NTMC.');
    objeto(body,['channelId','content']);
    if (typeof body.content !== 'string' || !body.content.trim() || body.content.length > 2000) fail(400, 'Digite uma mensagem de 1 a 2000 caracteres.');
    const channelId = texto(r,body.channelId,P.view|P.send);
    const c = await config.getGuildConfig(guildId);
    if (c.blockChannels.includes(channelId)) fail(403, 'Os comandos do NTMC estão bloqueados nesse canal.');
    return { channelId, content: body.content };
  }
  function autorizarAutoKick(guildId, guild) {
    if (guild.id !== guildId || !['owner','admin'].includes(guild.dashboardAccess?.kind)) fail(403, 'Somente donos e administradores podem gerenciar o auto-kick.');
  }
  async function regrasAutoKick(guildId, guild, page) {
    autorizarAutoKick(guildId, guild);
    const c = await config.getGuildConfig(guildId);
    const active = c.autoKick.filter(r => r.active === true && idValido(r.usuarioId) && idValido(r.alvoId));
    const pages = Math.max(1, Math.ceil(active.length / 6));
    page = Math.min(page, pages);
    return { page, pages, total: active.length, rules: active.slice((page-1)*6, page*6).map(r=>({usuarioId:r.usuarioId,alvoId:r.alvoId})) };
  }
  function validarAutoKick(guildId, guild, body) {
    autorizarAutoKick(guildId, guild);
    objeto(body,['usuarioId','alvoId','status']);
    if (!idValido(body.usuarioId) || !idValido(body.alvoId) || body.usuarioId === body.alvoId || !['enable','disable'].includes(body.status)) fail(400,'Selecione dois membros diferentes e um estado válido.');
  }
  async function salvarAutoKick(guildId, guild, body) {
    validarAutoKick(guildId, guild, body);
    // Mesmo contrato do /autokick set; somente a regra selecionada muda.
    await config.updateGuildConfigAtomic(guildId,c=>{
      const rule=c.autoKick.find(r=>r.usuarioId===body.usuarioId && r.alvoId===body.alvoId);
      if (rule) rule.active=body.status==='enable';
      else if (body.status==='enable') c.autoKick.push({usuarioId:body.usuarioId,alvoId:body.alvoId,active:true});
      else fail(404,'Regra de auto-kick não encontrada.');
    });
  }
  function autorizarRank(guildId, guild) {
    if (guild.id !== guildId || !['owner','admin'].includes(guild.dashboardAccess?.kind)) fail(403,'Somente donos e administradores podem gerenciar o ranking.');
  }
  function validarRank(guildId, guild, body) {
    autorizarRank(guildId,guild);
    if (body?.action === 'add' || body?.action === 'remove') {
      objeto(body,['action','nick']);
      if (typeof body.nick !== 'string' || !body.nick.trim() || body.nick.trim().length > 64 || /[,\x00-\x1f\x7f]/.test(body.nick)) fail(400,'Informe o nick exato de um jogador PUBG PC (até 64 caracteres).');
    } else if (body?.action === 'prepareReset') objeto(body,['action']);
    else if (body?.action === 'reset') {
      objeto(body,['action','confirmation']);
      if (typeof body.confirmation !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.confirmation)) fail(400,'Confirmação de limpeza inválida.');
    } else fail(400,'Ação de ranking inválida.');
  }
  async function prepararRankReset(guildId,guild) {
    autorizarRank(guildId,guild);
    const {pubgRank} = await config.getGuildConfig(guildId);
    if (!pubgRank.length) fail(409,'O ranking já está vazio.');
    return {count:pubgRank.length,digest:rankDigest(pubgRank),pubgRank:rankPublico(pubgRank)};
  }
  async function consultarRankJogador(nick) {
    if (!apiKey?.trim()) fail(503,'A chave PUBG_API_KEY não está configurada.');
    let jogador;
    try { jogador = await buscarJogador(nick.trim(),apiKey); }
    catch (e) {
      if (e.status === 404) fail(404,'Jogador não encontrado no PUBG PC.');
      if (e.status === 429) fail(429,'Limite de consultas do PUBG atingido. Tente novamente mais tarde.');
      fail(502,'Não foi possível consultar o PUBG agora. Tente novamente.');
    }
    if (!jogador) fail(404,'Jogador não encontrado no PUBG PC.');
    const nome = jogador.attributes?.name, accountId = jogador.id;
    if (typeof nome !== 'string' || !nome.trim() || nome.length > 64 || /[,\x00-\x1f\x7f]/.test(nome) || typeof accountId !== 'string' || !accountId.trim() || accountId.length > 128) fail(502,'O PUBG retornou um jogador inválido.');
    return {nick:nome,accountId};
  }
  async function salvarRank(guildId,guild,body,actorId,jogador,digest) {
    validarRank(guildId,guild,body);
    const {config:salva} = await config.updateGuildConfigAtomic(guildId,c=>{
      const lista = c.pubgRank;
      if (body.action === 'add') {
        if (!jogador || !idValido(actorId)) fail(400,'Jogador inválido.');
        if (lista.some(j=>j.accountId===jogador.accountId || j.nick.toLowerCase()===jogador.nick.toLowerCase())) fail(409,'Este jogador já está cadastrado no ranking.');
        if (lista.length >= RANK_LIMIT) fail(409,`O ranking atingiu o limite de ${RANK_LIMIT} jogadores.`);
        lista.push({...jogador,addedAt:new Date().toISOString(),addedBy:actorId});
      } else if (body.action === 'remove') {
        const i = lista.findIndex(j=>j.nick.toLowerCase()===body.nick.trim().toLowerCase());
        if (i<0) fail(404,'Jogador não cadastrado no ranking.');
        lista.splice(i,1);
      } else if (body.action === 'reset') {
        if (!digest || digest!==rankDigest(lista)) fail(409,'O ranking mudou desde a confirmação. Atualize a lista e confirme novamente.');
        c.pubgRank=[];
      } else fail(400,'Ação de ranking inválida.');
    });
    return rankPublico(salva.pubgRank);
  }
  return { ler,salvar,validarSay,autorizarAutoKick,regrasAutoKick,validarAutoKick,salvarAutoKick,autorizarRank,validarRank,prepararRankReset,consultarRankJogador,salvarRank };

}
module.exports = { criarSettings, permissoes, podeCargo, P };
