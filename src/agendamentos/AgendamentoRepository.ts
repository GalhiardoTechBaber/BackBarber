import { inserirCliente } from "../clientes/repository";
import type { PoolClient } from "pg";

// A consulta base inclui a lista ordenada de serviços. Cada rota acrescenta os filtros de acesso.
const consulta = `SELECT a.id,a.inicio,a.fim,a.cliente_id,a.profissional_id,a.status,a.pago,a.total_centavos,
 c.nome AS cliente,c.telefone,c.email,p.nome AS profissional,
 (SELECT json_agg(json_build_object('id',i.servico_id,'nome',i.nome,'preco_centavos',i.preco_centavos,'duracao_minutos',i.duracao_minutos) ORDER BY i.ordem)
  FROM app.agendamento_servicos i WHERE i.agendamento_id=a.id AND i.barbearia_id=a.barbearia_id) AS servicos
 FROM app.periodos_agenda a JOIN app.clientes c ON (a.barbearia_id,a.cliente_id)=(c.barbearia_id,c.id)
 JOIN app.profissionais p ON (a.barbearia_id,a.profissional_id)=(p.barbearia_id,p.id)
 WHERE a.tipo='reserva'`;

export class AgendamentoRepository {
  constructor(private db: PoolClient) {}
  async cadastrarCliente(nome: string, telefone: string | null, email: string | null) {
    return inserirCliente(this.db, nome, telefone, email);
  }
  async reservar(cliente: string, pro: string, inicio: Date, ids: string[]) {
    // A função do PostgreSQL grava uma reserva com todos os itens e é chamada dentro da transação da loja.
    const { rows } = await this.db.query(
      "SELECT app.criar_agendamento($1,$2,$3,$4::uuid[]) AS id",
      [cliente, pro, inicio, ids],
    );
    return (
      await this.db.query("SELECT id,inicio,fim,total_centavos FROM app.agendamentos WHERE id=$1", [
        rows[0].id,
      ])
    ).rows[0];
  }

  async buscarParaAlterar(reserva: string, cliente: string | null, pro: string | null) {
    return (
      await this.db.query(
        `SELECT id,status,inicio,cliente_id FROM app.periodos_agenda WHERE id=$1 AND tipo='reserva'
 AND ($2::uuid IS NULL OR cliente_id=$2) AND ($3::uuid IS NULL OR profissional_id=$3) FOR UPDATE`,
        [reserva, cliente, pro],
      )
    ).rows[0];
  }
  async alterarStatus(reserva: string, status: string) {
    await this.db.query("UPDATE app.periodos_agenda SET status=$2 WHERE id=$1", [reserva, status]);
  }
  async pagamento(reserva: string, pago: boolean) {
    return (
      await this.db.query(
        "UPDATE app.periodos_agenda SET pago=$2 WHERE id=$1 AND tipo='reserva' AND status='concluido' RETURNING id,pago",
        [reserva, pago],
      )
    ).rows[0];
  }
  async doCliente(cliente: string) {
    return (
      await this.db.query(consulta + " AND a.cliente_id=$1 ORDER BY a.inicio DESC", [cliente])
    ).rows;
  }
  async detalheCliente(cliente: string, reserva: string) {
    return (await this.db.query(consulta + " AND a.cliente_id=$1 AND a.id=$2", [cliente, reserva]))
      .rows[0];
  }
  async detalheEquipe(pro: string | null, reserva: string) {
    return (
      await this.db.query(
        consulta + " AND a.id=$1 AND ($2::uuid IS NULL OR a.profissional_id=$2)",
        [reserva, pro],
      )
    ).rows[0];
  }
  async daEquipe(
    pro: string | null,
    fuso: string,
    filtros: { inicio: string | null; fim: string | null; status: unknown; busca: unknown },
  ) {
    return (
      await this.db.query(
        consulta +
          ` AND ($1::uuid IS NULL OR a.profissional_id=$1)
     AND ($2::date IS NULL OR a.inicio>=($2::date::timestamp AT TIME ZONE $4))
     AND ($3::date IS NULL OR a.inicio<(($3::date+1)::timestamp AT TIME ZONE $4))
     AND ($5::text IS NULL OR a.status=$5) AND ($6::text IS NULL OR c.nome ILIKE '%'||$6||'%')
     ORDER BY a.inicio DESC`,

        [pro, filtros.inicio, filtros.fim, fuso, filtros.status, filtros.busca],
      )
    ).rows;
  }
}
