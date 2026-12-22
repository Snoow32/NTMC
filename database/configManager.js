const db =
  require("./database");


// ==================================================
// CONFIGURAÇÃO PADRÃO DE CADA SERVIDOR
// ==================================================

function criarConfigServidor() {
  return {
    // ==========================================
    // AUDIT LOG
    // ==========================================

    auditLog: {
      active:
        false,

      channelId:
        null,

      deleteAfter:
        0,
    },


    // ==========================================
    // BOAS-VINDAS
    // ==========================================

    welcome: {
      channelId:
        null,
    },


    // ==========================================
    // AUTO ROLE
    // ==========================================

    autoRole: {
      user: {
        roleId:
          null,

        active:
          false,
      },

      bot: {
        roleId:
          null,

        active:
          false,
      },
    },


    // ==========================================
    // MÚSICA
    // ==========================================

    music: {
      channelId:
        null,
    },


    // ==========================================
    // CANAIS BLOQUEADOS
    // ==========================================

    blockChannels:
      [],


    // ==========================================
    // AUTO-KICK
    // ==========================================

    autoKick:
      [],


    // ==========================================
    // PUBG RANK
    // ==========================================

    pubgRank:
      [],


    // ==========================================
    // PUBG NEWS
    // ==========================================

    pubgNews: {
      active:
        false,

      channelId:
        null,

      lastNewsId:
        null,
    },
  };
}


// ==================================================
// DEEP MERGE
//
// Mantém o mesmo comportamento do seu
// configManager antigo.
// ==================================================

function mergeDeep(
  original,
  novosDados,
) {
  for (
    const chave
    in novosDados
  ) {
    const valorNovo =
      novosDados[chave];


    if (
      valorNovo !==
        null &&

      typeof valorNovo ===
        "object" &&

      !Array.isArray(
        valorNovo,
      )
    ) {
      if (
        !original[chave] ||

        typeof original[chave] !==
          "object" ||

        Array.isArray(
          original[chave],
        )
      ) {
        original[chave] =
          {};
      }


      mergeDeep(
        original[chave],
        valorNovo,
      );
    } else {
      // ========================================
      // Arrays são substituídos inteiros,
      // igual acontecia no JSON antigo.
      // ========================================

      original[chave] =
        valorNovo;
    }
  }


  return original;
}


// ==================================================
// NORMALIZA CONFIG
// ==================================================

function normalizarConfig(
  config,
) {
  const normalizada =
    mergeDeep(
      criarConfigServidor(),

      config || {},
    );


  if (
    !Array.isArray(
      normalizada
        .blockChannels,
    )
  ) {
    normalizada
      .blockChannels =
      [];
  }


  if (
    !Array.isArray(
      normalizada.autoKick,
    )
  ) {
    normalizada.autoKick =
      [];
  }


  if (
    !Array.isArray(
      normalizada.pubgRank,
    )
  ) {
    normalizada.pubgRank =
      [];
  }


  return normalizada;
}


// ==================================================
// BOOLEANOS
//
// SQLite não possui BOOLEAN real.
// Usamos:
//
// 0 = false
// 1 = true
// ==================================================

function paraBoolean(
  valor,
) {
  return (
    valor === 1
  );
}


function paraInteiroBoolean(
  valor,
) {
  return (
    valor
      ? 1
      : 0
  );
}


// ==================================================
// PREPARED STATEMENTS
// ==================================================


// ==========================================
// SERVIDOR
// ==========================================

const inserirGuildPadrao =
  db.prepare(`
    INSERT OR IGNORE
    INTO guild_settings (
      guild_id
    )
    VALUES (?);
  `);


const buscarGuild =
  db.prepare(`
    SELECT *
    FROM guild_settings
    WHERE guild_id = ?;
  `);


const listarGuilds =
  db.prepare(`
    SELECT guild_id
    FROM guild_settings
    ORDER BY guild_id;
  `);


// ==========================================
// ATUALIZA CONFIGURAÇÕES PRINCIPAIS
// ==========================================

