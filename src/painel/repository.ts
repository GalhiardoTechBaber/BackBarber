import type { PoolClient } from "pg";

export async function painelDoDia(db: PoolClient, dia: string, fuso: string) {
  // No painel, o total previsto soma reservas do dia e o recebido considera as que foram pagas.
  const totais = (
    await db.query(
      `SELECT count(*)::int AS atendimentos,coalesce(sum(total_centavos),0) AS previsto_centavos,
     coalesce(sum(total_centavos) FILTER(WHERE pago),0) AS recebido_centavos,
     count(DISTINCT coalesce(lower(c.email),c.telefone,c.id::text)) FILTER(WHERE NOT EXISTS (SELECT 1 FROM app.periodos_agenda ant JOIN app.clientes ac ON (ant.barbearia_id,ant.cliente_id)=(ac.barbearia_id,ac.id)
       WHERE coalesce(lower(ac.email),ac.telefone,ac.id::text)=coalesce(lower(c.email),c.telefone,c.id::text) AND ant.status<>'cancelado' AND ant.inicio<($1::date::timestamp AT TIME ZONE $2)))::int AS novos_clientes
     FROM app.periodos_agenda a JOIN app.clientes c ON (a.barbearia_id,a.cliente_id)=(c.barbearia_id,c.id) WHERE tipo='reserva' AND status<>'cancelado' AND inicio>=($1::date::timestamp AT TIME ZONE $2)
     AND inicio<(($1::date+1)::timestamp AT TIME ZONE $2)`,
      [dia, fuso],
    )
  ).rows[0];
  const ocupacao = (
    await db.query(
      `SELECT p.id,p.nome,
     coalesce((SELECT sum(extract(epoch FROM fim-inicio)/60) FROM app.horarios_profissional WHERE profissional_id=p.id
       AND dia_semana=extract(isodow FROM $1::date)),0)::int AS minutos_disponiveis,
     coalesce((SELECT sum(extract(epoch FROM fim-inicio)/60) FROM app.periodos_agenda WHERE profissional_id=p.id
       AND tipo='reserva' AND status<>'cancelado' AND (inicio AT TIME ZONE $2)::date=$1::date),0)::int AS minutos_reservados
     FROM app.profissionais p WHERE ativo ORDER BY nome`,
      [dia, fuso],
    )
  ).rows;
  return { dia, ...totais, ocupacao };
}
