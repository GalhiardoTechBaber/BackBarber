import { randomBytes, scrypt, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";
import { ErroHttp } from "./equipe";
const derivar = promisify(scrypt);
export async function criarHash(senha: unknown) {
  if (typeof senha !== "string" || senha.length < 12 || senha.length > 256)
    throw new ErroHttp(400, "Use uma senha de 12 a 256 caracteres.");
  const salt = randomBytes(16).toString("hex");
  return [
    "scrypt",
    salt,
    ((await derivar(senha, salt, 64)) as Buffer).toString("hex"),
  ].join("$");
}
export async function conferirSenha(senha: unknown, hash?: string) {
  if (typeof senha !== "string" || !senha || senha.length > 256) return false;
  const [formato, salt, hex] = (hash || "").split("$");
  const calculado = (await derivar(
    senha,
    salt || "conta-inexistente",
    64,
  )) as Buffer;
  const esperado = Buffer.from(hex || "", "hex");
  return (
    formato === "scrypt" &&
    esperado.length === 64 &&
    timingSafeEqual(esperado, calculado)
  );
}
export function versaoSenha(hash: string, segredo: string) {
  return createHmac("sha256", segredo).update(hash).digest("hex");
}
