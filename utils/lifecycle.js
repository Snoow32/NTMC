const { erroSeguro } = require("./runtimeConfig");

// O prazo é global: nenhuma tarefa individual pode prender o encerramento para sempre.
const PRAZO_ENCERRAMENTO_MS = 20_000;

function criarCicloVida({ client, pararMonitor, pararMusicas, pararClipes, fecharBanco, notificacoes,
  sair = (codigo) => process.exit(codigo), logger = console, prazo = PRAZO_ENCERRAMENTO_MS }) {
  const eventosAtivos = new Set();
  let encerrando = false;
  let encerramento;
  let codigoSolicitado = 0;

  function envolverEvento(evento, arquivo) {
    return (...args) => {
      if (encerrando) return;
      let resultado;
      // Preserva a execução síncrona até o primeiro await, como no dispatcher anterior.
      try { resultado = evento.execute(...args); }
      catch (error) { resultado = Promise.reject(error); }
      const tarefa = Promise.resolve(resultado).catch((error) => {
        logger.error(`Erro no evento ${arquivo}: ${erroSeguro(error)}`);
        if (arquivo === "ready.js" && notificacoes) return notificacoes.erroInicializacao();
      });
      eventosAtivos.add(tarefa);
      tarefa.then(() => eventosAtivos.delete(tarefa), () => eventosAtivos.delete(tarefa));
      return tarefa;
    };
  }

  function encerrar(motivo = "SIGINT", codigo = 0) {
    if (codigo) codigoSolicitado = 1;
    if (encerramento) return encerramento;
    encerrando = true;
    encerramento = (async () => {
      logger.log(`Encerrando NTMC (${motivo})...`);
      let falhou = false;
      let timer;
      const tentar = async (nome, fn) => {
        try { await fn(); }
        catch (error) {
          falhou = true;
          logger.error(`Falha ao encerrar ${nome}: ${erroSeguro(error)}`);
        }
      };
      const trabalho = (async () => {
        // O aviso começa antes do cancelamento, enquanto o Discord ainda está disponível.
        const aviso = notificacoes
          ? tentar("aviso de status", () => notificacoes.encerrar(motivo, codigoSolicitado))
          : Promise.resolve();
        // Os três serviços recebem o pedido de cancelamento antes de aguardar.
        await Promise.all([
          tentar("PUBG News", pararMonitor),
          tentar("música", pararMusicas),
          tentar("clipes", pararClipes),
          aviso,
        ]);
        await Promise.allSettled([...eventosAtivos]);
        if (notificacoes && (falhou || (codigoSolicitado && !codigo))) {
          await tentar("aviso de falha", () => notificacoes.falhaEncerramento());
        }
        await tentar("Discord", () => client.destroy());
        if (notificacoes) await tentar("registro de encerramento", () => notificacoes.finalizar(falhou || codigoSolicitado !== 0));
        await tentar("SQLite", fecharBanco);
        return "concluido";
      })();
      // Não usar unref: o prazo precisa continuar válido se restarem só Promises.
      const limite = new Promise((resolve) => {
        timer = setTimeout(() => resolve("timeout"), prazo);
      });
      try {
        const resultado = await Promise.race([trabalho, limite]);
        if (resultado === "timeout") {
          logger.error("Prazo de encerramento excedido; encerrando o processo. Pode haver operações ou temporários pendentes.");
          sair(1);
          return 1;
        }
        const status = falhou ? 1 : codigoSolicitado;
        logger.log(status ? "NTMC encerrado com falhas." : "NTMC encerrado com segurança.");
        sair(status);
        return status;
      } finally { clearTimeout(timer); }
    })();
    return encerramento;
  }

  function registrarSinais(processo = process) {
    processo.on("SIGINT", () => { void encerrar("SIGINT"); });
    processo.on("SIGTERM", () => { void encerrar("SIGTERM"); });
    // Uma exceção não tratada é fatal: não retomar a execução normal.
    const fatal = (tipo, error) => {
      logger.error(`Falha crítica (${tipo}): ${erroSeguro(error)}`);
      void encerrar(tipo, 1);
    };
    processo.on("uncaughtException", error => fatal("uncaughtException", error));
    processo.on("unhandledRejection", error => fatal("unhandledRejection", error));
  }

  return { envolverEvento, encerrar, registrarSinais, get encerrando() { return encerrando; } };
}

module.exports = { criarCicloVida, PRAZO_ENCERRAMENTO_MS };
