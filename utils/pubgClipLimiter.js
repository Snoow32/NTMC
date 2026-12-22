// ==================================================
// CONFIGURAÇÃO
// ==================================================

// Quantos clipes o bot inteiro pode
// processar ao mesmo tempo.
const LIMITE_GLOBAL =
  4;


// Tempo mínimo entre tentativas
// do mesmo usuário.
const COOLDOWN_USUARIO =
30 * 1000;


// ==================================================
// ESTADO
// ==================================================

let clipesAtivosGlobal =
  0;


// Um servidor só pode processar
// um clipe por vez.
const servidoresAtivos =
  new Set();


// userId -> timestamp de expiração
const cooldownUsuarios =
  new Map();


// ==================================================
// REMOVE COOLDOWNS EXPIRADOS
// ==================================================

function limparCooldowns(
  agora = Date.now(),
) {
  for (
    const [
      userId,
      expiraEm,
    ]
    of cooldownUsuarios
  ) {
    if (
      expiraEm <=
      agora
    ) {
      cooldownUsuarios
        .delete(
          userId,
        );
    }
  }
}


// ==================================================
// TENTA RESERVAR UMA VAGA
// ==================================================

function tentarIniciarClip(
  guildId,
  userId,
) {
  const agora =
    Date.now();


  limparCooldowns(
    agora,
  );


  // ==========================================
  // COOLDOWN DO USUÁRIO
  // ==========================================

  const cooldown =
    cooldownUsuarios.get(
      userId,
    );


  if (
    cooldown &&
    cooldown > agora
  ) {
    const restante =
      Math.ceil(
        (
          cooldown -
          agora
        ) /
          1000,
      );


    return {
      permitido:
        false,

      motivo:
        "cooldown",

      restante,
    };
  }


  // ==========================================
  // SERVIDOR JÁ ESTÁ PROCESSANDO
  // ==========================================

  if (
    servidoresAtivos.has(
      guildId,
    )
  ) {
    return {
      permitido:
        false,

      motivo:
        "guild_busy",
    };
  }


  // ==========================================
  // LIMITE GLOBAL
  // ==========================================

  if (
    clipesAtivosGlobal >=
    LIMITE_GLOBAL
  ) {
    return {
      permitido:
        false,

      motivo:
        "global_busy",
    };
  }


  // ==========================================
  // RESERVA
  //
  // Não existe await entre verificar
  // e reservar, então outra execução
  // não consegue "furar" neste ponto.
  // ==========================================

  servidoresAtivos.add(
    guildId,
  );


  clipesAtivosGlobal++;


  cooldownUsuarios.set(
    userId,

    agora +
      COOLDOWN_USUARIO,
  );


  return {
    permitido:
      true,
  };
}


// ==================================================
// LIBERA VAGA
// ==================================================

function finalizarClip(
  guildId,
) {
  // ==========================================
  // Só decrementa se realmente existia
  // uma reserva deste servidor.
  // ==========================================

  const removido =
    servidoresAtivos.delete(
      guildId,
    );


  if (
    removido
  ) {
    clipesAtivosGlobal =
      Math.max(
        0,

        clipesAtivosGlobal -
          1,
      );
  }
}


// ==================================================
// STATUS
//
// Útil para debug e talvez para /stats depois.
// ==================================================

function obterStatusClipLimiter() {
  return {
    ativos:
      clipesAtivosGlobal,

    limite:
      LIMITE_GLOBAL,

    servidoresAtivos:
      servidoresAtivos.size,

    usuariosEmCooldown:
      cooldownUsuarios.size,
  };
}


// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  tentarIniciarClip,

  finalizarClip,

  obterStatusClipLimiter,
};