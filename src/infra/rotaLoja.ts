import type { Request, RequestHandler } from "express";
import type { Pool, PoolClient } from "pg";
import { cookieSessao } from "../auth/sessao";
import { equipe, ErroHttp } from "../auth/equipe";

export type Loja = { barbearia_id: string; nome: string; fuso: string };
export type Transacao = <T>(
  req: Request,
  fn: (db: PoolClient, loja: Loja) => Promise<T>,
) => Promise<T>;
export function transacaoLoja(pool: Pool): Transacao {
  return async (req, fn) => {
    const db = await pool.connect();
    let descartar = false;
    try {
      await db.query("BEGIN");
      // As consultas da rota usam o papel restrito da aplicação durante esta transação.
      await db.query("SET LOCAL ROLE barbearia_backend");
      const loja = (
        await db.query("SELECT * FROM app.resolver_dominio($1)", [
          req.params.dominio,
        ])
      ).rows[0];
      if (!loja) throw new ErroHttp(404, "Barbearia não encontrada.");
      // RLS usa este ID para filtrar as linhas da loja. O true limita o valor à transação.
      await db.query("SELECT set_config('app.barbearia_id',$1,true)", [
        loja.barbearia_id,
      ]);
      // O callback da rota recebe a mesma conexão em que a loja foi configurada.
      const resultado = await fn(db, loja);
      await db.query("COMMIT");
      return resultado;
    } catch (erro) {
      try {
        await db.query("ROLLBACK");
      } catch {
        // Se nem o rollback funcionar, o pool descarta a conexão em vez de reutilizá-la.
        descartar = true;
      }
      throw erro;
    } finally {
      db.release(descartar);
    }
  };
}
type Conta = {
  usuario_id: string;
  papel: string;
  profissional_id: string | null;
};
export type Contexto = {
  db: PoolClient;
  req: Request;
  loja: Loja;
  conta: Conta;
};
export function rotasPrivadas(tx: Transacao, segredo: string) {
  // Monta um handler que autentica a equipe e checa o papel antes de executar a regra da rota.
  return (
      acesso: "gestor" | "equipe",
      fn: (ctx: Contexto) => Promise<unknown>,
      status = 200,
    ): RequestHandler =>
    async (req, res) => {
      const dados = await tx(req, async (db, loja) => {
        const conta = await equipe(
          db,
          loja.barbearia_id,
          cookieSessao(req, "equipe"),
          segredo,
        );
        if (acesso === "gestor" && conta.papel !== "gestor")
          throw new ErroHttp(403, "Acesso exclusivo do gestor.");
        return fn({ db, req, loja, conta });
      });
      res.status(status).json(dados);
    };
}
