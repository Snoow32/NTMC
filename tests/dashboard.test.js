const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Module=require('node:module');
const {once}=require('node:events');
const http=require('node:http');
const {ambiente,criarDashboard}=require('../dashboard/server');
const {criarDiscord,HttpError,challenge}=require('../dashboard/discord');
const {criarSettings,permissoes,podeCargo,P}=require('../dashboard/settings');
const {criarStatusStore}=require('../database/botStatusStore');
const {buscarJogadorPubg}=require('../services/pubgApi');
const {randomUUID}=require('node:crypto');
const ID=n=>String(100000000000000000n+BigInt(n));
const USER=ID(1), OTHER=ID(2), BOT=ID(3), G=ID(10), G2=ID(11), G3=ID(12), G4=ID(13), C=ID(20), C2=ID(21), FOREIGN=ID(22), VOICE=ID(23), ROLE=ID(30), HIGH=ID(31), BOTROLE=ID(32), MANAGED=ID(33), ADMIN=ID(34), MANAGER=ID(35);
const secret='oauth-client-secret', token='private-bot-token', access='private-user-access';
const confEnv={CLIENT_ID:BOT,DISCORD_CLIENT_SECRET:secret,DISCORD_TOKEN:token};
const flags=P.view|P.send|P.embed|P.audit|P.roles;
function role(id,position,permissions=0n,managed=false){return{id,position,permissions:String(permissions),managed,name:'Cargo '+id.slice(-2)};}
function guild(id=G,owner_id=USER){return{id,owner_id,name:'NTMC '+id.slice(-2),icon:null,roles:[role(id,0,flags),role(ROLE,1),role(HIGH,5),role(BOTROLE,4,0n,true),role(MANAGED,2,0n,true),role(ADMIN,2,P.admin),role(MANAGER,3,32n)]};}
function channel(id=C,guild_id=G,type=0,permission_overwrites=[]){return{id,guild_id,type,permission_overwrites,name:'canal-'+id.slice(-2)};}
function resources(g=guild()){return{guild:g,channels:[channel(),channel(C2),channel(VOICE,G,2)],roles:g.roles,member:{user:{id:BOT},roles:[BOTROLE]},botId:BOT};}
function realDB(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ntmc-dashboard-')),file=path.join(dir,'test.db');
  let Better;try{Better=require('better-sqlite3');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
  const all=[];
  function conectar(){
    const db=Better?new Better(file):new(require('node:sqlite').DatabaseSync)(file);
    all.push(db);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');db.exec(fs.readFileSync(path.join(__dirname,'../database/schema.sql'),'utf8'));
    const facade=Better?db:{prepare:sql=>db.prepare(sql),get inTransaction(){return db.isTransaction;},transaction(fn){const tx=mode=>(...args)=>{db.exec('BEGIN '+mode);try{const r=fn(...args);db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};const run=tx('DEFERRED');run.immediate=tx('IMMEDIATE');return run;}};
    const filename=require.resolve('../database/configManager');const mod=new Module(filename,module);mod.filename=filename;mod.paths=module.paths;
    const original=mod.require.bind(mod);mod.require=id=>id==='./database'?facade:original(id);mod._compile(fs.readFileSync(filename,'utf8'),filename);
    return{db,config:mod.exports,statusStore:criarStatusStore(db)};
  }
  t.after(()=>{for(const db of all)db.close();fs.rmSync(dir,{recursive:true,force:true});});return{...conectar(),conectar};
}
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json',...headers}});
async function fixture(t,options={}){
  const b=realDB(t);const other=b.conectar();const conf=ambiente(confEnv);const logs=[],calls=[];let now=Date.now();
  const state={guilds:new Map([[G,guild()],[G2,guild(G2,OTHER)],[G3,guild(G3,USER)]]),members:new Map([[G,{user:{id:USER},roles:[]}],[G2,{user:{id:USER},roles:[]}],[G3,{user:{id:USER},roles:[]}]]),channels:[channel(),channel(C2),channel(VOICE,G,2),channel(FOREIGN,G2)],accessOK:true,botIdentity:BOT,oauthGuilds:[{id:G,owner:true},{id:G2,owner:false,permissions:'8'},{id:G3,owner:true},{id:G4,owner:true}],botAvailable:new Set([G,G2,G3]),rate:false,tokenScopes:'identify guilds',expire:3600};
  // G3 simula transferência de propriedade entre a lista OAuth e a consulta do bot.
  state.guilds.get(G3).owner_id=OTHER;
  state.extraMembers=new Map();
  const fakeFetch=async(url,opts)=>{
    calls.push({url,opts});const u=new URL(url);assert.equal(u.origin,'https://discord.com');assert.equal(opts.redirect,'error');const route=u.pathname.slice('/api/v10'.length);
    if(state.rate)return json({},429,{'retry-after':'2'});
    if(route==='/oauth2/token'){assert.equal(opts.body.get('client_secret'),secret);assert.equal(opts.body.get('grant_type'),'authorization_code');assert.ok(opts.body.get('code_verifier'));return json({access_token:access,token_type:'Bearer',scope:state.tokenScopes,expires_in:state.expire});}
    const isBot=opts.headers.Authorization===`Bot ${token}`;
    if(isBot&&route==='/users/@me')return json({id:state.botIdentity,bot:true});
    if(!isBot){assert.equal(opts.headers.Authorization,`Bearer ${access}`);if(!state.accessOK)return json({},401);if(route==='/users/@me')return json({id:USER,username:'Snoow',global_name:'Snoow',avatar:null});if(route==='/users/@me/guilds')return json(state.oauthGuilds);}
    const send=/^\/channels\/(\d+)\/messages$/.exec(route);
    if(send&&isBot){
      assert.equal(opts.method,'POST');assert.equal(opts.headers['Content-Type'],'application/json');
      const payload=JSON.parse(opts.body);
      await state.onSend?.(payload,send[1]);
      if(state.sendError)throw Error('simulated network error');
      if(state.sendStatus)return json({error:secret},state.sendStatus);
      return json({id:ID(200),channel_id:send[1],author:{id:BOT},content:payload.content});
    }
    const m=/^\/guilds\/(\d+)(.*)$/.exec(route);if(isBot&&m){if(!state.botAvailable.has(m[1]))return json({},403);const g=state.guilds.get(m[1]);if(!g)return json({},404);if(m[2]==='')return json(g);if(m[2]==='/channels'){await state.onChannels?.();return json(state.channels.filter(c=>c.guild_id===g.id));}if(m[2]===`/members/${BOT}`)return json({user:{id:BOT},roles:[BOTROLE]});if(m[2]===`/members/${USER}`)return state.members.has(m[1])?json({...state.members.get(m[1]),user:{username:'Snoow',...state.members.get(m[1]).user}}):json({},404);
      if(m[2]==='/members/search'){
        await state.onSearch?.(m[1],u.searchParams.get('query'));
        const q=u.searchParams.get('query').toLowerCase();assert.equal(u.searchParams.get('limit'),'20');
        return json([...state.extraMembers.entries()].filter(([key,member])=>key.startsWith(m[1]+':')&&[member.user.username,member.nick].some(n=>n?.toLowerCase().startsWith(q))).map(([,member])=>member).slice(0,20));
      }
      if(/^\/members\/\d+$/.test(m[2])){const id=m[2].slice(9);await state.onMemberLookup?.(m[1],id);const member=state.extraMembers.get(m[1]+':'+id);return member?json(member):json({},404);}}
    throw Error('Unexpected Discord request');
  };
  state.pubgPlayers=new Map();state.pubgCalls=[];
  const pubgKey=options.pubgKey??('test-'+randomUUID());
  const discord={};const settings=criarSettings({...b,apiKey:pubgKey,buscarJogador:(nick,key)=>buscarJogadorPubg(nick,key,async(url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,'https://api.pubg.com');assert.equal(u.pathname,'/shards/steam/players');assert.equal(opts.headers.Authorization,'Bearer '+pubgKey);
    const name=u.searchParams.get('filter[playerNames]');state.pubgCalls.push(name);await state.onPubg?.(name);
    if(state.pubgError)return json({error:pubgKey},state.pubgError);
    return json({data:state.pubgPlayers.has(name)?[state.pubgPlayers.get(name)]:[]});
  })});
  const server=criarDashboard({conf,discord,settings,agora:()=>now,logger:{warn:m=>logs.push(m)},...(options.logoPath?{logoPath:options.logoPath}:{})});server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;Object.assign(conf,{origin,host:new URL(origin).host,redirectUri:origin+'/auth/discord/callback'});Object.assign(discord,criarDiscord(conf,fakeFetch,()=>now));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const req=(route,{cookie,csrf,method='GET',body,headers={},...rest}={})=>fetch(origin+route,{redirect:'manual',method,headers:{...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf,Origin:origin}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),...rest});
  const firstCookie=r=>r.headers.get('set-cookie')?.split(';')[0];
  async function login(){const start=await req('/auth/discord');assert.equal(start.status,303);const pending=firstCookie(start);const loginUrl=new URL(start.headers.get('location'));const st=loginUrl.searchParams.get('state');const callback=await req('/auth/discord/callback?code=abc&state='+encodeURIComponent(st)+'&iss=https%3A%2F%2Fdiscord.com',{cookie:pending});assert.equal(callback.status,303,await callback.clone().text());const cookie=firstCookie(callback);const me=await (await req('/api/me',{cookie})).json();return{cookie,csrf:me.csrf,me,pending,st,loginUrl};}
  return {...b,other,origin,req,login,firstCookie,state,calls,logs,conf,discord,settings,advance:n=>now+=n};
}

