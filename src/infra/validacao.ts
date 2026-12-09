import { ErroHttp } from "../auth/equipe";
import { uuid } from "../agendamentos/AgendamentoService";
export function invalido(campo: string): never {
  throw new ErroHttp(400, "Confira o campo " + campo + ".");
}
export function texto(v: unknown, campo: string, max = 200) {
  if (typeof v !== "string" || !v.trim() || v.trim().length > max)
    return invalido(campo);
  return v.trim();
}
export function id(v: unknown) {
  if (!uuid(v)) return invalido("identificador");
  return v;
}
export function inteiro(v: unknown, campo: string, max = 2147483647) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > max)
    return invalido(campo);
  return v;
}
export function email(v: unknown) {
  const valor = texto(v, "e-mail", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) return invalido("e-mail");
  return valor;
}
export function instante(v: unknown) {
  if (
    typeof v !== "string" ||
    !v.endsWith("Z") ||
    !Number.isFinite(Date.parse(v))
  )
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
