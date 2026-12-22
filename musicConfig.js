const {
  getGuildConfig,
  updateGuildConfig,
} = require("./database/configManager");

// ======================================
// SALVAR CANAL DE MÚSICA
// ======================================

async function salvarCanal(guildId, canalId) {
  await updateGuildConfig(
    guildId,

    {
      music: {
        channelId: canalId,
      },
    },
  );
}

// ======================================
// PEGAR CANAL DE MÚSICA
// ======================================

async function obterCanal(guildId) {
  const config = await getGuildConfig(guildId);

  return config.music?.channelId || null;
}

module.exports = {
  salvarCanal,
  obterCanal,
};
