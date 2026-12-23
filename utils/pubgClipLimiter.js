// Um clipe por servidor, dois no processo inteiro e 30s por usuário.
const LIMITE_GLOBAL = 2;
const COOLDOWN_USUARIO = 30_000;
const servidoresAtivos = new Map();
const cooldownUsuarios = new Map();
let encerrandoClipes = false;

function limparCooldowns(agora = Date.now()) {
  for (const [id, expiraEm] of cooldownUsuarios) {
    if (expiraEm <= agora) cooldownUsuarios.delete(id);
  }
}

function tentarIniciarClip(guildId, userId) {
  if (encerrandoClipes) return { permitido: false, motivo: "shutdown" };
  const agora = Date.now();
  limparCooldowns(agora);
  const cooldown = cooldownUsuarios.get(userId);
  if (cooldown > agora) return { permitido: false, motivo: "cooldown", restante: Math.ceil((cooldown - agora) / 1000) };
  if (servidoresAtivos.has(guildId)) return { permitido: false, motivo: "guild_busy" };
  if (servidoresAtivos.size >= LIMITE_GLOBAL) return { permitido: false, motivo: "global_busy" };
  const reserva = Symbol("pubg-clip");
  const controller = new AbortController();
  let resolver;
  const concluido = new Promise(resolve => { resolver = resolve; });
  servidoresAtivos.set(guildId, { reserva, controller, concluido, resolver });
  cooldownUsuarios.set(userId, agora + COOLDOWN_USUARIO);
  return { permitido: true, reserva, signal: controller.signal };
}

// Uma liberação duplicada/atrasada nunca pode liberar o clipe seguinte.
function finalizarClip(guildId, reserva) {
  const ativo = servidoresAtivos.get(guildId);
  if (!reserva || ativo?.reserva !== reserva) return false;
  servidoresAtivos.delete(guildId);
  ativo.resolver();
  return true;
}

function obterStatusClipLimiter() {
  limparCooldowns();
  return { ativos: servidoresAtivos.size, limite: LIMITE_GLOBAL, servidoresAtivos: servidoresAtivos.size, usuariosEmCooldown: cooldownUsuarios.size };
}

// A reserva só termina após o finally do comando limpar os arquivos.
function cancelarClipes() {
  encerrandoClipes = true;
  const ativos = [...servidoresAtivos.values()];
  for (const ativo of ativos) ativo.controller.abort();
  return Promise.all(ativos.map(ativo => ativo.concluido));
}

module.exports = { tentarIniciarClip, finalizarClip, obterStatusClipLimiter, cancelarClipes };
