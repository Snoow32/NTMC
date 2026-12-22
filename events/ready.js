const {
  Events,
} = require("discord.js");

const {
  inicializarAutoKickGuild,
} = require("./voiceStateUpdate");

const {
  iniciarMonitorPubgNews,
} = require("../services/pubgNews");

module.exports = {
  name:
    Events.ClientReady,

  once:
    true,

  async execute(
    client,
  ) {
    console.log(
      `✅ Bot NTMC está online - ${process.env.VERSION}`,
    );

    // ==========================================
    // INICIALIZA BASELINE DO AUTO-KICK
    // ==========================================
    //
    // Exemplo:
    //
    // Antes do bot iniciar:
    //
    // MemberDisconnect count = 5
    //
    // Esses 5 são registrados como baseline
    // e NÃO são tratados como ações novas.
    // ==========================================

    let inicializados =
      0;

    let falhas =
      0;

    for (
      const guild
      of client.guilds
        .cache
        .values()
    ) {
      const sucesso =
        await inicializarAutoKickGuild(
          guild,
        );

      if (
        sucesso
      ) {
        inicializados++;
      } else {
        falhas++;
      }
    }

    console.log(
      `⚡ Auto-kick preparado em ${inicializados} servidor(es).` +
        (
          falhas > 0

            ? ` Falhou em ${falhas} servidor(es).`

            : ""
        ),
    );

    // ==========================================
    // MONITOR DE NOTÍCIAS DO PUBG
    // ==========================================

    await iniciarMonitorPubgNews(
      client,
    );
  },
};