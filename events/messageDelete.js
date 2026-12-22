const { Events, EmbedBuilder } = require("discord.js");

const { getGuildConfig } = require("../database/configManager");

const {
  agendarExclusaoLog,
} = require(
  "../utils/auditLogUtils",
);

module.exports = {
  name: Events.MessageDelete,

  once: false,

  async execute(message) {

    if (message.partial || message.author?.bot) {
      return;
    }

    if (!message.guild) {
      return;
    }

    const config = await getGuildConfig(message.guild.id);

    if (
      !config.auditLog ||
      !config.auditLog.active ||
      !config.auditLog.channelId
    ) {
      return;
    }

    const channel = message.guild.channels.cache.get(config.auditLog.channelId);

    if (!channel) {
      return;
    }

    const conteudo =
      message.content || "[Mensagem sem texto ou contendo apenas mídias]";

    const embed = new EmbedBuilder()

      .setTitle("🗑️ Mensagem Apagada")

      .setDescription(
        `**Autor:** ${message.author}\n` +
          `**Canal:** ${message.channel}\n\n` +
          `**Conteúdo:**\n${conteudo}`,
      )

      .setColor("#ff3333")

      .setTimestamp();

    const mensagemLog = await channel.send({
      embeds: [embed],
    });

    agendarExclusaoLog(
      mensagemLog,
      config.auditLog.deleteAfter,
    );
  },
};
