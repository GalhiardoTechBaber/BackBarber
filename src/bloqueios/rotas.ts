import { Router } from "express";
import { filtroProfissional, type RotasProtegidas } from "../http/rotasProtegidas";
import { id, existente, instante, texto } from "../http/validacao";
import { ErroHttp } from "../http/ErroHttp";
import { listar, bloquear, liberar } from "./repository";

export function rotasBloqueios({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/gestao/bloqueios",
    daEquipe("equipe", ({ db, conta }) => listar(db, filtroProfissional(conta))),
  );
  router.post(
    "/gestao/bloqueios",
    daEquipe(
      "equipe",
      async ({ db, req, conta }) => {
        const pro = id(req.body?.profissionalId);
        if (conta.papel !== "gestor" && conta.profissional_id !== pro)
          throw new ErroHttp(403, "Acesso negado.");
        const ini = instante(req.body.inicio),
          fim = instante(req.body.fim);
        if (fim <= ini) throw new ErroHttp(400, "Fim anterior ao início.");

        return bloquear(db, pro, ini, fim, texto(req.body.motivo, "motivo"));
      },
      201,
    ),
  );
  router.delete(
    "/gestao/bloqueios/:id",
    daEquipe("equipe", async ({ db, req, conta }) =>
      existente(await liberar(db, id(req.params.id), filtroProfissional(conta))),
    ),
  );

  return router;
}
