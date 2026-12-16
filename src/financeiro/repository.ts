import type { PoolClient } from "pg";

export async function buscarProfissional(db: PoolClient, pro: string) {
  return (await db.query("SELECT id FROM app.profissionais WHERE id=$1", [pro])).rows[0];
}

export async function salvarTaxa(
  db: PoolClient,
  pro: string,
  fuso: string,
  taxa: number,
  fixo: number,
) {
  // Cada ajuste vale a partir do mês atual da loja. As taxas dos meses anteriores ficam registradas.
  return (
    await db.query(
      `INSERT INTO app.taxas_comissao VALUES(app.loja_atual(),$1,date_trunc('month',now() AT TIME ZONE $2)::date,$3,$4)
     ON CONFLICT(barbearia_id,profissional_id,mes) DO UPDATE SET percentual=excluded.percentual,fixo_centavos=excluded.fixo_centavos RETURNING *`,
      [pro, fuso, taxa, fixo],
    )
  ).rows[0];
}

export async function consultarComissoes(
  db: PoolClient,
  mes: string,
  fuso: string,
  profissional: string | null,
) {
  // Usa a última taxa vigente no mês e soma somente reservas concluídas e pagas.
  return (
    await db.query(
      `WITH base AS (
     SELECT p.id,p.nome,coalesce(t.percentual,0)::float8 AS percentual,coalesce(t.fixo_centavos,0) AS fixo_centavos,
     count(a.id)::int AS atendimentos,coalesce(sum(a.total_centavos),0)::bigint AS faturamento_centavos
     FROM app.profissionais p LEFT JOIN LATERAL (SELECT percentual,fixo_centavos FROM app.taxas_comissao
       WHERE profissional_id=p.id AND mes<=$1::date ORDER BY mes DESC LIMIT 1) t ON true
     LEFT JOIN app.periodos_agenda a ON a.profissional_id=p.id AND a.tipo='reserva' AND a.status='concluido' AND a.pago
       AND a.inicio>=($1::date::timestamp AT TIME ZONE $2) AND a.inicio<(($1::date+interval '1 month') AT TIME ZONE $2)
     WHERE ($3::uuid IS NULL OR p.id=$3) GROUP BY p.id,p.nome,t.percentual,t.fixo_centavos)
     SELECT *,round(faturamento_centavos*percentual::numeric/100)::bigint AS comissao_centavos FROM base ORDER BY nome`,
      [mes, fuso, profissional],
    )
  ).rows;
}
