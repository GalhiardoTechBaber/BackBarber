import type { PoolClient } from "pg";

export async function listarServicos(db: PoolClient) {
  return (await db.query("SELECT * FROM app.servicos ORDER BY nome")).rows;
}

export async function salvarServico(
  db: PoolClient,
  servico: {
    nome: string;
    descricao: string;
    preco: number;
    minutos: number;
    ativo: boolean;
    foto: unknown;
  },
  servicoId?: string,
) {
  const args = [
    servico.nome,
    servico.descricao,
    servico.preco,
    servico.minutos,
    servico.ativo,
    servico.foto,
  ];
  const sql = !servicoId
    ? "INSERT INTO app.servicos(barbearia_id,nome,descricao,preco_centavos,duracao_minutos,ativo,foto_path) VALUES(app.loja_atual(),$1,$2,$3,$4,$5,$6)"
    : "UPDATE app.servicos SET nome=$1,descricao=$2,preco_centavos=$3,duracao_minutos=$4,ativo=$5,foto_path=$6 WHERE id=$7";

  return (await db.query(sql + " RETURNING *", servicoId ? [...args, servicoId] : args)).rows[0];
}
