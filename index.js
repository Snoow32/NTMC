require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Client, GatewayIntentBits, Collection } = require("discord.js");

const client = new Client({
  // Menções não devem disparar notificações por padrão.
  // Recursos que precisam notificar alguém devem declarar a exceção.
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

// ==============================
// LEITURA DE COMANDOS
// ==============================

client.commands = new Collection();
const commandsPath = path.join(__dirname, "commands");

if (!fs.existsSync(commandsPath)) fs.mkdirSync(commandsPath);

const commandFiles = fs
  .readdirSync(commandsPath)
  .filter((file) => file.endsWith(".js"));
for (const file of commandFiles) {
  const filePath = path.join(commandsPath, file);
  const command = require(filePath);
  if ("data" in command && "execute" in command) {
    client.commands.set(command.data.name, command);
  }
}

// ==============================
// LEITURA DE EVENTOS
// ==============================

const eventsPath = path.join(__dirname, "events");

const eventFiles = fs
  .readdirSync(eventsPath)
  .filter((file) => file.endsWith(".js"));

for (const file of eventFiles) {
  const filePath = path.join(eventsPath, file);

  const event = require(filePath);

  const executarEvento = async (...args) => {
    try {
      await event.execute(...args);
    } catch (error) {
      console.error(
        `❌ Erro no evento "${event.name}" (${file}):`,
        error,
      );
    }
  };

  if (event.once) {
    client.once(event.name, executarEvento);
  } else {
    client.on(event.name, executarEvento);
  }
}

client.login(process.env.DISCORD_TOKEN);
