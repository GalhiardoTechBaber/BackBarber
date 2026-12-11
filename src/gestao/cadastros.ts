import { Router } from "express";
import type { PoolClient } from "pg";
import { rotasPrivadas, type Transacao } from "../infra/rotaLoja";
import {
  booleano,
  email,
  existente,
  id,
  inteiro,
  invalido,
  texto,
} from "../infra/validacao";
import { criarHash } from "../auth/senhas";

// Valida a escala semanal e rejeita intervalos sobrepostos para o mesmo dia.
function grade(valor: unknown) {
  if (!Array.isArray(valor) || valor.length > 100) return invalido("horários");
  const formato = /^([01]\d|2[0-3]):[0-5]\d(:00)?$/;
  const horarios = valor
    .map((h) => {
      if (
        !h ||
        !Number.isInteger(h.dia_semana) ||
        h.dia_semana < 1 ||
        h.dia_semana > 7 ||
        typeof h.inicio !== "string" ||
        typeof h.fim !== "string" ||
        !formato.test(h.inicio) ||
        !formato.test(h.fim) ||
        h.fim.slice(0, 5) <= h.inicio.slice(0, 5)
      )
        return invalido("horários");
      return {
        dia_semana: h.dia_semana as number,
        inicio: h.inicio.slice(0, 5) as string,
        fim: h.fim.slice(0, 5) as string,
      };
    })
    .sort(
      (a, b) => a.dia_semana - b.dia_semana || a.inicio.localeCompare(b.inicio),
    );
  if (
    horarios.some(
      (h, i) =>
        i > 0 &&
        horarios[i - 1].dia_semana === h.dia_semana &&
        horarios[i - 1].fim > h.inicio,
    )
  )
    return invalido("intervalos sobrepostos");
  return JSON.stringify(horarios);
}
async function gravarHorario(db: PoolClient, pro: string, horarios: string) {
  // Substitui a grade completa na transação da rota. Se a inserção falhar, a anterior é restaurada.
  await db.query(
    "DELETE FROM app.horarios_profissional WHERE profissional_id=$1",
    [pro],
  );
  await db.query(
    `INSERT INTO app.horarios_profissional SELECT app.loja_atual(),$1,h.*
 FROM jsonb_to_recordset($2) AS h(dia_semana smallint,inicio time,fim time)`,
    [pro, horarios],
  );
}
const profissionalSQL = `SELECT p.*,app.email_membro(p.usuario_id) AS email,
 ARRAY(SELECT servico_id FROM app.profissional_servicos WHERE profissional_id=p.id ORDER BY servico_id) AS servicos,
 (SELECT coalesce(json_agg(h ORDER BY h.dia_semana,h.inicio),'[]') FROM app.horarios_profissional h WHERE h.profissional_id=p.id) AS horarios
 FROM app.profissionais p`;
