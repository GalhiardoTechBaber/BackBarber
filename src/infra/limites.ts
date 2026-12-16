import { createHmac } from "node:crypto";
import type { PoolClient } from "pg";

type Tentativa = { ip: string; email?: unknown; barbeariaId: string };
type Limite = { segredo: string; grupo: string; maxIp: number; maxEmail?: number };

export async function consumirLimite(
  db: PoolClient,
  { ip, email, barbeariaId }: Tentativa,
  { segredo, grupo, maxIp, maxEmail }: Limite,
) {
  async function consumir(chave: string, max: number) {
    // A chave inclui o grupo de rotas e o HMAC evita gravar IPs e e-mails em texto puro.
    const hash = createHmac("sha256", segredo)
      .update(grupo + ":" + chave)
      .digest("hex");
    // A função SQL recebe a janela de dez minutos em segundos e devolve o tempo restante para tentar de novo.
    return (await db.query("SELECT app.consumir_limite($1, 600, $2) AS espera", [hash, max]))
      .rows[0].espera as number;
  }
  const porIp = await consumir("ip:" + ip, maxIp);
  if (porIp || !maxEmail || typeof email !== "string") return porIp;
  return consumir(barbeariaId + ":" + email.trim().toLowerCase(), maxEmail);
}
