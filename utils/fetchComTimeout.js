const TIMEOUT_PADRAO = 8000;

async function fetchComTimeout(
  url,
  options = {},
  timeoutMs = TIMEOUT_PADRAO,
) {
  const controller =
    new AbortController();

  const timeout =
    setTimeout(
      () => {
        controller.abort();
      },
      timeoutMs,
    );

  try {
    return await fetch(
      url,
      {
        ...options,

        signal:
          controller.signal,
      },
    );
  } finally {
    clearTimeout(
      timeout,
    );
  }
}

module.exports = {
  fetchComTimeout,
};