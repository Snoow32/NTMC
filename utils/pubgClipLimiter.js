// Um clipe por servidor, dois no processo inteiro e 30s por usuário.
const LIMITE_GLOBAL = 2;
const COOLDOWN_USUARIO = 30_000;
const servidoresAtivos = new Map();
const cooldownUsuarios = new Map();

function limparCooldowns(agora = Date.now()) {
  for (const [id, expiraEm] of cooldownUsuarios) {
    if (expiraEm <= agora) cooldownUsuarios.delete(id);
  }
}

function tentarIniciarClip(guildId, userId) {
  const agora = Date.now();
  limparCooldowns(agora);
  const cooldown = cooldownUsuarios.get(userId);
  if (cooldown > agora) return { permitido: false, motivo: "cooldown", restante: Math.ceil((cooldown - agora) / 1000) };
  if (servidoresAtivos.has(guildId)) return { permitido: false, motivo: "guild_busy" };
  if (servidoresAtivos.size >= LIMITE_GLOBAL) return { permitido: false, motivo: "global_busy" };
  const reserva = Symbol("pubg-clip");
  servidoresAtivos.set(guildId, reserva);
  cooldownUsuarios.set(userId, agora + COOLDOWN_USUARIO);
  return { permitido: true, reserva };
}

// Uma liberação duplicada/atrasada nunca pode liberar o clipe seguinte.
function finalizarClip(guildId, reserva) {
  if (!reserva || servidoresAtivos.get(guildId) !== reserva) return false;
  return servidoresAtivos.delete(guildId);
}

function obterStatusClipLimiter() {
  limparCooldowns();
  return { ativos: servidoresAtivos.size, limite: LIMITE_GLOBAL, servidoresAtivos: servidoresAtivos.size, usuariosEmCooldown: cooldownUsuarios.size };
}

module.exports = { tentarIniciarClip, finalizarClip, obterStatusClipLimiter };
