import type { PoolClient } from "pg";

export async function credencial(db: PoolClient, tipo: string, endereco: string) {
  const sql =
    tipo === "cliente"
      ? "SELECT senha_hash FROM app.contas_clientes WHERE email=$1 AND email_verificado_em IS NOT NULL AND google_sub IS NULL"
      : "SELECT senha_hash FROM app.conta_equipe($1)";
  return (await db.query(sql, [endereco])).rows[0]?.senha_hash as string | undefined;
}

export async function trocarSenha(
  db: PoolClient,
  tipo: string,
  endereco: string,
  anterior: string,
  nova: string,
) {
  const alterada =
    tipo === "cliente"
      ? (
          await db.query(
            "UPDATE app.contas_clientes SET senha_hash=$3 WHERE email=$1 AND senha_hash=$2 AND google_sub IS NULL",
            [endereco, anterior, nova],
          )
        ).rowCount
      : (
          await db.query("SELECT app.trocar_senha_equipe($1,$2,$3) AS ok", [
            endereco,
            anterior,
            nova,
          ])
        ).rows[0].ok;
  return !!alterada;
}

export async function registrarRedefinicao(
  db: PoolClient,
  tipo: string,
  endereco: string,
  hash: string,
  versao: string,
) {
  return !!(
    await db.query(
      `INSERT INTO app.redefinicoes(barbearia_id,tipo,email,digest,expira,versao_senha) VALUES(app.loja_atual(),$1,$2,$3,now()+interval '15 minutes',$4)
       ON CONFLICT(barbearia_id,tipo,email) DO UPDATE SET digest=excluded.digest,expira=excluded.expira,versao_senha=excluded.versao_senha
       WHERE app.redefinicoes.expira<=now()+interval '14 minutes' RETURNING 1`,
      [tipo, endereco, hash, versao],
    )
  ).rowCount;
}

export async function consumirRedefinicao(db: PoolClient, hash: string) {
  return (
    await db.query(
      "DELETE FROM app.redefinicoes WHERE digest=$1 AND expira>now() RETURNING tipo,email,versao_senha",
      [hash],
    )
  ).rows[0];
}

export async function credencialCliente(db: PoolClient, id: string) {
  return (
    await db.query(
      "SELECT email,senha_hash FROM app.contas_clientes WHERE cliente_id=$1 AND google_sub IS NULL FOR UPDATE",
      [id],
    )
  ).rows[0];
}

export async function credencialMembro(db: PoolClient, usuario: string) {
  return (
    await db.query(
      "SELECT app.email_membro($1) AS email, senha_hash FROM app.conta_equipe(app.email_membro($1))",
      [usuario],
    )
  ).rows[0];
}

export async function invalidarRedefinicoes(db: PoolClient, tipo: string, email: string) {
  await db.query("DELETE FROM app.redefinicoes WHERE tipo=$1 AND email=$2", [tipo, email]);
}
