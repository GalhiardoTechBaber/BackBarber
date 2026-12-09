const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { btree_gist } = require("@electric-sql/pglite/contrib/btree_gist");
const { criarApp } = require("../dist/app");
const { prepararLoja } = require("../scripts/preparar-loja.cjs");

test("reserva única com dois serviços, isolamento e conflito de agenda", async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());
  for (const arquivo of [
    "20261208000100_modelo_barbearias.sql",
    "20261208000200_login_agenda.sql",
    "20261208000300_gestao.sql",
  ]) {
    await db.exec(
      readFileSync(
        path.resolve(__dirname, "../../supabase/migrations", arquivo),
        "utf8",
      ),
    );
  }
  const senha = randomBytes(18).toString("hex");
  for (const slug of ["estacao11", "outra"]) {
    await prepararLoja(db, {
      dominio: slug + ".test",
      slug,
      loja: slug,
      profissional: "Barbeiro",
      email: slug + "@example.test",
      senha,
    });
  }
  // O PGlite usa uma única conexão. Cada chamada HTTP abaixo termina antes da próxima.
  const pool = {
    connect: async () => ({
      query: async (...args) => {
        const r = await db.query(...args);
        return { ...r, rowCount: r.affectedRows || r.rows.length };
      },
      release() {},
    }),
  };
  const app = criarApp(pool, randomBytes(32).toString("hex"));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port + "/api/lojas/";
  async function api(
    rota,
    { body, token, loja = "estacao11", status = 200, method } = {},
  ) {
    const res = await fetch(base + loja + ".test" + rota, {
      method: method ?? (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = res.status === 204 ? null : await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  }
  const { profissionais, servicos } = await api("/catalogo");
  assert.deepEqual(
    servicos.map((s) => s.nome),
    ["Corte", "Platinado"],
  );
  const profissionalId = profissionais[0].id;
  const servicoIds = servicos.map((s) => s.id);
  const futuro = new Date(Date.now() + 8 * 86400000);
  if (futuro.getUTCDay() === 0) futuro.setUTCDate(futuro.getUTCDate() + 1);
  const dia = futuro.toISOString().slice(0, 10);
  const horarios =
    "/horarios?" +
    new URLSearchParams({
      profissionalId,
      servicoIds: servicoIds.join(","),
      dia,
    });
  const [inicio] = await api(horarios);
  assert.ok(inicio);
  const body = {
    profissionalId,
    servicoIds,
    inicio,
    nome: "Cliente de teste",
    telefone: "11999999999",
  };
  const reserva = await api("/agendamentos", { body, status: 201 });
  assert.equal(Number(reserva.total_centavos), 19500);
  assert.equal(
    Date.parse(reserva.fim) - Date.parse(reserva.inicio),
    150 * 60000,
  );
  const livres = await api(horarios);
  assert.equal(Date.parse(livres[0]), Date.parse(reserva.fim));
  await api("/agendamentos", { body, status: 409 });
  await api("/agendamentos", { body, loja: "outra", status: 422 });
  assert.equal(
    (await db.query("select count(*)::int n from app.clientes")).rows[0].n,
    1,
  );
  const agenda = "/agenda?dia=" + dia;
  await api(agenda, { status: 401 });
  const email = "estacao11@example.test";
  await api("/login", { body: { email, senha: "invalida" }, status: 401 });
  const { token } = await api("/login", { body: { email, senha } });
  const [item] = await api(agenda, { token });
  assert.deepEqual(item.servicos, ["Corte", "Platinado"]);
  assert.equal(item.id, reserva.id);
  assert.equal(item.cliente, body.nome);
  await api(agenda, { loja: "outra", token, status: 403 });
  // Um segundo barbeiro da mesma loja deve ver a própria agenda vazia.
  await db.exec(`WITH usuario AS (INSERT INTO app.usuarios(email,senha_hash)
    SELECT 'colega@example.test',senha_hash FROM app.usuarios WHERE email='estacao11@example.test' RETURNING id),
    membro AS (INSERT INTO app.barbearia_usuarios(barbearia_id,usuario_id,papel)
    SELECT b.id,u.id,'profissional' FROM app.barbearias b,usuario u WHERE b.slug='estacao11' RETURNING *)
    INSERT INTO app.profissionais(barbearia_id,usuario_id,nome) SELECT barbearia_id,usuario_id,'Colega' FROM membro`);
  const colega = await api("/login", {
    body: { email: "colega@example.test", senha },
  });
  assert.deepEqual(await api(agenda, { token: colega.token }), []);

  await api("/gestao/servicos", { token, status: 403 });
  await db.query(
    "UPDATE app.barbearia_usuarios SET papel='gestor' WHERE usuario_id=(SELECT id FROM app.usuarios WHERE email=$1)",
    [email],
  );
  const gestor = { token };
  const clienteEmail = "cliente@example.test";
  const cliente = (
    await api("/clientes", {
      body: {
        nome: "Cliente",
        telefone: "11991112222",
        email: clienteEmail,
        senha,
      },
      status: 201,
    })
  ).token;
  assert.equal(
    (await api("/clientes/me", { token: cliente })).email,
    clienteEmail,
  );
  await api("/clientes/login", { body: { email: clienteEmail, senha } });
  await api("/clientes/me", { token: cliente, loja: "outra", status: 403 });
  const reservaCliente = await api("/clientes/me/agendamentos", {
    token: cliente,
    body: { ...body, inicio: livres[0] },
    status: 201,
  });
  await api("/clientes/me/agendamentos/" + reserva.id, {
    token: cliente,
    status: 404,
  });
  await api("/clientes/me/agendamentos/" + reservaCliente.id + "/reagendar", {
    token: cliente,
    body,
    status: 409,
  });
  const remarcada = await api(
    "/clientes/me/agendamentos/" + reservaCliente.id + "/reagendar",
    { token: cliente, body: { ...body, inicio: livres[1] } },
  );
  await api("/clientes/me/agendamentos/" + remarcada.id + "/cancelar", {
    token: cliente,
    body: {},
  });
  const g = "/gestao/agendamentos/" + reserva.id;
  await api(g + "/concluir", { token: colega.token, body: {}, status: 404 });
  await api(g + "/pagamento", {
    token,
    method: "PUT",
    body: { pago: true },
    status: 409,
  });
  await api(g + "/concluir", { token, body: {} });
  await api(g + "/pagamento", { token, method: "PUT", body: { pago: true } });
  await api("/gestao/profissionais/" + profissionalId + "/comissao", {
    token,
    method: "PUT",
    body: { percentual: 40, fixo_centavos: 12000 },
  });
  const rel = await api("/financeiro/comissoes?mes=" + dia.slice(0, 7), gestor);
  assert.equal(rel.totais.comissao_centavos, 7800);
  assert.equal(rel.totais.a_pagar_centavos, 19800);
  assert.equal(rel.totais.saldo_centavos, -300);
  const pessoal = await api("/financeiro/comissoes?mes=" + dia.slice(0, 7), {
    token: colega.token,
  });
  assert.equal(pessoal.profissionais.length, 1);
  assert.equal(pessoal.totais.faturamento_centavos, 0);
  const dash = await api("/gestao/dashboard?dia=" + dia, gestor);
  assert.equal(Number(dash.recebido_centavos), 19500);
  const servico = await api("/gestao/servicos", {
    token,
    body: { nome: "Barba", preco_centavos: 3500, duracao_minutos: 30 },
    status: 201,
  });
  const proBody = {
    nome: "Novo",
    email: "novo@example.test",
    senha,
    servicoIds: [servico.id],
    horarios: [{ dia_semana: 1, inicio: "08:00", fim: "18:00" }],
  };
  const novo = await api("/gestao/profissionais", {
    token,
    body: proBody,
    status: 201,
  });
  await api("/gestao/profissionais/" + novo.id, {
    token,
    method: "PUT",
    body: { ...proBody, email: "novo2@example.test" },
  });
  assert.ok(
    (await api("/login", { body: { email: "novo2@example.test", senha } }))
      .token,
  );
  await api("/gestao/expediente", {
    token,
    method: "PUT",
    body: { horarios: proBody.horarios, aplicarAEquipe: true },
  });
  assert.equal((await api("/gestao/configuracoes", gestor)).horarios.length, 1);
  await api("/gestao/configuracoes", {
    token,
    method: "PUT",
    body: { nome: "Teste", endereco: "Rua Um", telefone: "123" },
  });
  const bl = await api("/gestao/bloqueios", {
    token,
    body: {
      profissionalId: novo.id,
      inicio: reserva.inicio,
      fim: reserva.fim,
      motivo: "Intervalo",
    },
    status: 201,
  });
  await api("/gestao/bloqueios/" + bl.id, { token, method: "DELETE" });
  process.env.SMTP_URL = "smtp://local.invalid";
  process.env.EMAIL_FROM = "equipe@example.test";
  process.env.RESET_BASE_URL = "https://example.test/redefinir";
  let link;
  t.mock.method(require("nodemailer"), "createTransport", () => ({
    sendMail: async (m) => {
      link = new URL(m.text.split(" ").pop());
    },
  }));
  await api("/auth/recuperar", { body: { email: clienteEmail }, status: 202 });
  const reset = {
    token: new URLSearchParams(link.hash.slice(1)).get("token"),
    senha: senha + "nova",
  };
  await api("/auth/redefinir", { body: reset, status: 204 });
  await api("/auth/redefinir", { body: reset, status: 400 });
  await api("/clientes/me", { token: cliente, status: 401 });
  await api("/clientes/login", {
    body: { email: clienteEmail, senha: reset.senha },
  });
});
