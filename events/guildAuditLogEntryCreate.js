const {
  Events,
  AuditLogEvent,
  EmbedBuilder,
} = require("discord.js");

const {
  getGuildConfig,
} = require("../database/configManager");

const voiceStateEvent =
  require("./voiceStateUpdate");

const {
  agendarExclusaoLog,
} = require(
  "../utils/auditLogUtils",
);

const voiceChanges =
  voiceStateEvent.voiceChanges;

// ==================================================
// CONFIGURAÇÕES DA CORRELAÇÃO DE VOZ
// ==================================================

const TEMPO_MAXIMO_MUDANCA =
  10000;

const DIFERENCA_MAXIMA_AUDIT =
  6000;

// ==================================================
// REMOVE ALTERAÇÃO UTILIZADA
// ==================================================

function removerMudancaVoz(
  chave,
) {
  voiceChanges.delete(
    chave,
  );
}

// ==================================================
// PROCURA ALTERAÇÃO MAIS PROVÁVEL
// ==================================================

function encontrarMudancaVoz(
  guild,
  auditLogEntry,
  filtro,
) {
  const momentoAudit =
    auditLogEntry
      .createdTimestamp ??
    Date.now();

  const candidatos = [];

  for (
    const [
      chave,
      change,
    ]
    of voiceChanges.entries()
  ) {
    // ==========================================
    // OUTRO SERVIDOR
    // ==========================================

    if (
      change.guildId !==
      guild.id
    ) {
      continue;
    }

    // ==========================================
    // MUITO ANTIGO
    // ==========================================

    const idade =
      Date.now() -
      change.timestamp;

    if (
      idade < 0 ||
      idade >
        TEMPO_MAXIMO_MUDANCA
    ) {
      continue;
    }

    // ==========================================
    // TIPO ERRADO
    // ==========================================

    if (!filtro(change)) {
      continue;
    }

    // ==========================================
    // DIFERENÇA DE HORÁRIO
    // ==========================================

    const diferenca =
      Math.abs(
        momentoAudit -
          change.timestamp,
      );

    if (
      diferenca >
      DIFERENCA_MAXIMA_AUDIT
    ) {
      continue;
    }

    candidatos.push({
      chave,

      change,

      diferenca,
    });
  }

  candidatos.sort(
    (a, b) =>
      a.diferenca -
      b.diferenca,
  );

  return (
    candidatos[0] ??
    null
  );
}

// ==================================================
// RETRY
// ==================================================

async function encontrarMudancaVozComRetry(
  guild,
  auditLogEntry,
  filtro,
) {
  const tentativas = 3;

  for (
    let tentativa = 0;
    tentativa <
    tentativas;
    tentativa++
  ) {
    const candidato =
      encontrarMudancaVoz(
        guild,

        auditLogEntry,

        filtro,
      );

    if (candidato) {
      return candidato;
    }

    if (
      tentativa <
      tentativas - 1
    ) {
      await new Promise(
        (resolve) =>
          setTimeout(
            resolve,
            250,
          ),
      );
    }
  }

  return null;
}

// ==================================================
// EVENTO
// ==================================================

