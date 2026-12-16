import type { PoolClient } from "pg";

const profissionalSQL = `SELECT p.*,app.email_membro(p.usuario_id) AS email,
 ARRAY(SELECT servico_id FROM app.profissional_servicos WHERE profissional_id=p.id ORDER BY servico_id) AS servicos,
 (SELECT coalesce(json_agg(h ORDER BY h.dia_semana,h.inicio),'[]') FROM app.horarios_profissional h WHERE h.profissional_id=p.id) AS horarios
 FROM app.profissionais p`;

type Ficha = {
  nome: string;
  especialidade: unknown;
  ativo: boolean;
  foto: unknown;
  endereco: string;
};
export async function listar(db: PoolClient) {
  return (await db.query(profissionalSQL + " ORDER BY p.nome")).rows;
}

export async function buscar(db: PoolClient, pro: string) {
  return (await db.query(profissionalSQL + " WHERE p.id=$1", [pro])).rows[0];
}

export async function inserir(db: PoolClient, dados: Ficha, hash: string) {
  const { nome, especialidade, ativo, foto, endereco } = dados;
  const conta = (await db.query("SELECT app.novo_membro($1,$2) AS id", [endereco, hash])).rows[0]
    .id;
  return (
    await db.query(
      `INSERT INTO app.profissionais(barbearia_id,usuario_id,nome,especialidade,ativo,foto_path)
         VALUES(app.loja_atual(),$1,$2,$3,$4,$5) RETURNING id`,
      [conta, nome, especialidade, ativo, foto],
    )
  ).rows[0].id;
}

export async function copiarExpediente(db: PoolClient, pro: string) {
  await db.query(
    "INSERT INTO app.horarios_profissional SELECT barbearia_id,$1,dia_semana,inicio,fim FROM app.expediente_loja",
    [pro],
  );
}

export async function atualizar(db: PoolClient, pro: string, dados: Ficha) {
  const { nome, especialidade, ativo, foto } = dados;
  return (
    await db.query(
      "UPDATE app.profissionais SET nome=$2,especialidade=$3,ativo=$4,foto_path=$5 WHERE id=$1 RETURNING usuario_id",
      [pro, nome, especialidade, ativo, foto],
    )
  ).rows[0];
}

export async function editarEmail(db: PoolClient, usuario: string, endereco: string) {
  await db.query("SELECT app.editar_email_membro($1,$2)", [usuario, endereco]);
}

export async function substituirServicos(db: PoolClient, pro: string, ids: string[]) {
  await db.query("DELETE FROM app.profissional_servicos WHERE profissional_id=$1", [pro]);
  await db.query(
    "INSERT INTO app.profissional_servicos SELECT app.loja_atual(),$1,s FROM unnest($2::uuid[]) s",
    [pro, ids],
  );
}
