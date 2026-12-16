import { Router } from "express";
import type { RotasProtegidas } from "../http/rotasProtegidas";
import { texto } from "../http/validacao";
import { grade } from "../agenda/grade";
import { substituirExpediente } from "../agenda/expediente";
import { configuracoes, atualizar } from "./repository";

export function rotasConfiguracoes({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/gestao/configuracoes",
    daEquipe("gestor", ({ db }) => configuracoes(db)),
  );
  router.put(
    "/gestao/configuracoes",
    daEquipe("gestor", ({ db, req }) => atualizar(db, texto(req.body?.nome, "nome"), req.body)),
  );
  router.put(
    "/gestao/expediente",
    daEquipe("gestor", ({ db, req }) =>
      substituirExpediente(db, grade(req.body?.horarios), req.body.aplicarAEquipe === true),
    ),
  );

  return router;
}
