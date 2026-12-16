import type { Request } from "express";

// Express infere apenas os parâmetros da rota atual. O domínio vem do router pai via mergeParams.
export function dominioDaLoja(req: Request) {
  return String(req.params.dominio);
}
