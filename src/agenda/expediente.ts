import type { PoolClient } from "pg";
import type { Grade } from "./grade";

export async function gravarHorario(db: PoolClient, pro: string, horarios: Grade) {
  // Substitui a grade completa na transação da rota. Se a inserção falhar, a anterior é restaurada.
  await db.query("DELETE FROM app.horarios_profissional WHERE profissional_id=$1", [pro]);
  await db.query(
    `INSERT INTO app.horarios_profissional SELECT app.loja_atual(),$1,h.*
 FROM jsonb_to_recordset($2) AS h(dia_semana smallint,inicio time,fim time)`,
    [pro, JSON.stringify(horarios)],
  );
}

export async function substituirExpediente(
  db: PoolClient,
  horarios: Grade,
  aplicarAEquipe: boolean,
) {
  await db.query("SELECT id FROM app.barbearias FOR UPDATE");
  await db.query("DELETE FROM app.expediente_loja WHERE barbearia_id=app.loja_atual()");
  await db.query(
    "INSERT INTO app.expediente_loja SELECT app.loja_atual(),h.* FROM jsonb_to_recordset($1) AS h(dia_semana smallint,inicio time,fim time)",
    [JSON.stringify(horarios)],
  );
  if (aplicarAEquipe) {
    // A configuração da loja só substitui as escalas individuais quando o gestor escolhe essa opção.
    const pros = (await db.query("SELECT id FROM app.profissionais ORDER BY id FOR UPDATE")).rows;
    for (const p of pros) await gravarHorario(db, p.id, horarios);
  }
  return horarios;
}
