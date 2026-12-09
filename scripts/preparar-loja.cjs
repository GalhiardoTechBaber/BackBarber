const { randomBytes, scryptSync } = require("node:crypto");
const { Client } = require("pg");

async function prepararLoja(db, { dominio, slug, loja, profissional, email, senha }) {
  if (!dominio || !slug || !loja || !profissional || !email?.includes("@") || !senha || senha.length < 12)
    throw new Error("Preencha os campos de cadastro e use uma senha de pelo menos 12 caracteres.");
  const salt = randomBytes(16).toString("hex");
  const hash = ["scrypt", salt, scryptSync(senha, salt, 64).toString("hex")].join("$");
  await db.query("BEGIN");
  try {
    const inserirId = async (sql, val) => (await db.query(sql, val)).rows[0].id;
    const barbearia = await inserirId("INSERT INTO app.barbearias(slug,nome) VALUES($1,$2) RETURNING id", [slug,loja]);
    await db.query("INSERT INTO app.barbearia_dominios(hostname,barbearia_id) VALUES($1,$2)", [dominio,barbearia]);
    const usuario = await inserirId("INSERT INTO app.usuarios(email,senha_hash) VALUES($1,$2) RETURNING id", [email.trim(),hash]);
    await db.query("INSERT INTO app.barbearia_usuarios(barbearia_id,usuario_id,papel) VALUES($1,$2,'profissional')", [barbearia,usuario]);
    const pro = await inserirId("INSERT INTO app.profissionais(barbearia_id,usuario_id,nome) VALUES($1,$2,$3) RETURNING id", [barbearia,usuario,profissional]);
    for (const [nome,preco,min] of [["Corte",4500,30],["Platinado",15000,120]]) {
      const servico = await inserirId("INSERT INTO app.servicos(barbearia_id,nome,preco_centavos,duracao_minutos) VALUES($1,$2,$3,$4) RETURNING id", [barbearia,nome,preco,min]);
      await db.query("INSERT INTO app.profissional_servicos(barbearia_id,profissional_id,servico_id) VALUES($1,$2,$3)", [barbearia,pro,servico]);
    }
    await db.query("INSERT INTO app.horarios_profissional(barbearia_id,profissional_id,dia_semana,inicio,fim) SELECT $1,$2,dia,'08:00','20:00' FROM generate_series(1,6) dia", [barbearia,pro]);
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  }
}

async function main() {
  const env = process.env;
  if (!env.SETUP_DATABASE_URL) throw new Error("Configure SETUP_DATABASE_URL no arquivo privado .env.setup.");
  const db = new Client({connectionString:env.SETUP_DATABASE_URL, connectionTimeoutMillis:8000});
  await db.connect();
  try {
    await prepararLoja(db, {dominio:env.BARBEARIA_DOMINIO,slug:env.BARBEARIA_SLUG,loja:env.BARBEARIA_NOME,
      profissional:env.BARBEIRO_NOME,email:env.BARBEIRO_EMAIL,senha:env.BARBEIRO_SENHA});
    console.log("Loja, barbeiro, serviços e expediente cadastrados.");
  } finally { await db.end(); }
}
module.exports = { prepararLoja };
if (require.main === module) main().catch(err => {
  console.error(err.code ? "Cadastro não concluído. Código: "+ err.code : "Confira os campos e a conexão de cadastro.");
  process.exitCode = 1;
});
