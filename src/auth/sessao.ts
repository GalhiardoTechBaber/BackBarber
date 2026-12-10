import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import type { PoolClient } from "pg";

export type Perfil = "cliente" | "equipe";
const opcoes = { httpOnly: true, secure: true, sameSite: "none" as const, partitioned: true, path: "/" };
const digest = (valor: string) => createHash("sha256").update(valor).digest("hex");
function nomeCookie(req: Request, perfil: Perfil) {
  return "__Host-barber-" + perfil + "-" + digest(String(req.params.dominio).toLowerCase()).slice(0, 24);
}
export function cookieSessao(req: Request, perfil: Perfil) {
  const prefixo = nomeCookie(req, perfil) + "=";
  return req.get("cookie")?.split(";").map(par => par.trim())
    .find(par => par.startsWith(prefixo))?.slice(prefixo.length) || "";
}
export async function registrarSessao(db: PoolClient, jwt: string) {
  await db.query("DELETE FROM app.sessoes WHERE expira <= now()");
  await db.query("INSERT INTO app.sessoes VALUES(app.loja_atual(), $1, now() + interval '1 hour')", [digest(jwt)]);
  return jwt;
}
export async function sessaoAtiva(db: PoolClient, jwt: string) {
  return (await db.query("SELECT 1 FROM app.sessoes WHERE digest=$1 AND expira>now()", [digest(jwt)])).rowCount;
}
export function enviarCookie(req: Request, res: Response, perfil: Perfil, jwt: string) {
  res.cookie(nomeCookie(req, perfil), jwt, { ...opcoes, maxAge: 3600000 });
}
export async function revogarSessao(db: PoolClient, req: Request, perfil: Perfil) {
  await db.query("DELETE FROM app.sessoes WHERE digest=$1", [digest(cookieSessao(req, perfil))]);
}
export function limparCookie(req: Request, res: Response, perfil: Perfil) {
  res.clearCookie(nomeCookie(req, perfil), opcoes);
}
