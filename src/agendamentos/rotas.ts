import { Router } from "express";
import type { PoolClient } from "pg";
import { AgendamentoRepository } from "./AgendamentoRepository";
import { AgendamentoService } from "./AgendamentoService";
import { booleano, diaValido, existente, id } from "../http/validacao";
import { filtroProfissional, type RotasProtegidas } from "../http/rotasProtegidas";

function agendamentos(db: PoolClient) {
  return new AgendamentoService(new AgendamentoRepository(db));
}

export function rotasAgendamentos({ daEquipe, doCliente }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/clientes/me/agendamentos",
    doCliente(({ db, cliente }) => new AgendamentoRepository(db).doCliente(cliente)),
  );
  router.get(
    "/clientes/me/agendamentos/:id",
    doCliente(async ({ db, cliente, req }) =>
      existente(await new AgendamentoRepository(db).detalheCliente(cliente, id(req.params.id))),
    ),
  );
  router.post(
    ["/clientes/me/agendamentos", "/agendamentos"],
    doCliente(({ db, cliente, req }) => agendamentos(db).criar(cliente, req.body ?? {}), 201),
  );
  for (const acao of ["cancelar", "reagendar"] as const) {
    router.post(
      "/clientes/me/agendamentos/:id/" + acao,
      doCliente(({ db, cliente, req }) =>
        agendamentos(db).alterar(
          id(req.params.id),
          { cliente, profissional: null },
          acao,
          req.body ?? {},
        ),
      ),
    );
  }
  router.post(
    "/gestao/agendamentos",
    daEquipe("gestor", ({ db, req }) => agendamentos(db).criarComContato(req.body ?? {}), 201),
  );
  router.get(
    "/gestao/agendamentos",
    daEquipe("equipe", async ({ db, conta, req, loja }) =>
      new AgendamentoRepository(db).daEquipe(filtroProfissional(conta), loja.fuso, {
        inicio: req.query.de ? diaValido(req.query.de) : null,
        fim: req.query.ate ? diaValido(req.query.ate) : null,
        status: req.query.status ?? null,
        busca: req.query.busca ?? null,
      }),
    ),
  );
  router.get(
    "/gestao/agendamentos/:id",
    daEquipe("equipe", async ({ db, req, conta }) =>
      existente(
        await new AgendamentoRepository(db).detalheEquipe(
          filtroProfissional(conta),
          id(req.params.id),
        ),
      ),
    ),
  );
  for (const acao of ["cancelar", "concluir", "reagendar"] as const) {
    router.post(
      "/gestao/agendamentos/:id/" + acao,
      daEquipe("equipe", ({ db, req, conta }) =>
        agendamentos(db).alterar(
          id(req.params.id),
          { cliente: null, profissional: filtroProfissional(conta) },
          acao,
          req.body ?? {},
        ),
      ),
    );
  }
  router.put(
    "/gestao/agendamentos/:id/pagamento",
    daEquipe("gestor", ({ db, req }) =>
      agendamentos(db).registrarPagamento(id(req.params.id), booleano(req.body?.pago)),
    ),
  );

  return router;
}
