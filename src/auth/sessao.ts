import type { PoolClient } from "pg";
import { digest } from "./tokens";

export type Perfil = "cliente" | "equipe";

export async function registrarSessao(db: PoolClient, jwt: string) {
  // O banco guarda só o hash para identificar e revogar o JWT. O navegador recebe o token completo.
  await db.query("DELETE FROM app.sessoes WHERE expira <= now()");
  await db.query(
    "INSERT INTO app.sessoes VALUES(app.loja_atual(), $1, now() + interval '1 hour')",
    [digest(jwt)],
  );
}

export async function sessaoAtiva(db: PoolClient, jwt: string) {
  return (
    await db.query("SELECT 1 FROM app.sessoes WHERE digest=$1 AND expira>now()", [digest(jwt)])
  ).rowCount;
}

export async function revogarSessao(db: PoolClient, token: string) {
  await db.query("DELETE FROM app.sessoes WHERE digest=$1", [digest(token)]);
}
