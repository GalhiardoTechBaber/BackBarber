import { createHmac } from "node:crypto";
import type { RequestHandler } from "express";
import type { Transacao } from "./rotaLoja";

export function limitar(tx: Transacao, segredo: string, grupo: string, maxIp: number, maxEmail?: number): RequestHandler {
  return async (req, res, next) => {
    // O adaptador HTTP API fornece sourceIp no socket. Cabeçalhos enviados pelo cliente não identificam o IP.
    const ip = req.socket.remoteAddress;
    if (!ip) throw new Error("IP de origem indisponível");
    // A contagem fica no banco para ser compartilhada pelas instâncias da Lambda.
    const espera = await tx(req, async (db, loja) => {
      async function consumir(chave: string, max: number) {
        // A chave inclui o grupo de rotas e o HMAC evita gravar IPs e e-mails em texto puro.
        const hash = createHmac("sha256", segredo).update(grupo + ":" + chave).digest("hex");
        // A função SQL recebe a janela de dez minutos em segundos e devolve o tempo restante para tentar de novo.
        return (await db.query("SELECT app.consumir_limite($1, 600, $2) AS espera", [hash, max])).rows[0].espera as number;
      }
      const porIp = await consumir("ip:" + ip, maxIp);
      if (porIp || !maxEmail || typeof req.body?.email !== "string") return porIp;
      return consumir(loja.barbearia_id + ":" + req.body.email.trim().toLowerCase(), maxEmail);
    });
    // A transação do contador já terminou. A tentativa conta mesmo se o login falhar depois.
    if (espera) {
      res.set("Retry-After", String(espera)).status(429).json({ erro: "Muitas tentativas. Aguarde antes de tentar novamente." });
      return;
    }
    next();
  };
}
