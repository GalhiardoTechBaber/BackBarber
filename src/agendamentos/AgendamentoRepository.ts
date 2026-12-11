import type { PoolClient } from "pg";
export class AgendamentoRepository {
  constructor(private db: PoolClient) {}
  async catalogo() {
    const servicos = (await this.db.query("SELECT id,nome,descricao,foto_path,preco_centavos,duracao_minutos FROM app.servicos WHERE ativo ORDER BY nome")).rows;
    const profissionais = (await this.db.query(`SELECT p.id,p.nome,p.especialidade,p.foto_path,array_agg(ps.servico_id) AS servicos
      FROM app.profissionais p JOIN app.profissional_servicos ps ON (p.barbearia_id,p.id)=(ps.barbearia_id,ps.profissional_id)
      WHERE p.ativo GROUP BY p.barbearia_id,p.id ORDER BY p.nome`)).rows;
    const marca=(await this.db.query("SELECT slug,cor_primaria,logo_path,telefone,endereco FROM app.barbearias")).rows[0];
    return { ...marca, servicos, profissionais };
  }
  async horarios(pro: string, ids: string[], dia: string, fuso: string) {
    // O CTE soma as durações se o profissional oferecer todos os serviços escolhidos.
    // A série gera inícios a cada 15 minutos. A consulta só retorna horários futuros que comportam o total e estão livres.
    const {rows} = await this.db.query(`WITH duracao AS (
      SELECT make_interval(mins => sum(s.duracao_minutos)::int) AS tempo
      FROM app.servicos s JOIN app.profissional_servicos ps ON (s.barbearia_id,s.id)=(ps.barbearia_id,ps.servico_id)
      JOIN app.profissionais p ON (p.barbearia_id,p.id)=(ps.barbearia_id,ps.profissional_id)
      WHERE p.ativo AND s.ativo AND p.id=$1 AND s.id=ANY($2::uuid[]) HAVING count(*)=cardinality($2::uuid[])
    ) SELECT DISTINCT slot AS inicio FROM app.horarios_profissional h CROSS JOIN duracao d
      CROSS JOIN LATERAL generate_series((($3::date+h.inicio) AT TIME ZONE $4),
        (($3::date+h.fim) AT TIME ZONE $4)-d.tempo,interval '15 minutes') slot
      WHERE h.profissional_id=$1 AND h.dia_semana=extract(isodow FROM $3::date)
        AND slot>now() AND NOT EXISTS (SELECT 1 FROM app.periodos_agenda a WHERE a.profissional_id=$1
          AND a.status<>'cancelado' AND a.inicio<slot+d.tempo AND a.fim>slot)
      ORDER BY inicio`,[pro,ids,dia,fuso]);
    return rows.map(r=>r.inicio);
  }
  async reservar(cliente: string, pro: string, inicio: Date, ids: string[]) {
    // A função do PostgreSQL grava uma reserva com todos os itens e é chamada dentro da transação da loja.
    const { rows } = await this.db.query("SELECT app.criar_agendamento($1,$2,$3,$4::uuid[]) AS id",
      [cliente, pro, inicio, ids]);
    return (await this.db.query("SELECT id,inicio,fim,total_centavos FROM app.agendamentos WHERE id=$1", [rows[0].id])).rows[0];
  }
  async agenda(dia: string, fuso: string, profissional: string | null) {
    // O banco calcula o início e o fim do dia no fuso da loja e reúne os serviços na ordem escolhida.
    return (await this.db.query(`SELECT a.id,a.inicio,a.fim,a.total_centavos,a.status,c.nome AS cliente,
      p.nome AS profissional, array_agg(i.nome ORDER BY i.ordem) AS servicos
      FROM app.agendamentos a JOIN app.clientes c ON (a.barbearia_id,a.cliente_id)=(c.barbearia_id,c.id)
      JOIN app.profissionais p ON (a.barbearia_id,a.profissional_id)=(p.barbearia_id,p.id)
      JOIN app.agendamento_servicos i ON (a.barbearia_id,a.id)=(i.barbearia_id,i.agendamento_id)
      WHERE a.inicio>=($1::date::timestamp AT TIME ZONE $2)
        AND a.inicio<(($1::date+1)::timestamp AT TIME ZONE $2)
        AND ($3::uuid IS NULL OR a.profissional_id=$3)
      GROUP BY a.id,a.inicio,a.fim,a.total_centavos,a.status,c.nome,p.nome ORDER BY a.inicio`,[dia,fuso,profissional])).rows;
  }
}
