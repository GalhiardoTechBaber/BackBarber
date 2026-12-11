import { Router } from "express";
import { rotasPrivadas, type Transacao } from "../infra/rotaLoja";
import { existente, id, inteiro, invalido } from "../infra/validacao";
import { diaValido } from "../agendamentos/AgendamentoService";

export function financeiro(tx: Transacao, segredo: string) {
  const router = Router({ mergeParams: true }),
    rota = rotasPrivadas(tx, segredo);
  router.put(
    "/gestao/profissionais/:id/comissao",
    rota("gestor", async ({ db, req, loja }) => {
      const pro = id(req.params.id),
        taxa = req.body?.percentual,
        fixo = inteiro(req.body?.fixo_centavos, "valor fixo");
      if (
        typeof taxa !== "number" ||
        !Number.isFinite(taxa) ||
        taxa < 0 ||
        taxa > 100 ||
        !/^\d+(\.\d{1,2})?$/.test(String(taxa))
      )
        invalido("percentual");
      existente(
        (await db.query("SELECT id FROM app.profissionais WHERE id=$1", [pro]))
          .rows[0],
      );
      // Cada ajuste vale a partir do mês atual da loja. As taxas dos meses anteriores ficam registradas.
      return (
        await db.query(
          `INSERT INTO app.taxas_comissao VALUES(app.loja_atual(),$1,date_trunc('month',now() AT TIME ZONE $2)::date,$3,$4)
     ON CONFLICT(barbearia_id,profissional_id,mes) DO UPDATE SET percentual=excluded.percentual,fixo_centavos=excluded.fixo_centavos RETURNING *`,
          [pro, loja.fuso, taxa, fixo],
        )
      ).rows[0];
    }),
  );
  router.get(
    "/financeiro/comissoes",
    rota("equipe", async ({ db, req, loja, conta }) => {
      const mes = diaValido(String(req.query.mes) + "-01");
      // Usa a última taxa vigente no mês e soma somente reservas concluídas e pagas.
      const linhas = (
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
          [
            mes,
            loja.fuso,
            conta.papel === "gestor" ? null : conta.profissional_id,
          ],
        )
      ).rows.map((r) => {
        // O pg retorna bigint como string. Converte os centavos para somar os valores do relatório.
        const faturamento_centavos = Number(r.faturamento_centavos),
          comissao_centavos = Number(r.comissao_centavos);
        return {
          ...r,
          faturamento_centavos,
          comissao_centavos,
          a_pagar_centavos: comissao_centavos + r.fixo_centavos,
        };
      });
      const totais = linhas.reduce(
        (t, r) => ({
          faturamento_centavos: t.faturamento_centavos + r.faturamento_centavos,
          comissao_centavos: t.comissao_centavos + r.comissao_centavos,
          a_pagar_centavos: t.a_pagar_centavos + r.a_pagar_centavos,
        }),
        { faturamento_centavos: 0, comissao_centavos: 0, a_pagar_centavos: 0 },
      );
      return {
        profissionais: linhas,
        totais: {
          ...totais,
          saldo_centavos: totais.faturamento_centavos - totais.a_pagar_centavos,
        },
      };
    }),
  );
  router.get(
    "/gestao/dashboard",
    rota("gestor", async ({ db, req, loja }) => {
      const dia = diaValido(req.query.dia);
      // No painel, o total previsto soma reservas do dia e o recebido considera as que foram pagas.
      const totais = (
        await db.query(
          `SELECT count(*)::int AS atendimentos,coalesce(sum(total_centavos),0) AS previsto_centavos,
     coalesce(sum(total_centavos) FILTER(WHERE pago),0) AS recebido_centavos,
     count(DISTINCT coalesce(lower(c.email),c.telefone,c.id::text)) FILTER(WHERE NOT EXISTS (SELECT 1 FROM app.periodos_agenda ant JOIN app.clientes ac ON (ant.barbearia_id,ant.cliente_id)=(ac.barbearia_id,ac.id)
       WHERE coalesce(lower(ac.email),ac.telefone,ac.id::text)=coalesce(lower(c.email),c.telefone,c.id::text) AND ant.status<>'cancelado' AND ant.inicio<($1::date::timestamp AT TIME ZONE $2)))::int AS novos_clientes
     FROM app.periodos_agenda a JOIN app.clientes c ON (a.barbearia_id,a.cliente_id)=(c.barbearia_id,c.id) WHERE tipo='reserva' AND status<>'cancelado' AND inicio>=($1::date::timestamp AT TIME ZONE $2)
     AND inicio<(($1::date+1)::timestamp AT TIME ZONE $2)`,
          [dia, loja.fuso],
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
          [dia, loja.fuso],
        )
      ).rows;
      return { dia, ...totais, ocupacao };
    }),
  );
  return router;
}
