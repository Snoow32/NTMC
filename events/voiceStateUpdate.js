const {
  Events,
  AuditLogEvent,
} = require("discord.js");

const {
  getGuildConfig,
} = require("../database/configManager");

// ==================================================
// ALTERAÇÕES RECENTES DE VOZ
// ==================================================

const voiceChanges = new Map();

let contadorMudancas = 0;

const TEMPO_RETENCAO = 10000;

// ==================================================
// ESTADO DO AUDIT LOG PARA AUTO-KICK
// ==================================================
//
// MEMBER_DISCONNECT pode atualizar uma entrada já
// existente do Audit Log sem criar um novo evento.
//
// Por isso acompanhamos os valores de "count"
// manualmente.
// ==================================================

const estadosAuditDisconnect = new Map();

const filasAutoKick = new Map();

const desconexoesGeradasPeloBot = new Map();

const LIMITE_LOGS_DISCONNECT = 20;

const TENTATIVAS_AUDIT = 7;

const INTERVALO_AUDIT = 400;

const DELTA_MAX_IDADE = 10000;

const MARCACAO_BOT_TTL = 5000;

// ==================================================
// ESPERA
// ==================================================

function esperar(ms) {
  return new Promise((resolve) =>
    setTimeout(resolve, ms),
  );
}

// ==================================================
// ESTADO DO AUDIT LOG DO SERVIDOR
// ==================================================

function obterEstadoAudit(guildId) {
  if (!estadosAuditDisconnect.has(guildId)) {
    estadosAuditDisconnect.set(
      guildId,
      {
        inicializado: false,

        inicializando: null,

        entries: new Map(),
      },
    );
  }

  return estadosAuditDisconnect.get(
    guildId,
  );
}

// ==================================================
// PEGA COUNT DA ENTRADA
// ==================================================

function obterContagem(entry) {
  const count =
    Number(
      entry.extra?.count ?? 0,
    );

  return (
    Number.isFinite(count) &&
    count >= 0
  )
    ? count
    : 0;
}

// ==================================================
// PEGA EXECUTOR
// ==================================================

function obterExecutorId(entry) {
  return (
    entry.executorId ??
    entry.executor?.id ??
    null
  );
}

// ==================================================
// BUSCA AUDIT LOGS DE DISCONNECT
// ==================================================

async function buscarAuditDisconnect(
  guild,
) {
  return guild.fetchAuditLogs({
    type:
      AuditLogEvent.MemberDisconnect,

    limit:
      LIMITE_LOGS_DISCONNECT,
  });
}

// ==================================================
// INICIALIZA O AUTO-KICK NO SERVIDOR
//
// Isso cria o baseline.
//
// Exemplo:
//
// Audit Log atual:
// count = 8
//
// O bot inicia.
//
// Esses 8 não são considerados ações novas.
// ==================================================

async function inicializarAutoKickGuild(
  guild,
) {
  const estado =
    obterEstadoAudit(
      guild.id,
    );

  // ==========================================
  // JÁ ESTÁ INICIALIZANDO
  // ==========================================

  if (estado.inicializando) {
    return estado.inicializando;
  }

  estado.inicializando =
    (async () => {
      try {
        const logs =
          await buscarAuditDisconnect(
            guild,
          );

        estado.entries.clear();

        for (
          const entry
          of logs.entries.values()
        ) {
          estado.entries.set(
            entry.id,
            {
              count:
                obterContagem(
                  entry,
                ),

              pending: 0,

              executorId:
                obterExecutorId(
                  entry,
                ),

              createdTimestamp:
                entry.createdTimestamp,

              lastDeltaAt: 0,
            },
          );
        }

        estado.inicializado =
          true;

        return true;
      } catch (error) {
        estado.inicializado =
          false;

        console.error(
          `❌ Não foi possível inicializar o Audit Log de auto-kick no servidor ${guild.id}:`,
          error,
        );

        return false;
      } finally {
        estado.inicializando =
          null;
      }
    })();

  return estado.inicializando;
}

// ==================================================
// ATUALIZA O ESTADO DO AUDIT LOG
// ==================================================

