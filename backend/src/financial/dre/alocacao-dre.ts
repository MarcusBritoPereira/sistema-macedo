import { AlocacaoDRE } from '@prisma/client';

/** Linhas do relatório que não são alocações escolhidas pelo usuário. */
export const CUSTOS_A_DETALHAR = 'CUSTOS_A_DETALHAR';
export const DESPESAS_A_DETALHAR = 'DESPESAS_A_DETALHAR';
export const NAO_ALOCADO = 'NAO_ALOCADO';

export type LinhaDre =
  | AlocacaoDRE
  | typeof CUSTOS_A_DETALHAR
  | typeof DESPESAS_A_DETALHAR
  | typeof NAO_ALOCADO;

export const LINHAS_DRE: LinhaDre[] = [
  ...Object.values(AlocacaoDRE),
  CUSTOS_A_DETALHAR,
  DESPESAS_A_DETALHAR,
  NAO_ALOCADO,
];

/** Linhas em que entrada de dinheiro soma; nas demais, ela é estorno e abate. */
const LINHAS_DE_ENTRADA: LinhaDre[] = [
  AlocacaoDRE.RECEITA_BRUTA_OBRAS,
  AlocacaoDRE.RECEITA_BRUTA_PROJETOS,
  AlocacaoDRE.RECEITAS_FINANCEIRAS,
  AlocacaoDRE.OUTRAS_RECEITAS_OPERACIONAIS,
  AlocacaoDRE.FORA_DRE,
];

/** Classificações antigas sem equivalente direto continuam no mesmo subtotal. */
const LEGADO: Record<string, LinhaDre> = {
  CUSTO_SERVICOS_PRESTADOS: CUSTOS_A_DETALHAR,
  DESPESA_ESTRUTURAL: DESPESAS_A_DETALHAR,
  DESPESA_SOCIOS: DESPESAS_A_DETALHAR,
};

export function ehAlocacaoDre(valor: unknown): valor is AlocacaoDRE {
  return Object.values(AlocacaoDRE).includes(valor as AlocacaoDRE);
}

/** A escolha do lançamento vale mais que o padrão da categoria. */
export function definirLinha(
  escolhida?: AlocacaoDRE | null,
  categoria?: {
    alocacaoDre?: AlocacaoDRE | null;
    classificacao?: string | null;
  } | null,
): LinhaDre {
  return (
    escolhida ||
    categoria?.alocacaoDre ||
    LEGADO[categoria?.classificacao || ''] ||
    NAO_ALOCADO
  );
}

export function valorNaLinha(linha: LinhaDre, tipo: string, valor: number) {
  if (linha === NAO_ALOCADO) return valor;
  const entrada = LINHAS_DE_ENTRADA.includes(linha);
  return entrada === (tipo === 'RECEITA') ? valor : -valor;
}
