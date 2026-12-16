import { dominioDaLoja } from "./dominioDaLoja";
import { consumirLimite } from "../infra/limites";
import type { RequestHandler } from "express";
import type { ComTransacaoDaLoja } from "../infra/transacaoDaLoja";

export function limitar(
  comTransacaoDaLoja: ComTransacaoDaLoja,
  segredo: string,
  grupo: string,
  maxIp: number,
  maxEmail?: number,
): RequestHandler {
  return async (req, res, next) => {
    // O adaptador HTTP API fornece sourceIp no socket. Cabeçalhos enviados pelo cliente não identificam o IP.
    const ip = req.socket.remoteAddress;
    if (!ip) throw new Error("IP de origem indisponível");
    // A contagem fica no banco para ser compartilhada pelas instâncias da Lambda.
    const espera = await comTransacaoDaLoja(dominioDaLoja(req), (db, loja) =>
      consumirLimite(
        db,
        { ip, email: req.body?.email, barbeariaId: loja.barbearia_id },
        { segredo, grupo, maxIp, maxEmail },
      ),
    );
    // A transação do contador já terminou. A tentativa conta mesmo se o login falhar depois.
    if (espera) {
      res
        .set("Retry-After", String(espera))
        .status(429)
        .json({ erro: "Muitas tentativas. Aguarde antes de tentar novamente." });
      return;
    }
    next();
  };
}
