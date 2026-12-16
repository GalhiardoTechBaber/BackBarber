import { Router } from "express";
import type { RotasProtegidas } from "../http/rotasProtegidas";
import { inteiro, booleano, texto, id, invalido, existente } from "../http/validacao";
import { listarServicos, salvarServico } from "./repository";

function dadosServico(dados: Record<string, unknown>) {
  const minutos = inteiro(dados.duracao_minutos, "duração", 1440);
  if (!minutos) invalido("duração");
  return {
    nome: texto(dados.nome, "nome"),
    descricao: dados.descricao ? texto(dados.descricao, "descrição", 2000) : "",
    preco: inteiro(dados.preco_centavos, "preço"),
    minutos,
    ativo: booleano(dados.ativo ?? true),
    foto: dados.foto_path ?? null,
  };
}

export function rotasServicos({ daEquipe }: RotasProtegidas) {
  const router = Router({ mergeParams: true });

  router.get(
    "/gestao/servicos",
    daEquipe("gestor", ({ db }) => listarServicos(db)),
  );
  router.post(
    "/gestao/servicos",
    daEquipe(
      "gestor",
      async ({ db, req }) => existente(await salvarServico(db, dadosServico(req.body ?? {}))),
      201,
    ),
  );
  router.put(
    "/gestao/servicos/:id",
    daEquipe("gestor", async ({ db, req }) =>
      existente(await salvarServico(db, dadosServico(req.body ?? {}), id(req.params.id))),
    ),
  );

  return router;
}
