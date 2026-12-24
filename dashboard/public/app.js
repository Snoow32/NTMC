'use strict';
const $ = id=>document.getElementById(id);
let csrf, selected, current, generation=0, saving=false, listing=0;
const brandLogo=$('brand-logo');
brandLogo.addEventListener('error',()=>{brandLogo.hidden=true;},{once:true});
if(brandLogo.complete&&!brandLogo.naturalWidth)brandLogo.hidden=true;
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const button=(text,cls='button')=>{const b=el('button',cls,text);b.type='button';return b;};
function notice(text,error=false){$('notice').hidden=!text;$('notice').textContent=text||'';$('notice').classList.toggle('error',error);}
async function api(route,options={}){
  const r=await fetch(route,{credentials:'same-origin',cache:'no-store',...options,headers:{...(options.method?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{}),...options.headers}});
  if(r.status===401){location.replace('/');throw Error('Sessão expirada.');}
  let data;try{data=await r.json();}catch{throw Error('Resposta inválida do painel.');}
  if(!r.ok)throw Error(data.error||'Não foi possível concluir a solicitação.');return data;
}
function logo(node,guild){node.replaceChildren();if(guild.icon&&/^(a_)?[a-f0-9]+$/.test(guild.icon)&&/^\d+$/.test(guild.id)){const im=el('img');im.alt='';im.src=`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`;im.addEventListener('error',()=>node.replaceChildren(document.createTextNode(guild.name.slice(0,2).toUpperCase())),{once:true});node.append(im);}else node.textContent=guild.name.slice(0,2).toUpperCase();}
function account(user){const wrap=$('account');wrap.replaceChildren();if(user.avatar){const img=el('img','avatar');img.alt='';img.src=`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;wrap.append(img);}wrap.append(el('span','name',user.name));const b=button('Sair','button secondary');b.onclick=async()=>{b.disabled=true;try{await api('/api/logout',{method:'POST',body:'{}'});location.replace('/');}catch(e){notice(e.message,true);b.disabled=false;}};wrap.append(b);}
const accessLabel=kind=>({owner:'Dono do servidor',admin:'Administrador',manager:'Gerenciar Servidor'}[kind]||'Acesso autorizado');
function navSelection(){for(const b of $('servers').children)b.setAttribute('aria-current',String(b.dataset.id===selected));}
async function list(){const token=++listing;$('refresh').disabled=true;notice('Carregando servidores...');try{const {guilds}=await api('/api/guilds');if(token!==listing)return;const nav=$('servers');nav.replaceChildren();for(const g of guilds){const b=button('','server');b.dataset.id=g.id;const mark=el('span','server-icon');logo(mark,g);const t=el('span');t.append(el('strong','',g.name),el('small','',accessLabel(g.access)));b.append(mark,t);b.onclick=()=>load(g.id);nav.append(b);}navSelection();if(!guilds.length){$('empty').hidden=false;$('detail').hidden=true;$('empty').querySelector('h1').textContent='Nenhum servidor disponível';$('empty').querySelector('p').textContent='Você precisa ser dono, administrador ou ter Gerenciar Servidor em um servidor com o NTMC instalado.';}else if(selected&&!guilds.some(g=>g.id===selected)){selected=null;current=null;generation++;$('detail').hidden=true;$('empty').hidden=false;}notice('');}catch(e){notice(e.message,true);}finally{if(token===listing)$('refresh').disabled=false;}}
async function load(id){if(saving)return;const gen=++generation;selected=id;navSelection();current=null;$('detail').hidden=true;$('empty').hidden=false;$('empty').querySelector('h1').textContent='Carregando servidor';$('empty').querySelector('p').textContent='Verificando suas permissões e os recursos disponíveis.';notice('');try{const data=await api(`/api/guilds/${id}`);if(gen!==generation)return;current=data;render(data);$('empty').hidden=true;$('detail').hidden=false;}catch(e){if(gen!==generation)return;$('empty').querySelector('h1').textContent='Não foi possível abrir o servidor';$('empty').querySelector('p').textContent=e.message;notice(e.message,true);}}
function select(label,items,value,empty){const wrap=el('label','field',label);const s=el('select');const opt=el('option','',empty);opt.value='';s.append(opt);for(const x of items){const o=el('option','',x.name+(x.warning?' — '+x.warning:''));o.value=x.id;o.disabled=Boolean(x.disabled);s.append(o);}if(value&&!items.some(x=>x.id===value)){const old=el('option','','Não encontrado: '+value);old.value=value;s.append(old);}s.value=value||'';wrap.append(s);return{wrap,s};}
function checkbox(label,value){const wrap=el('label','check');const input=el('input');input.type='checkbox';input.checked=value;wrap.append(input,document.createTextNode(label));return{wrap,input};}
function card(code,title,on,hint){const section=el('section','card');const head=el('div','card-head');const t=el('div');t.append(el('div','eyebrow',code),el('h3','',title));head.append(t,el('span','tag'+(on?' on':''),on?'Ativo':'Desativado'));section.append(head,el('p','hint',hint));$('forms').append(section);return section;}
function canais(data,flag='send'){return data.channels.map(c=>({id:c.id,name:'#'+c.name,warning:flag&&!c[flag]?'sem permissão do bot':null}));}
async function salvar(section,body,feedback,btn){if(saving||!selected)return;saving=true;const id=selected,gen=generation;btn.disabled=true;feedback.className='feedback';feedback.textContent='Salvando...';$('reload').disabled=true;$('refresh').disabled=true;try{await api(`/api/guilds/${id}/${section}`,{method:'PATCH',body:JSON.stringify(body)});feedback.className='feedback success';feedback.textContent='Salvo.';notice('Configuração salva.');}catch(e){feedback.className='feedback error';feedback.textContent=e.message;notice(e.message,true);return;}finally{saving=false;btn.disabled=false;$('reload').disabled=false;$('refresh').disabled=false;}if(gen===generation){try{const data=await api(`/api/guilds/${id}`);if(gen===generation&&!saving){current=data;render(data);}}catch(e){notice('Salvo, mas não foi possível atualizar: '+e.message,true);}}}
function actions(node,section,getData){const row=el('div','actions');const msg=el('span','feedback');msg.setAttribute('role','status');const b=button('Salvar');b.onclick=()=>salvar(section,getData(),msg,b);row.append(msg,b);node.append(row);}
function channelCard(data,key,code,title,desc,empty){const conf=data.settings[key];const c=card(code,title,!!conf.channelId,desc);const {wrap,s}=select('Canal de texto',canais(data,key==='music'?'embed':'send'),conf.channelId,empty);c.append(wrap);actions(c,key,()=>({channelId:s.value||null}));}
function toggleChannel(data,key,code,title,desc,flag){const conf=data.settings[key];const c=card(code,title,conf.active,desc);const {wrap,s}=select('Canal de texto',canais(data,flag),conf.channelId,'Selecione um canal');const toggle=checkbox('Ativar recurso',conf.active);c.append(wrap,toggle.wrap);let tempo;if(key==='auditLog'){const label=el('label','field','Excluir logs após (segundos; 0 = nunca)');tempo=el('input');tempo.type='number';tempo.min='0';tempo.max='604800';tempo.step='1';tempo.value=conf.deleteAfter;label.append(tempo);c.append(label);}actions(c,key,()=>({active:toggle.input.checked,channelId:s.value||null,...(tempo?{deleteAfter:tempo.value===''?null:Number(tempo.value)}:{})}));}
function roleCard(data,type){const r=data.settings.autoRole[type];const section=type==='user'?'autoRoleUser':'autoRoleBot';const c=card('AUTO-ROLE',type==='user'?'Cargos para membros':'Cargos para bots',r.active,'O cargo deve estar abaixo do NTMC e do seu cargo mais alto (exceto para o dono). Gerenciar Servidor sozinho não concede Gerenciar Cargos.');const roles=data.roles.map(r=>({id:r.id,name:r.name,warning:!r.assignable?'não atribuível':r.privileged?'administrador (não permitido)':null}));const {wrap,s}=select('Cargo',roles,r.roleId,'Selecione um cargo');const active=checkbox('Ativar cargo automático',r.active);c.append(wrap,active.wrap);actions(c,section,()=>({active:active.input.checked,roleId:s.value||null}));}
function blocked(data){const conf=data.settings.blockChannels;const c=card('SEGURANÇA','Canais bloqueados',!!conf.length,'Impedem o uso de comandos conforme as regras do NTMC.');const list=el('ul','blocked-list');const f=el('span','feedback');f.setAttribute('role','status');for(const id of conf){const li=el('li');li.append(el('span','',data.channels.find(ch=>ch.id===id)?'#'+data.channels.find(ch=>ch.id===id).name:'Canal removido ('+id+')'));const b=button('Remover','button secondary');b.onclick=()=>salvar('blockChannels',{action:'remove',channelId:id},f,b);li.append(b);list.append(li);}if(!conf.length)list.append(el('li','','Nenhum canal bloqueado.'));c.append(list);const {wrap,s}=select('Adicionar canal',canais(data,null).filter(ch=>!conf.includes(ch.id)),null,'Selecione um canal');c.append(wrap);const row=el('div','actions');const b=button('Bloquear');b.onclick=()=>salvar('blockChannels',{action:'add',channelId:s.value||null},f,b);row.append(f,b);c.append(row);}
function sayCard(data){
  const panel=$('say-panel');
  const same=panel.dataset.guild===data.guild.id;
  const previousChannel=same?panel.querySelector('select')?.value:null;
  const draft=same?panel.querySelector('textarea')?.value||'':'';
  panel.dataset.guild=data.guild.id;
  panel.replaceChildren();
  const head=el('div','card-head');const title=el('div');
  title.append(el('div','eyebrow','COMUNIDADE / SAY'),el('h3','','Enviar mensagem'));
  head.append(title,el('span','read-only','/say'));panel.append(head);
  if(!['owner','admin'].includes(data.guild.access)){
    panel.append(el('p','hint','Somente donos e administradores podem enviar mensagens como NTMC.'));return;
  }
  panel.append(el('p','hint','Escolha o canal e envie uma mensagem como NTMC. Menções não disparam notificações.'));
  const channels=data.channels.filter(c=>c.send&&!data.settings.blockChannels.includes(c.id)).map(c=>({id:c.id,name:'#'+c.name}));
  const {wrap,s}=select('Canal de destino',channels,channels.some(c=>c.id===previousChannel)?previousChannel:null,'Selecione um canal');
  s.required=true;
  const label=el('label','field','Mensagem');const text=el('textarea');
  text.rows=4;text.maxLength=2000;text.required=true;text.placeholder='Digite sua mensagem aqui…';text.value=draft;
  label.append(text);const count=el('div','say-count');count.setAttribute('aria-live','off');
  const row=el('div','actions');const feedback=el('span','feedback');feedback.setAttribute('role','status');
  const send=button('Enviar mensagem');
  const form=el('form','say-form');send.type='submit';
  function update(){count.textContent=`${text.value.length}/2000 caracteres`;send.disabled=!channels.length||!s.value||!text.value.trim()||text.value.length>2000||saving;}
  s.addEventListener('change',update);text.addEventListener('input',update);row.append(feedback,send);
  form.append(wrap,label,count,row);panel.append(form);
  if(!channels.length)panel.append(el('p','hint','Nenhum canal de texto disponível para envio. Confira as permissões e os bloqueios.'));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(saving||selected!==data.guild.id||!channels.some(c=>c.id===s.value)||!text.value.trim()||text.value.length>2000)return;
    const id=selected,gen=generation,channelId=s.value,content=text.value;
    saving=true;send.disabled=true;s.disabled=true;text.disabled=true;$('reload').disabled=true;$('refresh').disabled=true;
    feedback.className='feedback';feedback.textContent='Enviando…';
    try{
      await api(`/api/guilds/${id}/say`,{method:'POST',body:JSON.stringify({channelId,content})});
      if(gen===generation){text.value='';feedback.className='feedback success';feedback.textContent='Mensagem enviada.';notice('Mensagem enviada com sucesso.');}
    }catch(e){if(gen===generation){feedback.className='feedback error';feedback.textContent=e.message;notice(e.message,true);}}
    finally{saving=false;s.disabled=false;text.disabled=false;$('reload').disabled=false;$('refresh').disabled=false;update();}
  });
  update();
}
function autoKickPanel(data) {
  const root=$('autokick-panel'), id=data.guild.id, gen=generation;
  root.replaceChildren();root.hidden=!['owner','admin'].includes(data.guild.access);
  if(root.hidden)return;
  const head=el('div','card-head'), title=el('div');
  title.append(el('div','eyebrow','SEGURANÇA / AUTOKICK'),el('h3','','Auto-kick de voz'));
  const tag=el('span','tag','/autokick');head.append(title,tag);root.append(head);
  root.append(el('p','hint','Se o membro kickado desconectar o protegido de uma call, o auto-kick poderá desconectá-lo também. Não expulsa do servidor.'));
  const alive=()=>selected===id&&generation===gen&&root.firstChild===head;
  const form=el('div','autokick-fields');
  function picker(label){
    const group=el('div','member-picker'), wrap=el('label','field',label), input=el('input');
    input.type='search';input.maxLength=100;input.placeholder='Nome, apelido ou ID';input.autocomplete='off';wrap.append(input);
    const search=button('Buscar','button secondary'), line=el('div','member-search');line.append(wrap,search);group.append(line);
    const {wrap:choices,s}=select('Resultado da busca',[],null,'Busque e selecione um membro');s.disabled=true;group.append(choices);
    const feedback=el('p','hint');feedback.setAttribute('role','status');group.append(feedback);form.append(group);
    async function run(){
      if(!alive()||search.disabled)return;
      const q=input.value.trim();if(q.length<2){feedback.textContent='Digite pelo menos dois caracteres ou um ID.';return;}
      search.disabled=true;s.disabled=true;s.replaceChildren();feedback.textContent='Buscando membros...';
      try{
        const result=await api(`/api/guilds/${id}/members?q=${encodeURIComponent(q)}`);if(!alive()||input.value.trim()!==q)return;
        const placeholder=el('option','','Selecione um membro');placeholder.value='';s.append(placeholder);
        for(const m of result.members){const o=el('option','',`${m.name} (@${m.username}) · ${m.id}`);o.value=m.id;s.append(o);}
        s.disabled=!result.members.length;
        feedback.textContent=result.members.length?`${result.members.length} resultado(s). Refine a busca se necessário.`:'Nenhum membro encontrado.';
      }catch(e){if(alive())feedback.textContent=e.message;}finally{if(alive())search.disabled=false;}
    }
    input.addEventListener('input',()=>{s.value='';s.disabled=true;feedback.textContent='Busque novamente para selecionar o membro.';});
    search.onclick=run;input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void run();}});
    return s;
  }
  const usuario=picker('Membro kickado'), alvo=picker('Membro protegido');root.append(form);
  const row=el('div','actions'), feedback=el('span','feedback');feedback.setAttribute('role','status');const add=button('Ativar regra');row.append(feedback,add);root.append(row);
  const listHead=el('div','autokick-list-head'), listTitle=el('h3','','Regras ativas'), reload=button('Atualizar lista','button secondary');listHead.append(listTitle,reload);root.append(listHead);
  const list=el('div','autokick-list');root.append(list);
  let page=1, request=0;
  const memberLabel=(m,id)=>m?`${m.name} (@${m.username})`:`Membro indisponível · ${id}`;
  function showMember(label,m,id){const n=el('div','autokick-member');n.append(el('small','',label),el('strong','',memberLabel(m,id)));if(m)n.append(el('small','',id));return n;}
  async function refresh(target=page){
    const req=++request;reload.disabled=true;list.replaceChildren(el('p','hint','Carregando regras...'));
    try{
      const result=await api(`/api/guilds/${id}/autoKick?page=${target}`);if(!alive()||req!==request)return;
      page=result.page;tag.textContent=`${result.total} ativa(s)`;tag.classList.toggle('on',result.total>0);list.replaceChildren();
      if(!result.rules.length)list.append(el('p','hint','Nenhuma regra de auto-kick ativa.'));
      for(const r of result.rules){
        const item=el('div','autokick-rule'), disable=button('Desativar','button secondary');
        item.append(showMember('Kickado',r.usuario,r.usuarioId),showMember('Protegido',r.alvo,r.alvoId),disable);
        disable.onclick=()=>change({usuarioId:r.usuarioId,alvoId:r.alvoId,status:'disable'},disable);list.append(item);
      }
      if(result.pages>1){const nav=el('div','actions'), prev=button('Anterior','button secondary'), next=button('Próxima','button secondary');prev.disabled=page<=1;next.disabled=page>=result.pages;prev.onclick=()=>refresh(page-1);next.onclick=()=>refresh(page+1);nav.append(el('span','feedback',`Página ${page} de ${result.pages}`),prev,next);list.append(nav);}
    }catch(e){if(alive()&&req===request)list.replaceChildren(el('p','feedback error',e.message));}
    finally{if(alive()&&req===request)reload.disabled=false;}
  }
  async function change(body,btn){
    if(saving||!alive())return;saving=true;btn.disabled=true;feedback.className='feedback';feedback.textContent='Salvando regra...';
    $('reload').disabled=true;$('refresh').disabled=true;
    try{
      await api(`/api/guilds/${id}/autoKick`,{method:'PATCH',body:JSON.stringify(body)});
      if(alive()){feedback.className='feedback success';feedback.textContent=body.status==='enable'?'Regra ativada.':'Regra desativada.';notice(feedback.textContent);await refresh(body.status==='enable'?1:page);}
    }catch(e){if(alive()){feedback.className='feedback error';feedback.textContent=e.message;notice(e.message,true);}}
    finally{saving=false;btn.disabled=false;$('reload').disabled=false;$('refresh').disabled=false;}
  }
  add.onclick=()=>{
    if(!usuario.value||!alvo.value||usuario.value===alvo.value){feedback.className='feedback error';feedback.textContent='Selecione dois membros diferentes.';return;}
    void change({usuarioId:usuario.value,alvoId:alvo.value,status:'enable'},add);
  };
  reload.onclick=()=>refresh();void refresh(1);
}
function rankPanel(data) {
  const root=$('rank'), id=data.guild.id, gen=generation;
  const canManage=['owner','admin'].includes(data.guild.access);
  $('rank-access').textContent=canManage?'/rank':'Somente leitura';
  $('rank-hint').textContent=canManage?'As alterações são compartilhadas com /rank no Discord.':'Somente donos e administradores podem alterar o ranking.';
  root.replaceChildren();
  const head=el('div','rank-head'), count=el('span','tag');head.append(el('strong','','Jogadores PUBG PC'),count);root.append(head);
  const list=el('ul','rank-list'), feedback=el('p','feedback');feedback.setAttribute('role','status');
  const alive=()=>selected===id&&generation===gen&&root.firstChild===head;
  let pending=null, confirmTimer=null, busy=false;
  const controls=el('div','rank-controls'), form=el('form','rank-add');
  const label=el('label','field','Nick do PUBG PC'), input=el('input');input.type='text';input.maxLength=64;input.placeholder='Nick exato do jogador';input.autocomplete='off';label.append(input);
  const add=button('Adicionar jogador');add.type='submit';form.append(label,add);
  const clear=button('Limpar ranking','button rank-danger');
  const confirmBox=el('div','rank-confirm'), confirmText=el('p'), confirmActions=el('div','actions');
  const cancel=button('Cancelar','button secondary'), confirm=button('Confirmar limpeza','button rank-danger');
  confirmActions.append(cancel,confirm);confirmBox.append(confirmText,confirmActions);confirmBox.hidden=true;
  controls.append(clear,confirmBox);
  if(canManage)root.append(form);
  root.append(list);
  if(canManage)root.append(controls,feedback);
  function cancelConfirmation(){pending=null;clearTimeout(confirmTimer);confirmTimer=null;confirmBox.hidden=true;clear.hidden=false;}
  function update(){
    const n=data.settings.pubgRank.length;
    count.textContent=`${n}/10`;count.classList.toggle('on',n>0);
    input.disabled=busy||n>=10;add.disabled=busy||n>=10||!input.value.trim();clear.disabled=busy||!n;
    cancel.disabled=busy;confirm.disabled=busy||!pending;
    for(const b of list.querySelectorAll('button'))b.disabled=busy;
    const metric=$('rank-metric');if(metric)metric.textContent=String(n);
  }
  function draw(){
    list.replaceChildren();
    for(const p of data.settings.pubgRank){
      const li=el('li'), player=el('div','rank-player');player.append(el('strong','',p.nick));
      if(p.addedAt){const d=new Date(p.addedAt);player.append(el('small','',Number.isNaN(d.getTime())?p.addedAt:d.toLocaleDateString('pt-BR')));}
      li.append(player);
      if(canManage){const remove=button('Remover','button secondary');remove.setAttribute('aria-label','Remover '+p.nick);remove.onclick=()=>change({action:'remove',nick:p.nick});li.append(remove);}
      list.append(li);
    }
    if(!data.settings.pubgRank.length)list.append(el('li','','Nenhum jogador cadastrado.'));
    update();
  }
  async function change(body){
    if(!canManage||saving||!alive())return;
    if(body.action!=='reset')cancelConfirmation();
    saving=true;busy=true;update();$('reload').disabled=true;$('refresh').disabled=true;
    notice('');feedback.className='feedback';feedback.textContent=body.action==='add'?'Consultando jogador no PUBG...':'Processando...';
    try{
      const result=await api(`/api/guilds/${id}/rank`,{method:'PATCH',body:JSON.stringify(body)});
      if(!alive())return;
      if(body.action==='prepareReset'){
        pending=result.confirmation;data.settings.pubgRank=result.pubgRank;draw();clear.hidden=true;confirmBox.hidden=false;
        confirmText.textContent=`Remover todos os ${result.count} jogadores? Esta ação não pode ser desfeita. Confirme em até 60 segundos.`;
        feedback.textContent='Aguardando sua confirmação.';
        confirmTimer=setTimeout(()=>{if(alive()){cancelConfirmation();update();feedback.textContent='Confirmação expirada. Clique em Limpar ranking novamente.';}},60000);
      }else{
        cancelConfirmation();data.settings.pubgRank=result.pubgRank;
        if(body.action==='add')input.value='';
        draw();feedback.className='feedback success';feedback.textContent=({add:'Jogador adicionado.',remove:'Jogador removido.',reset:'Ranking limpo.'})[body.action];notice(feedback.textContent);
      }
    }catch(e){if(alive()){cancelConfirmation();feedback.className='feedback error';feedback.textContent=e.message;notice(e.message,true);}}
    finally{saving=false;busy=false;$('reload').disabled=false;$('refresh').disabled=false;if(alive())update();}
  }
  input.addEventListener('input',update);
  form.addEventListener('submit',event=>{event.preventDefault();if(!input.value.trim()||data.settings.pubgRank.length>=10)return;void change({action:'add',nick:input.value.trim()});});
  clear.onclick=()=>change({action:'prepareReset'});
  cancel.onclick=()=>{cancelConfirmation();update();feedback.textContent='Limpeza cancelada.';};
  confirm.onclick=()=>{if(pending)void change({action:'reset',confirmation:pending});};
  draw();
}
function render(data){const s=data.settings;logo($('guild-mark'),data.guild);$('guild-name').textContent=data.guild.name;$('guild-id').textContent='ID '+data.guild.id;$('access-label').textContent=accessLabel(data.guild.access);$('summary').replaceChildren();const ativos=[s.welcome.channelId,s.auditLog.active,s.autoRole.user.active,s.autoRole.bot.active,s.music.channelId,s.pubgNews.active,s.status.channelId].filter(Boolean).length;for(const [name,value] of [['Recursos configurados',ativos+'/7'],['Canais bloqueados',s.blockChannels.length],['Jogadores no ranking',s.pubgRank.length]]){const m=el('div','metric');const v=el('strong','',value);if(name==='Jogadores no ranking')v.id='rank-metric';m.append(el('small','',name),v);$('summary').append(m);}sayCard(data);autoKickPanel(data);$('forms').replaceChildren();channelCard(data,'welcome','COMUNIDADE','Boas-vindas','Selecione onde o NTMC recebe novos membros.','Desativar');toggleChannel(data,'auditLog','SEGURANÇA','Auditoria e logs','Controle o canal e a exclusão automática dos registros. Para quem tem apenas Gerenciar Servidor, também é necessário Ver Registro de Auditoria.','embed');roleCard(data,'user');roleCard(data,'bot');channelCard(data,'music','ENTRETENIMENTO','Música','Restrinja /music a um canal de texto.','Sem restrição de canal');toggleChannel(data,'pubgNews','PUBG','Notícias automáticas','Alterações serão consideradas no próximo ciclo. A ativação pela web não publica a última notícia imediatamente.','embed');channelCard(data,'status','SISTEMA','Avisos do bot','Canal para próximos eventos de início, encerramento e falhas.','Desativar');blocked(data);rankPanel(data);}
$('refresh').onclick=list;$('reload').onclick=()=>{if(selected)load(selected);};
(async()=>{try{const data=await api('/api/me');if(!data.user){$('login').hidden=false;if(new URLSearchParams(location.search).has('login'))notice('Login cancelado. Você pode tentar novamente.');return;}csrf=data.csrf;account(data.user);$('workspace').hidden=false;await list();}catch(e){$('login').hidden=false;notice(e.message,true);}})();
