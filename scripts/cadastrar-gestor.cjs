const { Client } = require("pg");
const { criarHash } = require("../dist/auth/senhas");

async function main() {
  const { SETUP_DATABASE_URL, BARBEARIA_DOMINIO, GESTOR_EMAIL, GESTOR_SENHA } =
    process.env;
  const erros = [
    !SETUP_DATABASE_URL && "Preencha SETUP_DATABASE_URL.",
    !BARBEARIA_DOMINIO && "Preencha BARBEARIA_DOMINIO.",
    !GESTOR_EMAIL?.trim().includes("@") && "Preencha GESTOR_EMAIL com um e-mail válido.",
    (!GESTOR_SENHA || GESTOR_SENHA.length < 12 || GESTOR_SENHA.length > 256) &&
      "Preencha GESTOR_SENHA com 12 a 256 caracteres.",
  ].filter(Boolean);
  if (erros.length) {
    console.error("Confira o arquivo .env.setup:\n" + erros.join("\n"));
    process.exitCode = 1;
    return;
  }
  const hash = await criarHash(GESTOR_SENHA);
  const db = new Client({
    connectionString: SETUP_DATABASE_URL,
    connectionTimeoutMillis: 8000,
  });
  await db.connect();
  try {
    await db.query("BEGIN");
    const loja = (
      await db.query("SELECT barbearia_id FROM app.resolver_dominio($1)", [
        BARBEARIA_DOMINIO,
      ])
    ).rows[0];
    if (!loja) throw new Error("Domínio não cadastrado.");
    const usuario = (
      await db.query(
        "INSERT INTO app.usuarios(email,senha_hash) VALUES($1,$2) RETURNING id",
        [GESTOR_EMAIL.trim().toLowerCase(), hash],
      )
    ).rows[0];
    await db.query(
      "INSERT INTO app.barbearia_usuarios(barbearia_id,usuario_id,papel) VALUES($1,$2,'gestor')",
      [loja.barbearia_id, usuario.id],
    );
    await db.query("COMMIT");
    console.log("Login de gestor criado.");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    await db.end();
  }
}
main().catch((e) => {
  console.error(
    e.code === "23505"
      ? "Este e-mail já está cadastrado. Use um e-mail próprio para o novo gestor."
      : "Falha no cadastro. Confira o domínio, o e-mail e a senha de pelo menos 12 caracteres.",
  );
  process.exitCode = 1;
});
