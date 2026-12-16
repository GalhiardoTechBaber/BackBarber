import { Router } from "express";
import { digest, novoToken, remetente, enviarLink } from "./email";
import { loginGoogle } from "./google";
import { equipe, ErroHttp } from "./equipe";
import { conferirSenha, criarHash, versaoSenha } from "./senhas";
import { cookieSessao, enviarCookie, limparCookie, registrarSessao, revogarSessao } from "./sessao";
import { clienteAtual, tokenCliente } from "./cliente";
import { email, texto, invalido } from "../infra/validacao";
import type { PoolClient } from "pg";
import type { Transacao } from "../infra/rotaLoja";

async function credencial(db: PoolClient, tipo: string, endereco: string) {
  const sql = tipo === "cliente"
    ? "SELECT senha_hash FROM app.contas_clientes WHERE email=$1 AND email_verificado_em IS NOT NULL AND google_sub IS NULL"
    : "SELECT senha_hash FROM app.conta_equipe($1)";
  return (await db.query(sql, [endereco])).rows[0]?.senha_hash as string | undefined;
}
async function trocarSenha(db: PoolClient, tipo: string, endereco: string, anterior: string, nova: string) {
  const alterada = tipo === "cliente"
    ? (await db.query("UPDATE app.contas_clientes SET senha_hash=$3 WHERE email=$1 AND senha_hash=$2 AND google_sub IS NULL", [endereco, anterior, nova])).rowCount
    : (await db.query("SELECT app.trocar_senha_equipe($1,$2,$3) AS ok", [endereco, anterior, nova])).rows[0].ok;
  if (!alterada) throw new ErroHttp(409, "A conta mudou. Tente novamente.");
}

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
  router.use(loginGoogle(tx, segredo));
  router.post(["/clientes", "/auth/reenviar-confirmacao"], async (req, res) => {
    const endereco = email(req.body?.email);
    remetente();
    const token = novoToken();
    const emitir = await tx(req, async (db) => {
      if (req.path === "/clientes") {
        const nome = texto(req.body?.nome, "nome", 120);
        const telefone = texto(req.body?.telefone, "telefone", 24);
        if (!/^\d{8,15}$/.test(telefone.replace(/\D/g, ""))) invalido("telefone");
        // Serializa cadastros simultâneos para evitar criar fichas órfãs.
        await db.query("SELECT pg_advisory_xact_lock(hashtext(app.loja_atual()::text),hashtext($1))", [endereco]);
        if (!(await db.query("SELECT 1 FROM app.contas_clientes WHERE email=$1", [endereco])).rowCount) {
          const cliente = (await db.query(
            "INSERT INTO app.clientes(barbearia_id,nome,telefone,email) VALUES(app.loja_atual(),$1,$2,$3) RETURNING id",
            [nome, telefone, endereco])).rows[0].id;
          await db.query(
            "INSERT INTO app.contas_clientes(barbearia_id,cliente_id,email,senha_hash) VALUES(app.loja_atual(),$1,$2,$3)",
            [cliente, endereco, novoToken()]);
        }
      }
      return (await db.query(
        `UPDATE app.contas_clientes SET verificacao_digest=$2, verificacao_expira=now()+interval '30 minutes'
         WHERE email=$1 AND email_verificado_em IS NULL
         AND (verificacao_expira IS NULL OR verificacao_expira<=now()+interval '29 minutes') RETURNING 1`,
        [endereco, digest(token)])).rowCount;
    });
    if (emitir) await enviarLink(req, endereco, token, true);
    res.status(202).json({ mensagem: "Se o e-mail precisar de confirmação, enviaremos o link." });
  });
  router.post("/auth/confirmar-email", async (req, res) => {
    const token = texto(req.body?.token, "token", 64);
    const hash = await criarHash(req.body?.senha);
    await tx(req, async db => {
      // Só o titular da caixa postal pode escolher a senha inicial.
      const r = await db.query(
        `UPDATE app.contas_clientes SET email_verificado_em=now(), senha_hash=$2,
         verificacao_digest=NULL, verificacao_expira=NULL
         WHERE verificacao_digest=$1 AND verificacao_expira>now() AND email_verificado_em IS NULL`,
        [digest(token), hash]);
      if (!r.rowCount) throw new ErroHttp(400, "Link expirado ou inválido.");
    });
    res.sendStatus(204);
  });
  router.post("/clientes/login", async (req, res) => {
    const endereco = email(req.body?.email);
    const token = await tx(req, async (db, loja) => {
      const conta = (await db.query(
        "SELECT cliente_id,senha_hash,email_verificado_em FROM app.contas_clientes WHERE email=$1 AND google_sub IS NULL",
        [endereco],
      )).rows[0];
      if (!(await conferirSenha(req.body?.senha, conta?.senha_hash)))
        throw new ErroHttp(401, "E-mail ou senha inválidos.");
      if (!conta.email_verificado_em) throw new ErroHttp(403, "Confirme seu e-mail. Use a opção de reenviar confirmação.");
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
            "SELECT c.id,c.nome,c.telefone,a.email,(a.google_sub IS NOT NULL) AS usa_google FROM app.clientes c JOIN app.contas_clientes a ON (c.barbearia_id,c.id)=(a.barbearia_id,a.cliente_id) WHERE c.id=$1",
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
    remetente();
    const token = novoToken();
    const emitir = await tx(req, async (db) => {
      const atual = await credencial(db, tipo, endereco);
      if (!atual) return false;
      return !!(
        await db.query(
          `INSERT INTO app.redefinicoes(barbearia_id,tipo,email,digest,expira,versao_senha) VALUES(app.loja_atual(),$1,$2,$3,now()+interval '15 minutes',$4)
       ON CONFLICT(barbearia_id,tipo,email) DO UPDATE SET digest=excluded.digest,expira=excluded.expira,versao_senha=excluded.versao_senha
       WHERE app.redefinicoes.expira<=now()+interval '14 minutes' RETURNING 1`,
          [tipo, endereco, digest(token), versaoSenha(atual, segredo)],
        )
      ).rowCount;
    });
    if (emitir) await enviarLink(req, endereco, token, false, tipo);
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
          "DELETE FROM app.redefinicoes WHERE digest=$1 AND expira>now() RETURNING tipo,email,versao_senha",
          [digest(token)],
        )
      ).rows[0];
      if (!r) throw new ErroHttp(400, "Link expirado ou inválido.");
      const atual = await credencial(db, r.tipo, r.email);
      if (!atual || versaoSenha(atual, segredo) !== r.versao_senha)
        throw new ErroHttp(400, "Link expirado ou inválido.");
      await trocarSenha(db, r.tipo, r.email, atual, hash);
    });
    res.sendStatus(204);
  });
  router.post("/auth/alterar-senha", async (req, res) => {
    const tipo = req.body?.tipo;
    if (tipo !== "cliente" && tipo !== "equipe") invalido("tipo");
    await tx(req, async (db, loja) => {
      let conta;
      if (tipo === "cliente") {
        const id = await clienteAtual(db, req, loja.barbearia_id, segredo);
        conta = (await db.query("SELECT email,senha_hash FROM app.contas_clientes WHERE cliente_id=$1 AND google_sub IS NULL FOR UPDATE", [id])).rows[0];
      } else {
        const membro = await equipe(db, loja.barbearia_id, cookieSessao(req, "equipe"), segredo);
        conta = (await db.query("SELECT app.email_membro($1) AS email, senha_hash FROM app.conta_equipe(app.email_membro($1))", [membro.usuario_id])).rows[0];
      }
      if (!conta || !(await conferirSenha(req.body?.senhaAtual, conta.senha_hash)))
        throw new ErroHttp(400, "Confira a senha atual. Contas Google gerenciam a senha no Google.");
      const nova = await criarHash(req.body?.senha);
      await trocarSenha(db, tipo, conta.email, conta.senha_hash, nova);
      await db.query("DELETE FROM app.redefinicoes WHERE tipo=$1 AND email=$2", [tipo, conta.email]);
    });
    limparCookie(req, res, tipo);
    res.sendStatus(204);
  });
  return router;
}