async function atualizarAuditDisconnect(
  guild,
) {
  const estado =
    obterEstadoAudit(
      guild.id,
    );

  const logs =
    await buscarAuditDisconnect(
      guild,
    );

  const agora =
    Date.now();

  const idsAtuais =
    new Set();

  for (
    const entry
    of logs.entries.values()
  ) {
    idsAtuais.add(
      entry.id,
    );

    const count =
      obterContagem(
        entry,
      );

    const executorId =
      obterExecutorId(
        entry,
      );

    const anterior =
      estado.entries.get(
        entry.id,
      );

    // ==========================================
    // NOVA ENTRADA
    // ==========================================

    if (!anterior) {
      estado.entries.set(
        entry.id,
        {
          count,

          pending:
            estado.inicializado
              ? count
              : 0,

          executorId,

          createdTimestamp:
            entry.createdTimestamp,

          lastDeltaAt:
            estado.inicializado &&
            count > 0
              ? agora
              : 0,
        },
      );

      continue;
    }

    // ==========================================
    // COUNT AUMENTOU
    //
    // Exemplo:
    //
    // antes = 3
    // agora = 4
    //
    // houve 1 nova desconexão
    // ==========================================

    if (
      count >
      anterior.count
    ) {
      anterior.pending +=
        count -
        anterior.count;

      anterior.lastDeltaAt =
        agora;
    }

    anterior.count =
      count;

    anterior.executorId =
      executorId;

    anterior.createdTimestamp =
      entry.createdTimestamp;
  }

  estado.inicializado =
    true;

  // ==========================================
  // LIMPEZA
  // ==========================================

  for (
    const [
      entryId,
      dados,
    ]
    of estado.entries.entries()
  ) {
    // Incremento ficou velho demais.

    if (
      dados.pending > 0 &&
      dados.lastDeltaAt > 0 &&
      agora -
        dados.lastDeltaAt >
        DELTA_MAX_IDADE
    ) {
      dados.pending = 0;
    }

    // Entrada saiu da janela consultada
    // e não possui nada pendente.

    if (
      !idsAtuais.has(
        entryId,
      ) &&
      dados.pending === 0
    ) {
      estado.entries.delete(
        entryId,
      );
    }
  }

  return estado;
}

// ==================================================
// MARCA UMA DESCONEXÃO FEITA PELO PRÓPRIO BOT
//
// Quando o auto-kick desconecta o infrator,
// isso também gera um voiceStateUpdate.
//
// Precisamos saber que essa segunda desconexão
// foi causada pelo próprio auto-kick.
// ==================================================

function marcarDesconexaoDoBot(
  guildId,
  userId,
) {
  const chave =
    `${guildId}:${userId}`;

  desconexoesGeradasPeloBot.set(
    chave,
    Date.now(),
  );

  setTimeout(() => {
    const timestamp =
      desconexoesGeradasPeloBot.get(
        chave,
      );

    if (
      timestamp &&
      Date.now() -
        timestamp >=
        MARCACAO_BOT_TTL
    ) {
      desconexoesGeradasPeloBot.delete(
        chave,
      );
    }
  }, MARCACAO_BOT_TTL);
}

// ==================================================
// CONSOME A MARCAÇÃO
// ==================================================

function consumirMarcacaoDoBot(
  guildId,
  userId,
) {
  const chave =
    `${guildId}:${userId}`;

  const timestamp =
    desconexoesGeradasPeloBot.get(
      chave,
    );

  if (!timestamp) {
    return false;
  }

  desconexoesGeradasPeloBot.delete(
    chave,
  );

  return (
    Date.now() -
      timestamp <=
    MARCACAO_BOT_TTL
  );
}

// ==================================================
// FILA POR SERVIDOR
//
// Evita dois voiceStateUpdate consumindo
// a mesma alteração do Audit Log.
// ==================================================

function enfileirarAutoKick(
  guildId,
  tarefa,
) {
  const anterior =
    filasAutoKick.get(
      guildId,
    ) ??
    Promise.resolve();

  const atual =
    anterior.then(
      tarefa,
      tarefa,
    );

  const seguro =
    atual.catch(
      (error) => {
        console.error(
          `❌ Erro na fila de auto-kick do servidor ${guildId}:`,
          error,
        );
      },
    );

  filasAutoKick.set(
    guildId,
    seguro,
  );

  seguro.finally(() => {
    if (
      filasAutoKick.get(
        guildId,
      ) === seguro
    ) {
      filasAutoKick.delete(
        guildId,
      );
    }
  });

  return atual;
}

