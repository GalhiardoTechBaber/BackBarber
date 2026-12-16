const { Client } = require("pg");
async function verificar() {
  if (!process.env.DATABASE_URL) throw new Error("Preencha DATABASE_URL em .env.");
  const db = new Client({connectionString:process.env.DATABASE_URL, connectionTimeoutMillis:8000});
  try {
    await db.connect();
    await db.query("BEGIN READ ONLY");
    await db.query("SET LOCAL ROLE barbearia_backend");
    const {rows} = await db.query("SELECT to_regprocedure('app.conta_equipe(text)') IS NOT NULL AS login, to_regprocedure('app.criar_agendamento(uuid,uuid,timestamptz,uuid[])') IS NOT NULL AS agenda, to_regclass('app.taxas_comissao') IS NOT NULL AS gestao, to_regclass('app.sessoes') IS NOT NULL AND to_regprocedure('app.consumir_limite(text,integer,integer)') IS NOT NULL AS seguranca, to_regprocedure('app.trocar_senha_equipe(text,text,text)') IS NOT NULL AS identidade");
    if (!rows[0].login || !rows[0].agenda || !rows[0].gestao || !rows[0].seguranca || !rows[0].identidade) throw new Error("Verifique as migrações no SQL Editor.");
    await db.query("ROLLBACK");
    console.log("Conexão, papel de aplicação e funções de login e agenda verificados.");
  } finally { await db.end(); }
}
verificar().catch(e => {
  const conhecidos = ["Preencha DATABASE_URL em .env.", "Verifique as migrações no SQL Editor."];
  console.error(conhecidos.includes(e.message) ? e.message : "Falha ao conectar ou assumir o papel da aplicação. Código: "+(e.code || "conexão"));
  process.exitCode = 1;
});
