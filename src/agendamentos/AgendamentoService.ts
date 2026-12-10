import { ErroHttp } from "../auth/equipe";
import type { AgendamentoRepository } from "./AgendamentoRepository";

export function uuid(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(valor);
}
export function selecao(pro: unknown, ids: unknown) {
  // Exige IDs válidos e uma lista sem duplicatas para preservar a seleção dos serviços.
  if (!uuid(pro) || !Array.isArray(ids) || !ids.length || ids.length>50 ||
      !ids.every(uuid) || new Set(ids.map(id=>id.toLowerCase())).size!==ids.length)
    throw new ErroHttp(400,"Selecione os serviços e um profissional.");
  return {pro,ids};
}
export function diaValido(dia: unknown) {
  // A comparação após converter para ISO rejeita datas que o Date pode normalizar, como 30 de fevereiro.
  if (typeof dia!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia) ||
      !Number.isFinite(Date.parse(dia)) || new Date(dia).toISOString().slice(0,10)!==dia)
    throw new ErroHttp(400,"Data inválida.");
  return dia;
}
export class AgendamentoService {
  constructor(private repo: AgendamentoRepository) {}
  criar(cliente: string, body: Record<string, unknown>) {
    const { pro, ids } = selecao(body.profissionalId, body.servicoIds);
    // O dia da agenda é local à loja. O início da reserva é um instante em UTC, indicado pelo Z.
    if (typeof body.inicio !== "string" || !body.inicio.endsWith("Z") || !Number.isFinite(Date.parse(body.inicio)))
      throw new ErroHttp(400, "Confira o horário UTC.");
    return this.repo.reservar(cliente, pro, new Date(body.inicio), ids);
  }
}