const atualizarGuild =
  db.prepare(`
    INSERT INTO guild_settings (
      guild_id,

      audit_active,
      audit_channel_id,
      audit_delete_after,

      welcome_channel_id,

      autorole_user_role_id,
      autorole_user_active,

      autorole_bot_role_id,
      autorole_bot_active,

      music_channel_id,

      pubg_news_active,
      pubg_news_channel_id,
      pubg_news_last_news_id,

      updated_at
    )
    VALUES (
      @guild_id,

      @audit_active,
      @audit_channel_id,
      @audit_delete_after,

      @welcome_channel_id,

      @autorole_user_role_id,
      @autorole_user_active,

      @autorole_bot_role_id,
      @autorole_bot_active,

      @music_channel_id,

      @pubg_news_active,
      @pubg_news_channel_id,
      @pubg_news_last_news_id,

      CURRENT_TIMESTAMP
    )

    ON CONFLICT(guild_id)
    DO UPDATE SET

      audit_active =
        excluded.audit_active,

      audit_channel_id =
        excluded.audit_channel_id,

      audit_delete_after =
        excluded.audit_delete_after,

      welcome_channel_id =
        excluded.welcome_channel_id,

      autorole_user_role_id =
        excluded.autorole_user_role_id,

      autorole_user_active =
        excluded.autorole_user_active,

      autorole_bot_role_id =
        excluded.autorole_bot_role_id,

      autorole_bot_active =
        excluded.autorole_bot_active,

      music_channel_id =
        excluded.music_channel_id,

      pubg_news_active =
        excluded.pubg_news_active,

      pubg_news_channel_id =
        excluded.pubg_news_channel_id,

      pubg_news_last_news_id =
        excluded.pubg_news_last_news_id,

      updated_at =
        CURRENT_TIMESTAMP;
  `);


// ==================================================
// BLOCKED CHANNELS
// ==================================================

const listarCanaisBloqueados =
  db.prepare(`
    SELECT channel_id
    FROM blocked_channels
    WHERE guild_id = ?
    ORDER BY rowid;
  `);


const apagarCanaisBloqueados =
  db.prepare(`
    DELETE
    FROM blocked_channels
    WHERE guild_id = ?;
  `);


const inserirCanalBloqueado =
  db.prepare(`
    INSERT INTO blocked_channels (
      guild_id,
      channel_id
    )
    VALUES (?, ?);
  `);


// ==================================================
// AUTO-KICK
// ==================================================

const listarAutoKick =
  db.prepare(`
    SELECT
      user_id,
      target_id,
      active

    FROM autokick_rules

    WHERE guild_id = ?

    ORDER BY rowid;
  `);


const apagarAutoKick =
  db.prepare(`
    DELETE
    FROM autokick_rules
    WHERE guild_id = ?;
  `);


const inserirAutoKick =
  db.prepare(`
    INSERT INTO autokick_rules (
      guild_id,
      user_id,
      target_id,
      active
    )
    VALUES (?, ?, ?, ?);
  `);


// ==================================================
// PUBG RANK
// ==================================================

const listarPubgRank =
  db.prepare(`
    SELECT
      account_id,
      nick,
      added_at,
      added_by

    FROM pubg_rank_players

    WHERE guild_id = ?

    ORDER BY rowid;
  `);


const apagarPubgRank =
  db.prepare(`
    DELETE
    FROM pubg_rank_players
    WHERE guild_id = ?;
  `);


const inserirPubgRank =
  db.prepare(`
    INSERT INTO pubg_rank_players (
      guild_id,
      account_id,
      nick,
      added_at,
      added_by
    )
    VALUES (?, ?, ?, ?, ?);
  `);


// ==================================================
// GARANTE QUE O SERVIDOR EXISTE
// ==================================================

function garantirGuild(
  guildId,
) {
  inserirGuildPadrao
    .run(
      guildId,
    );
}


// ==================================================
// LÊ CONFIGURAÇÃO DE UM SERVIDOR
// ==================================================

function lerGuildConfigSync(
  guildId,
) {
  garantirGuild(
    guildId,
  );


  const row =
    buscarGuild.get(
      guildId,
    );


  const config =
    criarConfigServidor();


  // ==========================================
  // AUDIT
  // ==========================================

  config.auditLog = {
    active:
      paraBoolean(
        row.audit_active,
      ),

    channelId:
      row.audit_channel_id,

    deleteAfter:
      row.audit_delete_after,
  };


  // ==========================================
  // WELCOME
  // ==========================================

  config.welcome = {
    channelId:
      row.welcome_channel_id,
  };


  // ==========================================
  // AUTO ROLE
  // ==========================================

  config.autoRole = {
    user: {
      roleId:
        row
          .autorole_user_role_id,

      active:
        paraBoolean(
          row
            .autorole_user_active,
        ),
    },

    bot: {
      roleId:
        row
          .autorole_bot_role_id,

      active:
        paraBoolean(
          row
            .autorole_bot_active,
        ),
    },
  };


  // ==========================================
  // MUSIC
  // ==========================================

  config.music = {
    channelId:
      row.music_channel_id,
  };


  // ==========================================
  // PUBG NEWS
  // ==========================================

  config.pubgNews = {
    active:
      paraBoolean(
        row.pubg_news_active,
      ),

    channelId:
      row
        .pubg_news_channel_id,

    lastNewsId:
      row
        .pubg_news_last_news_id,
  };


  // ==========================================
  // BLOCKED CHANNELS
  // ==========================================

  config.blockChannels =
    listarCanaisBloqueados
      .all(
        guildId,
      )
      .map(
        (item) =>
          item.channel_id,
      );


  // ==========================================
  // AUTO-KICK
  // ==========================================

  config.autoKick =
    listarAutoKick
      .all(
        guildId,
      )
      .map(
        (item) => ({
          usuarioId:
            item.user_id,

          alvoId:
            item.target_id,

          active:
            paraBoolean(
              item.active,
            ),
        }),
      );


  // ==========================================
  // PUBG RANK
  // ==========================================

  config.pubgRank =
    listarPubgRank
      .all(
        guildId,
      )
      .map(
        (item) => ({
          accountId:
            item.account_id,

          nick:
            item.nick,

          addedAt:
            item.added_at,

          addedBy:
            item.added_by,
        }),
      );


  return config;
}


