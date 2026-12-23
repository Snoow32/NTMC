const { Events, AttachmentBuilder } = require("discord.js");

const { criarCartaoWelcome } = require("../services/welcomeCard");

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

    const mensagem = {
      content: `🎉 Olá <@${member.id}>, seja bem-vindo(a) ao servidor!`,
      // Preserva a notificação de boas-vindas apenas para o novo membro.
      allowedMentions: { parse: [], users: [member.id], repliedUser: false },
    };

    let attachment;
    try {
      attachment = new AttachmentBuilder(await criarCartaoWelcome(member.user), {
        name: "welcome-image.png",
      });
    } catch (erro) {
      console.warn("[welcome] cartão indisponível", erro.code ?? erro.name);
      return channel.send(mensagem);
    }

    try {
      return await channel.send({ ...mensagem, files: [attachment] });
    } catch (erro) {
      // Reenvia sem imagem apenas se o Discord rejeitou o anexo/permissão.
      // Erros de rede são ambíguos e não devem provocar notificações duplicadas.
      if (![50013, 40005, 50035].includes(Number(erro.code)) && erro.status !== 413) throw erro;
      console.warn("[welcome] envio com imagem recusado", erro.code ?? erro.status);
      return channel.send(mensagem);
    }
  },
};
