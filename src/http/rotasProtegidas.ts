import { dominioDaLoja } from "./dominioDaLoja";
import type { Request, RequestHandler } from "express";
import type { PoolClient } from "pg";
import { clienteAtual } from "../auth/cliente";
import { cookieSessao } from "../auth/cookies";
import { equipe } from "../auth/equipe";
import type { ComTransacaoDaLoja, Loja } from "../infra/transacaoDaLoja";
import { ErroHttp } from "./ErroHttp";

type Contexto = { db: PoolClient; req: Request; loja: Loja };
type Conta = Awaited<ReturnType<typeof equipe>>;
export function filtroProfissional(conta: Conta): string | null {
  return conta.papel === "gestor" ? null : conta.profissional_id;
}

export function rotasProtegidas(comTransacaoDaLoja: ComTransacaoDaLoja, segredo: string) {
  function daEquipe(
    acesso: "gestor" | "equipe",
    executar: (ctx: Contexto & { conta: Conta }) => Promise<unknown>,
    status = 200,
  ): RequestHandler {
    return async (req, res) => {
      const dados = await comTransacaoDaLoja(dominioDaLoja(req), async (db, loja) => {
        const conta = await equipe(db, loja.barbearia_id, cookieSessao(req, "equipe"), segredo);
        if (acesso === "gestor" && conta.papel !== "gestor")
          throw new ErroHttp(403, "Acesso exclusivo do gestor.");
        return executar({ db, req, loja, conta });
      });
      res.status(status).json(dados);
    };
  }
  function doCliente(
    executar: (ctx: Contexto & { cliente: string }) => Promise<unknown>,
    status = 200,
  ): RequestHandler {
    return async (req, res) => {
      const dados = await comTransacaoDaLoja(dominioDaLoja(req), async (db, loja) => {
        const cliente = await clienteAtual(
          db,
          cookieSessao(req, "cliente"),
          loja.barbearia_id,
          segredo,
        );
        return executar({ db, req, loja, cliente });
      });
      res.status(status).json(dados);
    };
  }
  return { daEquipe, doCliente };
}

export type RotasProtegidas = ReturnType<typeof rotasProtegidas>;
