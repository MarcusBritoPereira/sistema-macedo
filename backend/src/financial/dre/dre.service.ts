import { Injectable } from '@nestjs/common';
import { Prisma, StatusLancamento } from '@prisma/client';
import {
  LINHAS_DRE,
  LinhaDre,
  NAO_ALOCADO,
  definirLinha,
  valorNaLinha,
} from './alocacao-dre';
import { PrismaService } from '../../prisma/prisma.service';
import { GerarDreDto, DRERegime, DREGranularidade } from './dto/gerar-dre.dto';
import {
  startOfDay,
  endOfDay,
  format,
  addMonths,
  addQuarters,
  addYears,
  isBefore,
  isSameDay,
  getQuarter,
  parseISO,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { DREDetalhesDto } from './dto/dre-detalhes.dto';

type DreItem = {
  lancamentoId: string;
  tipo: string;
  valor: number;
  categoria: LinhaDre;
  subcategoria: string;
  data: Date;
  descricao: string;
  cliente: string | null;
  centroCusto: string | null;
};

/** Conciliado é um pagamento confirmado pelo banco; também entra no caixa. */
const STATUS_PAGOS: StatusLancamento[] = ['REALIZADO', 'CONCILIADO'];

const TOTAIS = [
  'receitaBruta',
  'deducoes',
  'receitaLiquida',
  'custosDiretos',
  'custosIndiretos',
  'lucroBruto',
  'despesasOperacionais',
  'outrasOperacionais',
  'resultadoOperacional',
  'resultadoFinanceiro',
  'resultadoAntesImpostos',
  'irpjCsll',
  'resultadoLiquido',
] as const;

/** Margem: total de cima sobre a base. */
const MARGENS: Record<string, (typeof TOTAIS)[number]> = {
  receitaLiquida: 'receitaBruta',
  lucroBruto: 'receitaLiquida',
  resultadoOperacional: 'receitaLiquida',
  resultadoLiquido: 'receitaLiquida',
};

@Injectable()
export class DreService {
  constructor(private prisma: PrismaService) {}

  private async obterIdsHierarquia(centroCustoId: string): Promise<string[]> {
    const ccs = await this.prisma.centroCusto.findMany({
      select: { id: true, parentId: true },
    });

    const filhos: string[] = [centroCustoId];
    const processar = (id: string) => {
      const directChildren = ccs.filter((c) => c.parentId === id);
      directChildren.forEach((child) => {
        filhos.push(child.id);
        processar(child.id);
      });
    };

    processar(centroCustoId);
    return filhos;
  }

  /** Fonte única do relatório e dos detalhes, para os dois sempre baterem. */
  private async carregarItens(filtro: {
    regime: DRERegime;
    start: Date;
    end: Date;
    centroCustoId?: string;
    contaBancariaId?: string;
  }): Promise<DreItem[]> {
    const caixa = filtro.regime === DRERegime.CAIXA;
    const periodo = { gte: filtro.start, lte: filtro.end };
    const centros = filtro.centroCustoId
      ? { in: await this.obterIdsHierarquia(filtro.centroCustoId) }
      : undefined;

    // Lançamentos criados na conciliação não guardam a conta; ela vem do extrato.
    const daConta: Prisma.LancamentoFinanceiroWhereInput =
      filtro.contaBancariaId
        ? {
            OR: [
              { contaBancariaId: filtro.contaBancariaId },
              {
                contaBancariaId: null,
                conciliacoes: {
                  some: {
                    extratoBancario: {
                      importacao: { contaBancariaId: filtro.contaBancariaId },
                    },
                  },
                },
              },
            ],
          }
        : {};

    const lancamentos = await this.prisma.lancamentoFinanceiro.findMany({
      where: {
        ...daConta,
        ...(caixa
          ? {
              AND: {
                OR: [
                  {
                    status: { in: STATUS_PAGOS },
                    recebimentos: { none: {} },
                    dataPagamento: periodo,
                  },
                  // Recebimento parcial: cada parcela conta na data em que entrou.
                  {
                    status: { not: 'CANCELADO' },
                    recebimentos: { some: { dataRecebimento: periodo } },
                  },
                ],
              },
            }
          : { status: { not: 'CANCELADO' }, dataCompetencia: periodo }),
      },
      include: {
        categoria: true,
        cliente: true,
        centroCusto: true,
        recebimentos: true,
        rateios: { include: { categoriaFinanceira: true, centroCusto: true } },
      },
    });

    const itens: DreItem[] = [];
    for (const l of lancamentos) {
      const parcelas =
        caixa && l.recebimentos.length > 0
          ? l.recebimentos
              .filter(
                (r) =>
                  r.dataRecebimento >= filtro.start &&
                  r.dataRecebimento <= filtro.end,
              )
              .map((r) => ({ valor: Number(r.valor), data: r.dataRecebimento }))
          : [
              {
                valor: Number(l.valor),
                data: (caixa ? l.dataPagamento : l.dataCompetencia)!,
              },
            ];

      const partes =
        l.rateios.length > 0
          ? l.rateios.map((r) => ({
              valor: Number(r.valor),
              centroCustoId: r.centroCustoId,
              centroCusto: r.centroCusto?.nome,
              categoria: definirLinha(r.alocacaoDre, r.categoriaFinanceira),
              subcategoria:
                r.subcategoria || r.categoriaFinanceira?.nome || 'Outros',
            }))
          : [
              {
                valor: Number(l.valor),
                centroCustoId: l.centroCustoId,
                centroCusto: l.centroCusto?.nome,
                categoria: definirLinha(l.alocacaoDre, l.categoria),
                subcategoria: l.categoria?.nome || 'Não categorizado',
              },
            ];

      for (const parcela of parcelas) {
        const proporcao = Number(l.valor) ? parcela.valor / Number(l.valor) : 0;
        for (const parte of partes) {
          if (
            centros &&
            !(parte.centroCustoId && centros.in.includes(parte.centroCustoId))
          )
            continue;
          itens.push({
            lancamentoId: l.id,
            tipo: l.tipo,
            valor: valorNaLinha(
              parte.categoria,
              l.tipo,
              parte.valor * proporcao,
            ),
            categoria: parte.categoria,
            subcategoria: parte.subcategoria,
            data: parcela.data,
            descricao: l.descricao,
            cliente: l.cliente?.nomeFantasia || l.cliente?.razaoSocial || null,
            centroCusto: parte.centroCusto || null,
          });
        }
      }
    }
    return itens;
  }

  async gerar(dto: GerarDreDto) {
    const cacheKey = this.getCacheKey('principal', dto);
    const cached = await (this.prisma as any).dreCache.findUnique({
      where: { chave: cacheKey },
    });
    if (cached) {
      return cached.payload;
    }

    const {
      regime,
      dataInicio,
      dataFim,
      granularidade,
      centroCustoId,
      contaBancariaId,
    } = dto;
    console.time(`DRE_Generation:${regime}:${granularidade}`);
    console.log(
      `[DRE] Iniciando geração: ${regime} ${granularidade} [${dataInicio} - ${dataFim}]`,
    );

    const start = startOfDay(parseISO(dataInicio));
    const end = endOfDay(parseISO(dataFim));
    const normalizedData = await this.carregarItens({
      regime,
      start,
      end,
      centroCustoId,
      contaBancariaId,
    });

    const periodos = this.getPeriodKeys(start, end, granularidade);
    const result = this.initializeResultStructure(periodos, dto);

    for (const item of normalizedData) {
      const pKey = this.getPeriodKey(item.data, granularidade);
      const cat = item.categoria;

      if (cat === NAO_ALOCADO) {
        if (item.tipo === 'RECEITA')
          result.naoClassificado.receitas += item.valor;
        else result.naoClassificado.despesas += item.valor;
      }

      result.data[cat].periodos[pKey] =
        (result.data[cat].periodos[pKey] || 0) + item.valor;
      result.data[cat].total += item.valor;
      result.data[cat].detalhes.quantidade_lancamentos += 1;

      if (!result.data[cat].subcategorias[item.subcategoria]) {
        result.data[cat].subcategorias[item.subcategoria] = {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        };
      }
      result.data[cat].subcategorias[item.subcategoria].periodos[pKey] +=
        item.valor;
      result.data[cat].subcategorias[item.subcategoria].total += item.valor;
    }

    const final = this.calculateFinalDRE(result, periodos);

    await (this.prisma as any).dreCache.upsert({
      where: { chave: cacheKey },
      update: { payload: final },
      create: { chave: cacheKey, payload: final },
    });

    return final;
  }

  async obterDetalhesDRE(dto: DREDetalhesDto) {
    const cacheKey = this.getCacheKey('detalhes', dto);
    const cached = await (this.prisma as any).dreCache.findUnique({
      where: { chave: cacheKey },
    });
    if (cached) {
      return cached.payload;
    }

    const itens = await this.carregarItens({
      regime: dto.regime,
      start: startOfDay(parseISO(dto.dataInicio)),
      end: endOfDay(parseISO(dto.dataFim)),
      centroCustoId: dto.centroCustoId,
      contaBancariaId: dto.contaBancariaId,
    });

    const detalhes = itens
      .filter(
        (item) =>
          item.categoria === dto.categoria &&
          (!dto.subcategoria || item.subcategoria === dto.subcategoria),
      )
      .sort((x, y) => x.data.getTime() - y.data.getTime())
      .map((item) => ({
        id: item.lancamentoId,
        tipo: item.tipo,
        data: item.data,
        descricao: item.descricao,
        valor: item.valor,
        cliente: item.cliente,
        centro_custo: item.centroCusto,
      }));

    const detalhesFinais = detalhes;

    await (this.prisma as any).dreCache.upsert({
      where: { chave: cacheKey },
      update: { payload: detalhesFinais },
      create: { chave: cacheKey, payload: detalhesFinais },
    });

    return detalhesFinais;
  }

  async invalidarCacheDRE() {
    await (this.prisma as any).dreCache.deleteMany({});
  }

  private getCacheKey(prefix: string, dto: Record<string, any>): string {
    return `${prefix}:${JSON.stringify(dto)}`;
  }

  private getPeriodKeys(
    start: Date,
    end: Date,
    gran: DREGranularidade,
  ): string[] {
    const keys: string[] = [];
    // Parte do início do período: do dia 15 ao dia 10, somar meses pularia o último.
    let current =
      gran === DREGranularidade.MENSAL
        ? startOfMonth(start)
        : gran === DREGranularidade.TRIMESTRAL
          ? startOfQuarter(start)
          : startOfYear(start);

    while (isBefore(current, end) || isSameDay(current, end)) {
      keys.push(this.getPeriodKey(current, gran));
      if (gran === DREGranularidade.MENSAL) current = addMonths(current, 1);
      else if (gran === DREGranularidade.TRIMESTRAL)
        current = addQuarters(current, 1);
      else current = addYears(current, 1);
    }
    return Array.from(new Set(keys));
  }

  private getPeriodKey(date: Date, gran: DREGranularidade): string {
    const d = new Date(date);
    if (gran === DREGranularidade.MENSAL)
      return format(d, 'MMM/yy', { locale: ptBR });
    if (gran === DREGranularidade.TRIMESTRAL)
      return `Q${getQuarter(d)}/${format(d, 'yy')}`;
    return format(d, 'yyyy');
  }

  private initializeResultStructure(periodos: string[], dto: GerarDreDto) {
    const data: any = {};
    for (const cat of LINHAS_DRE) {
      data[cat] = {
        total: 0,
        periodos: this.initializePeriodValues(periodos),
        subcategorias: {},
        detalhes: {
          url: `/dre/detalhes?categoria=${encodeURIComponent(cat)}&inicio=${dto.dataInicio}&fim=${dto.dataFim}&regime=${dto.regime}`,
          quantidade_lancamentos: 0,
        },
      };
    }

    return {
      periodos,
      data,
      // Sem alocação não entra em nenhuma linha do resultado; a tela avisa quanto ficou de fora.
      naoClassificado: { receitas: 0, despesas: 0 },
      totais: this.initializeTotals(TOTAIS, periodos),
      margens: this.initializeTotals(Object.keys(MARGENS), periodos),
    };
  }

  private initializeTotals(chaves: readonly string[], periodos: string[]) {
    return Object.fromEntries(
      chaves.map((chave) => [
        chave,
        { total: 0, periodos: this.initializePeriodValues(periodos) },
      ]),
    );
  }

  private initializePeriodValues(periodos: string[]) {
    const obj: any = {};
    for (const p of periodos) obj[p] = 0;
    return obj;
  }

  private calculateFinalDRE(result: any, periodos: string[]) {
    const { totais, margens } = result;
    for (const p of periodos) {
      const soma = (...linhas: LinhaDre[]) =>
        linhas.reduce((t, l) => t + Number(result.data[l].periodos[p]), 0);
      const t = {} as Record<(typeof TOTAIS)[number], number>;

      t.receitaBruta = soma('RECEITA_BRUTA_OBRAS', 'RECEITA_BRUTA_PROJETOS');
      t.deducoes = soma('DEDUCOES_RECEITA');
      t.receitaLiquida = t.receitaBruta - t.deducoes;
      t.custosDiretos = soma(
        'CUSTO_DIRETO_MATERIAIS',
        'CUSTO_DIRETO_MAO_DE_OBRA',
        'CUSTO_DIRETO_TERCEIRIZADOS',
        'CUSTO_DIRETO_EQUIPAMENTOS',
        'CUSTOS_A_DETALHAR',
      );
      t.custosIndiretos = soma(
        'CUSTO_INDIRETO_OBRA',
        'CUSTO_INDIRETO_TERCEIRIZADOS',
      );
      t.lucroBruto = t.receitaLiquida - t.custosDiretos - t.custosIndiretos;
      t.despesasOperacionais = soma(
        'DESPESAS_ADMINISTRATIVAS',
        'DESPESAS_COMERCIAIS',
        'DESPESAS_A_DETALHAR',
      );
      t.outrasOperacionais =
        soma('OUTRAS_RECEITAS_OPERACIONAIS') -
        soma('OUTRAS_DESPESAS_OPERACIONAIS');
      t.resultadoOperacional =
        t.lucroBruto - t.despesasOperacionais + t.outrasOperacionais;
      t.resultadoFinanceiro =
        soma('RECEITAS_FINANCEIRAS') - soma('DESPESAS_FINANCEIRAS');
      t.resultadoAntesImpostos = t.resultadoOperacional + t.resultadoFinanceiro;
      t.irpjCsll = soma('IRPJ_CSLL');
      t.resultadoLiquido = t.resultadoAntesImpostos - t.irpjCsll;

      for (const chave of TOTAIS) {
        totais[chave].periodos[p] = t[chave];
        totais[chave].total += t[chave];
      }
    }

    // A margem do período inteiro é total sobre total; a média dos meses distorce.
    const percentual = (valor: number, base: number) =>
      base > 0 ? (valor / base) * 100 : 0;
    for (const [chave, base] of Object.entries(MARGENS)) {
      margens[chave].total = percentual(
        totais[chave].total,
        totais[base].total,
      );
      for (const p of periodos) {
        margens[chave].periodos[p] = percentual(
          totais[chave].periodos[p],
          totais[base].periodos[p],
        );
      }
    }

    console.log(`[DRE] Finalizando: ${periodos.length} períodos calculados`);
    console.timeEnd(
      `DRE_Generation:${result.regime || ''}:${result.granularidade || ''}`,
    );
    return result;
  }
}