test('ambiente exige credenciais e recusa HTTP público, redirect malformado e porta inválida',()=>{
  assert.throws(()=>ambiente({}),/Configure/);assert.throws(()=>ambiente({...confEnv,DASHBOARD_ORIGIN:'http://example.com:3000'}),/HTTPS/);assert.throws(()=>ambiente({...confEnv,DASHBOARD_ORIGIN:'http://localhost:3001'}));assert.throws(()=>ambiente({...confEnv,DASHBOARD_PORT:'abc'}));assert.throws(()=>ambiente({...confEnv,DASHBOARD_ORIGIN:'https://example.com/path'}));
  assert.equal(ambiente(confEnv).redirectUri,'http://localhost:3000/auth/discord/callback');assert.equal(ambiente({...confEnv,DASHBOARD_ORIGIN:'https://ntmc.example'}).secure,true);
});
test('página estática e assets possuem CSP, sem credenciais, e nenhum acesso a .env ou banco',async t=>{
  const a=await fixture(t);const r=await a.req('/');assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.match(await r.text(),/Entrar com Discord/);
  for(const route of ['/.env','/database/bot.db','/dashboard/server.js'])assert.notEqual((await a.req(route)).status,200);
  assert.equal((await a.req('/app.js')).status,200);assert.equal((await a.req('/style.css')).status,200);assert.equal(a.calls.length,0);
});
test('bloqueia Host externo (DNS rebinding)',async t=>{const a=await fixture(t);const status=await new Promise((resolve,reject)=>{const req=http.get(a.origin,{headers:{Host:'malicioso.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);});assert.equal(status,400);});
test('login usa OAuth2 code, scopes mínimos, state de uso único e PKCE S256',async t=>{
  const a=await fixture(t);const x=await a.login();assert.equal(x.loginUrl.origin,'https://discord.com');assert.equal(x.loginUrl.searchParams.get('scope'),'identify guilds');assert.equal(x.loginUrl.searchParams.get('response_type'),'code');assert.equal(x.loginUrl.searchParams.get('redirect_uri'),a.conf.redirectUri);assert.equal(x.loginUrl.searchParams.get('code_challenge_method'),'S256');const request=a.calls.find(c=>c.url.endsWith('/oauth2/token'));assert.equal(x.loginUrl.searchParams.get('code_challenge'),challenge(request.opts.body.get('code_verifier')));assert.notEqual(x.cookie,x.pending);assert.equal(x.me.user.id,USER);assert.ok(x.csrf);assert.doesNotMatch(JSON.stringify(x.me),/private-user-access|private-bot-token|oauth-client-secret/);assert.equal((await a.req('/auth/discord/callback?code=replay&state='+x.st,{cookie:x.pending})).status,400);
});
test('cookies da sessão são HttpOnly, SameSite=Lax e a sessão não expõe tokens',async t=>{const a=await fixture(t);const r=await a.req('/auth/discord');assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.match(r.headers.get('set-cookie'),/SameSite=Lax/);assert.match(r.headers.get('set-cookie'),/Max-Age=600/);assert.doesNotMatch(r.headers.get('location'),/oauth-client-secret|private-bot-token/);});
test('callback sem cookie, state incorreto ou emissor inesperado não troca código',async t=>{const a=await fixture(t);const start=await a.req('/auth/discord');const cookie=a.firstCookie(start),state=new URL(start.headers.get('location')).searchParams.get('state');assert.equal((await a.req('/auth/discord/callback?code=x&state='+state)).status,400);assert.equal((await a.req('/auth/discord/callback?code=x&state=wrong',{cookie})).status,400);assert.equal((await a.req('/auth/discord/callback?code=x&state='+state+'&iss=https://other.example',{cookie})).status,400);assert.equal(a.calls.length,0);});
test('login pendente expira em dez minutos',async t=>{const a=await fixture(t);const start=await a.req('/auth/discord');const cookie=a.firstCookie(start),state=new URL(start.headers.get('location')).searchParams.get('state');a.advance(600001);assert.equal((await a.req('/auth/discord/callback?code=x&state='+state,{cookie})).status,400);assert.equal(a.calls.length,0);});
test('nega OAuth sem os dois escopos e não cria sessão',async t=>{const a=await fixture(t);a.state.tokenScopes='identify';const start=await a.req('/auth/discord');const cookie=a.firstCookie(start),state=new URL(start.headers.get('location')).searchParams.get('state');const r=await a.req('/auth/discord/callback?code=x&state='+state,{cookie});assert.equal(r.status,401);assert.deepEqual(await(await a.req('/api/me',{cookie})).json(),{user:null});});
test('sem autenticação, não lê nem escreve configurações',async t=>{const a=await fixture(t);for(const route of ['/api/guilds','/api/guilds/'+G])assert.equal((await a.req(route)).status,401);assert.equal((await a.req('/api/guilds/'+G+'/welcome',{method:'PATCH',body:{channelId:C}})).status,401);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);});
test('lista rejeita permissões OAuth desatualizadas, servidor transferido e servidor sem NTMC',async t=>{const a=await fixture(t);const {cookie}=await a.login();const r=await a.req('/api/guilds',{cookie});assert.equal(r.status,200);assert.deepEqual((await r.json()).guilds.map(g=>g.id),[G]);assert.ok(a.calls.some(c=>c.url.endsWith('/guilds/'+G2+'/members/'+USER)));});
test('ID direto de guild alheia ou sem bot é recusado no backend',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();for(const id of [G2,G3,G4]){assert.equal((await a.req('/api/guilds/'+id,{cookie})).status,403);assert.equal((await a.req('/api/guilds/'+id+'/welcome',{cookie,csrf,method:'PATCH',body:{channelId:C}})).status,403);}assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);});
test('token do bot e client ID de aplicações diferentes falham fechado',async t=>{const a=await fixture(t);a.state.botIdentity=OTHER;const {cookie}=await a.login();assert.equal((await a.req('/api/guilds',{cookie})).status,502);});
test('revogação OAuth é revalidada e elimina a sessão',async t=>{const a=await fixture(t);const {cookie}=await a.login();a.state.accessOK=false;assert.equal((await a.req('/api/guilds/'+G,{cookie})).status,401);assert.deepEqual(await(await a.req('/api/me',{cookie})).json(),{user:null});});
test('propriedade transferida após o primeiro acesso impede novas alterações',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();assert.equal((await a.req('/api/guilds/'+G,{cookie})).status,200);a.state.guilds.get(G).owner_id=OTHER;assert.equal((await a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body:{channelId:C}})).status,403);assert.equal((await a.config.getGuildConfig(G)).welcome.channelId,null);});
test('proteção CSRF exige token e origem exata',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();const patch={cookie,method:'PATCH',body:{channelId:C}};assert.equal((await a.req('/api/guilds/'+G+'/welcome',patch)).status,403);assert.equal((await a.req('/api/guilds/'+G+'/welcome',{...patch,csrf:'errado'})).status,403);assert.equal((await a.req('/api/guilds/'+G+'/welcome',{...patch,csrf,headers:{Origin:'https://malicioso.example'}})).status,403);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);});
test('sessão de login expira e logout invalida o cookie antigo',async t=>{const a=await fixture(t);let x=await a.login();assert.equal((await a.req('/api/logout',{cookie:x.cookie,method:'POST'})).status,403);assert.equal((await a.req('/api/logout',{cookie:x.cookie,csrf:x.csrf,method:'POST'})).status,200);assert.equal((await a.req('/api/guilds',{cookie:x.cookie})).status,401);x=await a.login();a.advance(3600001);assert.equal((await a.req('/api/guilds',{cookie:x.cookie})).status,401);});
test('consulta não retorna auto-kick, cursor de notícias ou detalhes internos do ranking',async t=>{const a=await fixture(t);await a.config.updateGuildConfig(G,{autoKick:[{usuarioId:'segredo',alvoId:'alvo',active:true}],pubgRank:[{nick:'Jogador',accountId:'privado',addedBy:'privado'}],pubgNews:{lastNewsId:'cursor'}});const {cookie}=await a.login();const r=await a.req('/api/guilds/'+G,{cookie});assert.equal(r.status,200);const result=await r.json();assert.equal(result.settings.pubgRank[0].nick,'Jogador');assert.equal(result.channels.length,2);assert.doesNotMatch(JSON.stringify(result),/autoKick|lastNewsId|segredo|privado|cursor/);});
test('grava boas-vindas no SQLite real e outra conexão lê imediatamente',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();await a.other.config.getGuildConfig(G);const r=await a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body:{channelId:C}});assert.equal(r.status,200);assert.equal((await a.other.config.getGuildConfig(G)).welcome.channelId,C);assert.equal((await a.other.config.getGuildConfig(G2)).welcome.channelId,null);});
test('recusa canal de outro servidor, canal de voz e valores desconhecidos',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();for(const body of [{channelId:FOREIGN},{channelId:VOICE},{channelId:1},{channelId:C,autoKick:[]},{channelId:C,__proto__:{invalido:true}}]){if(Object.getPrototypeOf(body)!==Object.prototype)continue;assert.equal((await a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body})).status,400);}assert.equal((await a.config.getGuildConfig(G)).welcome.channelId,null);});
test('recusa chaves prototype pollution, corpo inválido e tamanho excessivo',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();const req=(body,headers)=>a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body,headers});assert.equal((await req('{"channelId":null,"__proto__":{"polluted":true}}')).status,400);assert.equal((await req('{')).status,400);assert.equal((await req('a'.repeat(9000))).status,413);assert.equal((await req('{}',{'Content-Type':'text/plain'})).status,415);assert.equal({}.polluted,undefined);});
test('permissões do canal aplicam everyone, cargos e overwrite individual na ordem certa',()=>{const r=resources();const c=channel(C,G,0,[{id:G,type:0,deny:String(P.send),allow:'0'},{id:BOTROLE,type:0,deny:'0',allow:String(P.send)},{id:BOT,type:1,deny:String(P.send),allow:'0'}]);assert.equal(permissoes(r,c)&P.send,0n);assert.equal(permissoes(r,c)&P.view,P.view);r.roles.find(x=>x.id===BOTROLE).permissions='8';assert.equal(permissoes(r,c),-1n);});
test('recusa canal sem permissões de envio e notícias sem inserir links',async t=>{const a=await fixture(t);const r=resources();r.channels[0].permission_overwrites=[{id:BOT,type:1,allow:'0',deny:String(P.send)}];await assert.rejects(a.settings.salvar(G,'welcome',{channelId:C},r),/permissões/);r.channels[0].permission_overwrites=[{id:BOT,type:1,allow:'0',deny:String(P.embed)}];await assert.rejects(a.settings.salvar(G,'pubgNews',{channelId:C,active:true},r),/permissões/);});
test('auditLog valida limite de sete dias, booleano e permissão de auditoria',async t=>{const a=await fixture(t);const r=resources();for(const deleteAfter of [-1,604801,1.5,'10'])await assert.rejects(a.settings.salvar(G,'auditLog',{channelId:C,active:true,deleteAfter},r));await assert.rejects(a.settings.salvar(G,'auditLog',{channelId:C,active:'true',deleteAfter:10},r));await a.settings.salvar(G,'auditLog',{channelId:C,active:true,deleteAfter:604800},r);assert.equal((await a.other.config.getGuildConfig(G)).auditLog.deleteAfter,604800);r.roles[0].permissions=String(flags&~P.audit);await assert.rejects(a.settings.salvar(G,'auditLog',{channelId:C,active:true,deleteAfter:1},r),/Auditoria/);});
test('auto-role recusa cargo gerenciado, everyone, acima do bot, admin e inexistente',async t=>{const a=await fixture(t);const r=resources();for(const roleId of [MANAGED,HIGH,G,ADMIN,ID(99)])await assert.rejects(a.settings.salvar(G,'autoRoleUser',{active:true,roleId},r));assert.equal(podeCargo(r,r.roles.find(x=>x.id===ROLE)),true);await a.settings.salvar(G,'autoRoleUser',{active:true,roleId:ROLE},r);assert.deepEqual((await a.other.config.getGuildConfig(G)).autoRole.user,{active:true,roleId:ROLE});await a.settings.salvar(G,'autoRoleUser',{active:false,roleId:null},r);assert.deepEqual((await a.other.config.getGuildConfig(G)).autoRole.user,{active:false,roleId:ROLE});});
test('notícias preservam cursor em atualização idêntica e reiniciam baseline somente se mudança',async t=>{const a=await fixture(t);const r=resources();await a.config.updateGuildConfig(G,{pubgNews:{active:true,channelId:C,lastNewsId:'old'}});await a.settings.salvar(G,'pubgNews',{active:true,channelId:C},r);assert.equal((await a.other.config.getGuildConfig(G)).pubgNews.lastNewsId,'old');await a.settings.salvar(G,'pubgNews',{active:true,channelId:C2},r);assert.deepEqual((await a.other.config.getGuildConfig(G)).pubgNews,{active:true,channelId:C2,lastNewsId:null});});
test('status pode ativar, alterar e desativar sem tocar no registro de execução',async t=>{const a=await fixture(t);const run=a.statusStore.iniciar(100,'run');const r=resources();await a.settings.salvar(G,'status',{channelId:C},r);assert.equal(a.other.statusStore.canal(G),C);await a.settings.salvar(G,'status',{channelId:C2},r);assert.equal(a.other.statusStore.canal(G),C2);await a.settings.salvar(G,'status',{channelId:null},r);assert.equal(a.other.statusStore.canal(G),null);assert.equal(a.db.prepare('SELECT run_id FROM bot_status_runtime').get().run_id,run.runId);});
test('canais bloqueados usam mutação atômica, sem duplicar nem regravar auto-kick/ranking',async t=>{const a=await fixture(t);const r=resources();await a.config.updateGuildConfig(G,{autoKick:[{usuarioId:'u',alvoId:'a',active:true}],pubgRank:[{accountId:'p',nick:'Nick'}],blockChannels:[C2]});const before=await a.config.getGuildConfig(G);await a.settings.salvar(G,'blockChannels',{action:'add',channelId:C},r);await a.settings.salvar(G,'blockChannels',{action:'add',channelId:C},r);assert.deepEqual((await a.other.config.getGuildConfig(G)).blockChannels,[C2,C]);await a.settings.salvar(G,'blockChannels',{action:'remove',channelId:C2},r);const after=await a.config.getGuildConfig(G);assert.deepEqual(after.blockChannels,[C]);assert.deepEqual(after.autoKick,before.autoKick);assert.deepEqual(after.pubgRank,before.pubgRank);});
test('alteração de uma seção preserva as outras e não permite sobrescrever a lista autoKick nem rank por API',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();await a.other.config.updateGuildConfig(G,{welcome:{channelId:C2},auditLog:{active:true,channelId:C2,deleteAfter:10}});const patch=(section,body)=>a.req('/api/guilds/'+G+'/'+section,{cookie,csrf,method:'PATCH',body});assert.equal((await patch('music',{channelId:C})).status,200);assert.equal((await patch('autoKick',[])).status,400);assert.equal((await patch('pubgRank',[])).status,404);const c=await a.other.config.getGuildConfig(G);assert.equal(c.welcome.channelId,C2);assert.equal(c.auditLog.deleteAfter,10);assert.equal(c.music.channelId,C);});
test('HTTP 429 aplica pausa global e não tenta novamente durante Retry-After',async t=>{const a=await fixture(t);const {cookie}=await a.login();a.state.rate=true;assert.equal((await a.req('/api/guilds',{cookie})).status,503);const n=a.calls.length;a.state.rate=false;assert.equal((await a.req('/api/guilds',{cookie})).status,503);assert.equal(a.calls.length,n);a.advance(2100);assert.equal((await a.req('/api/guilds',{cookie})).status,200);});
test('erro Discord não retorna corpo remoto com segredo ao navegador',async t=>{const d=criarDiscord(ambiente(confEnv),async()=>json({error:secret},500));await assert.rejects(d.usuario(access),e=>e instanceof HttpError&&e.status===502&&!e.message.includes(secret));});
test('reconfirma acesso imediatamente antes de gravar, após buscar os canais',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();a.state.onChannels=()=>{a.state.guilds.get(G).owner_id=OTHER;};const r=await a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body:{channelId:C}});assert.equal(r.status,403);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);});
test('logout concorrente impede uma edição que ainda consultava o Discord',async t=>{const a=await fixture(t);const {cookie,csrf}=await a.login();let ready,release;const started=new Promise(r=>ready=r),wait=new Promise(r=>release=r);a.state.onChannels=async()=>{ready();await wait;};const update=a.req('/api/guilds/'+G+'/welcome',{cookie,csrf,method:'PATCH',body:{channelId:C}});await started;try{assert.equal((await a.req('/api/logout',{cookie,csrf,method:'POST'})).status,200);}finally{release();}assert.equal((await update).status,401);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);});
test('sessões independentes não aceitam CSRF de outra sessão',async t=>{const a=await fixture(t);const x=await a.login(),y=await a.login();assert.notEqual(x.cookie,y.cookie);assert.notEqual(x.csrf,y.csrf);assert.equal((await a.req('/api/guilds/'+G+'/status',{cookie:x.cookie,csrf:y.csrf,method:'PATCH',body:{channelId:C}})).status,403);assert.equal(a.statusStore.canal(G),null);});
test('HTTPS usa cookie Secure com prefixo __Host-',async t=>{const conf=ambiente({...confEnv,DASHBOARD_ORIGIN:'https://ntmc.example'});const d=criarDiscord(conf);const server=criarDashboard({conf,discord:d,settings:{}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const cookie=await new Promise((resolve,reject)=>{const q=http.get({host:'127.0.0.1',port:server.address().port,path:'/auth/discord',headers:{Host:'ntmc.example'}},r=>{r.resume();resolve(r.headers['set-cookie'][0]);});q.on('error',reject);});assert.match(cookie,/^__Host-ntmc_dashboard=/);assert.match(cookie,/; Secure/);assert.match(cookie,/Path=\//);});
test('resposta externa acima de 4 MiB é rejeitada',async()=>{const d=criarDiscord(ambiente(confEnv),async()=>json({text:'a'.repeat(4*1024*1024+1)}));await assert.rejects(d.usuario(access),e=>e.status===502&&/limite/.test(e.message));});
test('lista de servidores é paginada e não confia no campo owner isoladamente',async()=>{const base=Array.from({length:200},(_,i)=>({id:ID(100+i),owner:false}));const last=ID(299);const calls=[];const d=criarDiscord(ambiente(confEnv),async(url,opts)=>{const u=new URL(url);calls.push(u.pathname+u.search);if(u.pathname.endsWith('/users/@me/guilds'))return json(u.searchParams.has('after')?[{id:G,owner:true}]:base);if(u.pathname.endsWith('/users/@me'))return json({id:BOT,bot:true});if(u.pathname.endsWith('/guilds/'+G))return json(guild());throw Error('unexpected');});assert.deepEqual((await d.servidores(access,USER)).map(g=>g.id),[G]);assert.ok(calls.some(x=>x.includes('after='+last)));});


// Regressao da autorizacao ampliada (dono, Administrator ou Manage Guild).
function patchGuild(a,x,id,section,body){return a.req('/api/guilds/'+id+'/'+section,{cookie:x.cookie,csrf:x.csrf,method:'PATCH',body});}
function gerente(a,id=G2,permissions=32n){
  a.state.guilds.get(id).roles.find(r=>r.id===MANAGER).permissions=String(permissions);
  a.state.members.get(id).roles=[MANAGER];
  a.state.oauthGuilds.find(g=>g.id===id).permissions=String(permissions);
}
test('administrador não proprietário aparece na lista, lê e grava apenas seu servidor',async t=>{
  const a=await fixture(t);a.state.members.get(G2).roles=[ADMIN];const x=await a.login();
  const {guilds}=await(await a.req('/api/guilds',{cookie:x.cookie})).json();
  assert.deepEqual(guilds.map(g=>[g.id,g.access]),[[G,'owner'],[G2,'admin']]);
  const detail=await a.req('/api/guilds/'+G2,{cookie:x.cookie});assert.equal(detail.status,200);const data=await detail.json();assert.equal(data.guild.access,'admin');assert.doesNotMatch(JSON.stringify(data),/dashboardAccess|roleIds/);
  assert.equal((await patchGuild(a,x,G2,'welcome',{channelId:FOREIGN})).status,200);assert.equal((await a.other.config.getGuildConfig(G2)).welcome.channelId,FOREIGN);assert.equal((await a.other.config.getGuildConfig(G)).welcome.channelId,null);
});
test('Gerenciar Servidor sem Administrator autoriza o painel e configurações gerais',async t=>{
  const a=await fixture(t);gerente(a);const x=await a.login();
  const {guilds}=await(await a.req('/api/guilds',{cookie:x.cookie})).json();assert.deepEqual(guilds.map(g=>[g.id,g.access]),[[G,'owner'],[G2,'manager']]);
  const detail=await a.req('/api/guilds/'+G2,{cookie:x.cookie});assert.equal(detail.status,200);assert.equal((await detail.json()).guild.access,'manager');
  assert.equal((await patchGuild(a,x,G2,'status',{channelId:FOREIGN})).status,200);assert.equal(a.statusStore.canal(G2),FOREIGN);
});
test('permissões efetivas incluem everyone e flags altas sem perda de precisão',async t=>{
  const a=await fixture(t);const g=a.state.guilds.get(G2);const high=1n<<61n;g.roles[0].permissions=String(flags|32n|high);a.state.oauthGuilds[1].permissions=String(flags|32n|high);const x=await a.login();
  const list=await(await a.req('/api/guilds',{cookie:x.cookie})).json();assert.equal(list.guilds.find(g=>g.id===G2).access,'manager');
});
test('nome do cargo Admin e flags de outras permissões não concedem acesso',async t=>{
  const a=await fixture(t);const g=a.state.guilds.get(G2);const r=g.roles.find(r=>r.id===ROLE);r.name='Admin';r.permissions=String(P.roles|P.audit);a.state.members.get(G2).roles=[ROLE];a.state.oauthGuilds[1].permissions=String(P.roles|P.audit);const x=await a.login();
  assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,403);assert.deepEqual((await(await a.req('/api/guilds',{cookie:x.cookie})).json()).guilds.map(g=>g.id),[G]);
});
test('membro removido, pendente, em timeout ou resposta de identidade incorreta perde acesso',async t=>{
  const a=await fixture(t);gerente(a);const x=await a.login();const member=a.state.members.get(G2);const route='/api/guilds/'+G2;
  a.state.members.delete(G2);assert.equal((await a.req(route,{cookie:x.cookie})).status,403);
  for(const invalid of [{...member,pending:true},{...member,communication_disabled_until:new Date(Date.now()+3600000).toISOString()},{...member,user:{id:OTHER}}]){a.state.members.set(G2,invalid);assert.equal((await a.req(route,{cookie:x.cookie})).status,403);}
});
test('revogar cargo administrativo ou remover flag do cargo bloqueia leitura e escrita sem novo login',async t=>{
  const a=await fixture(t);a.state.members.get(G2).roles=[ADMIN];const x=await a.login();assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,200);
  a.state.members.get(G2).roles=[];assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,403);
  a.state.members.get(G2).roles=[ADMIN];a.state.guilds.get(G2).roles.find(r=>r.id===ADMIN).permissions='0';assert.equal((await patchGuild(a,x,G2,'welcome',{channelId:FOREIGN})).status,403);assert.equal((await a.config.getGuildConfig(G2)).welcome.channelId,null);
});
test('permissões malformadas não são convertidas em autorização',async t=>{
  const a=await fixture(t);gerente(a);const x=await a.login();a.state.guilds.get(G2).roles.find(r=>r.id===MANAGER).permissions='-1';assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,502);
  a.state.oauthGuilds[1].permissions='-1';assert.deepEqual((await(await a.req('/api/guilds',{cookie:x.cookie})).json()).guilds.map(g=>g.id),[G]);
});
test('revogação durante consulta de canais impede leitura e gravação subsequentes',async t=>{
  const a=await fixture(t);gerente(a);const x=await a.login();a.state.onChannels=()=>{a.state.members.get(G2).roles=[];};
  assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,403);a.state.members.get(G2).roles=[MANAGER];assert.equal((await patchGuild(a,x,G2,'welcome',{channelId:FOREIGN})).status,403);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);
});
test('gerente sem Gerenciar Cargos e Ver Registro de Auditoria não modifica essas seções',async t=>{
  const a=await fixture(t);a.state.guilds.get(G2).roles[0].permissions=String(P.view|P.send|P.embed);gerente(a);const x=await a.login();assert.equal((await patchGuild(a,x,G2,'autoRoleUser',{active:true,roleId:ROLE})).status,403);assert.equal((await patchGuild(a,x,G2,'auditLog',{active:true,channelId:FOREIGN,deleteAfter:5})).status,403);assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM guild_settings').get().n,0);
});
test('gerente com permissões adicionais configura auto-role e auditoria, mas não eleva privilégios',async t=>{
  const a=await fixture(t);const g=a.state.guilds.get(G2);g.roles[0].permissions=String(P.view|P.send|P.embed);g.roles.find(r=>r.id===BOTROLE).permissions=String(P.roles|P.audit);gerente(a,G2,32n|P.roles|P.audit);const x=await a.login();
  assert.equal((await patchGuild(a,x,G2,'auditLog',{active:true,channelId:FOREIGN,deleteAfter:5})).status,200);
  const ar=()=>patchGuild(a,x,G2,'autoRoleUser',{active:true,roleId:ROLE});assert.equal((await ar()).status,200);assert.equal((await a.other.config.getGuildConfig(G2)).autoRole.user.roleId,ROLE);
  g.roles.find(r=>r.id===ROLE).permissions='4';assert.equal((await ar()).status,403);g.roles.find(r=>r.id===ROLE).permissions='0';g.roles.find(r=>r.id===ROLE).position=3;assert.equal((await ar()).status,403);
});
test('administrador respeita hierarquia própria e proteção de cargos Administrator',async t=>{
  const a=await fixture(t);a.state.members.get(G2).roles=[ADMIN];const g=a.state.guilds.get(G2);const x=await a.login();
  assert.equal((await patchGuild(a,x,G2,'autoRoleUser',{active:true,roleId:ROLE})).status,200);
  g.roles.find(r=>r.id===ROLE).position=3;assert.equal((await patchGuild(a,x,G2,'autoRoleUser',{active:true,roleId:ROLE})).status,403);
  assert.equal((await patchGuild(a,x,G2,'autoRoleUser',{active:true,roleId:ADMIN})).status,400);
});
test('administrador de servidor sem NTMC instalado não ganha acesso por ID ou lista',async t=>{
  const a=await fixture(t);a.state.oauthGuilds[3].owner=false;a.state.oauthGuilds[3].permissions='8';const x=await a.login();assert.equal((await a.req('/api/guilds/'+G4,{cookie:x.cookie})).status,403);assert.deepEqual((await(await a.req('/api/guilds',{cookie:x.cookie})).json()).guilds.map(g=>g.id),[G]);
});
test('interface identifica os três tipos de acesso e não exige propriedade exclusiva',async t=>{
  const a=await fixture(t);const html=await(await a.req('/')).text(),js=await(await a.req('/app.js')).text();assert.match(html,/dono, administrador ou tem Gerenciar Servidor/);assert.match(html,/id="access-label"/);assert.doesNotMatch(html,/Administradores sem propriedade/);assert.match(js,/admin:'Administrador',manager:'Gerenciar Servidor'/);assert.match(js,/accessLabel\(data.guild.access\)/);
});

