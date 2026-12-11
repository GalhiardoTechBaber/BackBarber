import { Router } from "express";
import type { PoolClient } from "pg";
import { clienteAtual } from "../auth/cliente";
import { ErroHttp } from "../auth/equipe";
import { rotasPrivadas, type Transacao } from "../infra/rotaLoja";
import {
  booleano,
  email,
  existente,
  id,
  instante,
  texto,
} from "../infra/validacao";
import { AgendamentoRepository } from "./AgendamentoRepository";
import { AgendamentoService, diaValido } from "./AgendamentoService";

// A consulta base inclui a lista ordenada de serviços. Cada rota acrescenta os filtros de acesso.
const consulta = `SELECT a.id,a.inicio,a.fim,a.cliente_id,a.profissional_id,a.status,a.pago,a.total_centavos,
 c.nome AS cliente,c.telefone,c.email,p.nome AS profissional,
 (SELECT json_agg(json_build_object('id',i.servico_id,'nome',i.nome,'preco_centavos',i.preco_centavos,'duracao_minutos',i.duracao_minutos) ORDER BY i.ordem)
  FROM app.agendamento_servicos i WHERE i.agendamento_id=a.id AND i.barbearia_id=a.barbearia_id) AS servicos
 FROM app.periodos_agenda a JOIN app.clientes c ON (a.barbearia_id,a.cliente_id)=(c.barbearia_id,c.id)
 JOIN app.profissionais p ON (a.barbearia_id,a.profissional_id)=(p.barbearia_id,p.id)
 WHERE a.tipo='reserva'`;
