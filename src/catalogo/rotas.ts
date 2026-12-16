import { dominioDaLoja } from "../http/dominioDaLoja";
import { Router } from "express";
import type { ComTransacaoDaLoja } from "../infra/transacaoDaLoja";
import { catalogo } from "./repository";

export function rotasCatalogo(comTransacaoDaLoja: ComTransacaoDaLoja) {
  const router = Router({ mergeParams: true });
  router.get("/catalogo", async (req, res) => {
    res.json(
      await comTransacaoDaLoja(dominioDaLoja(req), async (db, loja) => ({
        googleClientId: process.env.GOOGLE_CLIENT_ID || null,
        nome: loja.nome,
        fuso: loja.fuso,
        ...(await catalogo(db)),
      })),
    );
  });
  return router;
}
