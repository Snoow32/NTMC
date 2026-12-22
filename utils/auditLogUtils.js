// ==================================================
// CONFIGURAÇÃO
// ==================================================

// 7 DIAS
const MAX_DELETE_AFTER_SECONDS =
  7 *
  24 *
  60 *
  60;


// ==================================================
// NORMALIZA TEMPO
// ==================================================

function normalizarTempoExclusao(
  valor,
) {
  const segundos =
    Number(
      valor,
    );


  // 0 significa:
  // não apagar automaticamente.

  if (
    !Number.isFinite(
      segundos,
    ) ||
    segundos <= 0
  ) {
    return 0;
  }


  return Math.min(
    Math.floor(
      segundos,
    ),

    MAX_DELETE_AFTER_SECONDS,
  );
}


// ==================================================
// AGENDA EXCLUSÃO DE UM LOG
// ==================================================

function agendarExclusaoLog(
  mensagem,
  valor,
) {
  const segundos =
    normalizarTempoExclusao(
      valor,
    );


  if (
    segundos === 0
  ) {
    return;
  }


  const timer =
    setTimeout(
      () => {
        mensagem
          .delete()
          .catch(
            () => {},
          );
      },

      segundos *
        1000,
    );


  // Evita que esse timer sozinho
  // mantenha o processo Node aberto.
  timer.unref?.();
}


// ==================================================
// EXPORTAÇÕES
// ==================================================

module.exports = {
  MAX_DELETE_AFTER_SECONDS,

  normalizarTempoExclusao,

  agendarExclusaoLog,
};