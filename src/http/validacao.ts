import { ErroHttp } from "./ErroHttp";

export function uuid(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(valor);
}

export function diaValido(dia: unknown) {
  // A comparação após converter para ISO rejeita datas que o Date pode normalizar, como 30 de fevereiro.
  if (
    typeof dia !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dia) ||
    !Number.isFinite(Date.parse(dia)) ||
    new Date(dia).toISOString().slice(0, 10) !== dia
  )
    throw new ErroHttp(400, "Data inválida.");
  return dia;
}

export function invalido(campo: string): never {
  throw new ErroHttp(400, "Confira o campo " + campo + ".");
}

export function texto(v: unknown, campo: string, max = 200) {
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) return invalido(campo);
  return v.trim();
}

export function id(v: unknown) {
  if (!uuid(v)) return invalido("identificador");
  return v;
}

export function inteiro(v: unknown, campo: string, max = 2147483647) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > max) return invalido(campo);
  return v;
}

export function email(v: unknown) {
  const valor = texto(v, "e-mail", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) return invalido("e-mail");
  return valor;
}

export function instante(v: unknown) {
  if (typeof v !== "string" || !v.endsWith("Z") || !Number.isFinite(Date.parse(v)))
    return invalido("horário UTC");
  return new Date(v);
}

export function existente<T>(v: T | undefined): T {
  if (!v) throw new ErroHttp(404, "Registro não encontrado.");
  return v;
}

export function booleano(v: unknown) {
  if (typeof v !== "boolean") return invalido("ativo/pago");
  return v;
}
