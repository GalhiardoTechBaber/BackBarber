import { Router } from "express";
import { id, diaValido } from "../http/validacao";
import { filtroProfissional, type RotasProtegidas } from "../http/rotasProtegidas";
import { definirTaxa, relatorioComissoes } from "./comissoes";
import { consultarComissoes } from "./repository";

export function rotasFinanceiro({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.put(
    "/gestao/profissionais/:id/comissao",
    daEquipe("gestor", ({ db, req, loja }) =>
      definirTaxa(db, id(req.params.id), loja.fuso, req.body ?? {}),
    ),
  );
  router.get(
    "/financeiro/comissoes",
    daEquipe("equipe", async ({ db, req, loja, conta }) => {
      const mes = diaValido(String(req.query.mes) + "-01");
      return relatorioComissoes(
        await consultarComissoes(db, mes, loja.fuso, filtroProfissional(conta)),
      );
    }),
  );

  return router;
}
