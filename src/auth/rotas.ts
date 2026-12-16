import { dominioDaLoja } from "../http/dominioDaLoja";
import { Router } from "express";
import { ErroHttp } from "../http/ErroHttp";
import { email, texto, invalido } from "../http/validacao";
import type { RotasProtegidas } from "../http/rotasProtegidas";
import type { ComTransacaoDaLoja } from "../infra/transacaoDaLoja";
import { credenciaisEquipe, equipe, loginEquipe } from "./equipe";
import { clienteAtual, loginCliente } from "./cliente";
import { verificarGoogle, loginGoogle } from "./google";
import { cookieSessao, enviarCookie, limparCookie } from "./cookies";
import { revogarSessao } from "./sessao";
import { novoToken } from "./tokens";
import { criarHash } from "./senhas";
import { remetente, enviarLink } from "./email";
import { perfilCliente } from "./contasRepository";
import {
  alterarSenha,
  prepararConfirmacao,
  confirmarEmail,
  recuperarSenha,
  redefinirSenha,
} from "./contas";

export function rotasAuth(
  comTransacaoDaLoja: ComTransacaoDaLoja,
  segredo: string,
  { daEquipe, doCliente }: RotasProtegidas,
) {
  const router = Router({ mergeParams: true });
  router.post("/login", async (req, res) => {
    const { email, senha } = credenciaisEquipe(req.body ?? {});
    const token = await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
      loginEquipe(db, loja.barbearia_id, email, senha, segredo),
    );
    // Só envia o JWT depois do COMMIT que registrou a sessão.
    enviarCookie(req, res, "equipe", token);
    res.sendStatus(204);
  });
  router.post("/clientes/login", async (req, res) => {
    const endereco = email(req.body?.email);
    const token = await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
      loginCliente(db, loja.barbearia_id, endereco, req.body?.senha, segredo),
    );
    enviarCookie(req, res, "cliente", token);
    res.sendStatus(204);
  });
  router.post("/clientes/google", async (req, res) => {
    const perfil = await verificarGoogle(req.body?.credential);
    const token = await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
      loginGoogle(db, loja.barbearia_id, perfil, segredo),
    );
    enviarCookie(req, res, "cliente", token);
    res.sendStatus(204);
  });
  // Ao recarregar a página, o React consulta o estado dos dois perfis sem precisar ler o JWT.
  router.get("/auth/sessao", async (req, res) => {
    const ativos = { equipe: false, cliente: false };
    for (const perfil of ["cliente", "equipe"] as const) {
      const token = cookieSessao(req, perfil);
      if (!token) continue;
      try {
        await comTransacaoDaLoja(dominioDaLoja(req), async (db, loja) => {
          if (perfil === "cliente") await clienteAtual(db, token, loja.barbearia_id, segredo);
          else await equipe(db, loja.barbearia_id, token, segredo);
        });
        ativos[perfil] = true;
      } catch (erro) {
        if (!(erro instanceof ErroHttp) || ![401, 403].includes(erro.status)) throw erro;
      }
    }
    res.json(ativos);
  });
  for (const perfil of ["cliente", "equipe"] as const) {
    router.post("/auth/sair/" + perfil, async (req, res) => {
      // Revoga no banco antes de pedir ao navegador que remova o cookie.
      await comTransacaoDaLoja(dominioDaLoja(req), (db) =>
        revogarSessao(db, cookieSessao(req, perfil)),
      );
      limparCookie(req, res, perfil);
      res.sendStatus(204);
    });
  }

  router.get(
    "/clientes/me",
    doCliente(({ db, cliente }) => perfilCliente(db, cliente)),
  );
  router.get(
    "/gestao/me",
    daEquipe("equipe", async ({ conta, loja }) => ({ ...conta, barbearia_id: loja.barbearia_id })),
  );
  router.post(["/clientes", "/auth/reenviar-confirmacao"], async (req, res) => {
    const endereco = email(req.body?.email);
    remetente();
    const token = novoToken();

    const cadastro = req.path === "/clientes" ? req.body : undefined;
    const emitir = await comTransacaoDaLoja(dominioDaLoja(req), (db) =>
      prepararConfirmacao(db, endereco, token, cadastro),
    );
    if (emitir) await enviarLink(req.get("origin")!, dominioDaLoja(req), endereco, token, true);
    res.status(202).json({ mensagem: "Se o e-mail precisar de confirmação, enviaremos o link." });
  });
  router.post("/auth/confirmar-email", async (req, res) => {
    const token = texto(req.body?.token, "token", 64);
    const hash = await criarHash(req.body?.senha);

    await comTransacaoDaLoja(dominioDaLoja(req), (db) => confirmarEmail(db, token, hash));
    res.sendStatus(204);
  });
  router.post("/auth/recuperar", async (req, res) => {
    const endereco = email(req.body?.email),
      tipo = req.body?.tipo ?? "cliente";
    if (!["cliente", "equipe"].includes(tipo)) invalido("tipo");
    remetente();
    const token = novoToken();

    const emitir = await comTransacaoDaLoja(dominioDaLoja(req), (db) =>
      recuperarSenha(db, tipo, endereco, token, segredo),
    );
    if (emitir)
      await enviarLink(req.get("origin")!, dominioDaLoja(req), endereco, token, false, tipo);
    // A resposta é igual para contas existentes e desconhecidas, para preservar a privacidade do cadastro.
    res.status(202).json({ mensagem: "Se a conta existir, enviaremos as instruções." });
  });
  router.post("/auth/redefinir", async (req, res) => {
    const token = texto(req.body?.token, "token", 64);
    const hash = await criarHash(req.body?.senha);

    await comTransacaoDaLoja(dominioDaLoja(req), (db) => redefinirSenha(db, token, hash, segredo));
    res.sendStatus(204);
  });
  router.post("/auth/alterar-senha", async (req, res) => {
    const tipo = req.body?.tipo;
    if (tipo !== "cliente" && tipo !== "equipe") invalido("tipo");

    await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
      alterarSenha(
        db,
        loja.barbearia_id,
        segredo,
        tipo,
        cookieSessao(req, tipo),
        req.body.senhaAtual,
        req.body.senha,
      ),
    );
    limparCookie(req, res, tipo);
    res.sendStatus(204);
  });
  return router;
}
