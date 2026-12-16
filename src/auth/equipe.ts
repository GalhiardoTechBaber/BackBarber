import { randomUUID } from "node:crypto";
import { registrarSessao, sessaoAtiva } from "./sessao";
import jwt from "jsonwebtoken";
import type { PoolClient } from "pg";
import { conferirSenha, versaoSenha } from "./senhas";
import { ErroHttp } from "../http/ErroHttp";
import { contaEquipe } from "./contasRepository";

// A audiência da equipe separa esse JWT dos tokens de cliente.
const parametros = { issuer: "barbearia-auth", audience: "barbearia-api" };
export function credenciaisEquipe(body: Record<string, unknown>) {
  const { email, senha } = body;
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    typeof senha !== "string" ||
    !senha ||
    senha.length > 256
  )
    throw new ErroHttp(400, "Informe e-mail e senha.");
  return { email: email.trim(), senha };
}

export async function loginEquipe(
  db: PoolClient,
  loja: string,
  email: string,
  senha: string,
  segredo: string,
) {
  const conta = await contaEquipe(db, email);
  if (!(await conferirSenha(senha, conta?.senha_hash)))
    throw new ErroHttp(401, "E-mail ou senha inválidos.");
  const token = jwt.sign(
    {
      barbearia_id: loja,
      email,
      versao: versaoSenha(conta.senha_hash, segredo),
    },
    segredo,
    {
      ...parametros,
      algorithm: "HS256",
      jwtid: randomUUID(), // Permite que dois logins da mesma conta gerem sessões distintas.
      subject: conta.usuario_id,
      expiresIn: "1h",
    },
  );
  await registrarSessao(db, token);
  return token;
}

export async function equipe(db: PoolClient, loja: string, token: string, segredo: string) {
  let claims;
  try {
    claims = jwt.verify(token, segredo, {
      ...parametros,
      algorithms: ["HS256"],
    });
  } catch {
    throw new ErroHttp(401, "Entre novamente para acessar a agenda.");
  }
  if (
    typeof claims === "string" ||
    claims.barbearia_id !== loja ||
    typeof claims.email !== "string" ||
    !claims.exp
  )
    throw new ErroHttp(403, "Acesso negado.");
  // O papel vem do vínculo atual no banco, para uma mudança de permissão valer na próxima requisição.
  const conta = await contaEquipe(db, claims.email);
  if (
    !conta ||
    !(await sessaoAtiva(db, token)) ||
    conta.usuario_id !== claims.sub ||
    versaoSenha(conta.senha_hash, segredo) !== claims.versao
  )
    throw new ErroHttp(401, "Entre novamente.");
  return {
    usuario_id: conta.usuario_id,
    papel: conta.papel,
    profissional_id: conta.profissional_id,
  };
}
