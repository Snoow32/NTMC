const { randomUUID } = require("node:crypto");

// Recebe a conexão existente. Não abre outro banco nem altera o configManager.
function criarStatusStore(db) {
  const buscarCanal = db.prepare("SELECT channel_id FROM bot_status_channels WHERE guild_id = ?");
  const listar = db.prepare("SELECT guild_id, channel_id FROM bot_status_channels ORDER BY guild_id");
  const salvar = db.prepare(`INSERT INTO bot_status_channels (guild_id, channel_id) VALUES (?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET channel_id = excluded.channel_id`);
  const apagar = db.prepare("DELETE FROM bot_status_channels WHERE guild_id = ?");
  const anterior = db.prepare("SELECT run_id, state, started_at, finished_at FROM bot_status_runtime WHERE id = 1");
  const marcarInicio = db.prepare(`INSERT INTO bot_status_runtime (id, run_id, state, started_at, finished_at)
    VALUES (1, ?, 'running', ?, NULL) ON CONFLICT(id) DO UPDATE SET
    run_id = excluded.run_id, state = 'running', started_at = excluded.started_at, finished_at = NULL`);
  const marcarFim = db.prepare("UPDATE bot_status_runtime SET state = ?, finished_at = ? WHERE id = 1 AND run_id = ?");

  return {
    canal(guildId) { return buscarCanal.get(guildId)?.channel_id ?? null; },
    listar() { return listar.all(); },
    ativar(guildId, channelId) { salvar.run(guildId, channelId); },
    desativar(guildId) { apagar.run(guildId); },
    iniciar(agora = Date.now(), runId = randomUUID()) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const previa = anterior.get() ?? null;
        marcarInicio.run(runId, agora);
        db.exec("COMMIT");
        return { runId, previa };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    finalizar(runId, falha, agora = Date.now()) {
      // Uma execução antiga nunca pode marcar a execução nova como encerrada.
      return marcarFim.run(falha ? "failed" : "clean", agora, runId).changes;
    },
  };
}

module.exports = { criarStatusStore };
