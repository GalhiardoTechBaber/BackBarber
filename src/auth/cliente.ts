import type { PoolClient } from "pg";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import { cookieSessao, sessaoAtiva } from "./sessao";
import jwt from "jsonwebtoken";
import { ErroHttp } from "./equipe";
import { versaoSenha } from "./senhas";
const opcoes = { issuer: "barbearia-auth", audience: "barbearia-cliente" };
export function tokenCliente(
  cliente: string,
  loja: string,
  hash: string,
  segredo: string,
) {
  return jwt.sign({ loja, versao: versaoSenha(hash, segredo) }, segredo, {
    ...opcoes,
    algorithm: "HS256",
    expiresIn: "1h",
    jwtid: randomUUID(),
    subject: cliente, // A biblioteca grava o ID do cliente no campo sub do JWT.
  });
}
export async function clienteAtual(
  db: PoolClient,
  req: Request,
  loja: string,
  segredo: string,
) {
  const token = cookieSessao(req, "cliente");
  let claims;
  try {
    claims = jwt.verify(
      token,
      segredo,
      { ...opcoes, algorithms: ["HS256"] },
    );
  } catch {
    throw new ErroHttp(401, "Entre com sua conta de cliente.");
  }
  if (typeof claims === "string" || claims.loja !== loja || !claims.sub)
    throw new ErroHttp(403, "Acesso negado.");
  const conta = (
    await db.query(
      "SELECT senha_hash FROM app.contas_clientes WHERE cliente_id=$1 AND email_verificado_em IS NOT NULL",
      [claims.sub],
    )
  ).rows[0];
  // O logout remove a sessão no banco e uma troca de senha altera a versão esperada pelo token.
  if (!conta || !(await sessaoAtiva(db, token)) || versaoSenha(conta.senha_hash, segredo) !== claims.versao)
    throw new ErroHttp(401, "Entre novamente.");
  return claims.sub;
}
