import { Router } from "express";
import type { Pool } from "pg";
import { equipe, ErroHttp, login } from "../auth/equipe";
import { AgendamentoService, diaValido, selecao } from "./AgendamentoService";
import { AgendamentoRepository } from "./AgendamentoRepository";

import { transacaoLoja } from "../infra/rotaLoja";
import { contasRoutes } from "../auth/contasRoutes";
import { gestaoAgenda } from "./gestaoAgenda";
import { cadastros } from "../gestao/cadastros";
import { financeiro } from "../gestao/financeiro";

export function agendamentoRoutes(pool: Pool, segredo: string) {
  const router = Router({ mergeParams: true });
  const porLoja = transacaoLoja(pool);
  router.use(
    contasRoutes(porLoja, segredo),
    gestaoAgenda(porLoja, segredo),
    cadastros(porLoja, segredo),
    financeiro(porLoja, segredo),
  );
  router.get("/catalogo", async (req, res) => {
    res.json(
      await porLoja(req, async (db, loja) => ({
        nome: loja.nome,
        fuso: loja.fuso,
        ...(await new AgendamentoRepository(db).catalogo()),
      })),
    );
  });
  router.get("/horarios", async (req, res) => {
    const { pro, ids } = selecao(
      req.query.profissionalId,
      String(req.query.servicoIds || "").split(","),
    );
    const dia = diaValido(req.query.dia);
    res.json(
      await porLoja(req, (db, loja) =>
        new AgendamentoRepository(db).horarios(pro, ids, dia, loja.fuso),
      ),
    );
  });
  router.post("/agendamentos", async (req, res) => {
    const reserva = await porLoja(req, (db) =>
      new AgendamentoService(new AgendamentoRepository(db)).criar(
        req.body ?? {},
      ),
    );
    res.status(201).json(reserva);
  });
  router.post("/login", async (req, res) => {
    const { email, senha } = req.body ?? {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof senha !== "string" ||
      !senha ||
      senha.length > 256
    )
      throw new ErroHttp(400, "Informe e-mail e senha.");
    const token = await porLoja(req, (db, loja) =>
      login(db, loja.barbearia_id, email.trim(), senha, segredo),
    );
    res.json({ token });
  });
  router.get("/agenda", async (req, res) => {
    const dia = diaValido(req.query.dia);
    res.json(
      await porLoja(req, async (db, loja) => {
        const conta = await equipe(
          db,
          loja.barbearia_id,
          req.get("authorization"),
          segredo,
        );
        return new AgendamentoRepository(db).agenda(
          dia,
          loja.fuso,
          conta.papel === "gestor" ? null : conta.profissional_id,
        );
      }),
    );
  });
  return router;
}