export function cadastros(tx: Transacao, segredo: string) {
  const r = Router({ mergeParams: true }),
    rota = rotasPrivadas(tx, segredo);
  r.get(
    "/gestao/me",
    rota("equipe", async ({ conta, loja }) => ({
      ...conta,
      barbearia_id: loja.barbearia_id,
    })),
  );
  r.get(
    "/gestao/servicos",
    rota(
      "gestor",
      async ({ db }) =>
        (await db.query("SELECT * FROM app.servicos ORDER BY nome")).rows,
    ),
  );
  for (const novo of [true, false]) {
    r[novo ? "post" : "put"](
      novo ? "/gestao/servicos" : "/gestao/servicos/:id",
      rota(
        "gestor",
        async ({ db, req }) => {
          const b = req.body ?? {},
            minutos = inteiro(b.duracao_minutos, "duração", 1440);
          if (!minutos) invalido("duração");
          const args = [
            texto(b.nome, "nome"),
            b.descricao ? texto(b.descricao, "descrição", 2000) : "",
            inteiro(b.preco_centavos, "preço"),
            minutos,
            booleano(b.ativo ?? true),
            b.foto_path ?? null,
          ];
          const sql = novo
            ? "INSERT INTO app.servicos(barbearia_id,nome,descricao,preco_centavos,duracao_minutos,ativo,foto_path) VALUES(app.loja_atual(),$1,$2,$3,$4,$5,$6)"
            : "UPDATE app.servicos SET nome=$1,descricao=$2,preco_centavos=$3,duracao_minutos=$4,ativo=$5,foto_path=$6 WHERE id=$7";
          return existente(
            (
              await db.query(
                sql + " RETURNING *",
                novo ? args : [...args, id(req.params.id)],
              )
            ).rows[0],
          );
        },
        novo ? 201 : 200,
      ),
    );
  }
  r.get(
    "/gestao/profissionais",
    rota(
      "gestor",
      async ({ db }) =>
        (await db.query(profissionalSQL + " ORDER BY p.nome")).rows,
    ),
  );
  for (const novo of [true, false]) {
    r[novo ? "post" : "put"](
      novo ? "/gestao/profissionais" : "/gestao/profissionais/:id",
      rota(
        "gestor",
        async ({ db, req }) => {
          const b = req.body ?? {},
            nome = texto(b.nome, "nome"),
            endereco = email(b.email),
            ativo = booleano(b.ativo ?? true);
          if (!Array.isArray(b.servicoIds) || b.servicoIds.length > 200)
            invalido("serviços");
          const ids: string[] = b.servicoIds.map(id);
          let pro: string;
          if (novo) {
            const conta = (
              await db.query("SELECT app.novo_membro($1,$2) AS id", [
                endereco,
                await criarHash(b.senha),
              ])
            ).rows[0].id;
            pro = (
              await db.query(
                `INSERT INTO app.profissionais(barbearia_id,usuario_id,nome,especialidade,ativo,foto_path)
         VALUES(app.loja_atual(),$1,$2,$3,$4,$5) RETURNING id`,
                [
                  conta,
                  nome,
                  b.especialidade ?? "",
                  ativo,
                  b.foto_path ?? null,
                ],
              )
            ).rows[0].id;
            if (!b.horarios)
              await db.query(
                "INSERT INTO app.horarios_profissional SELECT barbearia_id,$1,dia_semana,inicio,fim FROM app.expediente_loja",
                [pro],
              );
          } else {
            pro = id(req.params.id);
            const membro = existente(
              (
                await db.query(
                  "UPDATE app.profissionais SET nome=$2,especialidade=$3,ativo=$4,foto_path=$5 WHERE id=$1 RETURNING usuario_id",
                  [
                    pro,
                    nome,
                    b.especialidade ?? "",
                    ativo,
                    b.foto_path ?? null,
                  ],
                )
              ).rows[0],
            );
            await db.query("SELECT app.editar_email_membro($1,$2)", [
              membro.usuario_id,
              endereco,
            ]);
          }
          await db.query(
            "DELETE FROM app.profissional_servicos WHERE profissional_id=$1",
            [pro],
          );
          await db.query(
            "INSERT INTO app.profissional_servicos SELECT app.loja_atual(),$1,s FROM unnest($2::uuid[]) s",
            [pro, ids],
          );
          if (b.horarios) await gravarHorario(db, pro, grade(b.horarios));
          return (await db.query(profissionalSQL + " WHERE p.id=$1", [pro]))
            .rows[0];
        },
        novo ? 201 : 200,
      ),
    );
  }
  r.get(
    "/gestao/configuracoes",
    rota("gestor", async ({ db }) => ({
      ...(await db.query("SELECT * FROM app.barbearias")).rows[0],
      horarios: (
        await db.query(
          "SELECT dia_semana,inicio,fim FROM app.expediente_loja ORDER BY dia_semana,inicio",
        )
      ).rows,
    })),
  );
  r.put(
    "/gestao/configuracoes",
    rota("gestor", async ({ db, req }) => {
      const b = req.body ?? {};
      return (
        await db.query(
          `UPDATE app.barbearias SET nome=$1,telefone=$2,endereco=$3,fuso=coalesce($4,fuso),
     logo_path=coalesce($5,logo_path),cor_primaria=coalesce($6,cor_primaria) RETURNING *`,
          [
            texto(b.nome, "nome"),
            b.telefone ?? null,
            b.endereco ?? null,
            b.fuso ?? null,
            b.logo_path ?? null,
            b.cor_primaria ?? null,
          ],
        )
      ).rows[0];
    }),
  );
  r.put(
    "/gestao/expediente",
    rota("gestor", async ({ db, req }) => {
      const horarios = grade(req.body?.horarios);
      await db.query("SELECT id FROM app.barbearias FOR UPDATE");
      await db.query(
        "DELETE FROM app.expediente_loja WHERE barbearia_id=app.loja_atual()",
      );
      await db.query(
        "INSERT INTO app.expediente_loja SELECT app.loja_atual(),h.* FROM jsonb_to_recordset($1) AS h(dia_semana smallint,inicio time,fim time)",
        [horarios],
      );
      if (req.body.aplicarAEquipe === true) {
        // A configuração da loja só substitui as escalas individuais quando o gestor escolhe essa opção.
        const pros = (
          await db.query(
            "SELECT id FROM app.profissionais ORDER BY id FOR UPDATE",
          )
        ).rows;
        for (const p of pros) await gravarHorario(db, p.id, horarios);
      }
      return JSON.parse(horarios);
    }),
  );
  return r;
}
