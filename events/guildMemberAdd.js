const { Events, AttachmentBuilder } = require("discord.js");

const Canvas = require("canvas");

const { getGuildConfig } = require("../database/configManager");

module.exports = {
  name: Events.GuildMemberAdd,

  once: false,

  async execute(member) {
    const config = await getGuildConfig(member.guild.id);

    // ======================================
    // AUTO ROLE
    // ======================================

    if (
      config.autoRole
    ) {
      const tipo =
        member.user.bot
          ? "bot"
          : "user";


      const configCargo =
        config.autoRole[
          tipo
        ];


      if (
        configCargo &&
        configCargo.active &&
        configCargo.roleId
      ) {
        const cargo =
          member.guild.roles
            .cache
            .get(
              configCargo.roleId,
            );


        // ====================================
        // CARGO NÃO EXISTE MAIS
        // ====================================

        if (!cargo) {
          console.warn(
            `⚠️ Auto-role ignorado no servidor ${member.guild.id}: cargo ${configCargo.roleId} não existe mais.`,
          );
        }


        // ====================================
        // CARGO EXISTE, MAS NÃO É GERENCIÁVEL
        // ====================================

        else if (
          !cargo.editable
        ) {
          console.warn(
            `⚠️ Auto-role ignorado no servidor ${member.guild.id}: o bot não consegue atribuir o cargo ${cargo.name}.`,
          );
        }


        // ====================================
        // PODE ATRIBUIR
        // ====================================

        else {
          try {
            await member.roles
              .add(
                cargo,
              );
          } catch (
            error
          ) {
            console.error(
              `Erro ao adicionar cargo para ${member.user.tag}:`,
              error,
            );
          }
        }
      }
    }

    // ======================================
    // BOAS-VINDAS
    // ======================================

    const channelId = config.welcome?.channelId;

    if (!channelId) {
      return;
    }

    const channel = member.guild.channels.cache.get(channelId);

    if (!channel) {
      return;
    }

    const canvas = Canvas.createCanvas(
      450,

      250,
    );

    const ctx = canvas.getContext("2d");

    ctx.clearRect(
      0,

      0,

      canvas.width,

      canvas.height,
    );

    const avatarURL = member.user.displayAvatarURL({
      extension: "png",

      size: 256,
    });

    const avatar = await Canvas.loadImage(avatarURL);

    ctx.save();

    ctx.beginPath();

    ctx.arc(
      225,

      75,

      60,

      0,

      Math.PI * 2,

      true,
    );

    ctx.closePath();

    ctx.clip();

    ctx.drawImage(
      avatar,

      165,

      15,

      120,

      120,
    );

    ctx.restore();

    ctx.font = "32px sans-serif";

    ctx.fillStyle = "#ffffff";

    ctx.textAlign = "center";

    ctx.fillText(
      "Bem-vindo(a),",

      225,

      165,
    );

    ctx.font = "bold 42px sans-serif";

    ctx.fillStyle = "#ffffff";

    ctx.fillText(
      `${member.user.displayName}!`,

      225,

      215,
    );

    const attachment = new AttachmentBuilder(
      canvas.toBuffer("image/png"),

      {
        name: "welcome-image.png",
      },
    );

    await channel.send({
      content: `🎉 Olá <@${member.id}>, seja bem-vindo(a) ao servidor!`,

      files: [attachment],
      // Preserva a notificação de boas-vindas apenas para o novo membro.
      allowedMentions: { parse: [], users: [member.id], repliedUser: false },
    });
  },
};
