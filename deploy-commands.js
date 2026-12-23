const path = require("node:path");
const { carregarAmbiente, validarAmbiente, erroSeguro } = require("./utils/runtimeConfig");
const { carregarComandos, serializarComandos } = require("./utils/moduleLoader");

// Não acessa o Discord até a validação de todos os comandos e credenciais.
async function registrarComandos({ env = process.env, discord, carregar = carregarComandos } = {}) {
  const { token, clientId } = validarAmbiente(env, { deploy: true });
  const comandos = serializarComandos(carregar(path.join(__dirname, "commands")));
  const { REST, Routes } = discord ?? require("discord.js");
  const rest = new REST({ version: "10" }).setToken(token);
  await rest.put(Routes.applicationCommands(clientId), { body: comandos });
  return comandos.length;
}

async function main() {
  try {
    process.chdir(__dirname);
    carregarAmbiente(__dirname);
    console.log("Registrando comandos globais do NTMC...");
    const total = await registrarComandos();
    console.log(`Comandos registrados com sucesso! (${total})`);
  } catch (error) {
    console.error(`Falha no registro dos comandos: ${erroSeguro(error)}.`);
    process.exitCode = 1;
  } finally {
    // O import dos comandos pode abrir o SQLite; não abrir outro banco só para fechar.
    const modulo = require.cache[require.resolve("./database/database")];
    if (modulo?.exports?.open) modulo.exports.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Falha no deploy: ${erroSeguro(error)}.`);
    process.exitCode = 1;
  });
}

module.exports = { registrarComandos };
