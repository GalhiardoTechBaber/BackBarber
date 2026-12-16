const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const { criarApp } = require("../dist/app");
const { criarHash } = require("../dist/auth/senhas");
const { criarTransacaoDaLoja, LojaNaoEncontrada } = require("../dist/infra/transacaoDaLoja");

function banco({ loja = { barbearia_id: "id-loja" }, senha_hash, falha } = {}) {
  const comandos = [];
  const db = {
    async query(sql, args) {
      comandos.push([sql, args]);
      if (falha?.(sql)) throw new Error("falha simulada");
      if (sql.includes("resolver_dominio")) return { rows: loja ? [loja] : [] };
      if (sql.includes("consumir_limite")) return { rows: [{ espera: 0 }] };
      if (sql.includes("conta_equipe")) return { rows: [{ senha_hash, usuario_id: "equipe" }] };
      return { rows: [] };
    },
    release(descartar) {
      comandos.push(["release", descartar]);
    },
  };
  return { db, comandos, connect: async () => db };
}

test("resolve a loja e configura RLS na mesma conexão antes da operação", async () => {
  const pool = banco();
  const executar = criarTransacaoDaLoja(pool);
  const retorno = await executar("loja.test", async (db, loja) => {
    assert.equal(db, pool.db);
    await db.query("operação");
    return loja.barbearia_id;
  });
  assert.equal(retorno, "id-loja");
  assert.deepEqual(pool.comandos, [
    ["BEGIN", undefined],
    ["SET LOCAL ROLE barbearia_backend", undefined],
    ["SELECT * FROM app.resolver_dominio($1)", ["loja.test"]],
    ["SELECT set_config('app.barbearia_id',$1,true)", ["id-loja"]],
    ["operação", undefined],
    ["COMMIT", undefined],
    ["release", false],
  ]);
});

test("domínio desconhecido não executa a operação e libera a conexão", async () => {
  const pool = banco({ loja: null });
  await assert.rejects(
    criarTransacaoDaLoja(pool)("outra.test", async () => assert.fail()),
    LojaNaoEncontrada,
  );
  assert.deepEqual(pool.comandos.slice(-2), [
    ["ROLLBACK", undefined],
    ["release", false],
  ]);
});

test("falha de rollback descarta a conexão e mantém o erro original", async () => {
  const pool = banco({ falha: (sql) => sql === "ROLLBACK" });
  await assert.rejects(
    criarTransacaoDaLoja(pool)("loja.test", async () => {
      throw new Error("original");
    }),
    /original/,
  );
  assert.deepEqual(pool.comandos.at(-1), ["release", true]);
});

async function servir(t, pool) {
  const app = criarApp(pool, randomBytes(32).toString("hex"), new Set(["https://loja.test"]));
  const servidor = app.listen(0, "127.0.0.1");
  await require("node:events").once(servidor, "listening");
  t.after(() => new Promise((resolve) => servidor.close(resolve)));
  return "http://127.0.0.1:" + servidor.address().port + "/api/lojas/loja.test";
}
const headers = {
  Origin: "https://loja.test",
  "Content-Type": "application/json",
  "X-Barbearia-CSRF": "1",
};

test("preflight, origem, CSRF e limite JSON são conferidos antes do banco", async (t) => {
  const pool = banco();
  const url = (await servir(t, pool)) + "/login";
  const opcoes = await fetch(url, { method: "OPTIONS", headers });
  assert.equal(opcoes.status, 204);
  assert.equal(opcoes.headers.get("access-control-allow-credentials"), "true");
  assert.equal(opcoes.headers.get("cache-control"), "no-store");
  for (const [extras, body, status] of [
    [{ Origin: "https://outra.test" }, "{", 403],
    [{ "X-Barbearia-CSRF": "" }, "{", 403],
    [{}, "{", 400],
    [{}, JSON.stringify({ texto: "x".repeat(16384) }), 413],
  ])
    assert.equal(
      (await fetch(url, { method: "POST", headers: { ...headers, ...extras }, body })).status,
      status,
    );
  assert.deepEqual(pool.comandos, []);
});

test("o cookie só sai após o commit da sessão e o limite usa outra transação", async (t) => {
  const senha = randomBytes(12).toString("hex");
  let simular = false;
  let falhar = false;
  const pool = banco({
    senha_hash: await criarHash(senha),
    falha: (sql) => {
      if (sql.includes("INSERT INTO app.sessoes")) falhar = simular;
      return falhar && sql === "COMMIT";
    },
  });
  const base = await servir(t, pool);
  const entrar = () =>
    fetch(base + "/login", {
      method: "POST",
      headers,
      body: JSON.stringify({ email: "equipe@example.test", senha }),
    });
  const sucesso = await entrar();
  assert.equal(sucesso.status, 204);
  const jwt = sucesso.headers.get("set-cookie").split(";")[0].split("=")[1];
  const registro = pool.comandos.find(([sql]) => sql.includes("INSERT INTO app.sessoes"));
  assert.deepEqual(registro[1], [createHash("sha256").update(jwt).digest("hex")]);
  pool.comandos.length = 0;
  simular = true;
  t.mock.method(console, "error", () => {});
  const falha = await entrar();
  assert.equal(falha.status, 500);
  assert.equal(falha.headers.get("set-cookie"), null);
  assert.deepEqual(
    pool.comandos
      .map(([sql]) => sql)
      .filter((sql) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)),
    ["BEGIN", "COMMIT", "BEGIN", "COMMIT", "ROLLBACK"],
  );
});

test("handler Lambda inicializa e reutiliza o app sem consultar a AWS ou um banco externo", async (t) => {
  delete process.env.CONFIG_PARAMETER;
  process.env.DATABASE_URL = "postgresql://invalido.invalid/isolado";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.FRONTEND_ORIGINS = headers.Origin;
  const pool = banco({ loja: null });
  const criarPool = t.mock.method(require("../dist/infra/db"), "criarPool", () => pool);
  const { handler } = require("../dist/lambda");
  const path = "/api/lojas/loja.test/catalogo";
  const evento = {
    version: "2.0",
    routeKey: "ANY /api/{proxy+}",
    rawPath: path,
    rawQueryString: "",
    requestContext: { apiId: "local", http: { method: "GET", path, sourceIp: "192.0.2.2" } },
    headers: { origin: headers.Origin },
    isBase64Encoded: false,
  };
  for (let i = 0; i < 2; i++) {
    const res = await handler(evento, {});
    assert.equal(res.statusCode, 404);
    assert.deepEqual(JSON.parse(res.body), { erro: "Barbearia não encontrada." });
  }
  assert.equal(criarPool.mock.callCount(), 1);
});
