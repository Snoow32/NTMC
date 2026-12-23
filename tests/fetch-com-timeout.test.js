const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { fetchComTimeout } = require("../utils/fetchComTimeout");

// Servidor local: nao depende de Discord, APIs externas ou credenciais.
let servidor;
let base;
const atraso = 1200;

before(async () => {
  servidor = http.createServer((req, res) => {
    if (req.url === "/cabecalhos-lentos") {
      const timer = setTimeout(() => res.end("ok"), atraso);
      res.once("close", () => clearTimeout(timer));
      return;
    }
    if (req.url === "/corpo-lento") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"ok":');
      const timer = setTimeout(() => res.end("true}"), atraso);
      res.once("close", () => clearTimeout(timer));
      return;
    }
    if (req.url === "/erro-http") {
      res.writeHead(429);
      res.end("limite");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, header: req.headers["x-teste"] ?? null }));
  });
  await new Promise((resolve, reject) => {
    servidor.once("error", reject);
    servidor.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  if (!servidor?.listening) return;
  await new Promise((resolve) => {
    servidor.close(resolve);
    servidor.closeAllConnections();
  });
});

const erroCancelamento = (erro) =>
  erro?.name === "AbortError" || erro?.name === "TimeoutError";

test("mantem o retorno Response, as opcoes e o JSON normal", async () => {
  const resposta = await fetchComTimeout(base + "/ok", {
    headers: { "X-Teste": "ntmc" },
  });
  assert.ok(resposta instanceof Response);
  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { ok: true, header: "ntmc" });
});

test("preserva status HTTP 429 para o comando tratar", async () => {
  const resposta = await fetchComTimeout(base + "/erro-http");
  assert.equal(resposta.status, 429);
  assert.equal(resposta.ok, false);
  assert.equal(await resposta.text(), "limite");
});

test("cancela quando os cabecalhos excedem o timeout", async () => {
  await assert.rejects(
    fetchComTimeout(base + "/cabecalhos-lentos", {}, 250),
    erroCancelamento,
  );
});

for (const metodo of ["json", "text", "arrayBuffer"]) {
  test(`cancela a leitura ${metodo} apos receber os cabecalhos`, async () => {
    const resposta = await fetchComTimeout(base + "/corpo-lento", {}, 350);
    assert.equal(resposta.status, 200);
    await assert.rejects(resposta[metodo](), erroCancelamento);
  });
}

test("respeita cancelamento externo antes da requisicao", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchComTimeout(base + "/ok", { signal: controller.signal }),
    erroCancelamento,
  );
});

test("respeita cancelamento externo durante a leitura do corpo", async () => {
  const controller = new AbortController();
  const resposta = await fetchComTimeout(base + "/corpo-lento", {
    signal: controller.signal,
  });
  const leitura = resposta.text();
  controller.abort();
  await assert.rejects(leitura, erroCancelamento);
});