async function confirmarAtiva(
  db: PoolClient,
  reserva: string,
  cliente: string | null,
  pro: string | null,
) {
  // FOR UPDATE trava a reserva até a transação terminar, evitando duas alterações simultâneas da mesma linha.
  const r = existente(
    (
      await db.query(
        `SELECT id,status,inicio,cliente_id FROM app.periodos_agenda WHERE id=$1 AND tipo='reserva'
 AND ($2::uuid IS NULL OR cliente_id=$2) AND ($3::uuid IS NULL OR profissional_id=$3) FOR UPDATE`,
        [reserva, cliente, pro],
      )
    ).rows[0],
  );
  if (
    r.status !== "confirmado" ||
    (cliente && new Date(r.inicio) <= new Date())
  )
    throw new ErroHttp(409, "Esta reserva já não pode ser alterada.");
  return r;
}
async function reservar(
  db: PoolClient,
  cliente: string,
  body: Record<string, unknown>,
) {
  return new AgendamentoService(new AgendamentoRepository(db)).criar(cliente, body);
}
export function gestaoAgenda(tx: Transacao, segredo: string) {
  const router = Router({ mergeParams: true });
  const privada = rotasPrivadas(tx, segredo);
  router.get("/clientes/me/agendamentos", async (req, res) =>
    res.json(
      await tx(req, async (db, loja) => {
        const cliente = await clienteAtual(db, req, loja.barbearia_id, segredo);
        return (
          await db.query(
            consulta + " AND a.cliente_id=$1 ORDER BY a.inicio DESC",
            [cliente],
          )
        ).rows;
      }),
    ),
  );
  router.get("/clientes/me/agendamentos/:id", async (req, res) =>
    res.json(
      await tx(req, async (db, loja) => {
        const cliente = await clienteAtual(db, req, loja.barbearia_id, segredo);
        return existente(
          (
            // O ID do cliente vem do token. O ID da reserva vem da URL e só vale para esse cliente.
            await db.query(consulta + " AND a.cliente_id=$1 AND a.id=$2", [
              cliente,
              id(req.params.id),
            ])
          ).rows[0],
        );
      }),
    ),
  );
  router.post(["/clientes/me/agendamentos", "/agendamentos"], async (req, res) =>
    res
      .status(201)
      .json(
        await tx(req, async (db, loja) =>
          reservar(
            db,
            await clienteAtual(db, req, loja.barbearia_id, segredo),
            req.body ?? {},
          ),
        ),
      ),
  );
  for (const acao of ["cancelar", "reagendar"]) {
    router.post("/clientes/me/agendamentos/:id/" + acao, async (req, res) =>
      res.json(
        await tx(req, async (db, loja) => {
          const cliente = await clienteAtual(
            db,
            req,
            loja.barbearia_id,
            segredo,
          );
          const antiga = await confirmarAtiva(
            db,
            id(req.params.id),
            cliente,
            null,
          );
          await db.query(
            "UPDATE app.periodos_agenda SET status='cancelado' WHERE id=$1",
            [antiga.id],
          );
          // Se reservar o novo horário falhar, o rollback restaura o estado da reserva anterior.
          return acao === "reagendar"
            ? reservar(db, cliente, req.body ?? {})
            : { id: antiga.id, status: "cancelado" };
        }),
      ),
    );
  }
  router.post(
    "/gestao/agendamentos",
    privada(
      "gestor",
      async ({ db, req }) => {
        const b = req.body ?? {};
        const nome = texto(b.nome, "nome", 120),
          endereco = b.email ? email(b.email) : null,
          telefone = b.telefone ? texto(b.telefone, "telefone", 24) : null;
        if (!endereco && !telefone)
          throw new ErroHttp(400, "Informe telefone ou e-mail.");
        const c = (
          await db.query(
            "INSERT INTO app.clientes(barbearia_id,nome,telefone,email) VALUES(app.loja_atual(),$1,$2,$3) RETURNING id",
            [nome, telefone, endereco],
          )
        ).rows[0];
        return reservar(db, c.id, b);
      },
      201,
    ),
  );
  router.get(
    "/gestao/agendamentos",
    privada("equipe", async ({ db, req, loja, conta }) => {
      const inicio = req.query.de ? diaValido(req.query.de) : null,
        fim = req.query.ate ? diaValido(req.query.ate) : null;
      return (
        await db.query(
          consulta +
            ` AND ($1::uuid IS NULL OR a.profissional_id=$1)
     AND ($2::date IS NULL OR a.inicio>=($2::date::timestamp AT TIME ZONE $4))
     AND ($3::date IS NULL OR a.inicio<(($3::date+1)::timestamp AT TIME ZONE $4))
     AND ($5::text IS NULL OR a.status=$5) AND ($6::text IS NULL OR c.nome ILIKE '%'||$6||'%')
     ORDER BY a.inicio DESC`,
          [
            conta.papel === "gestor" ? null : conta.profissional_id,
            inicio,
            fim,
            loja.fuso,
            req.query.status ?? null,
            req.query.busca ?? null,
          ],
        )
      ).rows;
    }),
  );
  router.get(
    "/gestao/agendamentos/:id",
    privada("equipe", async ({ db, req, conta }) =>
      existente(
        (
          await db.query(
            consulta +
              " AND a.id=$1 AND ($2::uuid IS NULL OR a.profissional_id=$2)",
            [
              id(req.params.id),
              conta.papel === "gestor" ? null : conta.profissional_id,
            ],
          )
        ).rows[0],
      ),
    ),
  );
  for (const acao of ["cancelar", "concluir", "reagendar"]) {
    router.post(
      "/gestao/agendamentos/:id/" + acao,
      privada("equipe", async ({ db, req, conta }) => {
        const pro = conta.papel === "gestor" ? null : conta.profissional_id;
        const antiga = await confirmarAtiva(db, id(req.params.id), null, pro);
        const status = acao === "concluir" ? "concluido" : "cancelado";
        await db.query("UPDATE app.periodos_agenda SET status=$2 WHERE id=$1", [
          antiga.id,
          status,
        ]);
        if (acao === "reagendar") {
          // Um barbeiro só pode transferir a reserva para outro horário na própria agenda.
          if (pro && req.body?.profissionalId !== pro)
            throw new ErroHttp(403, "Acesso negado.");
          return reservar(db, antiga.cliente_id, req.body ?? {});
        }
        return { id: antiga.id, status };
      }),
    );
  }
  router.put(
    "/gestao/agendamentos/:id/pagamento",
    privada("gestor", async ({ db, req }) => {
      const r = await db.query(
        "UPDATE app.periodos_agenda SET pago=$2 WHERE id=$1 AND tipo='reserva' AND status='concluido' RETURNING id,pago",
        [id(req.params.id), booleano(req.body?.pago)],
      );
      if (!r.rowCount)
        throw new ErroHttp(409, "Selecione um atendimento concluído.");
      return r.rows[0];
    }),
  );
  router.get(
    "/gestao/bloqueios",
    privada(
      "equipe",
      async ({ db, conta }) =>
        (
          await db.query(
            "SELECT * FROM app.bloqueios_agenda WHERE status<>'cancelado' AND ($1::uuid IS NULL OR profissional_id=$1) ORDER BY inicio",
            [conta.papel === "gestor" ? null : conta.profissional_id],
          )
        ).rows,
    ),
  );
  router.post(
    "/gestao/bloqueios",
    privada(
      "equipe",
      async ({ db, req, conta }) => {
        const pro = id(req.body?.profissionalId);
        if (conta.papel !== "gestor" && conta.profissional_id !== pro)
          throw new ErroHttp(403, "Acesso negado.");
        const ini = instante(req.body.inicio),
          fim = instante(req.body.fim);
        if (fim <= ini) throw new ErroHttp(400, "Fim anterior ao início.");
        return (
          await db.query("SELECT app.bloquear_horario($1,$2,$3,$4) AS id", [
            pro,
            ini,
            fim,
            texto(req.body.motivo, "motivo"),
          ])
        ).rows[0];
      },
      201,
    ),
  );
  router.delete(
    "/gestao/bloqueios/:id",
    privada("equipe", async ({ db, req, conta }) =>
      existente(
        (
          await db.query(
            "UPDATE app.periodos_agenda SET status='cancelado' WHERE tipo='bloqueio' AND id=$1 AND ($2::uuid IS NULL OR profissional_id=$2) RETURNING id",
            [
              id(req.params.id),
              conta.papel === "gestor" ? null : conta.profissional_id,
            ],
          )
        ).rows[0],
      ),
    ),
  );
  return router;
}
