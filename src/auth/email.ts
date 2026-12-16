import { randomBytes, createHash } from "node:crypto";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import type { Request } from "express";
import { ErroHttp } from "./equipe";

export const novoToken = () => randomBytes(32).toString("hex");
export const digest = (token: string) => createHash("sha256").update(token).digest("hex");
let ses: SESv2Client | undefined;

export function remetente() {
  if (!process.env.EMAIL_FROM)
    throw new ErroHttp(503, "O envio de e-mail ainda não está configurado.");
  return process.env.EMAIL_FROM;
}

export async function enviarLink(req: Request, destino: string, token: string, verificar: boolean, tipo: "cliente" | "equipe" = "cliente") {
  // O middleware da API já conferiu a origem e o domínio da loja.
  const base = new URL(req.get("origin")!);
  const caminhoReset = process.env.RESET_BASE_URL
    ? new URL(process.env.RESET_BASE_URL).pathname
    : "/estacao11/recuperar-senha/nova";
  base.pathname = verificar ? "/estacao11/confirmar-email" : caminhoReset;
  base.hash = new URLSearchParams({ token, tipo, dominio: String(req.params.dominio) }).toString();
  const assunto = verificar ? "Confirme seu e-mail na barbearia" : "Redefina sua senha na barbearia";
  const mensagem = (verificar
    ? "Para confirmar seu cadastro e definir sua senha, abra o link em até 30 minutos."
    : "Para escolher uma nova senha, abra o link em até 15 minutos.")
    + "\nSe você não solicitou isso, ignore esta mensagem.\n\n" + base.href;
  try {
    if (process.env.SMTP_URL) {
      await require("nodemailer").createTransport(process.env.SMTP_URL).sendMail({
        from: remetente(), to: destino, subject: assunto, text: mensagem,
      });
    } else {
      ses ??= new SESv2Client({});
      await ses.send(new SendEmailCommand({
        FromEmailAddress: remetente(), Destination: { ToAddresses: [destino] },
        Content: { Simple: { Subject: { Data: assunto, Charset: "UTF-8" },
          Body: { Text: { Data: mensagem, Charset: "UTF-8" } } } },
      }));
    }
  } catch {
    // A resposta pública é idêntica para endereços cadastrados e desconhecidos.
    console.error("Falha na entrega do e-mail de autenticação.");
  }
}
