import { invalido } from "../http/validacao";

// Valida a escala semanal e rejeita intervalos sobrepostos para o mesmo dia.
export function grade(valor: unknown) {
  if (!Array.isArray(valor) || valor.length > 100) return invalido("horários");
  const formato = /^([01]\d|2[0-3]):[0-5]\d(:00)?$/;
  const horarios = valor
    .map((h) => {
      if (
        !h ||
        !Number.isInteger(h.dia_semana) ||
        h.dia_semana < 1 ||
        h.dia_semana > 7 ||
        typeof h.inicio !== "string" ||
        typeof h.fim !== "string" ||
        !formato.test(h.inicio) ||
        !formato.test(h.fim) ||
        h.fim.slice(0, 5) <= h.inicio.slice(0, 5)
      )
        return invalido("horários");
      return {
        dia_semana: h.dia_semana as number,
        inicio: h.inicio.slice(0, 5) as string,
        fim: h.fim.slice(0, 5) as string,
      };
    })
    .sort((a, b) => a.dia_semana - b.dia_semana || a.inicio.localeCompare(b.inicio));
  if (
    horarios.some(
      (h, i) =>
        i > 0 && horarios[i - 1].dia_semana === h.dia_semana && horarios[i - 1].fim > h.inicio,
    )
  )
    return invalido("intervalos sobrepostos");
  return horarios;
}

export type Grade = ReturnType<typeof grade>;