module.exports = {
  name:
    Events
      .GuildAuditLogEntryCreate,

  once: false,

  async execute(
    auditLogEntry,
    guild,
  ) {
    const config =
      await getGuildConfig(
        guild.id,
      );

    const {
      action,

      executor,

      targetId,

      extra,

      changes,
    } = auditLogEntry;

    // ==========================================
    // SEM EXECUTOR
    // ==========================================

    if (!executor) {
      return;
    }

    // ==========================================
    // IGNORA O PRÓPRIO BOT
    //
    // Isso também impede que o auto-kick
    // apareça como moderação manual.
    // ==========================================

    if (
      executor.id ===
      guild.client.user.id
    ) {
      return;
    }

    // ==========================================
    // CONFIG AUDIT
    // ==========================================

    const auditAtivo =
      Boolean(
        config.auditLog
          ?.active &&
        config.auditLog
          ?.channelId,
      );

    const channel =
      auditAtivo
        ? guild.channels
            .cache
            .get(
              config.auditLog
                .channelId,
            )
        : null;

    // ==========================================
    // ENVIA LOG
    // ==========================================

    const enviarLog =
      async (embed) => {
        if (!channel) {
          return;
        }

        const mensagem =
          await channel.send({
            embeds: [
              embed,
            ],
          });

        // ========================================
        // AGENDA EXCLUSÃO DO LOG
        //
        // 0 = nunca apagar
        // máximo = definido em auditLogUtils.js
        // ========================================

        agendarExclusaoLog(
          mensagem,
          config.auditLog
            ?.deleteAfter,
        );
      };

    // ==================================================
    // DESCONECTADO DA CALL
    //
    // IMPORTANTE:
    //
    // O AUTO-KICK NÃO É MAIS EXECUTADO AQUI.
    //
    // Esta parte serve apenas para LOG.
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberDisconnect
    ) {
      const quantidade =
        Number(
          extra?.count ??
            1,
        );

      // ==========================================
      // AUDIT AGRUPOU VÁRIOS
      // ==========================================

      if (
        quantidade !== 1
      ) {
        console.warn(
          `MemberDisconnect com ${quantidade} usuários no evento de Audit Log.`,
        );

        if (channel) {
          const embed =
            new EmbedBuilder()

              .setDescription(
                `🔌 **Membros desconectados da Call**\n` +
                  `**Moderador:** ${executor}\n` +
                  `**Quantidade:** ${quantidade}\n\n` +
                  "⚠️ O Discord não informou os usuários individualmente.",
              )

              .setColor(
                "#ff5555",
              )

              .setTimestamp();

          await enviarLog(
            embed,
          );
        }

        return;
      }

      // ==========================================
      // ENCONTRA QUEM SAIU
      // ==========================================

      const resultado =
        await encontrarMudancaVozComRetry(
          guild,

          auditLogEntry,

          (change) =>
            Boolean(
              change
                .oldChannelId &&
              !change
                .newChannelId,
            ),
        );

      if (!resultado) {
        console.warn(
          "Não foi possível relacionar MemberDisconnect com voiceStateUpdate para o log.",
        );

        return;
      }

      const {
        chave,

        change:
          candidato,
      } = resultado;

      // ==========================================
      // MESMO USUÁRIO
      // ==========================================

      if (
        executor.id ===
        candidato.userId
      ) {
        removerMudancaVoz(
          chave,
        );

        return;
      }

      // ==========================================
      // ENVIA LOG
      // ==========================================

      if (channel) {
        const membro =
          guild.members
            .cache
            .get(
              candidato
                .userId,
            );

        const alvo =
          membro
            ? `${membro}`
            : `<@${candidato.userId}>`;

        const canalAntigo =
          guild.channels
            .cache
            .get(
              candidato
                .oldChannelId,
            );

        const embed =
          new EmbedBuilder()

            .setDescription(
              `🔌 **Desconectado da Call**\n` +
                `**Moderador:** ${executor}\n` +
                `**Alvo:** ${alvo}\n` +
                `**Call:** ${
                  canalAntigo ||
                  "Desconhecida"
                }`,
            )

            .setColor(
              "#ff5555",
            )

            .setTimestamp();

        await enviarLog(
          embed,
        );
      }

      removerMudancaVoz(
        chave,
      );

      return;
    }

    // ==========================================
    // DAQUI PARA BAIXO PRECISA DO AUDIT ATIVO
    // ==========================================

    if (!channel) {
      return;
    }

    // ==================================================
    // MOVIDO DE CALL
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberMove
    ) {
      const destino =
        extra?.channel?.id ??
        null;

      const quantidade =
        Number(
          extra?.count ??
            1,
        );

      // ==========================================
      // VÁRIOS MEMBROS
      // ==========================================

      if (
        quantidade !== 1
      ) {
        console.warn(
          `MemberMove com ${quantidade} usuários. Log individual ignorado por segurança.`,
        );

        const canalDestino =
          destino
            ? guild.channels
                .cache
                .get(
                  destino,
                )
            : null;

        const embed =
          new EmbedBuilder()

            .setDescription(
              `✈️ **Membros movidos de Call**\n` +
                `**Moderador:** ${executor}\n` +
                `**Quantidade:** ${quantidade}\n` +
                `**Destino:** ${
                  canalDestino ||
                  "Desconhecido"
                }`,
            )

            .setColor(
              "#55aaff",
            )

            .setTimestamp();

        await enviarLog(
          embed,
        );

        return;
      }

      // ==========================================
      // ENCONTRA MOVIMENTO
      // ==========================================

      const resultado =
        await encontrarMudancaVozComRetry(
          guild,

          auditLogEntry,

          (change) => {
            if (
              !change
                .oldChannelId ||
              !change
                .newChannelId
            ) {
              return false;
            }

            if (
              destino &&
              change
                .newChannelId !==
                destino
            ) {
              return false;
            }

            return true;
          },
        );

      if (!resultado) {
        console.warn(
          "Não foi possível relacionar MemberMove com voiceStateUpdate.",
        );

        return;
      }

      const {
        chave,

        change:
          candidato,
      } = resultado;

      // ==========================================
      // MOVEU A SI MESMO
      // ==========================================

      if (
        executor.id ===
        candidato.userId
      ) {
        removerMudancaVoz(
          chave,
        );

        return;
      }

      // ==========================================
      // INFORMAÇÕES
      // ==========================================

      const membro =
        guild.members
          .cache
          .get(
            candidato.userId,
          );

      const alvo =
        membro
          ? `${membro}`
          : `<@${candidato.userId}>`;

      const canalAntigo =
        guild.channels
          .cache
          .get(
            candidato
              .oldChannelId,
          );

      const canalNovo =
        guild.channels
          .cache
          .get(
            candidato
              .newChannelId,
          );

      const embed =
        new EmbedBuilder()

          .setDescription(
            `✈️ **Movido de Call**\n` +
              `**Moderador:** ${executor}\n` +
              `**Alvo:** ${alvo}\n` +
              `**De:** ${
                canalAntigo ||
                "Desconhecido"
              }\n` +
              `**Para:** ${
                canalNovo ||
                "Desconhecido"
              }`,
          )

          .setColor(
            "#55aaff",
          )

          .setTimestamp();

      await enviarLog(
        embed,
      );

      removerMudancaVoz(
        chave,
      );

      return;
    }

    // ==================================================
    // MUTE / DEAF
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberUpdate
    ) {
      if (
        !changes ||
        changes.length === 0
      ) {
        return;
      }

      const muteChange =
        changes.find(
          (change) =>
            change.key ===
            "mute",
        );

      const deafChange =
        changes.find(
          (change) =>
            change.key ===
            "deaf",
        );

      if (
        !muteChange &&
        !deafChange
      ) {
        return;
      }

      if (!targetId) {
        return;
      }

      if (
        executor.id ===
        targetId
      ) {
        return;
      }

      const membro =
        guild.members
          .cache
          .get(
            targetId,
          );

      const alvo =
        membro
          ? `${membro}`
          : `<@${targetId}>`;

      // ==========================================
      // MUTE MICROFONE
      // ==========================================

      if (muteChange) {
        const foiMutado =
          muteChange.new ===
          true;

        const mensagemLog =
          foiMutado
            ? `🔇 **Membro Mutado**\n` +
              `**Moderador:** ${executor}\n` +
              `**Alvo:** ${alvo}`
            : `🔊 **Membro Desmutado**\n` +
              `**Moderador:** ${executor}\n` +
              `**Alvo:** ${alvo}`;

        const embed =
          new EmbedBuilder()

            .setDescription(
              mensagemLog,
            )

            .setColor(
              foiMutado
                ? "#ff5555"
                : "#55ff88",
            )

            .setTimestamp();

        await enviarLog(
          embed,
        );
      }

      // ==========================================
      // MUTE FONE
      // ==========================================

      if (deafChange) {
        const foiSurdo =
          deafChange.new ===
          true;

        const mensagemLog =
          foiSurdo
            ? `🔕 **Membro Mutado Fone**\n` +
              `**Moderador:** ${executor}\n` +
              `**Alvo:** ${alvo}`
            : `🔔 **Membro Desmutado Fone**\n` +
              `**Moderador:** ${executor}\n` +
              `**Alvo:** ${alvo}`;

        const embed =
          new EmbedBuilder()

            .setDescription(
              mensagemLog,
            )

            .setColor(
              foiSurdo
                ? "#ff5555"
                : "#55ff88",
            )

            .setTimestamp();

        await enviarLog(
          embed,
        );
      }

      return;
    }
  },
};