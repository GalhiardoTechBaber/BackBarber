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
    "20261210000100_seguranca_sessoes.sql",
    "20261210000200_identidade_clientes.sql",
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
  const segredo = randomBytes(32).toString("hex");
  const origens = new Set(["https://estacao11.test", "https://outra.test"]);
  const app = criarApp(pool, segredo, origens);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port + "/api/lojas/";
  async function api(
    rota,
    { body, cookie, loja = "estacao11", status, method, headers = {}, servidor = base } = {},
  ) {
    const res = await fetch(servidor + loja + ".test" + rota, {
      method: method ?? (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        Origin: "https://" + loja + ".test",
        "X-Barbearia-CSRF": "1",
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    });
    const data = res.status === 204 ? null : await res.json();
    assert.equal(res.status, status ?? (["/login", "/clientes/login"].includes(rota) ? 204 : 200), JSON.stringify(data));
    if (res.status === 429) assert.ok(Number(res.headers.get("retry-after")) > 0);
    const credencial = res.headers.get("set-cookie");
    if (credencial) {
      for (const atributo of ["HttpOnly", "Secure", "Partitioned", "SameSite=None", "Path=/"])
        assert.ok(credencial.includes(atributo));
      assert.ok(credencial.startsWith("__Host-"));
      assert.equal(data?.token, undefined);
      return { ...data, cookie: credencial.split(";")[0] };
    }
    return data;
  }
  process.env.EMAIL_FROM = "equipe@example.test";
  process.env.GOOGLE_CLIENT_ID = "teste.apps.googleusercontent.com";
  let link;
  t.mock.method(require("@aws-sdk/client-sesv2").SESv2Client.prototype, "send", async cmd => {
    assert.equal(cmd.input.FromEmailAddress, process.env.EMAIL_FROM);
    link = new URL(cmd.input.Content.Simple.Body.Text.Data.trim().split(/\s+/).pop());
  });
  async function cadastrar(dados, loja = "estacao11") {
    await api("/clientes", { loja, body: dados, status: 202 });
    assert.equal(link.hostname, loja + ".test");
    assert.equal(link.pathname, "/estacao11/confirmar-email");
    if (dados.email === "reserva@example.test" && loja === "estacao11") {
      const antigo = new URLSearchParams(link.hash.slice(1)).get("token");
      await db.query("UPDATE app.contas_clientes SET verificacao_expira=now()-interval '1 second' WHERE email=$1", [dados.email]);
      await api("/auth/confirmar-email", {loja, body: {token: antigo, senha: dados.senha}, status: 400});
      await api("/auth/reenviar-confirmacao", {loja, body: {email: dados.email}, status: 202});
      assert.notEqual(new URLSearchParams(link.hash.slice(1)).get("token"), antigo);
      await api("/auth/confirmar-email", {loja, body: {token: antigo, senha: dados.senha}, status: 400});
    }
    const confirmacao = { token: new URLSearchParams(link.hash.slice(1)).get("token"), senha: dados.senha };
    await api("/auth/confirmar-email", { loja: loja === "outra" ? "estacao11" : "outra", body: confirmacao, status: 400 });
    await api("/auth/confirmar-email", { loja, body: confirmacao, status: 204 });
    await api("/auth/confirmar-email", { loja, body: confirmacao, status: 400 });
    return (await api("/clientes/login", { loja, body: dados })).cookie;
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
  await api("/agendamentos", { body, status: 401 });
  await api("/clientes/me/agendamentos", { body, status: 401 });
  const cadastro = { ...body, email: "reserva@example.test", senha };
  await api("/clientes", { body: cadastro, headers: { Origin: "https://outra.test" }, status: 403 });
  await api("/clientes", { body: cadastro, headers: { Origin: "https://externo.test" }, status: 403 });
  await api("/clientes", { body: cadastro, headers: { "X-Barbearia-CSRF": "" }, status: 403 });
  await api("/clientes", { body: cadastro, headers: { Origin: "" }, status: 403 });
  const titular = await cadastrar(cadastro);
  const reserva = await api("/agendamentos", { body, cookie: titular, status: 201 });
  assert.equal(Number(reserva.total_centavos), 19500);
  assert.equal(
    Date.parse(reserva.fim) - Date.parse(reserva.inicio),
    150 * 60000,
  );
  const livres = await api(horarios);
  assert.equal(Date.parse(livres[0]), Date.parse(reserva.fim));
  await api("/agendamentos", { body, cookie: titular, status: 409 });
  await api("/agendamentos", { body, cookie: titular, loja: "outra", status: 401 });
  assert.equal(
    (await db.query("select count(*)::int n from app.clientes")).rows[0].n,
    1,
  );
  const agenda = "/agenda?dia=" + dia;
  await api(agenda, { status: 401 });
  const email = "estacao11@example.test";
  await api("/login", { body: { email, senha: "invalida" }, status: 401 });
  const { cookie } = await api("/login", { body: { email, senha } });
  const [item] = await api(agenda, { cookie });
  assert.deepEqual(item.servicos, ["Corte", "Platinado"]);
  assert.equal(item.id, reserva.id);
  assert.equal(item.cliente, body.nome);
  await api(agenda, { loja: "outra", cookie, status: 401 });
  // Um segundo barbeiro da mesma loja deve ver a própria agenda vazia.
  await db.exec(`WITH usuario AS (INSERT INTO app.usuarios(email,senha_hash)
    SELECT 'colega@example.test',senha_hash FROM app.usuarios WHERE email='estacao11@example.test' RETURNING id),
    membro AS (INSERT INTO app.barbearia_usuarios(barbearia_id,usuario_id,papel)
    SELECT b.id,u.id,'profissional' FROM app.barbearias b,usuario u WHERE b.slug='estacao11' RETURNING *)
    INSERT INTO app.profissionais(barbearia_id,usuario_id,nome) SELECT barbearia_id,usuario_id,'Colega' FROM membro`);
  const colega = await api("/login", {
    body: { email: "colega@example.test", senha },
  });
  assert.deepEqual(await api(agenda, { cookie: colega.cookie }), []);

  await api("/gestao/servicos", { cookie, status: 403 });
  await db.query(
    "UPDATE app.barbearia_usuarios SET papel='gestor' WHERE usuario_id=(SELECT id FROM app.usuarios WHERE email=$1)",
    [email],
  );
  const gestor = { cookie };
  assert.deepEqual(await api("/auth/sessao", { cookie: titular + "; " + cookie }), {
    cliente: true, equipe: true,
  });
  assert.deepEqual((await api("/clientes/me/agendamentos", {cookie: titular})).map(r => r.id), [reserva.id]);
  await api("/gestao/agendamentos/" + reserva.id, {cookie: colega.cookie, status: 404});
  assert.deepEqual(await api("/gestao/agendamentos", {cookie: colega.cookie}), []);
  const filtro = new URLSearchParams({de: dia, ate: dia, busca: "teste", status: "confirmado"});
  const encontrados = await api("/gestao/agendamentos?" + filtro, gestor);
  assert.deepEqual(encontrados.map(r => r.id), [reserva.id]);
  assert.deepEqual(encontrados[0].servicos.map(s => s.id), servicoIds);
  // A criação da ficha de balcão e a reserva precisam ser atômicas.
  await api("/gestao/agendamentos", { cookie, body, status: 409 });
  assert.equal((await db.query("SELECT count(*)::int n FROM app.clientes")).rows[0].n, 1);
  const clienteEmail = "cliente@example.test";
  const cliente = await cadastrar({ nome: "Cliente", telefone: "11991112222", email: clienteEmail, senha });
  assert.equal(
    (await api("/clientes/me", { cookie: cliente })).email,
    clienteEmail,
  );
  await api("/clientes/login", { body: { email: clienteEmail, senha } });
  await api("/clientes/me", { cookie: cliente, loja: "outra", status: 401 });
  const outraSessao = await cadastrar(cadastro, "outra");
  await api("/clientes/me", { loja: "outra", cookie: outraSessao.split("=")[0] + "=" + cliente.split("=")[1], status: 403 });
  await api("/gestao/me", { cookie: cliente, status: 401 });
  const reservaCliente = await api("/clientes/me/agendamentos", {
    cookie: cliente,
    body: { ...body, inicio: livres[0] },
    status: 201,
  });
  await api("/clientes/me/agendamentos/" + reserva.id, {
    cookie: cliente,
    status: 404,
  });
  await api("/clientes/me/agendamentos/" + reservaCliente.id + "/reagendar", {
    cookie: cliente,
    body,
    status: 409,
  });
  const remarcada = await api(
    "/clientes/me/agendamentos/" + reservaCliente.id + "/reagendar",
    { cookie: cliente, body: { ...body, inicio: livres[1] } },
  );
  const balcao = await api("/gestao/agendamentos", {
    cookie, body: { ...body, inicio: livres.at(-1) }, status: 201,
  });
  const transferida = await api("/gestao/agendamentos/" + balcao.id + "/reagendar", {
    cookie, body: { ...body, inicio: livres.at(-2) },
  });
  await api("/gestao/agendamentos/" + transferida.id + "/cancelar", {cookie, body: {}});
  await api("/clientes/me/agendamentos/" + remarcada.id + "/cancelar", {
    cookie: cliente,
    body: {},
  });
  const g = "/gestao/agendamentos/" + reserva.id;
  await api(g + "/concluir", { cookie: colega.cookie, body: {}, status: 404 });
  await api(g + "/pagamento", {
    cookie,
    method: "PUT",
    body: { pago: true },
    status: 409,
  });
  await api(g + "/concluir", { cookie, body: {} });
  await api(g + "/pagamento", { cookie, method: "PUT", body: { pago: true } });
  await api("/gestao/profissionais/" + profissionalId + "/comissao", {
    cookie,
    method: "PUT",
    body: { percentual: 40, fixo_centavos: 12000 },
  });
  const rel = await api("/financeiro/comissoes?mes=" + dia.slice(0, 7), gestor);
  assert.equal(rel.totais.comissao_centavos, 7800);
  assert.equal(rel.totais.a_pagar_centavos, 19800);
  assert.equal(rel.totais.saldo_centavos, -300);
  const pessoal = await api("/financeiro/comissoes?mes=" + dia.slice(0, 7), {
    cookie: colega.cookie,
  });
  assert.equal(pessoal.profissionais.length, 1);
  assert.equal(pessoal.totais.faturamento_centavos, 0);
  const dash = await api("/gestao/dashboard?dia=" + dia, gestor);
  assert.equal(Number(dash.recebido_centavos), 19500);
  const servico = await api("/gestao/servicos", {
    cookie,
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
  const atualizado = await api("/gestao/servicos/" + servico.id, {
    cookie, method: "PUT", body: { ...servico, preco_centavos: 3690 },
  });
  assert.equal(atualizado.preco_centavos, 3690);
  const turnosInvalidos = [...proBody.horarios, ...proBody.horarios];
  await api("/gestao/profissionais", {
    cookie, body: {...proBody, horarios: turnosInvalidos}, status: 400,
  });
  assert.equal((await api("/gestao/profissionais", gestor)).some(p => p.email === proBody.email), false);
  const novo = await api("/gestao/profissionais", {
    cookie,
    body: proBody,
    status: 201,
  });
  await api("/gestao/profissionais/" + novo.id, {
    cookie,
    method: "PUT",
    body: { ...proBody, email: "novo2@example.test" },
  });
  assert.ok(
    (await api("/login", { body: { email: "novo2@example.test", senha } }))
      .cookie,
  );
  await api("/gestao/expediente", {
    cookie,
    method: "PUT",
    body: { horarios: proBody.horarios, aplicarAEquipe: true },
  });
  assert.equal((await api("/gestao/configuracoes", gestor)).horarios.length, 1);
  await api("/gestao/configuracoes", {
    cookie,
    method: "PUT",
    body: { nome: "Teste", endereco: "Rua Um", telefone: "123" },
  });
  const bl = await api("/gestao/bloqueios", {
    cookie,
    body: {
      profissionalId: novo.id,
      inicio: reserva.inicio,
      fim: reserva.fim,
      motivo: "Intervalo",
    },
    status: 201,
  });
  assert.deepEqual((await api("/gestao/bloqueios", gestor)).map(b => b.id), [bl.id]);
  assert.deepEqual(await api("/gestao/bloqueios", {cookie: colega.cookie}), []);
  await api("/gestao/bloqueios/" + bl.id, {cookie: colega.cookie, method: "DELETE", status: 404});
  await api("/gestao/bloqueios/" + bl.id, { cookie, method: "DELETE" });
  assert.deepEqual(await api("/gestao/bloqueios", gestor), []);
  await api("/auth/recuperar", { body: { email: clienteEmail }, status: 202 });
  const reset = {
    token: new URLSearchParams(link.hash.slice(1)).get("token"),
    senha: senha + "nova",
  };
  await api("/auth/redefinir", { body: reset, status: 204 });
  await api("/auth/redefinir", { body: reset, status: 400 });
  await api("/clientes/me", { cookie: cliente, status: 401 });
  await api("/clientes/login", {
    body: { email: clienteEmail, senha: reset.senha },
  });
  assert.deepEqual(await api("/auth/sessao", { cookie }), { cliente: false, equipe: true });
  await api("/auth/sair/equipe", { cookie, method: "POST", status: 204 });
  await api(agenda, { cookie, status: 401 });
  assert.deepEqual(await api("/auth/sessao", { cookie }), { cliente: false, equipe: false });

  // Usa o mesmo adaptador e o mesmo formato de evento da Lambda publicada pelo SAM.
  const lambda = require("@codegenie/serverless-express")({ app });
  async function evento(method, rota, cookie, body) {
    const path = "/api/lojas/estacao11.test" + rota;
    return lambda({
      version: "2.0", routeKey: "ANY /api/{proxy+}", rawPath: path, rawQueryString: "",
      requestContext: { apiId: "local", http: { method, path, sourceIp: "192.0.2.25" } },
      headers: { origin: "https://estacao11.test", "content-type": "application/json", "x-barbearia-csrf": "1" },
      cookies: cookie ? [cookie] : [], body: JSON.stringify(body), isBase64Encoded: false,
    }, {});
  }
  const entrada = await evento("POST", "/login", null, { email, senha });
  assert.equal(entrada.statusCode, 204);
  const cookieLambda = entrada.cookies[0].split(";")[0];
  assert.equal((await evento("GET", "/gestao/me", cookieLambda)).statusCode, 200);
  const saida = await evento("POST", "/auth/sair/equipe", cookieLambda);
  assert.equal(saida.statusCode, 204);
  assert.match(saida.cookies[0], /Expires=Thu, 01 Jan 1970/);
  assert.equal((await evento("GET", "/gestao/me", cookieLambda)).statusCode, 401);

  const membro = await api("/login", { body: {email, senha} });
  await api("/auth/recuperar", { body: { tipo: "equipe", email }, status: 202 });
  const linkAnterior = new URLSearchParams(link.hash.slice(1)).get("token");
  await api("/auth/alterar-senha", {cookie: membro.cookie, body: {tipo: "equipe", senhaAtual: senha, senha: senha+"equipe"}, status: 204});
  await api("/auth/redefinir", {body: {token: linkAnterior, senha}, status: 400});
  await api("/gestao/me", {cookie: membro.cookie, status: 401});
  await api("/login", {body: {email, senha: senha+"equipe"}});
  const senhaNova = senha + "atualizada";
  const reentrada = await api("/clientes/login", { body: {email: clienteEmail, senha: reset.senha} });
  await api("/auth/alterar-senha", { cookie: reentrada.cookie, body: { tipo: "cliente", senhaAtual: "errada", senha: senhaNova }, status: 400 });
  await api("/auth/alterar-senha", { cookie: reentrada.cookie, body: { tipo: "cliente", senhaAtual: reset.senha, senha: senhaNova }, status: 204 });
  await api("/clientes/me", { cookie: reentrada.cookie, status: 401 });
  await api("/clientes/login", { body: {email: clienteEmail, senha: senhaNova} });
  const google = require("google-auth-library").OAuth2Client.prototype;
  t.mock.method(google, "verifyIdToken", async ({idToken, audience}) => {
    assert.equal(audience, process.env.GOOGLE_CLIENT_ID);
    if (idToken === "invalido") throw Error("invalid signature");
    return { getPayload: () => ({ sub: idToken, email: idToken === "colisao" ? clienteEmail : "cliente@gmail.com",
      hd: idToken === "colisao" ? "example.test" : undefined, email_verified: idToken !== "pendente" }) };
  });
  for (const [credential,status] of [["invalido",401],["pendente",401],["colisao",409],["conta",204],["conta",204]]) {
    const sessao = await api("/clientes/google", { body: {credential}, status });
    if (status === 204) {
      const perfilGoogle = await api("/clientes/me", { cookie: sessao.cookie });
      assert.equal(perfilGoogle.email, "cliente@gmail.com");
      assert.equal(perfilGoogle.usa_google, true);
      await api("/gestao/me", {cookie: sessao.cookie, status: 401});
    }
  }
  const ultimoLink = link;
  await api("/auth/recuperar", {body: {email: "cliente@gmail.com"}, status: 202});
  assert.equal(link, ultimoLink);
  // Outra instância do Express compartilha o limite, como dois ambientes Lambda.
  const segundo = await new Promise(resolve => {
    const srv = criarApp(pool, segredo, origens).listen(0, "127.0.0.1", () => resolve(srv));
  });
  t.after(() => new Promise(resolve => segundo.close(resolve)));
  const outraBase = "http://127.0.0.1:" + segundo.address().port + "/api/lojas/";
  for (let i = 0; i < 11; i++) {
    await api("/login", { body: { email: "limite@example.test", senha }, servidor: i % 2 ? base : outraBase,
      status: i < 10 ? 401 : 429, headers: { "X-Forwarded-For": "192.0.2." + i } });
  }
  // A janela reabre usando o relógio do banco.
  await db.exec("UPDATE app.limites_http SET expira=now()-interval '1 second'");
  await api("/login", { body: { email: "limite@example.test", senha }, status: 401 });
  for (let i = 0; i < 13; i++) {
    await api("/clientes", { body: {}, servidor: outraBase, status: i < 12 ? 400 : 429,
      headers: { "X-Forwarded-For": "192.0.2." + i } });
  }

});