// ==================================================
// CONSOME UMA AÇÃO DE MEMBER_DISCONNECT
// ==================================================

function consumirDisconnectPendente(
  estado,
  botUserId,
) {
  const agora =
    Date.now();

  const pendentes =
    [
      ...estado.entries.entries(),
    ]

      .filter(
        ([, dados]) => {
          if (
            dados.pending <= 0 ||
            !dados.executorId
          ) {
            return false;
          }

          // Ações feitas pelo próprio bot
          // nunca podem virar candidatas.

          if (
            dados.executorId ===
            botUserId
          ) {
            return false;
          }

          if (
            dados.lastDeltaAt >
              0 &&
            agora -
              dados.lastDeltaAt >
              DELTA_MAX_IDADE
          ) {
            return false;
          }

          return true;
        },
      )

      .map(
        ([
          entryId,
          dados,
        ]) => ({
          entryId,

          dados,
        }),
      );

  if (
    pendentes.length === 0
  ) {
    return null;
  }

  // ==========================================
  // USA A ORDEM TEMPORAL
  //
  // Não damos prioridade a quem possui regra.
  // Como os voiceStateUpdate entram em uma
  // fila por servidor, consumimos primeiro
  // a ação pendente mais antiga.
  // ==========================================

  pendentes.sort(
    (a, b) => {
      const tempoA =
        a.dados.lastDeltaAt ||
        a.dados.createdTimestamp ||
        0;

      const tempoB =
        b.dados.lastDeltaAt ||
        b.dados.createdTimestamp ||
        0;

      if (tempoA !== tempoB) {
        return tempoA - tempoB;
      }

      return (
        (a.dados.createdTimestamp || 0) -
        (b.dados.createdTimestamp || 0)
      );
    },
  );

  const escolhido =
    pendentes[0];

  // ==========================================
  // CONSOME APENAS UMA AÇÃO
  // ==========================================

  escolhido.dados.pending--;

  return {
    entryId:
      escolhido.entryId,

    executorId:
      escolhido.dados
        .executorId,
  };
}

// ==================================================
// PROCESSA POSSÍVEL AUTO-KICK
// ==================================================

