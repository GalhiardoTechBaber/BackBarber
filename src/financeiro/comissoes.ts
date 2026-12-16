import type { PoolClient } from "pg";
import { existente, inteiro, invalido } from "../http/validacao";
import { buscarProfissional, salvarTaxa } from "./repository";

export async function definirTaxa(
  db: PoolClient,
  pro: string,
  fuso: string,
  dados: Record<string, unknown>,
) {
  const taxa = dados.percentual,
    fixo = inteiro(dados.fixo_centavos, "valor fixo");
  if (
    typeof taxa !== "number" ||
    !Number.isFinite(taxa) ||
    taxa < 0 ||
    taxa > 100 ||
    !/^\d+(\.\d{1,2})?$/.test(String(taxa))
  )
    invalido("percentual");

  existente(await buscarProfissional(db, pro));
  return salvarTaxa(db, pro, fuso, taxa, fixo);
}

type Linha = {
  faturamento_centavos: string | number;
  comissao_centavos: string | number;
  fixo_centavos: number;
};
export function relatorioComissoes(registros: Linha[]) {
  const linhas = registros.map((r) => {
    // O pg retorna bigint como string. Converte os centavos para somar os valores do relatório.
    const faturamento_centavos = Number(r.faturamento_centavos),
      comissao_centavos = Number(r.comissao_centavos);
    return {
      ...r,
      faturamento_centavos,
      comissao_centavos,
      a_pagar_centavos: comissao_centavos + r.fixo_centavos,
    };
  });
  const totais = linhas.reduce(
    (t, r) => ({
      faturamento_centavos: t.faturamento_centavos + r.faturamento_centavos,
      comissao_centavos: t.comissao_centavos + r.comissao_centavos,
      a_pagar_centavos: t.a_pagar_centavos + r.a_pagar_centavos,
    }),
    { faturamento_centavos: 0, comissao_centavos: 0, a_pagar_centavos: 0 },
  );
  return {
    profissionais: linhas,
    totais: {
      ...totais,
      saldo_centavos: totais.faturamento_centavos - totais.a_pagar_centavos,
    },
  };
}
