import type { Pool, PoolClient } from "pg";

export class LojaNaoEncontrada extends Error {}
export type Loja = { barbearia_id: string; nome: string; fuso: string };
export type ComTransacaoDaLoja = <T>(
  dominio: string,
  executar: (db: PoolClient, loja: Loja) => Promise<T>,
) => Promise<T>;
export function criarTransacaoDaLoja(pool: Pool): ComTransacaoDaLoja {
  return async (dominio, executar) => {
    const db = await pool.connect();
    let descartar = false;
    try {
      await db.query("BEGIN");
      // As consultas da operação usam o papel restrito da aplicação durante esta transação.
      await db.query("SET LOCAL ROLE barbearia_backend");
      const loja = (await db.query<Loja>("SELECT * FROM app.resolver_dominio($1)", [dominio]))
        .rows[0];
      if (!loja) throw new LojaNaoEncontrada("Barbearia não encontrada.");
      // RLS usa este ID para filtrar as linhas da loja. O true limita o valor à transação.
      await db.query("SELECT set_config('app.barbearia_id',$1,true)", [loja.barbearia_id]);
      // O callback da operação recebe a mesma conexão em que a loja foi configurada.
      const resultado = await executar(db, loja);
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
