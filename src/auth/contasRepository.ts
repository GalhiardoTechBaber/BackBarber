import type { PoolClient } from "pg";

type ContaCliente = { cliente_id: string; senha_hash: string };
export async function contaEquipe(db: PoolClient, email: string) {
  return (
    await db.query<{
      usuario_id: string;
      papel: string;
      profissional_id: string | null;
      senha_hash: string;
    }>("SELECT * FROM app.conta_equipe($1)", [email])
  ).rows[0];
}

export async function contaCliente(db: PoolClient, endereco: string) {
  return (
    await db.query<ContaCliente & { email_verificado_em: Date | null }>(
      "SELECT cliente_id,senha_hash,email_verificado_em FROM app.contas_clientes WHERE email=$1 AND google_sub IS NULL",
      [endereco],
    )
  ).rows[0];
}

export async function contaVerificada(db: PoolClient, cliente: string) {
  return (
    await db.query(
      "SELECT senha_hash FROM app.contas_clientes WHERE cliente_id=$1 AND email_verificado_em IS NOT NULL",
      [cliente],
    )
  ).rows[0];
}

export async function perfilCliente(db: PoolClient, cliente: string) {
  return (
    await db.query(
      "SELECT c.id,c.nome,c.telefone,a.email,(a.google_sub IS NOT NULL) AS usa_google FROM app.clientes c JOIN app.contas_clientes a ON (c.barbearia_id,c.id)=(a.barbearia_id,a.cliente_id) WHERE c.id=$1",
      [cliente],
    )
  ).rows[0];
}

export async function bloquearCadastro(db: PoolClient, endereco: string) {
  // Serializa cadastros simultâneos para evitar criar fichas órfãs.
  await db.query("SELECT pg_advisory_xact_lock(hashtext(app.loja_atual()::text),hashtext($1))", [
    endereco,
  ]);
}

export async function emailCadastrado(db: PoolClient, endereco: string) {
  return (await db.query("SELECT 1 FROM app.contas_clientes WHERE email=$1", [endereco])).rowCount;
}

export async function criarConta(db: PoolClient, cliente: string, endereco: string, hash: string) {
  await db.query(
    "INSERT INTO app.contas_clientes(barbearia_id,cliente_id,email,senha_hash) VALUES(app.loja_atual(),$1,$2,$3)",
    [cliente, endereco, hash],
  );
}

export async function solicitarConfirmacao(db: PoolClient, endereco: string, hash: string) {
  return (
    await db.query(
      `UPDATE app.contas_clientes SET verificacao_digest=$2, verificacao_expira=now()+interval '30 minutes'
         WHERE email=$1 AND email_verificado_em IS NULL
         AND (verificacao_expira IS NULL OR verificacao_expira<=now()+interval '29 minutes') RETURNING 1`,
      [endereco, hash],
    )
  ).rowCount;
}

export async function confirmarEmail(db: PoolClient, tokenDigest: string, hash: string) {
  const r = await db.query(
    `UPDATE app.contas_clientes SET email_verificado_em=now(), senha_hash=$2,
         verificacao_digest=NULL, verificacao_expira=NULL
         WHERE verificacao_digest=$1 AND verificacao_expira>now() AND email_verificado_em IS NULL`,
    [tokenDigest, hash],
  );

  return r.rowCount;
}

export async function contaGoogle(db: PoolClient, sub: string) {
  return (
    await db.query<ContaCliente>(
      "SELECT cliente_id,senha_hash FROM app.contas_clientes WHERE google_sub=$1",
      [sub],
    )
  ).rows[0];
}

export async function inserirContaGoogle(
  db: PoolClient,
  cliente: string,
  endereco: string,
  hash: string,
  sub: string,
) {
  return (
    await db.query<ContaCliente>(
      `INSERT INTO app.contas_clientes(barbearia_id,cliente_id,email,senha_hash,email_verificado_em,google_sub)
           VALUES(app.loja_atual(),$1,$2,$3,now(),$4) RETURNING cliente_id,senha_hash`,
      [cliente, endereco, hash, sub],
    )
  ).rows[0];
}
