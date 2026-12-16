import { Router } from "express";
import type { RotasProtegidas } from "../http/rotasProtegidas";
import { diaValido } from "../http/validacao";
import { painelDoDia } from "./repository";

export function rotasPainel({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/gestao/dashboard",
    daEquipe("gestor", ({ db, req, loja }) => painelDoDia(db, diaValido(req.query.dia), loja.fuso)),
  );

  return router;
}
