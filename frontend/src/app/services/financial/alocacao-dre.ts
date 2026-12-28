export interface OpcaoAlocacaoDre {
  value: string;
  label: string;
}

/** Linhas do DRE que podem ser escolhidas num lançamento ou como padrão da categoria. */
export const ALOCACOES_DRE: OpcaoAlocacaoDre[] = [
  { value: 'RECEITA_BRUTA_OBRAS', label: 'Receita bruta – Obras' },
  { value: 'RECEITA_BRUTA_PROJETOS', label: 'Receita bruta – Projetos' },
  { value: 'DEDUCOES_RECEITA', label: 'Deduções da receita' },
  { value: 'CUSTO_DIRETO_MATERIAIS', label: 'Custos diretos – Materiais' },
  { value: 'CUSTO_DIRETO_MAO_DE_OBRA', label: 'Custos diretos – Mão de obra' },
  { value: 'CUSTO_DIRETO_TERCEIRIZADOS', label: 'Custos diretos – Serviços terceirizados' },
  { value: 'CUSTO_DIRETO_EQUIPAMENTOS', label: 'Custos diretos – Equipamentos e locações' },
  { value: 'CUSTO_INDIRETO_OBRA', label: 'Custos indiretos de obra' },
  { value: 'CUSTO_INDIRETO_TERCEIRIZADOS', label: 'Custos indiretos de obra – Serviços terceirizados' },
  { value: 'DESPESAS_ADMINISTRATIVAS', label: 'Despesas administrativas' },
  { value: 'DESPESAS_COMERCIAIS', label: 'Despesas comerciais' },
  { value: 'RECEITAS_FINANCEIRAS', label: 'Receitas financeiras' },
  { value: 'DESPESAS_FINANCEIRAS', label: 'Despesas financeiras' },
  { value: 'OUTRAS_RECEITAS_OPERACIONAIS', label: 'Outras receitas operacionais' },
  { value: 'OUTRAS_DESPESAS_OPERACIONAIS', label: 'Outras despesas operacionais' },
  { value: 'IRPJ_CSLL', label: 'IRPJ e CSLL' },
  { value: 'FORA_DRE', label: 'Movimentações fora da DRE' },
];

const OUTRAS_LINHAS: Record<string, string> = {
  CUSTOS_A_DETALHAR: 'Custos a detalhar (classificação antiga)',
  DESPESAS_A_DETALHAR: 'Despesas a detalhar (classificação antiga)',
  NAO_ALOCADO: 'Sem alocação na DRE',
};

export function rotuloAlocacaoDre(value?: string | null): string {
  if (!value) return '';
  return ALOCACOES_DRE.find((o) => o.value === value)?.label || OUTRAS_LINHAS[value] || value;
}

export interface LinhaRelatorioDre {
  tipo: 'grupo' | 'total';
  titulo: string;
  /** Chave em `totais`. */
  total: string;
  /** Linhas de `data` que formam o grupo. */
  itens?: string[];
  /** Nome da margem mostrada abaixo do total, com a mesma chave em `margens`. */
  margem?: string;
}

export const RELATORIO_DRE: LinhaRelatorioDre[] = [
  { tipo: 'grupo', titulo: 'Receita bruta', total: 'receitaBruta', itens: ['RECEITA_BRUTA_OBRAS', 'RECEITA_BRUTA_PROJETOS'] },
  { tipo: 'grupo', titulo: '(–) Deduções da receita', total: 'deducoes', itens: ['DEDUCOES_RECEITA'] },
  { tipo: 'total', titulo: '(=) Receita líquida', total: 'receitaLiquida', margem: 'Receita líquida sobre a bruta' },
  {
    tipo: 'grupo', titulo: '(–) Custos diretos', total: 'custosDiretos',
    itens: ['CUSTO_DIRETO_MATERIAIS', 'CUSTO_DIRETO_MAO_DE_OBRA', 'CUSTO_DIRETO_TERCEIRIZADOS', 'CUSTO_DIRETO_EQUIPAMENTOS', 'CUSTOS_A_DETALHAR'],
  },
  { tipo: 'grupo', titulo: '(–) Custos indiretos de obra', total: 'custosIndiretos', itens: ['CUSTO_INDIRETO_OBRA', 'CUSTO_INDIRETO_TERCEIRIZADOS'] },
  { tipo: 'total', titulo: '(=) Lucro bruto', total: 'lucroBruto', margem: 'Margem bruta' },
  { tipo: 'grupo', titulo: '(–) Despesas operacionais', total: 'despesasOperacionais', itens: ['DESPESAS_ADMINISTRATIVAS', 'DESPESAS_COMERCIAIS', 'DESPESAS_A_DETALHAR'] },
  { tipo: 'grupo', titulo: '(+/–) Outras receitas e despesas operacionais', total: 'outrasOperacionais', itens: ['OUTRAS_RECEITAS_OPERACIONAIS', 'OUTRAS_DESPESAS_OPERACIONAIS'] },
  { tipo: 'total', titulo: '(=) Resultado operacional', total: 'resultadoOperacional', margem: 'Margem operacional' },
  { tipo: 'grupo', titulo: '(+/–) Resultado financeiro', total: 'resultadoFinanceiro', itens: ['RECEITAS_FINANCEIRAS', 'DESPESAS_FINANCEIRAS'] },
  { tipo: 'total', titulo: '(=) Resultado antes do IRPJ e da CSLL', total: 'resultadoAntesImpostos' },
  { tipo: 'grupo', titulo: '(–) IRPJ e CSLL', total: 'irpjCsll', itens: ['IRPJ_CSLL'] },
  { tipo: 'total', titulo: '(=) Resultado líquido', total: 'resultadoLiquido', margem: 'Margem líquida' },
];
