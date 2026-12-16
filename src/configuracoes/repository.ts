import type { PoolClient } from "pg";

export async function configuracoes(db: PoolClient) {
  return {
    ...(await db.query("SELECT * FROM app.barbearias")).rows[0],
    horarios: (
      await db.query(
        "SELECT dia_semana,inicio,fim FROM app.expediente_loja ORDER BY dia_semana,inicio",
      )
    ).rows,
  };
}

export async function atualizar(db: PoolClient, nome: string, dados: Record<string, unknown>) {
  return (
    await db.query(
      `UPDATE app.barbearias SET nome=$1,telefone=$2,endereco=$3,fuso=coalesce($4,fuso),
     logo_path=coalesce($5,logo_path),cor_primaria=coalesce($6,cor_primaria) RETURNING *`,
      [
        nome,
        dados.telefone ?? null,
        dados.endereco ?? null,
        dados.fuso ?? null,
        dados.logo_path ?? null,
        dados.cor_primaria ?? null,
      ],
    )
  ).rows[0];
}
