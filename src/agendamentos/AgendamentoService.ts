import { ErroHttp } from "../http/ErroHttp";
import { existente } from "../http/validacao";
import type { AgendamentoRepository } from "./AgendamentoRepository";
import { dadosReserva, contato } from "./validacao";

type Acesso =
  { cliente: string; profissional: null } | { cliente: null; profissional: string | null };
export class AgendamentoService {
  constructor(private repo: AgendamentoRepository) {}
  criar(cliente: string, body: Record<string, unknown>) {
    const { pro, ids, inicio } = dadosReserva(body);
    return this.repo.reservar(cliente, pro, inicio, ids);
  }
  async criarComContato(body: Record<string, unknown>) {
    const { nome, telefone, endereco } = contato(body);
    const cliente = await this.repo.cadastrarCliente(nome, telefone, endereco);
    return this.criar(cliente, body);
  }
  async alterar(
    reserva: string,
    acesso: Acesso,
    acao: "cancelar" | "concluir" | "reagendar",
    body: Record<string, unknown>,
  ) {
    const { cliente, profissional } = acesso;
    // FOR UPDATE mantém a reserva travada até o final da transação.
    const antiga = existente(await this.repo.buscarParaAlterar(reserva, cliente, profissional));
    if (antiga.status !== "confirmado" || (cliente && new Date(antiga.inicio) <= new Date()))
      throw new ErroHttp(409, "Esta reserva já não pode ser alterada.");
    const status = acao === "concluir" ? "concluido" : "cancelado";
    await this.repo.alterarStatus(antiga.id, status);
    if (acao !== "reagendar") return { id: antiga.id, status };
    // Se o novo horário falhar, o rollback restaura a reserva anterior.
    if (profissional && body.profissionalId !== profissional)
      throw new ErroHttp(403, "Acesso negado.");
    return this.criar(cliente ?? antiga.cliente_id, body);
  }
  async registrarPagamento(reserva: string, pago: boolean) {
    const resultado = await this.repo.pagamento(reserva, pago);
    if (!resultado) throw new ErroHttp(409, "Selecione um atendimento concluído.");
    return resultado;
  }
}