// ==================================================
// SALVA CONFIGURAÇÃO COMPLETA DE UM SERVIDOR
// ==================================================

function salvarGuildConfigSync(
  guildId,
  config,
) {
  const normalizada =
    normalizarConfig(
      config,
    );


  // ==========================================
  // CONFIGURAÇÕES PRINCIPAIS
  // ==========================================

  atualizarGuild.run({
    guild_id:
      guildId,


    audit_active:
      paraInteiroBoolean(
        normalizada
          .auditLog
          .active,
      ),


    audit_channel_id:
      normalizada
        .auditLog
        .channelId ||
      null,


    audit_delete_after:
      Number.isFinite(
        Number(
          normalizada
            .auditLog
            .deleteAfter,
        ),
      )

        ? Math.max(
            0,

            Math.trunc(
              Number(
                normalizada
                  .auditLog
                  .deleteAfter,
              ),
            ),
          )

        : 0,


    welcome_channel_id:
      normalizada
        .welcome
        .channelId ||
      null,


    autorole_user_role_id:
      normalizada
        .autoRole
        .user
        .roleId ||
      null,


    autorole_user_active:
      paraInteiroBoolean(
        normalizada
          .autoRole
          .user
          .active,
      ),


    autorole_bot_role_id:
      normalizada
        .autoRole
        .bot
        .roleId ||
      null,


    autorole_bot_active:
      paraInteiroBoolean(
        normalizada
          .autoRole
          .bot
          .active,
      ),


    music_channel_id:
      normalizada
        .music
        .channelId ||
      null,


    pubg_news_active:
      paraInteiroBoolean(
        normalizada
          .pubgNews
          .active,
      ),


    pubg_news_channel_id:
      normalizada
        .pubgNews
        .channelId ||
      null,


    pubg_news_last_news_id:
      normalizada
        .pubgNews
        .lastNewsId ||
      null,
  });


  // ==================================================
  // BLOCKED CHANNELS
  //
  // Reescrevemos somente a lista deste servidor.
  // ==================================================

  apagarCanaisBloqueados
    .run(
      guildId,
    );


  for (
    const channelId
    of normalizada
      .blockChannels
  ) {
    if (!channelId) {
      continue;
    }


    inserirCanalBloqueado
      .run(
        guildId,

        String(
          channelId,
        ),
      );
  }


  // ==================================================
  // AUTO-KICK
  // ==================================================

  apagarAutoKick
    .run(
      guildId,
    );


  for (
    const regra
    of normalizada.autoKick
  ) {
    if (
      !regra?.usuarioId ||
      !regra?.alvoId
    ) {
      continue;
    }


    inserirAutoKick
      .run(
        guildId,

        String(
          regra.usuarioId,
        ),

        String(
          regra.alvoId,
        ),

        paraInteiroBoolean(
          regra.active,
        ),
      );
  }


  // ==================================================
  // PUBG RANK
  // ==================================================

  apagarPubgRank
    .run(
      guildId,
    );


  for (
    const jogador
    of normalizada.pubgRank
  ) {
    if (
      !jogador?.accountId ||
      !jogador?.nick
    ) {
      continue;
    }


    inserirPubgRank
      .run(
        guildId,

        String(
          jogador.accountId,
        ),

        String(
          jogador.nick,
        ),

        jogador.addedAt ||
          null,

        jogador.addedBy ||
          null,
      );
  }


  return normalizada;
}


// ==================================================
// TRANSAÇÃO:
// UPDATE NORMAL
// ==================================================

