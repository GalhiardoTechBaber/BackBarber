import { Router } from "express";
import type { RotasProtegidas } from "../http/rotasProtegidas";
import { listar } from "./repository";
import { salvarProfissional } from "./cadastro";

export function rotasProfissionais({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/gestao/profissionais",
    daEquipe("gestor", ({ db }) => listar(db)),
  );
  router.post(
    "/gestao/profissionais",
    daEquipe("gestor", ({ db, req }) => salvarProfissional(db, req.body ?? {}), 201),
  );
  router.put(
    "/gestao/profissionais/:id",
    daEquipe("gestor", ({ db, req }) => salvarProfissional(db, req.body ?? {}, req.params.id)),
  );

  return router;
}