async function processarPossivelAutoKick(
  oldState,
  newState,
  ignorarPunicao,
) {
  const guild =
    newState.guild;

  const alvoId =
    newState.id;

  // ==========================================
  // SAÍDA CRIADA PELO PRÓPRIO AUTO-KICK
  // ==========================================

  if (ignorarPunicao) {
    return;
  }

  const estado =
    obterEstadoAudit(
      guild.id,
    );

  // ==========================================
  // GARANTE BASELINE
  // ==========================================

  if (
    !estado.inicializado
  ) {
    const inicializado =
      await inicializarAutoKickGuild(
        guild,
      );

    if (!inicializado) {
      return;
    }
  }

  // ==========================================
  // CARREGA REGRAS
  // ==========================================

  const config =
    await getGuildConfig(
      guild.id,
    );

  const regrasAutoKick =
    Array.isArray(
      config.autoKick,
    )
      ? config.autoKick
      : [];

  const regrasDoAlvo =
    regrasAutoKick.filter(
      (regra) =>
        regra.active === true &&
        regra.alvoId ===
          alvoId,
    );

  let disconnectDetectado =
    null;

  // ==========================================
  // ESPERA O AUDIT LOG ATUALIZAR
  // ==========================================

  for (
    let tentativa = 0;
    tentativa <
    TENTATIVAS_AUDIT;
    tentativa++
  ) {
    if (tentativa > 0) {
      await esperar(
        INTERVALO_AUDIT,
      );
    } else {
      await esperar(300);
    }

    try {
      const estadoAtualizado =
        await atualizarAuditDisconnect(
          guild,
        );

      disconnectDetectado =
        consumirDisconnectPendente(
          estadoAtualizado,
          guild.client.user.id,
        );
    } catch (error) {
      console.error(
        `❌ Erro ao consultar Audit Log de MemberDisconnect no servidor ${guild.id}:`,
        error,
      );

      return;
    }

    if (
      disconnectDetectado
    ) {
      break;
    }
  }

  // ==========================================
  // NÃO HOUVE AÇÃO ADMINISTRATIVA
  //
  // Provavelmente a pessoa saiu sozinha.
  // ==========================================

  if (
    !disconnectDetectado
  ) {
    return;
  }

  const {
    executorId,
  } = disconnectDetectado;

  // ==========================================
  // BOT NÃO DISPARA AUTO-KICK
  // ==========================================

  if (
    !executorId ||
    executorId ===
      guild.client.user.id
  ) {
    return;
  }

  // ==========================================
  // PROCURA REGRA
  // ==========================================

  const regra =
    regrasDoAlvo.find(
      (item) =>
        item.usuarioId ===
        executorId,
    );

  if (!regra) {
    return;
  }

  // ==========================================
  // BUSCA QUEM REMOVEU
  // ==========================================

  const usuarioQueRemoveu =
    await guild.members

      .fetch(
        executorId,
      )

      .catch(
        () => null,
      );

  // Se ele já saiu da call sozinho,
  // não há mais nada para fazer.

  if (
    !usuarioQueRemoveu
      ?.voice
      ?.channelId
  ) {
    return;
  }

  // ==========================================
  // MARCA ANTES DE DESCONECTAR
  // ==========================================

  marcarDesconexaoDoBot(
    guild.id,
    executorId,
  );

  // ==========================================
  // AUTO-KICK
  // ==========================================

  try {
    await usuarioQueRemoveu
      .voice
      .disconnect(
        `Auto-kick: removeu ${alvoId} da call`,
      );

    console.log(
      `⚡ Auto-kick: ` +
        `${usuarioQueRemoveu.user.tag} ` +
        `foi desconectado por remover ${alvoId}.`,
    );
  } catch (error) {
    // Se falhar, remove a marcação.

    desconexoesGeradasPeloBot.delete(
      `${guild.id}:${executorId}`,
    );

    console.error(
      `❌ Erro ao executar auto-kick em ${executorId}:`,
      error,
    );
  }
}

// ==================================================
// EVENTO
// ==================================================

module.exports = {
  name:
    Events.VoiceStateUpdate,

  once: false,

  execute(
    oldState,
    newState,
  ) {
    // ==========================================
    // IGNORA MUDANÇAS SEM TROCA DE CANAL
    // ==========================================

    if (
      oldState.channelId ===
      newState.channelId
    ) {
      return;
    }

    const guildId =
      newState.guild.id;

    const userId =
      newState.id;

    const timestamp =
      Date.now();

    contadorMudancas++;

    // ==========================================
    // GUARDA PARA OS LOGS DE VOZ
    // ==========================================

    const chave =
      `${guildId}:` +
      `${userId}:` +
      `${timestamp}:` +
      `${contadorMudancas}`;

    const change = {
      chave,

      guildId,

      userId,

      oldChannelId:
        oldState.channelId,

      newChannelId:
        newState.channelId,

      timestamp,
    };

    voiceChanges.set(
      chave,
      change,
    );

    // ==========================================
    // REMOVE DEPOIS DE 10 SEGUNDOS
    // ==========================================

    setTimeout(() => {
      const atual =
        voiceChanges.get(
          chave,
        );

      if (
        atual === change
      ) {
        voiceChanges.delete(
          chave,
        );
      }
    }, TEMPO_RETENCAO);

    // ==========================================
    // AUTO-KICK SÓ PRECISA ANALISAR
    // QUANDO ALGUÉM SAI DE UMA CALL
    // ==========================================

    if (
      oldState.channelId &&
      !newState.channelId
    ) {
      const ignorarPunicao =
        consumirMarcacaoDoBot(
          guildId,
          userId,
        );

      enfileirarAutoKick(
        guildId,

        () =>
          processarPossivelAutoKick(
            oldState,
            newState,
            ignorarPunicao,
          ),
      ).catch(() => {});
    }
  },
};

// ==================================================
// EXPORTAÇÕES EXTRAS
// ==================================================

module.exports.voiceChanges =
  voiceChanges;

module.exports
  .inicializarAutoKickGuild =
  inicializarAutoKickGuild;