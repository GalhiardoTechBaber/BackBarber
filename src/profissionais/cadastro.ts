import type { PoolClient } from "pg";
import { criarHash } from "../auth/senhas";
import { grade } from "../agenda/grade";
import { gravarHorario } from "../agenda/expediente";
import { texto, booleano, id, email, existente, invalido } from "../http/validacao";
import * as profissionais from "./repository";

function dadosProfissional(b: Record<string, unknown>) {
  const nome = texto(b.nome, "nome"),
    endereco = email(b.email),
    ativo = booleano(b.ativo ?? true);
  if (!Array.isArray(b.servicoIds) || b.servicoIds.length > 200) invalido("serviços");
  const ids: string[] = b.servicoIds.map(id);

  return {
    nome,
    endereco,
    ativo,
    ids,
    especialidade: b.especialidade ?? "",
    foto: b.foto_path ?? null,
  };
}

export async function salvarProfissional(
  db: PoolClient,
  body: Record<string, unknown>,
  identificador?: unknown,
) {
  const dados = dadosProfissional(body);
  let pro: string;
  if (identificador === undefined) {
    pro = await profissionais.inserir(db, dados, await criarHash(body.senha));
    if (!body.horarios) await profissionais.copiarExpediente(db, pro);
  } else {
    pro = id(identificador);
    const membro = existente(await profissionais.atualizar(db, pro, dados));
    await profissionais.editarEmail(db, membro.usuario_id, dados.endereco);
  }
  await profissionais.substituirServicos(db, pro, dados.ids);
  if (body.horarios) await gravarHorario(db, pro, grade(body.horarios));
  return profissionais.buscar(db, pro);
}
