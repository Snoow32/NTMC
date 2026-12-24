const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const { criarDiscord, HttpError, idValido, nonce } = require('./discord');
const { criarSettings } = require('./settings');
const MAX_SESSIONS = 256;
const LOGIN_TTL = 600000;
const SESSION_TTL = 3600000;
const MAX_BODY = 8192;
const MAX_SAY_BODY = 16384;
const SAY_COOLDOWN = 5000;
const RANK_CONFIRM_TTL = 60000;
const MAX_SAY_COOLDOWNS = 256;
const JPEG_MAGIC = Buffer.from([0xff,0xd8,0xff]);
function carregarLogo(file) {
  // Apenas um arquivo conhecido, sem exposição da pasta assets ou caminho do cliente.
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return null;
    const data = fs.readFileSync(file);
    return data.length > 5 && data.length <= 8 * 1024 * 1024 && data.subarray(0,3).equals(JPEG_MAGIC) && data.at(-2) === 0xff && data.at(-1) === 0xd9 ? data : null;
  } catch { return null; }
}
function ambiente(env = process.env) {
  const clientId = env.CLIENT_ID?.trim(), clientSecret = env.DISCORD_CLIENT_SECRET?.trim(), botToken = env.DISCORD_TOKEN?.trim();
  if (!idValido(clientId) || !clientSecret || !botToken || /\s/.test(botToken) || /\s/.test(clientSecret)) throw new Error('Configure CLIENT_ID, DISCORD_CLIENT_SECRET e DISCORD_TOKEN no .env.');
  const port = Number(env.DASHBOARD_PORT || 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('DASHBOARD_PORT inválida. Use uma porta entre 1024 e 65535.');
  let url;
  try { url = new URL(env.DASHBOARD_ORIGIN || `http://localhost:${port}`); } catch { throw new Error('DASHBOARD_ORIGIN inválida.'); }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname) && Number(url.port || 80) === port))) {
    throw new Error('Use HTTP apenas em localhost na porta configurada; para domínio público, use HTTPS com proxy reverso.');
  }
  return { clientId,clientSecret,botToken,port,origin:url.origin,redirectUri:url.origin+'/auth/discord/callback',secure:url.protocol==='https:',host:url.host };
}
function igual(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}
function criarDashboard({ conf, discord, settings, agora=Date.now, logger=console, logoPath=path.resolve(__dirname,'../assets/ntmc/ntmc.jpg') }) {
  const sessions = new Map(), writes = new Set(), sayCooldowns = new Map();
  const cookieName = conf.secure ? '__Host-ntmc_dashboard' : 'ntmc_dashboard';
  let ativos=0, janela=agora(), logins=0;
  const assets = new Map([['/','index.html','text/html; charset=utf-8'],['/app.js','app.js','text/javascript; charset=utf-8'],['/style.css','style.css','text/css; charset=utf-8']].map(([route,file,type]) => [route,{data:fs.readFileSync(path.join(__dirname,'public',file)),type}]));
  const logo = carregarLogo(logoPath);
  if (logo) assets.set('/assets/ntmc/ntmc.jpg',{data:logo,type:'image/jpeg'});
  function cookie(res,id,ttl) {
    res.setHeader('Set-Cookie',`${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${conf.secure?'; Secure':''}`);
  }
  function limpar() {
    const now=agora();
    for (const [id,s] of sessions) if (s.expires <= now) sessions.delete(id);
    for (const [id,expires] of sayCooldowns) if (expires <= now) sayCooldowns.delete(id);
  }
  function sessao(req) {
    const matches = String(req.headers.cookie || '').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
    if (matches.length!==1) return {};
    const id=matches[0].slice(cookieName.length+1);
    if (!/^[A-Za-z0-9_-]{43}$/.test(id)) return {};
    const session=sessions.get(id);
    if (!session || session.expires<=agora()) { sessions.delete(id); return {}; }
    return {id,session};
  }
  function atual(auth) {
    if (!auth.session?.user || sessions.get(auth.id)!==auth.session || auth.session.expires<=agora()) throw new HttpError(401,'Entre novamente com o Discord.');
    return auth.session;
  }
  function guardar(session) {
    limpar();
    if (sessions.size>=MAX_SESSIONS) throw new HttpError(503,'Limite de sessões atingido. Tente novamente mais tarde.');
    const id=nonce(); sessions.set(id,session); return id;
  }
  function headers(res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://cdn.discordapp.com; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
    if (conf.secure) res.setHeader('Strict-Transport-Security','max-age=86400');
  }
  function json(res,code,data) { if (res.destroyed) return; res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data)); }
  function redirect(res,location) { res.writeHead(303,{Location:location}); res.end(); }
  function csrf(req,s) {
    if (req.headers.origin!==conf.origin || !igual(req.headers['x-csrf-token'],s.csrf)) throw new HttpError(403,'Solicitação não autorizada. Atualize a página.');
  }
  async function body(req,limit=MAX_BODY) {
    if (String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json') throw new HttpError(415,'Envie JSON.');
    if (Number(req.headers['content-length'])>limit) throw new HttpError(413,'Dados excedem o limite.');
    let total=0;const chunks=[];
    for await(const chunk of req.iterator({destroyOnReturn:false})) {
      total+=chunk.length;
      if(total>limit) { req.resume(); throw new HttpError(413,'Dados excedem o limite.'); }
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400,'JSON inválido.'); }
  }
  async function validarUsuario(auth) {
    const s=atual(auth);
    const user=await discord.usuario(s.token);
    if(user.id!==s.user.id) {sessions.delete(auth.id);throw new HttpError(401,'Sessão inválida.');}
    atual(auth);return s;
  }
  async function handler(req,res) {
    headers(res);
    if (req.headers.host!==conf.host) return json(res,400,{error:'Endereço do painel inválido.'});
    if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.length>4096) return json(res,400,{error:'Endereço inválido.'});
    let url;
    try {url=new URL(req.url,conf.origin);}catch{return json(res,400,{error:'Endereço inválido.'});}
    if(url.origin!==conf.origin) return json(res,400,{error:'Endereço inválido.'});
    const route=url.pathname, method=req.method;
    if(method==='GET'&&assets.has(route)) {const a=assets.get(route);res.writeHead(200,{'Content-Type':a.type});return res.end(a.data);}
    if(method==='GET'&&route==='/assets/ntmc/ntmc.jpg') return json(res,404,{error:'Logo não encontrada.'});
    if (ativos>=24) return json(res,503,{error:'Painel ocupado. Tente novamente.'});
    ativos++;
    let auth;
    try {
      auth=sessao(req);
      if(method==='GET'&&route==='/auth/discord') {
        if(auth.session?.user) return redirect(res,'/');
        if(agora()-janela>=60000){janela=agora();logins=0;}
        if(++logins>30) throw new HttpError(429,'Muitas tentativas de login. Aguarde um minuto.');
        if(auth.id)sessions.delete(auth.id);
        const state=nonce(), verifier=nonce(), id=guardar({state,verifier,expires:agora()+LOGIN_TTL});
        cookie(res,id,LOGIN_TTL/1000);
        return redirect(res,discord.urlLogin(state,verifier));
      }
      if(method==='GET'&&route==='/auth/discord/callback') {
        const s=auth.session, state=url.searchParams.get('state'), code=url.searchParams.get('code'), iss=url.searchParams.get('iss');
        if(!s?.state||!igual(s.state,state)||(iss&&iss!=='https://discord.com')) throw new HttpError(400,'Login inválido ou expirado. Volte ao painel e tente novamente.');
        sessions.delete(auth.id);cookie(res,'',0); // state de uso único, inclusive em falhas
        if(url.searchParams.has('error')) return redirect(res,'/?login=cancelado');
        if(!code||code.length>2048) throw new HttpError(400,'Código de autorização inválido.');
        const token=await discord.trocar(code,s.verifier);
        const user=await discord.usuario(token.token);
        const expires=Math.min(token.expires,agora()+SESSION_TTL);
        if(expires<=agora()) throw new HttpError(401,'Autorização expirada.');
        const id=guardar({user,token:token.token,csrf:nonce(),expires,rateStart:agora(),rate:0});
        cookie(res,id,Math.ceil((expires-agora())/1000));
        return redirect(res,'/');
      }
      if(method==='GET'&&route==='/api/me') {
        if(!auth.session?.user) return json(res,200,{user:null});
        const s=atual(auth);return json(res,200,{user:s.user,csrf:s.csrf});
      }
      const s=atual(auth);
      if(method==='POST'&&route==='/api/logout') {csrf(req,s);sessions.delete(auth.id);cookie(res,'',0);return json(res,200,{ok:true});}
      if(agora()-s.rateStart>=60000){s.rateStart=agora();s.rate=0;}
      if(++s.rate>60) throw new HttpError(429,'Muitas consultas. Aguarde um minuto.');
      if(method==='GET'&&route==='/api/guilds') {
        await validarUsuario(auth);
        const guilds=await discord.servidores(s.token,s.user.id);atual(auth);return json(res,200,{guilds});
      }
      const match=/^\/api\/guilds\/([1-9]\d{16,19})(?:\/([A-Za-z]+))?$/.exec(route);
      const say=method==='POST'&&match?.[2]==='say';
      const autoKick=match?.[2]==='autoKick'&&['GET','PATCH'].includes(method);
      const members=method==='GET'&&match?.[2]==='members';
      if(!match||!idValido(match[1])||!((method==='GET'&&!match[2])||(method==='PATCH'&&match[2])||say||autoKick||members)) throw new HttpError(404,'Rota não encontrada.');
      const guildId=match[1], section=match[2];
      let data;
      if(method==='PATCH'||say) {csrf(req,s);data=await body(req,say?MAX_SAY_BODY:MAX_BODY);}
      await validarUsuario(auth);
      const guild=await discord.guild(s.token,guildId,s.user.id);
      if(say&&!['owner','admin'].includes(guild.dashboardAccess?.kind)) throw new HttpError(403,'Somente donos e administradores podem enviar mensagens como NTMC.');
      if(autoKick||members){
        settings.autorizarAutoKick(guildId,guild);
        if(members){
          const result=await discord.buscarMembros(guildId,url.searchParams.get('q'));
          const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
          settings.autorizarAutoKick(guildId,autorizado);
          return json(res,200,{members:result});
        }
        if(method==='GET'){
          const raw=url.searchParams.get('page')??'1';
          if(!/^\d{1,8}$/.test(raw)||Number(raw)<1)throw new HttpError(400,'Página inválida.');
          const result=await settings.regrasAutoKick(guildId,guild,Number(raw));
          const ids=[...new Set(result.rules.flatMap(r=>[r.usuarioId,r.alvoId]))];
          const names=new Map();let next=0;
          // Limita a resolução de nomes a seis pares por página, três consultas simultâneas.
          await Promise.all(Array.from({length:Math.min(3,ids.length)},async()=>{
            while(next<ids.length){const id=ids[next++];try{names.set(id,await discord.membro(guildId,id));}catch(e){if(!(e instanceof HttpError))throw e;}}
          }));
          const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
          settings.autorizarAutoKick(guildId,autorizado);
          return json(res,200,{...result,rules:result.rules.map(r=>({...r,usuario:names.get(r.usuarioId)??null,alvo:names.get(r.alvoId)??null}))});
        }
        settings.validarAutoKick(guildId,guild,data);
        if(writes.has(guildId))throw new HttpError(409,'Há outra alteração neste servidor. Tente novamente.');
        writes.add(guildId);
        try{
          if(data.status==='enable'){
            try{await Promise.all([discord.membro(guildId,data.usuarioId),discord.membro(guildId,data.alvoId)]);}
            catch(e){if(e.status===403)throw new HttpError(400,'Os dois membros precisam pertencer a este servidor.');throw e;}
          }
          const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
          await settings.salvarAutoKick(guildId,autorizado,data);
          return json(res,200,{ok:true});
        }finally{writes.delete(guildId);}
      }
      if(section==='rank'&&method==='PATCH'){
        settings.validarRank(guildId,guild,data);
        if(writes.has(guildId))throw new HttpError(409,'Há outra alteração neste servidor. Tente novamente.');
        writes.add(guildId);
        try{
          const jogador=data.action==='add'?await settings.consultarRankJogador(data.nick):null;
          const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
          settings.autorizarRank(guildId,autorizado);
          if(data.action==='prepareReset'){
            const snapshot=await settings.prepararRankReset(guildId,autorizado);atual(auth);
            const confirmation=nonce();
            s.rankConfirmation={guildId,confirmation,digest:snapshot.digest,expires:agora()+RANK_CONFIRM_TTL};
            return json(res,200,{confirmation,count:snapshot.count,expiresIn:60,pubgRank:snapshot.pubgRank});
          }
          let digest;
          if(data.action==='reset'){
            const pending=s.rankConfirmation;
            if(!pending||pending.guildId!==guildId||pending.expires<=agora()||!igual(pending.confirmation,data.confirmation))throw new HttpError(409,'Confirmação ausente, inválida ou expirada. Clique em Limpar ranking novamente.');
            delete s.rankConfirmation;
            digest=pending.digest;
          }
          const pubgRank=await settings.salvarRank(guildId,autorizado,data,s.user.id,jogador,digest);
          return json(res,200,{ok:true,pubgRank});
        }finally{writes.delete(guildId);}
      }
      const resources=await discord.recursos(guild);
      atual(auth);
      if(method==='GET') {
        const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
        return json(res,200,await settings.ler(guildId,{...resources,guild:autorizado,roles:autorizado.roles}));
      }
      if(writes.has(guildId)) throw new HttpError(409,'Há outra alteração neste servidor. Tente novamente.');
      writes.add(guildId);
      try {
        // Revalida a autorizacao e usa os cargos atuais antes da escrita.
        const autorizado=await discord.guild(s.token,guildId,s.user.id);atual(auth);
        const r={...resources,guild:autorizado,roles:autorizado.roles};
        if(say){
          const message=await settings.validarSay(guildId,data,r);
          atual(auth);
          limpar();
          if(sayCooldowns.has(guildId)) throw new HttpError(429,'Aguarde 5 segundos entre envios neste servidor.');
          if(sayCooldowns.size>=MAX_SAY_COOLDOWNS) throw new HttpError(503,'Limite de envios atingido. Tente novamente em instantes.');
          sayCooldowns.set(guildId,agora()+SAY_COOLDOWN);
          const messageId=await discord.enviarMensagem(message.channelId,message.content);
          return json(res,200,{ok:true,messageId});
        }
        await settings.salvar(guildId,section,data,r);
        return json(res,200,{ok:true});
      } finally {writes.delete(guildId);}
    } catch(e) {
      if(e.status===401&&auth?.id){sessions.delete(auth.id);cookie(res,'',0);}
      if(!(e instanceof HttpError))logger.warn?.('[dashboard] Falha interna durante a solicitação.');
      if(!res.headersSent&&!res.destroyed){
        if(e.status===413)res.setHeader('Connection','close');
        json(res,e instanceof HttpError?e.status:500,{error:e instanceof HttpError?e.message:'Não foi possível concluir a solicitação.'});
      }
    } finally {ativos--;}
  }
  const server=http.createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},(req,res)=>{void handler(req,res);});
  server.maxConnections=100;server.keepAliveTimeout=5000;
  const timer=setInterval(limpar,60000);timer.unref();
  server.on('close',()=>{clearInterval(timer);sessions.clear();sayCooldowns.clear();});
  return server;
}
function iniciar() {
  const root=path.resolve(__dirname,'..');process.chdir(root);
  require('../utils/runtimeConfig').carregarAmbiente(root);
  const conf=ambiente();
  const db=require('../database/database');
  const config=require('../database/configManager');
  const statusStore=require('../database/botStatusStore').criarStatusStore(db);
  const server=criarDashboard({conf,discord:criarDiscord(conf),settings:criarSettings({config,statusStore})});
  server.on('error',()=>{console.error('[dashboard] Não foi possível iniciar o servidor. Confira a porta.');if(db.open)db.close();process.exitCode=1;});
  let parando=false;
  function parar(){if(parando)return;parando=true;server.close(()=>{if(db.open)db.close();console.log('[dashboard] Encerrado.');});server.closeIdleConnections();const timer=setTimeout(()=>{server.closeAllConnections();process.exit(1);},15000);timer.unref();}
  process.once('SIGINT',parar);process.once('SIGTERM',parar);
  server.listen(conf.port,'127.0.0.1',()=>console.log(`[dashboard] Acesse ${conf.origin} (callback: ${conf.redirectUri})`));
}
if(require.main===module){try{iniciar();}catch(e){console.error('[dashboard] Não foi possível iniciar. Confira o .env, a porta e o SQLite.');process.exitCode=1;}}
module.exports={ambiente,criarDashboard};
