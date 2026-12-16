import { dominioDaLoja } from "../http/dominioDaLoja";
import type { Request, Response } from "express";
import { digest } from "./tokens";
import type { Perfil } from "./sessao";

// HttpOnly tira o token do alcance do JS. Secure exige HTTPS. SameSite=None permite o envio entre sites.
// Partitioned separa o cookie pelo site aberto. O prefixo __Host- vincula o cookie ao host da API.
const opcoes = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
  partitioned: true,
  path: "/",
};
function nomeCookie(req: Request, perfil: Perfil) {
  // Cookies de cliente e equipe podem coexistir, com nomes separados também por domínio da loja.
  return "__Host-barber-" + perfil + "-" + digest(dominioDaLoja(req).toLowerCase()).slice(0, 24);
}

export function cookieSessao(req: Request, perfil: Perfil) {
  const prefixo = nomeCookie(req, perfil) + "=";
  return (
    req
      .get("cookie")
      ?.split(";")
      .map((par) => par.trim())
      .find((par) => par.startsWith(prefixo))
      ?.slice(prefixo.length) || ""
  );
}

export function enviarCookie(req: Request, res: Response, perfil: Perfil, jwt: string) {
  res.cookie(nomeCookie(req, perfil), jwt, { ...opcoes, maxAge: 3600000 });
}

export function limparCookie(req: Request, res: Response, perfil: Perfil) {
  // O navegador expira o cookie com os mesmos atributos usados quando foi criado.
  res.clearCookie(nomeCookie(req, perfil), opcoes);
}
