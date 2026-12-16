import { uuid, texto, email } from "../http/validacao";
import { ErroHttp } from "../http/ErroHttp";

export function selecao(pro: unknown, ids: unknown) {
  // Exige IDs válidos e uma lista sem duplicatas para preservar a seleção dos serviços.
  if (
    !uuid(pro) ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 50 ||
    !ids.every(uuid) ||
    new Set(ids.map((id) => id.toLowerCase())).size !== ids.length
  )
    throw new ErroHttp(400, "Selecione os serviços e um profissional.");
  return { pro, ids };
}

export function contato(b: Record<string, unknown>) {
  const nome = texto(b.nome, "nome", 120),
    endereco = b.email ? email(b.email) : null,
    telefone = b.telefone ? texto(b.telefone, "telefone", 24) : null;
  if (!endereco && !telefone) throw new ErroHttp(400, "Informe telefone ou e-mail.");

  return { nome, telefone, endereco };
}

export function dadosReserva(body: Record<string, unknown>) {
  const { pro, ids } = selecao(body.profissionalId, body.servicoIds);
  // O dia da agenda é local à loja. O início da reserva é um instante em UTC, indicado pelo Z.
  if (
    typeof body.inicio !== "string" ||
    !body.inicio.endsWith("Z") ||
    !Number.isFinite(Date.parse(body.inicio))
  )
    throw new ErroHttp(400, "Confira o horário UTC.");
  return { pro, ids, inicio: new Date(body.inicio) };
}
