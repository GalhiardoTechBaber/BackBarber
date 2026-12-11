import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { criarPool } from "./infra/db";
import { rotasBarbearia } from "./agendamentos/rotasBarbearia";
import { ErroHttp } from "./auth/equipe";

// A assinatura de quatro argumentos identifica um middleware de erro no Express.
const erros: ErrorRequestHandler = (erro, _req, res, _next) => {
  if (erro instanceof ErroHttp) res.status(erro.status).json({ erro: erro.message });
  // 23P01 é a violação da regra de exclusão que impede horários sobrepostos.
  else if (erro.code === "23P01") res.status(409).json({ erro: "Esse horário já foi ocupado. Escolha outro." });
  else if (erro.code === "23505") res.status(409).json({erro:"Cadastro duplicado."});
  else if (["23503","23514","22P02","22007"].includes(erro.code)) res.status(422).json({erro:"Confira os valores e os registros vinculados."});
  else if (erro.code === "22023") res.status(422).json({ erro: "Serviço ou horário indisponível para este profissional." });
  else if (erro.type === "entity.parse.failed" || erro.type === "entity.too.large")
    res.status(erro.status).json({ erro: "Corpo da requisição inválido." });
  else {
    console.error("Falha na API", { codigo: erro.code });
    res.status(500).json({ erro: "Falha ao processar a solicitação." });
  }
};
// Monta o mesmo app Express para o servidor local e para a Lambda.
export function criarApp(pool: Pool, segredo: string, origens = new Set<string>()) {
  const app = express();
  // Remove o cabeçalho que identifica o Express.
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origem = req.get("origin");
    if (origem && !origens.has(origem)) {
      res.status(403).json({ erro: "Origem não autorizada." });
      return;
    }
    res.vary("Origin");
    // O React precisa de permissão explícita para enviar cookies de outra origem.
    if (origem) {
      res.set("Access-Control-Allow-Origin", origem);
      res.set("Access-Control-Allow-Credentials", "true");
      res.set("Access-Control-Allow-Headers", "Content-Type, X-Barbearia-CSRF");
      res.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    }
    // O preflight pergunta quais origens, métodos e cabeçalhos o navegador pode usar.
    if (req.method === "OPTIONS") { res.sendStatus(204); return; }
    // Nas escritas, combine a origem permitida com um cabeçalho que formulários HTML não conseguem definir.
    if (!["GET", "HEAD"].includes(req.method) && (!origem || req.get("X-Barbearia-CSRF") !== "1")) {
      res.status(403).json({ erro: "Origem ou proteção CSRF ausente." });
      return;
    }
    next(); // Libera a requisição para o próximo middleware.
  });
  // Converte o JSON em req.body e rejeita corpos JSON maiores que 16 KB.
  app.use(express.json({ limit: "16kb" }));
  // O parâmetro :dominio identifica a loja. O host da origem deve corresponder a ele, salvo no desenvolvimento local.
  app.use("/api/lojas/:dominio", (req, res, next) => {
    const origem = req.get("origin");
    if (origem) {
      const host = new URL(origem).hostname;
      const local = !process.env.AWS_LAMBDA_FUNCTION_NAME && process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(host);
      if (!local && host !== String(req.params.dominio).toLowerCase()) {
        res.status(403).json({ erro: "Origem de outra barbearia." });
        return;
      }
    }
    next();
  }, rotasBarbearia(pool, segredo));
  // app.use registra o handler na inicialização. Durante a requisição, o Express o aciona quando recebe um erro.
  app.use(erros);
  return app;
}

export function appDoAmbiente() {
  // Lê a configuração carregada pelo processo local ou pela inicialização da Lambda.
  const url = process.env.DATABASE_URL;
  const segredo = process.env.JWT_SECRET;
  if (!url || !segredo || Buffer.byteLength(segredo) < 32)
    throw new Error("Configure DATABASE_URL e JWT_SECRET (mínimo 32 bytes).");
  const origens = new Set((process.env.FRONTEND_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean));
  if (!process.env.AWS_LAMBDA_FUNCTION_NAME && process.env.NODE_ENV !== "production") {
    origens.add("http://localhost:5173");
    origens.add("http://127.0.0.1:5173");
  }
  return criarApp(criarPool(url), segredo, origens);
}