// /say pela web: autorização idêntica ao slash command e envio real via REST simulado.
function say(a,x,id=G,body={channelId:C,content:'Olá NTMC!'}){
  return a.req('/api/guilds/'+id+'/say',{cookie:x.cookie,csrf:x.csrf,method:'POST',body});
}
function envios(a){return a.calls.filter(c=>/\/channels\/\d+\/messages$/.test(c.url));}
test('say envia como bot com conteúdo intacto e menções desabilitadas',async t=>{
  const a=await fixture(t),x=await a.login();const before=await a.config.getGuildConfig(G);const content='Olá!\n**Texto** @everyone @here <@123> <@&123>';
  const r=await say(a,x,G,{channelId:C,content});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,messageId:ID(200)});
  const [call]=envios(a);assert.equal(envios(a).length,1);assert.equal(call.url,'https://discord.com/api/v10/channels/'+C+'/messages');assert.equal(call.opts.headers.Authorization,'Bot '+token);
  assert.deepEqual(JSON.parse(call.opts.body),{content,allowed_mentions:{parse:[],replied_user:false}});
  assert.deepEqual(await a.other.config.getGuildConfig(G),before);
});
test('say permite administrador não proprietário no próprio servidor',async t=>{
  const a=await fixture(t);a.state.members.get(G2).roles=[ADMIN];const x=await a.login();
  assert.equal((await say(a,x,G2,{channelId:FOREIGN,content:'Mensagem do admin'})).status,200);
  assert.match(envios(a)[0].url,new RegExp(FOREIGN+'/messages$'));
});
test('Gerenciar Servidor sozinho não autoriza say e usuário comum também é recusado',async t=>{
  const a=await fixture(t);gerente(a);const x=await a.login();
  assert.equal((await say(a,x,G2,{channelId:FOREIGN,content:'Teste'})).status,403);
  a.state.members.get(G2).roles=[];assert.equal((await say(a,x,G2,{channelId:FOREIGN,content:'Teste'})).status,403);assert.equal(envios(a).length,0);
});
test('say exige login, CSRF e Origin válido',async t=>{
  const a=await fixture(t),x=await a.login();const route='/api/guilds/'+G+'/say',body={channelId:C,content:'Teste'};
  assert.equal((await a.req(route,{method:'POST',body})).status,401);
  assert.equal((await a.req(route,{cookie:x.cookie,method:'POST',body})).status,403);
  assert.equal((await a.req(route,{cookie:x.cookie,csrf:x.csrf,method:'POST',body,headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await a.req(route,{cookie:x.cookie,csrf:x.csrf,method:'GET'})).status,404);assert.equal(envios(a).length,0);
});
test('say não aceita canal de outro servidor, voz, canal inexistente ou servidor sem bot',async t=>{
  const a=await fixture(t),x=await a.login();for(const channelId of [FOREIGN,VOICE,ID(99),'1'])assert.equal((await say(a,x,G,{channelId,content:'Teste'})).status,400);
  assert.equal((await say(a,x,G4,{channelId:C,content:'Teste'})).status,403);assert.equal(envios(a).length,0);
});
test('say recusa canal bloqueado ou sem View Channel / Send Messages',async t=>{
  const a=await fixture(t),x=await a.login();await a.other.config.updateGuildConfig(G,{blockChannels:[C]});assert.equal((await say(a,x)).status,403);
  await a.other.config.updateGuildConfig(G,{blockChannels:[]});const ch=a.state.channels.find(c=>c.id===C);
  for(const deny of [P.send,P.view]){ch.permission_overwrites=[{id:BOT,type:1,allow:'0',deny:String(deny)}];assert.equal((await say(a,x)).status,400);}assert.equal(envios(a).length,0);
});
test('say rejeita mensagem vazia, acima de 2000, tipo inválido e campos extras',async t=>{
  const a=await fixture(t),x=await a.login();for(const content of ['', '  \n ', 'a'.repeat(2001), null, 123, {}])assert.equal((await say(a,x,G,{channelId:C,content})).status,400);
  assert.equal((await say(a,x,G,{channelId:C,content:'Teste',allowed_mentions:{parse:['everyone']}})).status,400);assert.equal(envios(a).length,0);
});
test('say aceita 2000 caracteres UTF-16 e JSON com escapes sem relaxar o limite das configurações',async t=>{
  const a=await fixture(t),x=await a.login();const content='漢'.repeat(2000);
  const r=await a.req('/api/guilds/'+G+'/say',{cookie:x.cookie,csrf:x.csrf,method:'POST',body:'{"channelId":"'+C+'","content":"'+'\\u6f22'.repeat(2000)+'"}'});
  assert.equal(r.status,200);assert.equal(JSON.parse(envios(a)[0].opts.body).content,content);
  assert.equal((await say(a,x,G,{channelId:C,content:'a'.repeat(17000)})).status,413);
  assert.equal((await a.req('/api/guilds/'+G+'/welcome',{cookie:x.cookie,csrf:x.csrf,method:'PATCH',body:'a'.repeat(9000)})).status,413);
});
test('say aplica intervalo por servidor, independente de sessão, e libera após 5s',async t=>{
  const a=await fixture(t),x=await a.login(),y=await a.login();a.state.members.get(G2).roles=[ADMIN];
  assert.equal((await say(a,x)).status,200);assert.equal((await say(a,y)).status,429);
  assert.equal((await say(a,y,G2,{channelId:FOREIGN,content:'Outro servidor'})).status,200);
  a.advance(5000);assert.equal((await say(a,y)).status,200);assert.equal(envios(a).length,3);
});
test('say impede dois envios simultâneos ao mesmo servidor',async t=>{
  const a=await fixture(t),x=await a.login();let entered,release;const ready=new Promise(r=>entered=r),waiting=new Promise(r=>release=r);
  a.state.onSend=async()=>{entered();await waiting;};const pending=say(a,x);await ready;
  try{assert.equal((await say(a,x)).status,409);assert.equal(envios(a).length,1);}finally{release();}assert.equal((await pending).status,200);
});
test('say revalida Administrator e sessão depois da consulta de canais',async t=>{
  const a=await fixture(t);a.state.members.get(G2).roles=[ADMIN];const x=await a.login();a.state.onChannels=()=>{a.state.members.get(G2).roles=[MANAGER];};
  assert.equal((await say(a,x,G2,{channelId:FOREIGN,content:'Teste'})).status,403);a.state.onChannels=async()=>{await a.req('/api/logout',{cookie:x.cookie,csrf:x.csrf,method:'POST'});};
  assert.equal((await say(a,x)).status,401);assert.equal(envios(a).length,0);
});
test('say não reenvia automaticamente se Discord recusar ou não confirmar',async t=>{
  const a=await fixture(t),x=await a.login();a.state.sendStatus=403;let r=await say(a,x);assert.equal(r.status,403);assert.doesNotMatch(await r.text(),new RegExp(secret));assert.equal(envios(a).length,1);
  a.advance(5000);a.state.sendStatus=null;a.state.sendError=true;r=await say(a,x);assert.equal(r.status,502);assert.match((await r.json()).error,/Confira o canal/);assert.equal(envios(a).length,2);
});
test('say respeita Retry-After do Discord sem reenviar',async t=>{
  const a=await fixture(t),x=await a.login();a.state.sendStatus=429;assert.equal((await say(a,x)).status,503);const n=a.calls.length;
  assert.equal((await say(a,x)).status,503);assert.equal(a.calls.length,n);assert.equal(envios(a).length,1);
});
test('logo usa arquivo JPEG local em rota fixa e não publica outros assets',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ntmc-logo-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const jpg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALLAB//Z','base64');const file=path.join(dir,'ntmc.jpg');fs.writeFileSync(file,jpg);
  const a=await fixture(t,{logoPath:file});const r=await a.req('/assets/ntmc/ntmc.jpg');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await r.arrayBuffer()),jpg);
  assert.notEqual((await a.req('/assets/ntmc/other.jpg')).status,200);assert.notEqual((await a.req('/assets/ntmc/ntmc.png')).status,200);assert.notEqual((await a.req('/assets/ntmc/../../.env')).status,200);
  const html=await(await a.req('/')).text();assert.match(html,/id="brand-logo"\s+src="\/assets\/ntmc\/ntmc.jpg"/);assert.match(html,/rel="icon" type="image\/jpeg" href="\/assets\/ntmc\/ntmc.jpg"/);assert.doesNotMatch(html,/class="brandmark">N/);const css=await(await a.req('/style.css')).text();assert.match(css,/\.brandmark\{[^}]*object-fit:cover;[^}]*border-radius:50%/);assert.equal(a.calls.length,0);
});
test('logo ausente ou inválida não impede início e retorna 404 sem expor arquivo',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ntmc-logo-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'ntmc.jpg');for(const content of [null,secret,Buffer.from([137,80,78,71,13,10,26,10,0]),Buffer.from([255,216,255,224,0,1])]){if(content!==null)fs.writeFileSync(file,content);const a=await fixture(t,{logoPath:file});assert.equal((await a.req('/')).status,200);const r=await a.req('/assets/ntmc/ntmc.jpg');assert.equal(r.status,404);assert.doesNotMatch(await r.text(),new RegExp(secret));}
});
test('interface say tem seletor, contador, textarea, envio POST e filtro de canais',async t=>{
  const a=await fixture(t);const html=await(await a.req('/')).text(),js=await(await a.req('/app.js')).text(),css=await(await a.req('/style.css')).text();
  assert.match(html,/id="say-panel"/);assert.match(js,/text\.maxLength=2000/);assert.match(js,/c\.send&&!data\.settings\.blockChannels\.includes\(c\.id\)/);assert.match(js,/\/say`,\{method:'POST'/);assert.match(js,/\['owner','admin'\]\.includes\(data\.guild\.access\)/);assert.match(css,/\.say-card \.field textarea/);
});

// Auto-kick web: mesmas regras SQLite, sem chamar a ação de voz.
const KICKED=ID(301),PROTECTED=ID(302),LEFT=ID(303),ANOTHER=ID(304);
function member(a,g,id,name,nick){a.state.extraMembers.set(g+':'+id,{user:{id,username:name},nick,roles:[]});}
function pair(a,g=G){member(a,g,KICKED,'kickado','Kickado');member(a,g,PROTECTED,'protegido','Protegido');}
function ak(a,x,g=G,body={usuarioId:KICKED,alvoId:PROTECTED,status:'enable'}){return patchGuild(a,x,g,'autoKick',body);}
function rules(a,x,g=G,page=1){return a.req(`/api/guilds/${g}/autoKick?page=${page}`,{cookie:x.cookie});}
function searchMembers(a,x,g,q){return a.req(`/api/guilds/${g}/members?q=${encodeURIComponent(q)}`,{cookie:x.cookie});}
test('auto-kick busca membros por prefixo e ID exato somente no servidor autorizado',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);member(a,G2,ANOTHER,'kickado2');
  const r=await searchMembers(a,x,G,'kick');assert.equal(r.status,200);assert.deepEqual(await r.json(),{members:[{id:KICKED,name:'Kickado',username:'kickado'}]});
  assert.deepEqual((await(await searchMembers(a,x,G,PROTECTED)).json()).members.map(m=>m.id),[PROTECTED]);
  assert.deepEqual((await(await searchMembers(a,x,G,ANOTHER)).json()).members,[]);
  assert.equal((await searchMembers(a,x,G,'x')).status,400);
  assert.equal((await searchMembers(a,x,G,'a'.repeat(101))).status,400);
  assert.equal((await searchMembers(a,x,G,'a&limit=1000')).status,200);
  const call=a.calls.find(c=>c.url.includes('a%26limit%3D1000'));assert.ok(call);assert.equal(new URL(call.url).searchParams.get('limit'),'20');
});
test('auto-kick cria par, reativa sem duplicar e preserva outras seções em outra conexão',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);
  await a.other.config.updateGuildConfig(G,{welcome:{channelId:C},autoKick:[{usuarioId:LEFT,alvoId:PROTECTED,active:false}]});
  assert.equal((await ak(a,x)).status,200);assert.equal((await ak(a,x)).status,200);
  let c=await a.other.config.getGuildConfig(G);assert.deepEqual(c.autoKick,[{usuarioId:LEFT,alvoId:PROTECTED,active:false},{usuarioId:KICKED,alvoId:PROTECTED,active:true}]);assert.equal(c.welcome.channelId,C);
  assert.equal((await ak(a,x,G,{usuarioId:KICKED,alvoId:PROTECTED,status:'disable'})).status,200);
  assert.equal((await ak(a,x)).status,200);assert.equal((await a.other.config.getGuildConfig(G)).autoKick.length,2);
  assert.equal(a.calls.filter(c=>c.opts.method!=='GET'&&!c.url.endsWith('/oauth2/token')).length,0);
});
test('auto-kick lista regras ativas com nomes e não expõe regras inativas',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);await a.other.config.updateGuildConfig(G,{autoKick:[{usuarioId:KICKED,alvoId:PROTECTED,active:true},{usuarioId:LEFT,alvoId:PROTECTED,active:false}]});
  const r=await rules(a,x);assert.equal(r.status,200);const result=await r.json();assert.equal(result.total,1);assert.equal(result.rules[0].usuario.name,'Kickado');assert.equal(result.rules[0].alvo.id,PROTECTED);assert.equal(result.rules[0].usuarioId,KICKED);assert.doesNotMatch(JSON.stringify(result),new RegExp(LEFT));
});
test('auto-kick preserva regra de membro ausente e permite desativar sem consulta ao membro',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);await a.other.config.updateGuildConfig(G,{autoKick:[{usuarioId:LEFT,alvoId:PROTECTED,active:true}]});
  const result=await(await rules(a,x)).json();assert.equal(result.rules[0].usuario,null);assert.equal(result.rules[0].usuarioId,LEFT);
  const before=a.calls.length;assert.equal((await ak(a,x,G,{usuarioId:LEFT,alvoId:PROTECTED,status:'disable'})).status,200);assert.ok(!a.calls.slice(before).some(c=>c.url.endsWith('/members/'+LEFT)));assert.equal((await a.other.config.getGuildConfig(G)).autoKick[0].active,false);assert.equal((await(await rules(a,x)).json()).total,0);
});
test('auto-kick pagina regras sem resolver mais de seis pares',async t=>{
  const a=await fixture(t),x=await a.login();member(a,G,PROTECTED,'protegido');const pairs=Array.from({length:8},(_,i)=>({usuarioId:ID(400+i),alvoId:PROTECTED,active:true}));for(const p of pairs)member(a,G,p.usuarioId,'membro');await a.config.updateGuildConfig(G,{autoKick:pairs});
  const before=a.calls.length,first=await(await rules(a,x)).json();assert.equal(first.rules.length,6);assert.equal(first.total,8);assert.equal(first.pages,2);assert.equal(a.calls.slice(before).filter(c=>/\/members\/\d+$/.test(c.url)).length,7);
  const second=await(await rules(a,x,G,99)).json();assert.equal(second.page,2);assert.equal(second.rules.length,2);assert.equal((await rules(a,x,G,0)).status,400);
});
test('auto-kick recusa IDs externos, membros iguais, status inválido e sobrescrita de lista',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);member(a,G2,ANOTHER,'outro');
  for(const body of [{usuarioId:ANOTHER,alvoId:PROTECTED,status:'enable'},{usuarioId:KICKED,alvoId:KICKED,status:'enable'},{usuarioId:KICKED,alvoId:PROTECTED,status:true},{usuarioId:KICKED,alvoId:PROTECTED,status:'enable',active:true},[],{usuarioId:'invalid',alvoId:PROTECTED,status:'enable'}])assert.equal((await ak(a,x,G,body)).status,400);
  assert.equal((await ak(a,x,G,{usuarioId:LEFT,alvoId:PROTECTED,status:'disable'})).status,404);assert.deepEqual((await a.other.config.getGuildConfig(G)).autoKick,[]);
});
test('auto-kick permite administrador não proprietário e isola regras por servidor',async t=>{
  const a=await fixture(t),x=await a.login();a.state.members.get(G2).roles=[ADMIN];pair(a);pair(a,G2);
  assert.equal((await ak(a,x,G2)).status,200);assert.equal((await(await rules(a,x,G2)).json()).total,1);assert.equal((await(await rules(a,x,G)).json()).total,0);
  assert.equal((await searchMembers(a,x,G2,'kick')).status,200);
});
test('auto-kick nega busca, lista e escrita a Gerenciar Servidor sem Administrator',async t=>{
  const a=await fixture(t),x=await a.login();gerente(a);pair(a,G2);assert.equal((await searchMembers(a,x,G2,'kick')).status,403);assert.equal((await rules(a,x,G2)).status,403);assert.equal((await ak(a,x,G2)).status,403);assert.deepEqual((await a.other.config.getGuildConfig(G2)).autoKick,[]);
});
test('auto-kick exige sessão e CSRF, recusa servidor sem bot',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);const route='/api/guilds/'+G+'/autoKick',body={usuarioId:KICKED,alvoId:PROTECTED,status:'enable'};
  assert.equal((await a.req(route)).status,401);assert.equal((await a.req('/api/guilds/'+G+'/members?q=kick')).status,401);
  assert.equal((await a.req(route,{cookie:x.cookie,method:'PATCH',body})).status,403);
  assert.equal((await a.req(route,{cookie:x.cookie,csrf:x.csrf,method:'PATCH',body,headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await rules(a,x,G4)).status,403);assert.equal((await ak(a,x,G4)).status,403);
});
test('auto-kick revalida cargo após consulta de membro e busca',async t=>{
  const a=await fixture(t),x=await a.login();a.state.members.get(G2).roles=[ADMIN];pair(a,G2);
  a.state.onMemberLookup=()=>{a.state.members.get(G2).roles=[MANAGER];};assert.equal((await ak(a,x,G2)).status,403);assert.deepEqual((await a.other.config.getGuildConfig(G2)).autoKick,[]);
  a.state.members.get(G2).roles=[ADMIN];a.state.onSearch=()=>{a.state.members.get(G2).roles=[MANAGER];};assert.equal((await searchMembers(a,x,G2,'kick')).status,403);
});
test('auto-kick não libera nomes de regras após perda de Administrator durante resolução',async t=>{
  const a=await fixture(t),x=await a.login();a.state.members.get(G2).roles=[ADMIN];pair(a,G2);await a.config.updateGuildConfig(G2,{autoKick:[{usuarioId:KICKED,alvoId:PROTECTED,active:true}]});
  a.state.onMemberLookup=()=>{a.state.members.get(G2).roles=[MANAGER];};assert.equal((await rules(a,x,G2)).status,403);
});
test('auto-kick não grava após logout durante verificação dos membros',async t=>{
  const a=await fixture(t),x=await a.login();pair(a);let once=false;a.state.onMemberLookup=async()=>{if(!once){once=true;assert.equal((await a.req('/api/logout',{cookie:x.cookie,csrf:x.csrf,method:'POST',body:{}})).status,200);}};
  assert.equal((await ak(a,x)).status,401);assert.deepEqual((await a.other.config.getGuildConfig(G)).autoKick,[]);
});
test('auto-kick interface inclui campos de membros, lista e desativação protegida por nível de acesso',async t=>{
  const a=await fixture(t);const html=await(await a.req('/')).text(),js=await(await a.req('/app.js')).text();assert.match(html,/id="autokick-panel"/);assert.match(js,/Membro kickado/);assert.match(js,/Membro protegido/);assert.match(js,/Regras ativas/);assert.match(js,/Ativar regra/);assert.match(js,/status:'disable'/);assert.match(js,/root.hidden=!\['owner','admin'\].includes\(data.guild.access\)/);
});

// Ranking web: consulta real do módulo PUBG com transporte simulado; SQLite real.
function rank(a,x,body,g=G){return patchGuild(a,x,g,'rank',body);}
function player(nick,accountId='account.'+nick){return {nick,accountId,addedAt:'2026-12-24T12:00:00.000Z',addedBy:USER};}
function pubgPlayer(a,input,nick=input,id='account.'+nick){a.state.pubgPlayers.set(input,{id,attributes:{name:nick}});}
async function seedRank(a,players=[player('Alpha'),player('Bravo')],g=G){await a.other.config.updateGuildConfig(g,{pubgRank:players});}
async function prepareRank(a,x,g=G){const r=await rank(a,x,{action:'prepareReset'},g);assert.equal(r.status,200,await r.clone().text());return r.json();}
test('rank web cadastra nick real da API, autor, data e ID, sem expor dados internos',async t=>{
  const a=await fixture(t),x=await a.login();pubgPlayer(a,'alpha','Alpha','account.real');await a.other.config.updateGuildConfig(G,{welcome:{channelId:C}});
  const r=await rank(a,x,{action:'add',nick:' alpha '});assert.equal(r.status,200,await r.clone().text());const result=await r.json();assert.equal(result.pubgRank[0].nick,'Alpha');assert.doesNotMatch(JSON.stringify(result),/account\.real|addedBy/);assert.deepEqual(a.state.pubgCalls,['alpha']);
  const c=await a.other.config.getGuildConfig(G);assert.equal(c.pubgRank[0].accountId,'account.real');assert.equal(c.pubgRank[0].addedBy,USER);assert.ok(Number.isFinite(Date.parse(c.pubgRank[0].addedAt)));assert.equal(c.welcome.channelId,C);assert.deepEqual((await a.other.config.getGuildConfig(G2)).pubgRank,[]);
});
test('rank web não duplica conta nem nick sem distinção de maiúsculas',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a,[player('Alpha','account.a')]);pubgPlayer(a,'alias','NewAlpha','account.a');pubgPlayer(a,'ALPHA','ALPHA','account.b');
  for(const nick of ['alias','ALPHA'])assert.equal((await rank(a,x,{action:'add',nick})).status,409);
  assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,1);
});
test('rank web respeita dez jogadores e verifica o limite dentro da transação',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a,Array.from({length:9},(_,i)=>player('P'+i)));pubgPlayer(a,'New');
  a.state.onPubg=()=>seedRank(a,Array.from({length:10},(_,i)=>player('P'+i)));assert.equal((await rank(a,x,{action:'add',nick:'New'})).status,409);assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,10);
});
test('rank web rejeita entrada inválida e campos extras antes de consultar PUBG',async t=>{
  const a=await fixture(t),x=await a.login();for(const body of [{action:'add',nick:''},{action:'add',nick:'A,B'},{action:'add',nick:'X\nY'},{action:'add',nick:'A'.repeat(65)},{action:'add',nick:1},{action:'add',nick:'A',accountId:'forjado'},{action:'remove',nick:'A',guildId:G2},{action:'prepareReset',force:true},{action:'reset'},{action:'reset',confirmation:true},{action:'replace',players:[]}])assert.equal((await rank(a,x,body)).status,400,JSON.stringify(body));assert.deepEqual(a.state.pubgCalls,[]);
});
test('rank web informa jogador ausente, erro da API e resposta inválida sem gravar',async t=>{
  const a=await fixture(t),x=await a.login();assert.equal((await rank(a,x,{action:'add',nick:'Missing'})).status,404);a.state.pubgError=500;const r=await rank(a,x,{action:'add',nick:'Error'});assert.equal(r.status,502);assert.doesNotMatch(await r.text(),/test-[0-9a-f-]{36}/);a.state.pubgError=null;a.state.pubgPlayers.set('Invalid',{id:'account.x',attributes:{name:1}});assert.equal((await rank(a,x,{action:'add',nick:'Invalid'})).status,502);assert.deepEqual((await a.other.config.getGuildConfig(G)).pubgRank,[]);
});
test('rank web exige chave PUBG apenas para adicionar',async t=>{
  const a=await fixture(t,{pubgKey:''}),x=await a.login();await seedRank(a);assert.equal((await rank(a,x,{action:'add',nick:'Alpha'})).status,503);assert.equal((await rank(a,x,{action:'remove',nick:'Alpha'})).status,200);assert.equal(a.state.pubgCalls.length,0);
});
test('rank web respeita HTTP 429 da API PUBG',async t=>{
  const a=await fixture(t),x=await a.login();a.state.pubgError=429;const r=await rank(a,x,{action:'add',nick:'Alpha'});assert.equal(r.status,429);assert.match((await r.json()).error,/Limite/);assert.deepEqual((await a.other.config.getGuildConfig(G)).pubgRank,[]);
  require('../utils/apiCache').limparCacheApis();
});
test('rank web remove individualmente pelo nick e preserva outros jogadores e configurações',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a);await a.other.config.updateGuildConfig(G,{autoKick:[{usuarioId:KICKED,alvoId:PROTECTED,active:true}],welcome:{channelId:C}});await seedRank(a,[player('Alpha')],G2);const r=await rank(a,x,{action:'remove',nick:'alpha'});assert.equal(r.status,200);assert.deepEqual((await r.json()).pubgRank.map(p=>p.nick),['Bravo']);assert.equal((await rank(a,x,{action:'remove',nick:'Alpha'})).status,404);const c=await a.other.config.getGuildConfig(G);assert.equal(c.pubgRank[0].nick,'Bravo');assert.equal(c.autoKick.length,1);assert.equal(c.welcome.channelId,C);assert.equal((await a.other.config.getGuildConfig(G2)).pubgRank.length,1);assert.equal(a.state.pubgCalls.length,0);
});
test('rank web exige segundo passo para limpar, preserva lista até confirmação e não reutiliza código',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a);await seedRank(a,[player('Outro')],G2);const fake='X'.repeat(43);assert.equal((await rank(a,x,{action:'reset',confirmation:fake})).status,409);const pending=await prepareRank(a,x);assert.equal(pending.count,2);assert.equal(pending.expiresIn,60);assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,2);assert.equal((await rank(a,x,{action:'reset',confirmation:fake})).status,409);const r=await rank(a,x,{action:'reset',confirmation:pending.confirmation});assert.equal(r.status,200);assert.deepEqual((await r.json()).pubgRank,[]);assert.equal((await rank(a,x,{action:'reset',confirmation:pending.confirmation})).status,409);assert.equal((await a.other.config.getGuildConfig(G2)).pubgRank.length,1);assert.equal((await rank(a,x,{action:'prepareReset'})).status,409);
});
test('rank web confirmação não vale em outra sessão nem em outro servidor',async t=>{
  const a=await fixture(t),x=await a.login(),y=await a.login();a.state.members.get(G2).roles=[ADMIN];await seedRank(a);await seedRank(a,[player('Outro')],G2);const p=await prepareRank(a,x);assert.equal((await rank(a,y,{action:'reset',confirmation:p.confirmation})).status,409);assert.equal((await rank(a,x,{action:'reset',confirmation:p.confirmation},G2)).status,409);assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,2);assert.equal((await a.other.config.getGuildConfig(G2)).pubgRank.length,1);
});
test('rank web confirmação expira e nova confirmação invalida a antiga',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a);const p=await prepareRank(a,x),q=await prepareRank(a,x);assert.notEqual(p.confirmation,q.confirmation);assert.equal((await rank(a,x,{action:'reset',confirmation:p.confirmation})).status,409);a.advance(60000);assert.equal((await rank(a,x,{action:'reset',confirmation:q.confirmation})).status,409);assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,2);
});
test('rank web não limpa lista alterada por outra conexão após confirmação',async t=>{
  const a=await fixture(t),x=await a.login();await seedRank(a);const p=await prepareRank(a,x);await a.other.config.updateGuildConfigAtomic(G,c=>{c.pubgRank.push(player('Charlie'));});assert.equal((await rank(a,x,{action:'reset',confirmation:p.confirmation})).status,409);assert.equal((await a.other.config.getGuildConfig(G)).pubgRank.length,3);const q=await prepareRank(a,x);assert.equal(q.count,3);assert.deepEqual(q.pubgRank.map(j=>j.nick),['Alpha','Bravo','Charlie']);assert.equal((await rank(a,x,{action:'reset',confirmation:q.confirmation})).status,200);
});
test('rank web permite administrador não proprietário e mantém consulta para gerente',async t=>{
  const a=await fixture(t),x=await a.login();a.state.members.get(G2).roles=[ADMIN];pubgPlayer(a,'AdminNick');assert.equal((await rank(a,x,{action:'add',nick:'AdminNick'},G2)).status,200);gerente(a);assert.equal((await a.req('/api/guilds/'+G2,{cookie:x.cookie})).status,200);for(const body of [{action:'add',nick:'AdminNick'},{action:'remove',nick:'AdminNick'},{action:'prepareReset'},{action:'reset',confirmation:'X'.repeat(43)}])assert.equal((await rank(a,x,body,G2)).status,403);assert.equal((await a.other.config.getGuildConfig(G2)).pubgRank.length,1);
});
test('rank web exige sessão, CSRF e servidor autorizado com bot instalado',async t=>{
  const a=await fixture(t),x=await a.login(),route='/api/guilds/'+G+'/rank',body={action:'add',nick:'Alpha'};assert.equal((await a.req(route,{method:'PATCH',body})).status,401);assert.equal((await a.req(route,{cookie:x.cookie,method:'PATCH',body})).status,403);assert.equal((await a.req(route,{cookie:x.cookie,csrf:x.csrf,method:'PATCH',body,headers:{Origin:'https://evil.example'}})).status,403);assert.equal((await rank(a,x,body,G4)).status,403);assert.equal(a.state.pubgCalls.length,0);
});
test('rank web revalida administrador após consulta PUBG e antes de confirmar limpeza',async t=>{
  const a=await fixture(t),x=await a.login();a.state.members.get(G2).roles=[ADMIN];pubgPlayer(a,'New');a.state.onPubg=()=>{a.state.members.get(G2).roles=[MANAGER];};assert.equal((await rank(a,x,{action:'add',nick:'New'},G2)).status,403);assert.deepEqual((await a.other.config.getGuildConfig(G2)).pubgRank,[]);a.state.members.get(G2).roles=[ADMIN];await seedRank(a,[player('A')],G2);const p=await prepareRank(a,x,G2);a.state.members.get(G2).roles=[MANAGER];assert.equal((await rank(a,x,{action:'reset',confirmation:p.confirmation},G2)).status,403);assert.equal((await a.other.config.getGuildConfig(G2)).pubgRank.length,1);
});
test('rank web não grava após logout durante consulta PUBG',async t=>{
  const a=await fixture(t),x=await a.login();pubgPlayer(a,'New');a.state.onPubg=async()=>{assert.equal((await a.req('/api/logout',{cookie:x.cookie,csrf:x.csrf,method:'POST',body:{}})).status,200);};assert.equal((await rank(a,x,{action:'add',nick:'New'})).status,401);assert.deepEqual((await a.other.config.getGuildConfig(G)).pubgRank,[]);
});
test('rank web preserva HTML personalizado e oferece confirmação separada',async t=>{
  const a=await fixture(t);const html=await(await a.req('/')).text(),js=await(await a.req('/app.js')).text();assert.match(html,/GERENCIAMENTO DE APP/);assert.match(html,/Sua personalização/);assert.match(html,/id="rank-access"/);assert.match(js,/Nick do PUBG PC/);assert.match(js,/Adicionar jogador/);assert.match(js,/Limpar ranking/);assert.match(js,/Confirmar limpeza/);assert.match(js,/action:'prepareReset'/);assert.match(js,/action:'reset',confirmation:pending/);assert.match(js,/confirmBox\.hidden=true/);
});
