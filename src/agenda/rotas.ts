import { dominioDaLoja } from "../http/dominioDaLoja";
import { Router } from "express";
import type { ComTransacaoDaLoja } from "../infra/transacaoDaLoja";
import { equipe } from "../auth/equipe";
import { cookieSessao } from "../auth/cookies";
import { diaValido } from "../http/validacao";
import { filtroProfissional } from "../http/rotasProtegidas";
import { selecao } from "../agendamentos/validacao";
import { agenda, horarios } from "./repository";

export function rotasAgenda(comTransacaoDaLoja: ComTransacaoDaLoja, segredo: string) {
  const router = Router({ mergeParams: true });
  router.get("/horarios", async (req, res) => {
    const { pro, ids } = selecao(
      req.query.profissionalId,
      String(req.query.servicoIds || "").split(","),
    );
    const dia = diaValido(req.query.dia);
    res.json(
      await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
        horarios(db, pro, ids, dia, loja.fuso),
      ),
    );
  });
  router.get("/agenda", async (req, res) => {
    const dia = diaValido(req.query.dia);
    res.json(
      await comTransacaoDaLoja(dominioDaLoja(req), async (db, loja) => {
        const conta = await equipe(db, loja.barbearia_id, cookieSessao(req, "equipe"), segredo);
        return agenda(
          db,
          dia,
          loja.fuso,
          filtroProfissional(conta), // null deixa a consulta trazer os profissionais da loja.
        );
      }),
    );
  });
  return router;
}
