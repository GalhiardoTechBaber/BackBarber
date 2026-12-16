import type { PoolClient } from "pg";
import { contaCliente, contaVerificada } from "./contasRepository";
import { conferirSenha, versaoSenha } from "./senhas";
import { randomUUID } from "node:crypto";
import { registrarSessao, sessaoAtiva } from "./sessao";
import jwt from "jsonwebtoken";
import { ErroHttp } from "../http/ErroHttp";

const opcoes = { issuer: "barbearia-auth", audience: "barbearia-cliente" };
function tokenCliente(cliente: string, loja: string, hash: string, segredo: string) {
  return jwt.sign({ loja, versao: versaoSenha(hash, segredo) }, segredo, {
    ...opcoes,
    algorithm: "HS256",
    expiresIn: "1h",
    jwtid: randomUUID(),
    subject: cliente, // A biblioteca grava o ID do cliente no campo sub do JWT.
  });
}

export async function clienteAtual(db: PoolClient, token: string, loja: string, segredo: string) {
  let claims;
  try {
    claims = jwt.verify(token, segredo, { ...opcoes, algorithms: ["HS256"] });
  } catch {
    throw new ErroHttp(401, "Entre com sua conta de cliente.");
  }
  if (typeof claims === "string" || claims.loja !== loja || !claims.sub)
    throw new ErroHttp(403, "Acesso negado.");
  const conta = await contaVerificada(db, claims.sub);
  // O logout remove a sessão no banco e uma troca de senha altera a versão esperada pelo token.
  if (
    !conta ||
    !(await sessaoAtiva(db, token)) ||
    versaoSenha(conta.senha_hash, segredo) !== claims.versao
  )
    throw new ErroHttp(401, "Entre novamente.");
  return claims.sub;
}

export async function iniciarSessaoCliente(
  db: PoolClient,
  loja: string,
  conta: { cliente_id: string; senha_hash: string },
  segredo: string,
) {
  const token = tokenCliente(conta.cliente_id, loja, conta.senha_hash, segredo);
  await registrarSessao(db, token);
  return token;
}

export async function loginCliente(
  db: PoolClient,
  loja: string,
  endereco: string,
  senha: unknown,
  segredo: string,
) {
  const conta = await contaCliente(db, endereco);
  if (!(await conferirSenha(senha, conta?.senha_hash)))
    throw new ErroHttp(401, "E-mail ou senha inválidos.");
  if (!conta.email_verificado_em)
    throw new ErroHttp(403, "Confirme seu e-mail. Use a opção de reenviar confirmação.");
  return iniciarSessaoCliente(db, loja, conta, segredo);
}
