import { ErroHttp } from "../auth/equipe";
import type { AgendamentoRepository } from "./AgendamentoRepository";

export function uuid(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(valor);
}
export function selecao(pro: unknown, ids: unknown) {
  if (!uuid(pro) || !Array.isArray(ids) || !ids.length || ids.length>50 ||
      !ids.every(uuid) || new Set(ids.map(id=>id.toLowerCase())).size!==ids.length)
    throw new ErroHttp(400,"Selecione os serviços e um profissional.");
  return {pro,ids};
}
export function diaValido(dia: unknown) {
  if (typeof dia!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia) ||
      !Number.isFinite(Date.parse(dia)) || new Date(dia).toISOString().slice(0,10)!==dia)
    throw new ErroHttp(400,"Data inválida.");
  return dia;
}
export class AgendamentoService {
  constructor(private repo: AgendamentoRepository) {}
  criar(body: Record<string,unknown>) {
    const {pro,ids}=selecao(body.profissionalId,body.servicoIds);
    const nome=typeof body.nome==="string" ? body.nome.trim() : "";
    const telefone=typeof body.telefone==="string" ? body.telefone.trim() : "";
    const inicio=typeof body.inicio==="string" ? new Date(body.inicio) : new Date(NaN);
    if (!nome || nome.length>120 || !/^[+\d ()-]{8,24}$/.test(telefone) ||
        !/^\d{8,15}$/.test(telefone.replace(/\D/g, "")) ||
        !Number.isFinite(inicio.getTime()) || !String(body.inicio).endsWith("Z"))
      throw new ErroHttp(400,"Confira o nome, telefone e horário.");
    const email = typeof body.email==="string" ? body.email.trim().toLowerCase() : null;
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254)) throw new ErroHttp(400,"Confira o e-mail.");
    return this.repo.reservar(nome,telefone,pro,inicio,ids,email);
  }
}
