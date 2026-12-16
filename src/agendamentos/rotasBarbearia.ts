import { Router } from "express";
import type { Pool } from "pg";
import { equipe, ErroHttp, login } from "../auth/equipe";
import { cookieSessao, enviarCookie } from "../auth/sessao";
import { limitar } from "../infra/limites";
import { diaValido, selecao } from "./AgendamentoService";
import { AgendamentoRepository } from "./AgendamentoRepository";

import { transacaoLoja } from "../infra/rotaLoja";
import { contasRoutes } from "../auth/contasRoutes";
import { gestaoAgenda } from "./gestaoAgenda";
import { cadastros } from "../gestao/cadastros";
import { financeiro } from "../gestao/financeiro";

export function rotasBarbearia(pool: Pool, segredo: string) {
  // Preserva o :dominio recebido do app.ts para resolver a barbearia em cada rota.
  const router = Router({ mergeParams: true });
  const porLoja = transacaoLoja(pool);
  // Registra os limites antes das rotas finais. Só uma requisição abaixo do limite segue com next().
  router.post(["/login", "/clientes/login", "/clientes/google"], limitar(porLoja, segredo, "login", 30, 10));
  router.post("/clientes", limitar(porLoja, segredo, "cadastro", 12));
  router.post(["/auth/recuperar", "/auth/reenviar-confirmacao"], limitar(porLoja, segredo, "recuperar", 12, 3));
  router.post("/auth/confirmar-email", limitar(porLoja, segredo, "confirmacao", 20));
  router.post("/auth/alterar-senha", limitar(porLoja, segredo, "alterar", 12));
  router.post("/auth/redefinir", limitar(porLoja, segredo, "redefinir", 12));
  router.post(["/agendamentos", "/clientes/me/agendamentos", "/clientes/me/agendamentos/:id/reagendar"],
    limitar(porLoja, segredo, "reserva", 30));
  // Cada módulo registra seus caminhos sob o mesmo prefixo /api/lojas/:dominio.
  router.use(
    contasRoutes(porLoja, segredo),
    gestaoAgenda(porLoja, segredo),
    cadastros(porLoja, segredo),
    financeiro(porLoja, segredo),
  );
  router.get("/catalogo", async (req, res) => {
    res.json(
      await porLoja(req, async (db, loja) => ({
        googleClientId: process.env.GOOGLE_CLIENT_ID || null,
        nome: loja.nome,
        fuso: loja.fuso,
        ...(await new AgendamentoRepository(db).catalogo()),
      })),
    );
  });
  router.get("/horarios", async (req, res) => {
    const { pro, ids } = selecao(
      req.query.profissionalId,
      String(req.query.servicoIds || "").split(","),
    );
    const dia = diaValido(req.query.dia);
    res.json(
      await porLoja(req, (db, loja) =>
        new AgendamentoRepository(db).horarios(pro, ids, dia, loja.fuso),
      ),
    );
  });
  router.post("/login", async (req, res) => {
    const { email, senha } = req.body ?? {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof senha !== "string" ||
      !senha ||
      senha.length > 256
    )
      throw new ErroHttp(400, "Informe e-mail e senha.");
    const token = await porLoja(req, (db, loja) =>
      login(db, loja.barbearia_id, email.trim(), senha, segredo),
    );
    enviarCookie(req, res, "equipe", token);
    res.sendStatus(204);
  });
  router.get("/agenda", async (req, res) => {
    const dia = diaValido(req.query.dia);
    res.json(
      await porLoja(req, async (db, loja) => {
        const conta = await equipe(
          db,
          loja.barbearia_id,
          cookieSessao(req, "equipe"),
          segredo,
        );
        return new AgendamentoRepository(db).agenda(
          dia,
          loja.fuso,
          conta.papel === "gestor" ? null : conta.profissional_id, // null deixa a consulta trazer os profissionais da loja.
        );
      }),
    );
  });
  return router;
}
