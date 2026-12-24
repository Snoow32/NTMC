const { erroSeguro } = require("../utils/runtimeConfig");

const PRAZO_AVISO_MS = 5_000;
const PRAZO_CANAL_MS = 2_500;
const ATRASO_GATEWAY_MS = 15_000;
const INTERVALO_ERRO_MS = 60_000;
const CONCORRENCIA = 4;
const MENTIONS = { parse: [], repliedUser: false };

function mensagemStatus(tipo, agora, previa) {
  const tempo = `<t:${Math.floor(agora / 1000)}:F>`;
  const mensagens = {
    online: ["🟢", "Online", "O bot foi iniciado e está conectado ao Discord."],
    teste: ["🟢", "Online", "Teste do canal de notificações de status."],
    parada: ["🔴", "Encerrando", "Encerramento solicitado. O bot ficará offline em instantes."],
    fatal: ["🔴", "Erro crítico", "Uma falha comprometeu a execução do NTMC. O processo será encerrado."],
    falhaEncerramento: ["🔴", "Falha no encerramento", "Uma operação não foi encerrada corretamente. Consulte o console do host."],
    inicializacao: ["🟠", "Falha na inicialização", "Uma tarefa de inicialização falhou. Parte das funcionalidades pode estar indisponível; consulte o console do host."],
    cliente: ["🟠", "Instabilidade", "O cliente Discord relatou um erro. O serviço pode estar comprometido; consulte o console do host."],
    gateway: ["🟠", "Conexão instável", "A conexão com o gateway do Discord foi interrompida por mais de 15 segundos. Tentando reconectar."],
    recuperado: ["🟢", "Conexão restabelecida", "O gateway do Discord voltou após uma interrupção prolongada."],
  };
  const [emoji, titulo, descricao] = mensagens[tipo];
  const aviso = tipo === "online" && previa && previa.state !== "clean"
    ? "\n⚠️ A execução anterior não terminou normalmente. Pode ter ocorrido uma queda, falha ou interrupção abrupta."
    : "";
  return { content: `${emoji} **NTMC — ${titulo}**\n${descricao}${aviso}\n**Horário:** ${tempo}`, allowedMentions: MENTIONS };
}

// Impede que uma espera de REST prenda a inicialização ou o encerramento.
// O Discord.js não oferece cancelamento por chamada de channel.send: se um
// envio já foi entregue ao REST, ele ainda pode concluir após este prazo.
async function comPrazo(fn, ms, externo) {
  const controlador = new AbortController();
  const abortar = () => controlador.abort();
  if (externo?.aborted) abortar();
  else externo?.addEventListener("abort", abortar, { once: true });
  let timer;
  let onAbort;
  try {
    if (controlador.signal.aborted) return false;
    const limite = new Promise(resolve => {
      onAbort = () => resolve(false);
      controlador.signal.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(abortar, ms);
    });
    const tarefa = Promise.resolve().then(() => {
      if (controlador.signal.aborted) return false;
      return fn(controlador.signal);
    });
    return await Promise.race([tarefa, limite]);
  } finally {
    clearTimeout(timer);
    controlador.signal.removeEventListener("abort", onAbort);
    externo?.removeEventListener("abort", abortar);
    abortar();
  }
}

