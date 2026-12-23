const path = require("node:path");

class ErroConfiguracao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroConfiguracao";
  }
}

function validarAmbiente(env = process.env, { deploy = false } = {}) {
  const token = env.DISCORD_TOKEN;
  if (typeof token !== "string" || !token.trim() || /\s/.test(token)) {
    throw new ErroConfiguracao("Configure DISCORD_TOKEN no .env, sem espaços ou prefixo Bot.");
  }
  const clientId = env.CLIENT_ID;
  if (deploy && (typeof clientId !== "string" || !/^\d{17,20}$/.test(clientId) || /^0+$/.test(clientId))) {
    throw new ErroConfiguracao("Configure CLIENT_ID com o Application ID numérico do Discord.");
  }
  return {
    token,
    clientId,
    ausentes: ["PUBG_API_KEY", "STEAM_API_KEY", "FACEIT_API_KEY", "LEETIFY_API_KEY"].filter(
      (nome) => !env[nome]?.trim(),
    ),
  };
}

function carregarAmbiente(raiz, dotenv = require("dotenv")) {
  const resultado = dotenv.config({ path: path.join(raiz, ".env"), quiet: true });
  // Variáveis de ambiente do host também são válidas; .env é opcional.
  if (resultado?.error && resultado.error.code !== "ENOENT") {
    throw new ErroConfiguracao("Não foi possível ler o arquivo .env.");
  }
}

// Erros HTTP/REST podem incluir URLs, credenciais ou corpos de requisição.
function erroSeguro(error) {
  if (error instanceof ErroConfiguracao) return error.message;
  const campo = (valor) => /^[A-Za-z0-9_]{1,50}$/.test(String(valor ?? "")) ? String(valor) : "";
  return [campo(error?.name) || "Erro", campo(error?.code), campo(error?.status)].filter(Boolean).join(" / ");
}

module.exports = { validarAmbiente, carregarAmbiente, erroSeguro, ErroConfiguracao };
