const fs = require("node:fs");
const path = require("node:path");
const { ErroConfiguracao, erroSeguro } = require("./runtimeConfig");

function listarModulos(diretorio) {
  return fs.readdirSync(diretorio, { withFileTypes: true })
    .filter((entrada) => entrada.isFile() && entrada.name.endsWith(".js"))
    .map((entrada) => entrada.name).sort();
}

function importar(diretorio, arquivo, carregar) {
  try {
    return carregar(path.join(diretorio, arquivo));
  } catch (error) {
    throw new ErroConfiguracao(`Falha ao carregar ${path.basename(diretorio)}/${arquivo}: ${erroSeguro(error)}.`);
  }
}

function carregarComandos(diretorio, carregar = require) {
  const comandos = new Map();
  for (const arquivo of listarModulos(diretorio)) {
    const comando = importar(diretorio, arquivo, carregar);
    const nome = comando?.data?.name;
    if (typeof nome !== "string" || !nome || typeof comando.execute !== "function" || typeof comando.data.toJSON !== "function") {
      throw new ErroConfiguracao(`Comando inválido: ${arquivo}.`);
    }
    if (comandos.has(nome)) throw new ErroConfiguracao(`Comando duplicado no arquivo ${arquivo}.`);
    comandos.set(nome, comando);
  }
  // PUT global com corpo vazio excluiria todos os comandos registrados.
  if (!comandos.size) throw new ErroConfiguracao("Nenhum comando encontrado; operação cancelada.");
  return comandos;
}

function carregarEventos(diretorio, carregar = require) {
  const eventos = [];
  for (const arquivo of listarModulos(diretorio)) {
    const evento = importar(diretorio, arquivo, carregar);
    if (typeof evento?.name !== "string" || !evento.name || typeof evento.execute !== "function") {
      throw new ErroConfiguracao(`Evento inválido: ${arquivo}.`);
    }
    // Mais de um módulo pode ouvir o mesmo evento de auditoria.
    eventos.push({ arquivo, evento });
  }
  if (!eventos.length) throw new ErroConfiguracao("Nenhum evento encontrado; operação cancelada.");
  return eventos;
}

function serializarComandos(comandos) {
  if (!comandos.size) throw new ErroConfiguracao("Nenhum comando encontrado; deploy cancelado.");
  return [...comandos.entries()].map(([nome, comando]) => {
    try {
      const json = comando.data.toJSON();
      if (!json || json.name !== nome) throw new Error("Nome inconsistente");
      return json;
    } catch (error) {
      throw new ErroConfiguracao(`Não foi possível serializar um comando: ${erroSeguro(error)}.`);
    }
  });
}

module.exports = { carregarComandos, carregarEventos, serializarComandos };
