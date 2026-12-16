import type { ErrorRequestHandler } from "express";
import { ErroHttp } from "./ErroHttp";
import { LojaNaoEncontrada } from "../infra/transacaoDaLoja";

// A assinatura de quatro argumentos identifica um middleware de erro no Express.
export const tratarErros: ErrorRequestHandler = (erro, _req, res, _next) => {
  if (erro instanceof LojaNaoEncontrada) res.status(404).json({ erro: erro.message });
  else if (erro instanceof ErroHttp) res.status(erro.status).json({ erro: erro.message });
  // 23P01 é a violação da regra de exclusão que impede horários sobrepostos.
  else if (erro.code === "23P01")
    res.status(409).json({ erro: "Esse horário já foi ocupado. Escolha outro." });
  else if (erro.code === "23505") res.status(409).json({ erro: "Cadastro duplicado." });
  else if (["23503", "23514", "22P02", "22007"].includes(erro.code))
    res.status(422).json({ erro: "Confira os valores e os registros vinculados." });
  else if (erro.code === "22023")
    res.status(422).json({ erro: "Serviço ou horário indisponível para este profissional." });
  else if (erro.type === "entity.parse.failed" || erro.type === "entity.too.large")
    res.status(erro.status).json({ erro: "Corpo da requisição inválido." });
  else {
    console.error("Falha na API", { codigo: erro.code });
    res.status(500).json({ erro: "Falha ao processar a solicitação." });
  }
};
