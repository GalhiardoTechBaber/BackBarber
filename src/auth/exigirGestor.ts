import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import type { Pool } from "pg";

const ISSUER = "barbearia-auth";
const AUDIENCE = "barbearia-api";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(valor: unknown): valor is string {
  return typeof valor === "string" && UUID.test(valor);
}

export function exigirGestor(db: Pool, segredo: string): RequestHandler {
  return async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) {
      res.status(401).json({ erro: "Envie o token Bearer." });
      return;
    }

    let claims;
    try {
      claims = jwt.verify(token, segredo, {
        algorithms: ["HS256"],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
    } catch {
      res.status(401).json({ erro: "Token inválido ou expirado." });
      return;
    }

    if (
      typeof claims === "string" ||
      !ehUuid(claims.sub) ||
      !ehUuid(claims.barbearia_id) ||
      typeof claims.exp !== "number"
    ) {
      res.status(401).json({ erro: "Token incompleto." });
      return;
    }

    const vinculo = await db.query(
      "SELECT 1 FROM vinculos WHERE usuario_id = $1 AND barbearia_id = $2 AND papel = 'gestor'",
      [claims.sub, claims.barbearia_id],
    );

    if (!vinculo.rowCount) {
      res.status(403).json({ erro: "Sem permissão para gerenciar esta agenda." });
      return;
    }

    res.locals.barbeariaId = claims.barbearia_id;
    next();
  };
}
