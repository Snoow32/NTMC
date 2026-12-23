const { PermissionFlagsBits } = require("discord.js");

const COMANDOS_ADMIN = new Set(["config", "mod", "say"]);
const RANK_ADMIN = new Set(["add", "remove", "reset"]);
const MODAIS_MOD = new Set(["mod_ban", "mod_kick"]);

// Retorna a mensagem de recusa ou null quando o comando pode prosseguir.
function erroPermissao(interaction) {
  let admin = false;
  let gerenciarMensagens = false;

  if (interaction.isModalSubmit()) {
    admin = MODAIS_MOD.has(interaction.customId);
  } else {
    const comando = interaction.commandName;
    admin = COMANDOS_ADMIN.has(comando) ||
      (comando === "rank" && RANK_ADMIN.has(interaction.options.getSubcommand(false)));
    gerenciarMensagens = comando === "clear";
  }

  if (admin && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return "❌ Somente administradores podem usar este recurso.";
  }

  if (gerenciarMensagens && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
    return "❌ Você precisa da permissão Gerenciar Mensagens para usar este recurso.";
  }

  return null;
}

function canalBloqueado(config, channelId) {
  return Boolean(channelId && Array.isArray(config?.blockChannels) &&
    config.blockChannels.includes(channelId));
}

// Usar somente depois de verificar a autorização administrativa.
function ehDesbloqueio(interaction) {
  return interaction.commandName === "mod" &&
    interaction.options.getSubcommand(false) === "unblock";
}

module.exports = { erroPermissao, canalBloqueado, ehDesbloqueio };
