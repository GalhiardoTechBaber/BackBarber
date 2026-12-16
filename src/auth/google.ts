import { inserirCliente } from "../clientes/repository";
import { OAuth2Client } from "google-auth-library";
import type { PoolClient } from "pg";
import { ErroHttp } from "../http/ErroHttp";
import { email } from "../http/validacao";
import {
  bloquearCadastro,
  contaGoogle,
  emailCadastrado,
  inserirContaGoogle,
} from "./contasRepository";
import { novoToken } from "./tokens";
import { iniciarSessaoCliente } from "./cliente";

const google = new OAuth2Client();

export async function verificarGoogle(credential: unknown) {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new ErroHttp(503, "Acesso com Google indisponível.");

  if (typeof credential !== "string" || !credential || credential.length > 12000)
    throw new ErroHttp(400, "Credencial Google inválida.");
  const ticket = await google.verifyIdToken({ idToken: credential, audience }).catch(() => {
    throw new ErroHttp(401, "Entre novamente com o Google.");
  });
  const perfil = ticket.getPayload();
  if (!perfil?.sub || !perfil.email_verified || !perfil.email)
    throw new ErroHttp(401, "O Google precisa confirmar seu e-mail.");

  return { sub: perfil.sub, endereco: email(perfil.email), hd: perfil.hd, nome: perfil.name };
}

export async function loginGoogle(
  db: PoolClient,
  loja: string,
  perfil: Awaited<ReturnType<typeof verificarGoogle>>,
  segredo: string,
) {
  const { endereco, sub } = perfil;
  await bloquearCadastro(db, endereco);
  let conta = await contaGoogle(db, sub);
  if (!conta) {
    // Para outros provedores de e-mail, o Google não atesta a posse atual da caixa postal.
    if (!endereco.endsWith("@gmail.com") && !perfil.hd)
      throw new ErroHttp(403, "Para este endereço, use o cadastro por e-mail.");

    if (await emailCadastrado(db, endereco))
      throw new ErroHttp(409, "Já existe um cadastro com este e-mail. Use a entrada por senha.");
    const cliente = await inserirCliente(
      db,
      perfil.nome?.trim().slice(0, 120) || endereco,
      null,
      endereco,
    );
    // A credencial aleatória versiona a sessão e não representa uma senha utilizável.
    conta = await inserirContaGoogle(db, cliente, endereco, novoToken(), sub);
  }
  return iniciarSessaoCliente(db, loja, conta, segredo);
}