function criarNotificadorStatus({ client, store, discord, logger = console,
  agora = Date.now, prazoAviso = PRAZO_AVISO_MS, prazoCanal = PRAZO_CANAL_MS,
  atrasoGateway = ATRASO_GATEWAY_MS, intervaloErro = INTERVALO_ERRO_MS }) {
  const { ChannelType, PermissionFlagsBits, MessageFlags } = discord;
  let execucao = null;
  let online = false;
  let parando = false;
  let ultimoErro = -Infinity;
  let avisoParada;
  const operacoes = new AbortController();
  const gateways = new Map();
  const configurando = new Map();
  let fila = Promise.resolve();

  function logErro(onde, error) {
    // Nunca inclui message, stack, URLs, tokens ou conteúdo de solicitações.
    // erroSeguro pode incluir mensagem de ErroConfiguracao, portanto use apenas
    // campos controlados pelo próprio notificador nas mensagens do Discord.
    logger.warn?.(`[status] ${onde}: ${erroSeguro(error)}`);
  }
  function iniciar() {
    try { execucao = store.iniciar(agora()); }
    catch (error) { logErro("não foi possível registrar início", error); }
  }
  function canalPermitido(canal, guildId) {
    if (!canal || canal.guildId !== guildId || canal.type !== ChannelType.GuildText || typeof canal.send !== "function") return false;
    const membro = canal.guild?.members?.me ?? client.user;
    if (!membro) return false;
    const permissoes = canal.permissionsFor?.(membro);
    return Boolean(permissoes?.has(PermissionFlagsBits.ViewChannel) && permissoes.has(PermissionFlagsBits.SendMessages));
  }
  async function enviar(guildId, channelId, payload, { signal, verificar = () => true } = {}) {
    try {
      return await comPrazo(async interno => {
        if (!client.guilds?.cache?.has(guildId)) return false;
        const canal = await client.channels.fetch(channelId);
        if (interno.aborted || !canalPermitido(canal, guildId) || !verificar()) return false;
        await canal.send(payload);
        return !interno.aborted;
      }, prazoCanal, signal);
    } catch (error) {
      logErro("falha ao enviar aviso", error);
      return false;
    }
  }
  async function distribuir(tipo, { previa = null, signal } = {}) {
    try {
      const destinos = store.listar().filter(r => client.guilds?.cache?.has(r.guild_id));
      if (!destinos.length || signal?.aborted) return;
      const payload = mensagemStatus(tipo, agora(), previa);
      let indice = 0, enviados = 0;
      await comPrazo(async interno => {
        await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, destinos.length) }, async () => {
          while (!interno.aborted && indice < destinos.length) {
            const { guild_id, channel_id } = destinos[indice++];
            const ok = await enviar(guild_id, channel_id, payload, { signal: interno,
              verificar: () => store.canal(guild_id) === channel_id });
            if (ok) enviados++;
          }
        }));
        return true;
      }, prazoAviso, signal);
      if (enviados !== destinos.length && !signal?.aborted) {
        logger.warn?.(`[status] ${tipo}: ${enviados}/${destinos.length} avisos confirmados.`);
      }
    } catch (error) { logErro("falha na distribuição", error); }
  }
  function agendar(tipo, previa) {
    if (parando) return Promise.resolve();
    // Serializa online e instabilidade, preservando a ordem dos avisos.
    const tarefa = fila.then(() => parando ? undefined : distribuir(tipo, { previa, signal: operacoes.signal }));
    fila = tarefa.catch(error => logErro("falha na fila", error));
    return fila;
  }
  function conectado() {
    if (parando || online) return Promise.resolve();
    online = true;
    return agendar("online", execucao?.previa);
  }
  function erroInicializacao() {
    return online && !parando ? agendar("inicializacao") : Promise.resolve();
  }
  function erroCliente() {
    if (!online || parando || agora() - ultimoErro < intervaloErro) return Promise.resolve();
    ultimoErro = agora();
    return agendar("cliente");
  }
  function gatewayDesconectado(_event, shardId = 0) {
    if (!online || parando || gateways.has(shardId)) return;
    const estado = { prolongado: false, timer: null };
    gateways.set(shardId, estado);
    estado.timer = setTimeout(() => {
      if (parando || gateways.get(shardId) !== estado) return;
      estado.prolongado = true;
      void agendar("gateway");
    }, atrasoGateway);
    estado.timer.unref?.();
  }
  function gatewayRestabelecido(shardId = 0) {
    const estado = gateways.get(shardId);
    if (!estado) return Promise.resolve();
    clearTimeout(estado.timer);
    gateways.delete(shardId);
    // Mesmo se o aviso de queda falhar, o de recuperação relata a interrupção.
    if (estado.prolongado && !parando) return agendar("recuperado");
    return Promise.resolve();
  }
  function encerrar(motivo, codigo) {
    if (avisoParada) return avisoParada;
    parando = true;
    operacoes.abort();
    for (const { timer } of gateways.values()) clearTimeout(timer);
    gateways.clear();
    configurando.clear();
    // Sem Gateway inicializado não sabemos se há autenticação REST válida.
    // O estado persistido avisará sobre a falha na próxima inicialização.
    avisoParada = online ? distribuir(codigo ? "fatal" : "parada") : Promise.resolve();
    return avisoParada;
  }
  function falhaEncerramento() {
    return online ? distribuir("falhaEncerramento") : Promise.resolve();
  }
  function finalizar(falha) {
    if (!execucao) return;
    try { store.finalizar(execucao.runId, falha, agora()); }
    catch (error) { logErro("não foi possível registrar encerramento", error); }
  }

  async function configurar(interaction) {
    const flags = MessageFlags.Ephemeral;
    if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: "❌ Somente administradores podem configurar as notificações de status.", flags });
    }
    if (parando) return interaction.reply({ content: "⚠️ O bot está encerrando. Tente novamente após iniciar.", flags });
    const guildId = interaction.guildId;
    const canal = interaction.options.getChannel("channel", true);
    const estado = interaction.options.getString("status", true);
    if (!canal?.id || (canal.guildId && canal.guildId !== guildId) || !["enable", "disable"].includes(estado)) {
      return interaction.reply({ content: "❌ Selecione um canal de texto deste servidor e um estado válido.", flags });
    }
    // Reserve antes de deferir: uma operação posterior invalida um enable antigo.
    const ticket = {};
    configurando.set(guildId, ticket);
    const atual = () => !parando && configurando.get(guildId) === ticket;
    try {
      await interaction.deferReply({ flags });
      if (!atual()) return interaction.editReply("⚠️ Configuração substituída por outra operação ou encerramento.");
      if (estado === "disable") {
        store.desativar(guildId);
        return interaction.editReply("✅ Notificações de status desativadas neste servidor.");
      }
      const ok = await enviar(guildId, canal.id, mensagemStatus("teste", agora()), {
        signal: operacoes.signal, verificar: atual,
      });
      if (!atual()) return interaction.editReply("⚠️ Configuração substituída por outra operação ou encerramento.");
      if (!ok) return interaction.editReply("❌ Não consegui enviar o aviso de teste. Confira as permissões Ver Canal e Enviar Mensagens. A configuração anterior foi mantida.");
      store.ativar(guildId, canal.id);
      return interaction.editReply(`✅ Notificações de status ativadas em <#${canal.id}>.`);
    } catch (error) {
      logErro("falha ao configurar", error);
      if (interaction.deferred) return interaction.editReply("❌ Não consegui atualizar a configuração de status.").catch(() => {});
      throw error;
    } finally {
      if (configurando.get(guildId) === ticket) configurando.delete(guildId);
    }
  }
  return { iniciar, conectado, erroInicializacao, erroCliente, gatewayDesconectado, gatewayRestabelecido, encerrar, falhaEncerramento, finalizar, configurar };
}

module.exports = { criarNotificadorStatus, mensagemStatus };
