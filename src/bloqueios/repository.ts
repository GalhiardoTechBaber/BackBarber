import type { PoolClient } from "pg";

export async function listar(db: PoolClient, pro: string | null) {
  return (
    await db.query(
      "SELECT * FROM app.bloqueios_agenda WHERE status<>'cancelado' AND ($1::uuid IS NULL OR profissional_id=$1) ORDER BY inicio",
      [pro],
    )
  ).rows;
}

export async function bloquear(
  db: PoolClient,
  pro: string,
  inicio: Date,
  fim: Date,
  motivo: string,
) {
  return (
    await db.query("SELECT app.bloquear_horario($1,$2,$3,$4) AS id", [pro, inicio, fim, motivo])
  ).rows[0];
}

export async function liberar(db: PoolClient, bloqueio: string, pro: string | null) {
  return (
    await db.query(
      "UPDATE app.periodos_agenda SET status='cancelado' WHERE tipo='bloqueio' AND id=$1 AND ($2::uuid IS NULL OR profissional_id=$2) RETURNING id",
      [bloqueio, pro],
    )
  ).rows[0];
}