const transacaoAtualizarGuild =
  db.transaction(
    (
      guildId,
      novosDados,
    ) => {
      const config =
        lerGuildConfigSync(
          guildId,
        );


      mergeDeep(
        config,
        novosDados,
      );


      return salvarGuildConfigSync(
        guildId,
        config,
      );
    },
  );


// ==================================================
// TRANSAÇÃO:
// UPDATE ATÔMICO
// ==================================================

const transacaoAtualizarGuildAtomic =
  db.transaction(
    (
      guildId,
      modificador,
    ) => {
      const config =
        lerGuildConfigSync(
          guildId,
        );


      const resultado =
        modificador(
          config,
        );


      // ========================================
      // TRANSAÇÃO SQLITE É SÍNCRONA
      //
      // Atualmente todos os modificadores do
      // seu projeto também são síncronos.
      // ========================================

      if (
        resultado &&
        typeof resultado.then ===
          "function"
      ) {
        throw new TypeError(
          "O modificador de updateGuildConfigAtomic precisa ser síncrono.",
        );
      }


      const configSalva =
        salvarGuildConfigSync(
          guildId,
          config,
        );


      return {
        config:
          configSalva,

        resultado,
      };
    },
  );


// ==================================================
// SALVAR TUDO
// ==================================================

const transacaoSalvarTudo =
  db.transaction(
    (
      configCompleta,
    ) => {
      // ========================================
      // As tabelas filhas possuem
      // ON DELETE CASCADE.
      // ========================================

      db.prepare(`
        DELETE FROM guild_settings;
      `).run();


      for (
        const [
          guildId,
          config,
        ]
        of Object.entries(
          configCompleta || {},
        )
      ) {
        salvarGuildConfigSync(
          guildId,
          config,
        );
      }
    },
  );


// ==================================================
// SET GUILD VALUE
// ==================================================

const transacaoSetGuildValue =
  db.transaction(
    (
      guildId,
      caminho,
      valor,
    ) => {
      const config =
        lerGuildConfigSync(
          guildId,
        );


      const partes =
        caminho.split(
          ".",
        );


      let objeto =
        config;


      for (
        let i = 0;
        i <
          partes.length - 1;
        i++
      ) {
        const chave =
          partes[i];


        if (
          !objeto[chave] ||

          typeof objeto[chave] !==
            "object" ||

          Array.isArray(
            objeto[chave],
          )
        ) {
          objeto[chave] =
            {};
        }


        objeto =
          objeto[chave];
      }


      objeto[
        partes[
          partes.length - 1
        ]
      ] = valor;


      return salvarGuildConfigSync(
        guildId,
        config,
      );
    },
  );


// ==================================================
// CARREGAR CONFIGURAÇÃO COMPLETA
// ==================================================

async function carregarTudo() {
  const resultado =
    {};


  const guilds =
    listarGuilds.all();


  for (
    const {
      guild_id,
    }
    of guilds
  ) {
    resultado[
      guild_id
    ] =
      lerGuildConfigSync(
        guild_id,
      );
  }


  return resultado;
}


// ==================================================
// SALVAR CONFIGURAÇÃO COMPLETA
// ==================================================

async function salvarTudo(
  config,
) {
  transacaoSalvarTudo(
    config || {},
  );


  return carregarTudo();
}


// ==================================================
// PEGAR CONFIGURAÇÃO DO SERVIDOR
// ==================================================

async function getGuildConfig(
  guildId,
) {
  return lerGuildConfigSync(
    guildId,
  );
}


// ==================================================
// UPDATE NORMAL
// ==================================================

async function updateGuildConfig(
  guildId,
  novosDados,
) {
  return transacaoAtualizarGuild(
    guildId,
    novosDados,
  );
}


// ==================================================
// UPDATE ATÔMICO
// ==================================================

async function updateGuildConfigAtomic(
  guildId,
  modificador,
) {
  if (
    typeof modificador !==
      "function"
  ) {
    throw new TypeError(
      "O modificador precisa ser uma função.",
    );
  }


  return transacaoAtualizarGuildAtomic(
    guildId,
    modificador,
  );
}


// ==================================================
// ALTERAR UM VALOR ESPECÍFICO
// ==================================================

async function setGuildValue(
  guildId,
  caminho,
  valor,
) {
  if (
    typeof caminho !==
      "string" ||

    !caminho.trim()
  ) {
    throw new TypeError(
      "O caminho precisa ser uma string válida.",
    );
  }


  return transacaoSetGuildValue(
    guildId,
    caminho,
    valor,
  );
}


// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  carregarTudo,

  salvarTudo,

  getGuildConfig,

  updateGuildConfig,

  updateGuildConfigAtomic,

  setGuildValue,
};