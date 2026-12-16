import { Router } from "express";
import type { Pool } from "pg";
import { criarTransacaoDaLoja } from "../infra/transacaoDaLoja";
import { rotasProtegidas } from "./rotasProtegidas";
import { limitar } from "./limites";
import { rotasAuth } from "../auth/rotas";
import { rotasAgendamentos } from "../agendamentos/rotas";
import { rotasBloqueios } from "../bloqueios/rotas";
import { rotasServicos } from "../servicos/rotas";
import { rotasProfissionais } from "../profissionais/rotas";
import { rotasConfiguracoes } from "../configuracoes/rotas";
import { rotasFinanceiro } from "../financeiro/rotas";
import { rotasPainel } from "../painel/rotas";
import { rotasCatalogo } from "../catalogo/rotas";
import { rotasAgenda } from "../agenda/rotas";

export function rotasBarbearia(pool: Pool, segredo: string) {
  // Preserva o :dominio recebido do app.ts para resolver a barbearia em cada rota.
  const router = Router({ mergeParams: true });
  const comTransacaoDaLoja = criarTransacaoDaLoja(pool);
  const protegidas = rotasProtegidas(comTransacaoDaLoja, segredo);
  // Registra os limites antes das rotas finais. Só uma requisição abaixo do limite segue com next().
  router.post(
    ["/login", "/clientes/login", "/clientes/google"],
    limitar(comTransacaoDaLoja, segredo, "login", 30, 10),
  );
  router.post("/clientes", limitar(comTransacaoDaLoja, segredo, "cadastro", 12));
  router.post(
    ["/auth/recuperar", "/auth/reenviar-confirmacao"],
    limitar(comTransacaoDaLoja, segredo, "recuperar", 12, 3),
  );
  router.post("/auth/confirmar-email", limitar(comTransacaoDaLoja, segredo, "confirmacao", 20));
  router.post("/auth/alterar-senha", limitar(comTransacaoDaLoja, segredo, "alterar", 12));
  router.post("/auth/redefinir", limitar(comTransacaoDaLoja, segredo, "redefinir", 12));
  router.post(
    ["/agendamentos", "/clientes/me/agendamentos", "/clientes/me/agendamentos/:id/reagendar"],
    limitar(comTransacaoDaLoja, segredo, "reserva", 30),
  );

  router.use(
    rotasAuth(comTransacaoDaLoja, segredo, protegidas),
    rotasAgendamentos(protegidas),
    rotasBloqueios(protegidas),
    rotasServicos(protegidas),
    rotasProfissionais(protegidas),
    rotasConfiguracoes(protegidas),
    rotasFinanceiro(protegidas),
    rotasPainel(protegidas),
    rotasCatalogo(comTransacaoDaLoja),
    rotasAgenda(comTransacaoDaLoja, segredo),
  );
  return router;
}
