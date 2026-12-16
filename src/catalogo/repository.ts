import type { PoolClient } from "pg";

export async function catalogo(db: PoolClient) {
  const servicos = (
    await db.query(
      "SELECT id,nome,descricao,foto_path,preco_centavos,duracao_minutos FROM app.servicos WHERE ativo ORDER BY nome",
    )
  ).rows;
  const profissionais = (
    await db.query(`SELECT p.id,p.nome,p.especialidade,p.foto_path,array_agg(ps.servico_id) AS servicos
      FROM app.profissionais p JOIN app.profissional_servicos ps ON (p.barbearia_id,p.id)=(ps.barbearia_id,ps.profissional_id)
      WHERE p.ativo GROUP BY p.barbearia_id,p.id ORDER BY p.nome`)
  ).rows;
  const marca = (
    await db.query("SELECT slug,cor_primaria,logo_path,telefone,endereco FROM app.barbearias")
  ).rows[0];
  return { ...marca, servicos, profissionais };
}
