export interface DREPeriodo {
  [key: string]: number;
}

export interface DRESubcategoria {
  total: number;
  periodos: DREPeriodo;
}

export interface DRECategoria {
  total: number;
  periodos: DREPeriodo;
  detalhes?: { quantidade_lancamentos: number };
  subcategorias: {
    [key: string]: DRESubcategoria;
  };
}

export interface DREResult {
  naoClassificado?: { receitas: number; despesas: number };
  periodos: string[];
  data: {
    [key: string]: DRECategoria;
  };
  totais: {
    [key: string]: {
      total: number;
      periodos: DREPeriodo;
    };
  };
  margens: {
    [key: string]: {
      total: number;
      periodos: DREPeriodo;
    };
  };
  recorrente: {
    total: number;
    periodos: DREPeriodo;
  };
}

export interface DREParams {
  regime: 'caixa' | 'competencia';
  dataInicio: string;
  dataFim: string;
  granularidade: 'mensal' | 'trimestral' | 'anual';
  incluirRateios?: boolean;
  centroCustoId?: string;
  contaBancariaId?: string;
}
