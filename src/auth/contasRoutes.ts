import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { equipe, ErroHttp } from "./equipe";
import { conferirSenha, criarHash } from "./senhas";
import { cookieSessao, enviarCookie, limparCookie, registrarSessao, revogarSessao } from "./sessao";
import { clienteAtual, tokenCliente } from "./cliente";
import { email, texto, invalido } from "../infra/validacao";
import type { Transacao } from "../infra/rotaLoja";

const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function contasRoutes(tx: Transacao, segredo: string) {
  const router = Router({ mergeParams: true });
  // Ao recarregar a página, o React consulta o estado dos dois perfis sem precisar ler o JWT.
  router.get("/auth/sessao", async (req, res) => {
    const ativos = { equipe: false, cliente: false };
    for (const perfil of ["cliente", "equipe"] as const) {
      const token = cookieSessao(req, perfil);
      if (!token) continue;
      try {
        await tx(req, async (db, loja) => {
          if (perfil === "cliente") await clienteAtual(db, req, loja.barbearia_id, segredo);
          else await equipe(db, loja.barbearia_id, token, segredo);
        });
        ativos[perfil] = true;
      } catch (erro) {
        if (!(erro instanceof ErroHttp) || ![401, 403].includes(erro.status)) throw erro;
      }
    }
    res.json(ativos);
  });
  router.post("/clientes", async (req, res) => {
    const endereco = email(req.body?.email),
      nome = texto(req.body?.nome, "nome", 120),
      telefone = texto(req.body?.telefone, "telefone", 24);
    if (!/^\d{8,15}$/.test(telefone.replace(/\D/g, ""))) invalido("telefone");
    const hash = await criarHash(req.body?.senha);
    // Cadastro, credencial e sessão são gravados juntos. O cookie só é enviado após o commit.
    const resultado = await tx(req, async (db, loja) => {
      const cliente = (
        await db.query(
          "INSERT INTO app.clientes(barbearia_id,nome,telefone,email) VALUES(app.loja_atual(),$1,$2,$3) RETURNING id",
          [nome, telefone, endereco],
        )
      ).rows[0].id;
      await db.query(
        "INSERT INTO app.contas_clientes VALUES(app.loja_atual(),$1,$2,$3)",
        [cliente, endereco, hash],
      );
      return {
        id: cliente,
        token: await registrarSessao(db, tokenCliente(cliente, loja.barbearia_id, hash, segredo)),
      };
    });
    enviarCookie(req, res, "cliente", resultado.token);
    res.status(201).json({ id: resultado.id });
  });
  router.post("/clientes/login", async (req, res) => {
    const endereco = email(req.body?.email);
    const token = await tx(req, async (db, loja) => {
      const conta = (await db.query(
        "SELECT cliente_id,senha_hash FROM app.contas_clientes WHERE email=$1",
        [endereco],
      )).rows[0];
      if (!(await conferirSenha(req.body?.senha, conta?.senha_hash)))
        throw new ErroHttp(401, "E-mail ou senha inválidos.");
      return registrarSessao(db, tokenCliente(conta.cliente_id, loja.barbearia_id, conta.senha_hash, segredo));
    });
    enviarCookie(req, res, "cliente", token);
    res.sendStatus(204);
  });
  for (const perfil of ["cliente", "equipe"] as const) {
    router.post("/auth/sair/" + perfil, async (req, res) => {
      // Revoga no banco antes de pedir ao navegador que remova o cookie.
      await tx(req, db => revogarSessao(db, req, perfil));
      limparCookie(req, res, perfil);
      res.sendStatus(204);
    });
  }
  router.get("/clientes/me", async (req, res) =>
    res.json(
      await tx(req, async (db, loja) => {
        const cliente = await clienteAtual(db, req, loja.barbearia_id, segredo);
        return (
          await db.query(
            "SELECT c.id,c.nome,c.telefone,a.email FROM app.clientes c JOIN app.contas_clientes a ON (c.barbearia_id,c.id)=(a.barbearia_id,a.cliente_id) WHERE c.id=$1",
            [cliente],
          )
        ).rows[0];
      }),
    ),
  );
  router.post("/auth/recuperar", async (req, res) => {
    const endereco = email(req.body?.email),
      tipo = req.body?.tipo ?? "cliente";
    if (!["cliente", "equipe"].includes(tipo)) invalido("tipo");
    if (
      !process.env.SMTP_URL ||
      !process.env.EMAIL_FROM ||
      !process.env.RESET_BASE_URL
    )
      throw new ErroHttp(503, "Envio de e-mail ainda não configurado.");
    // O link recebe um token aleatório. Só seu hash é salvo no banco.
    const token = randomBytes(32).toString("hex");
    const emitir = await tx(req, async (db) => {
      const sql =
        tipo === "cliente"
          ? "SELECT 1 FROM app.contas_clientes WHERE email=$1"
          : "SELECT 1 FROM app.conta_equipe($1)";
      if (!(await db.query(sql, [endereco])).rowCount) return false;
      return !!(
        await db.query(
          `INSERT INTO app.redefinicoes VALUES(app.loja_atual(),$1,$2,$3,now()+interval '15 minutes')
       ON CONFLICT(barbearia_id,tipo,email) DO UPDATE SET digest=excluded.digest,expira=excluded.expira
       WHERE app.redefinicoes.expira<=now()+interval '14 minutes' RETURNING 1`,
          [tipo, endereco, digest(token)],
        )
      ).rowCount;
    });
    if (emitir) {
      const url = new URL(process.env.RESET_BASE_URL);
      url.hash = new URLSearchParams({
        token,
        dominio: String((req.params as Record<string, string>).dominio),
      }).toString();
      try {
        await require("nodemailer")
          .createTransport(process.env.SMTP_URL)
          .sendMail({
            from: process.env.EMAIL_FROM,
            to: endereco,
            subject: "Redefinir sua senha",
            text: "Abra o link em até 15 minutos: " + url.href,
          });
      } catch {
        console.error("Falha na entrega do e-mail de recuperação.");
      }
    }
    // A resposta é igual para contas existentes e desconhecidas, para preservar a privacidade do cadastro.
    res
      .status(202)
      .json({ mensagem: "Se a conta existir, enviaremos as instruções." });
  });
  router.post("/auth/redefinir", async (req, res) => {
    const token = texto(req.body?.token, "token", 64);
    const hash = await criarHash(req.body?.senha);
    await tx(req, async (db) => {
      // Consome o token e troca a senha na mesma transação. Um link válido só pode ser usado uma vez.
      const r = (
        await db.query(
          "DELETE FROM app.redefinicoes WHERE digest=$1 AND expira>now() RETURNING tipo,email",
          [digest(token)],
        )
      ).rows[0];
      if (!r) throw new ErroHttp(400, "Link expirado ou inválido.");
      if (r.tipo === "equipe")
        await db.query("SELECT app.alterar_senha_equipe($1,$2)", [
          r.email,
          hash,
        ]);
      else
        await db.query(
          "UPDATE app.contas_clientes SET senha_hash=$1 WHERE email=$2",
          [hash, r.email],
        );
    });
    res.sendStatus(204);
  });
  return router;
}
