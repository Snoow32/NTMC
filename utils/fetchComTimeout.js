const TIMEOUT_PADRAO = 8000;

async function fetchComTimeout(
  url,
  options = {},
  timeoutMs = TIMEOUT_PADRAO,
) {
  // O sinal continua ativo durante a leitura do corpo da resposta,
  // inclusive depois que o fetch resolve com os cabeçalhos.
  const timeout = AbortSignal.timeout(timeoutMs);

  // Preserva o cancelamento informado pelo chamador.
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  return fetch(url, {
    ...options,
    signal,
  });
}

module.exports = {
  fetchComTimeout,
};
