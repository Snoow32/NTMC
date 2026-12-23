const path = require("node:path");
const { carregarAmbiente, validarAmbiente, erroSeguro } = require("./utils/runtimeConfig");
const { carregarComandos, carregarEventos } = require("./utils/moduleLoader");
const { criarCicloVida } = require("./utils/lifecycle");

function criarCliente(discord = require("discord.js")) {
  const { Client, GatewayIntentBits, Collection } = discord;
  const client = new Client({
    // Notificações devem ser autorizadas explicitamente por cada recurso.
    allowedMentions: { parse: [], repliedUser: false },
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildVoiceStates,
    ],
  });
  client.commands = new Collection();
  return client;
}

async function iniciar() {
  process.chdir(__dirname);
  carregarAmbiente(__dirname);
  const { token, ausentes } = validarAmbiente();
  if (!process.env.VERSION?.trim()) process.env.VERSION = require("./package.json").version;
  if (ausentes.length) console.warn(`Integrações opcionais sem chave: ${ausentes.join(", ")}.`);
  const client = criarCliente();
  const comandos = carregarComandos(path.join(__dirname, "commands"));
  const eventos = carregarEventos(path.join(__dirname, "events"));
  const db = require("./database/database");
  const { pararMonitorPubgNews } = require("./services/pubgNews");
  const { encerrarMusicas } = require("./musicPlayer");
  const { cancelarClipes } = require("./utils/pubgClipLimiter");
  const ciclo = criarCicloVida({ client, pararMonitor: pararMonitorPubgNews,
    pararMusicas: encerrarMusicas, pararClipes: cancelarClipes,
    fecharBanco: () => { if (db.open) db.close(); } });
  for (const [nome, comando] of comandos) client.commands.set(nome, comando);
  for (const { arquivo, evento } of eventos) {
    const executar = ciclo.envolverEvento(evento, arquivo);
    if (evento.once) client.once(evento.name, executar);
    else client.on(evento.name, executar);
  }
  client.on("error", (error) => console.error(`Erro do cliente Discord: ${erroSeguro(error)}`));
  ciclo.registrarSinais();
  try {
    await client.login(token);
  } catch (error) {
    if (!ciclo.encerrando) console.error(`Falha no login do Discord: ${erroSeguro(error)}.`);
    await ciclo.encerrar("falha de login", 1);
  }
}

if (require.main === module) {
  iniciar().catch((error) => {
    console.error(`Não foi possível iniciar o NTMC: ${erroSeguro(error)}`);
    process.exit(1);
  });
}

module.exports = { criarCliente, iniciar };
