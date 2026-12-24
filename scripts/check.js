const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const raiz = path.resolve(__dirname, "..");
const pastas = ["commands", "database", "events", "services", "utils", "scripts", "tests", "dashboard"];
const extensoes = /\.(?:js|cjs|mjs)$/;

function listarArquivos(pasta, recursivo = true) {
  const arquivos = [];
  for (const entrada of fs.readdirSync(pasta, { withFileTypes: true })) {
    const arquivo = path.join(pasta, entrada.name);
    if (entrada.isFile() && extensoes.test(entrada.name)) arquivos.push(arquivo);
    else if (recursivo && entrada.isDirectory() && !entrada.name.startsWith(".") && entrada.name !== "node_modules") {
      arquivos.push(...listarArquivos(arquivo));
    }
  }
  return arquivos;
}

const arquivos = [...listarArquivos(raiz, false), ...pastas.flatMap(pasta => listarArquivos(path.join(raiz, pasta)))].sort();
let falhas = 0;
for (const arquivo of arquivos) {
  const resultado = spawnSync(process.execPath, ["--check", arquivo], { stdio: "inherit", windowsHide: true });
  if (resultado.status !== 0 || resultado.error) {
    falhas++;
    console.error(`Falha de sintaxe: ${path.relative(raiz, arquivo)}`);
  }
}
console.log(`Sintaxe JavaScript: ${arquivos.length - falhas}/${arquivos.length} arquivos aprovados.`);
process.exitCode = falhas ? 1 : 0;
