import type { PoolClient } from "pg";

export async function inserirCliente(
  db: PoolClient,
  nome: string,
  telefone: string | null,
  endereco: string | null,
) {
  return (
    await db.query(
      "INSERT INTO app.clientes(barbearia_id,nome,telefone,email) VALUES(app.loja_atual(),$1,$2,$3) RETURNING id",
      [nome, telefone, endereco],
    )
  ).rows[0].id as string;
}
