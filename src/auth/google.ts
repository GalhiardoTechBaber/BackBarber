import { OAuth2Client } from "google-auth-library";
import { randomBytes } from "node:crypto";
import { Router } from "express";
import { ErroHttp } from "./equipe";
import { tokenCliente } from "./cliente";
import { enviarCookie, registrarSessao } from "./sessao";
import type { Transacao } from "../infra/rotaLoja";
import { email } from "../infra/validacao";

const google = new OAuth2Client();
export function loginGoogle(tx: Transacao, segredo: string) {
  const router = Router({ mergeParams: true });
  router.post("/clientes/google", async (req, res) => {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) throw new ErroHttp(503, "Acesso com Google indisponível.");
    const credential = req.body?.credential;
    if (typeof credential !== "string" || !credential || credential.length > 12000)
      throw new ErroHttp(400, "Credencial Google inválida.");
    const ticket = await google.verifyIdToken({ idToken: credential, audience }).catch(() => {
      throw new ErroHttp(401, "Entre novamente com o Google.");
    });
    const perfil = ticket.getPayload();
    if (!perfil?.sub || !perfil.email_verified || !perfil.email)
      throw new ErroHttp(401, "O Google precisa confirmar seu e-mail.");
    const endereco = email(perfil.email);
    const token = await tx(req, async (db, loja) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext(app.loja_atual()::text),hashtext($1))", [endereco]);
      let conta = (await db.query("SELECT cliente_id,senha_hash FROM app.contas_clientes WHERE google_sub=$1",
        [perfil.sub])).rows[0];
      if (!conta) {
        // Para outros provedores de e-mail, o Google não atesta a posse atual da caixa postal.
        if (!endereco.endsWith("@gmail.com") && !perfil.hd)
          throw new ErroHttp(403, "Para este endereço, use o cadastro por e-mail.");
        if ((await db.query("SELECT 1 FROM app.contas_clientes WHERE email=$1", [endereco])).rowCount)
          throw new ErroHttp(409, "Já existe um cadastro com este e-mail. Use a entrada por senha.");
        const cliente = (await db.query(
          "INSERT INTO app.clientes(barbearia_id,nome,email) VALUES(app.loja_atual(),$1,$2) RETURNING id",
          [perfil.name?.trim().slice(0,120) || endereco, endereco])).rows[0].id;
        // A credencial aleatória versiona a sessão e não representa uma senha utilizável.
        conta = (await db.query(
          `INSERT INTO app.contas_clientes(barbearia_id,cliente_id,email,senha_hash,email_verificado_em,google_sub)
           VALUES(app.loja_atual(),$1,$2,$3,now(),$4) RETURNING cliente_id,senha_hash`,
          [cliente, endereco, randomBytes(32).toString("hex"), perfil.sub])).rows[0];
      }
      return registrarSessao(db, tokenCliente(conta.cliente_id, loja.barbearia_id, conta.senha_hash, segredo));
    });
    enviarCookie(req, res, "cliente", token);
    res.sendStatus(204);
  });
  return router;
}
