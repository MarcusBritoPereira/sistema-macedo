import { Injectable } from '@nestjs/common';
import { Prisma, ClassificacaoDRE, StatusLancamento } from '@prisma/client';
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
  categoria: ClassificacaoDRE;
  subcategoria: string;
  data: Date;
  descricao: string;
  cliente: string | null;
  centroCusto: string | null;
};

/** Conciliado é um pagamento confirmado pelo banco; também entra no caixa. */
const STATUS_PAGOS: StatusLancamento[] = ['REALIZADO', 'CONCILIADO'];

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
              categoria: this.classificar(
                r.categoriaFinanceira?.classificacao,
                r.categoria,
              ),
              subcategoria:
                r.subcategoria || r.categoriaFinanceira?.nome || 'Outros',
            }))
          : [
              {
                valor: Number(l.valor),
                centroCustoId: l.centroCustoId,
                centroCusto: l.centroCusto?.nome,
                categoria: this.classificar(l.categoria?.classificacao),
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
            valor: parte.valor * proporcao,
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

  /** Usa a primeira classificação válida, dando preferência à atual da categoria. */
  private classificar(...opcoes: (string | null | undefined)[]) {
    const validas = Object.values(ClassificacaoDRE) as string[];
    return (opcoes.find((o) => o && validas.includes(o)) ||
      'OUTROS') as ClassificacaoDRE;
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

      if (cat === 'OUTROS') {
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
    const categories = Object.values(ClassificacaoDRE);
    const data: any = {};
    for (const cat of categories) {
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
      // OUTROS não entra em nenhuma linha do resultado; a tela avisa quanto ficou de fora.
      naoClassificado: { receitas: 0, despesas: 0 },
      totais: {
        receitaBruta: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        impostosDeducoes: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        receitaLiquida: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        custoServicos: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        lucroBruto: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        despesasOperacionais: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        resultadoOperacional: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        despesasFinanceirasLiquidas: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        resultadoLiquido: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        investimentos: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        resultadoFinal: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        // Kept for legacy compatibility
        lair: { total: 0, periodos: this.initializePeriodValues(periodos) },
      },
      margens: {
        receitaLiquida: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        bruta: { total: 0, periodos: this.initializePeriodValues(periodos) },
        resultadoOperacional: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        liquida: { total: 0, periodos: this.initializePeriodValues(periodos) },
        resultadoFinal: {
          total: 0,
          periodos: this.initializePeriodValues(periodos),
        },
        // Kept for legacy compatibility
        lair: { total: 0, periodos: this.initializePeriodValues(periodos) },
      },
    };
  }

  private initializePeriodValues(periodos: string[]) {
    const obj: any = {};
    for (const p of periodos) obj[p] = 0;
    return obj;
  }

  private calculateFinalDRE(result: any, periodos: string[]) {
    for (const p of periodos) {
      const data = result.data;

      const recRec = data.RECEITA_RECORRENTE.periodos[p];
      const recNaoRec = data.RECEITA_NAO_RECORRENTE.periodos[p];
      const deducoes = data.DEDUCOES_RECEITA.periodos[p];
      const impostosLucro = data.IMPOSTOS_LUCRO.periodos[p];

      // 1. Receita Bruta
      const recBruta = recRec + recNaoRec;
      result.totais.receitaBruta.periodos[p] = recBruta;

      // 2. Impostos e deduções (DEDUCOES_RECEITA + IMPOSTOS_LUCRO)
      const impDeducoes = deducoes + impostosLucro;
      result.totais.impostosDeducoes.periodos[p] = impDeducoes;

      // 3. Receita líquida (Receita Bruta - Impostos e deduções)
      const recLiquida = recBruta - impDeducoes;
      result.totais.receitaLiquida.periodos[p] = recLiquida;

      // Margem (2/1) -> Receita líquida / Receita Bruta
      result.margens.receitaLiquida.periodos[p] =
        recBruta > 0 ? (recLiquida / recBruta) * 100 : 0;

      // 4. Custo dos serviços prestados
      const custos = data.CUSTO_SERVICOS_PRESTADOS.periodos[p];
      result.totais.custoServicos.periodos[p] = custos;

      // 5. Lucro bruto (Receita líquida - Custos)
      const lucroBruto = recLiquida - custos;
      result.totais.lucroBruto.periodos[p] = lucroBruto;

      // Margem (3/2) -> Lucro bruto / Receita líquida
      result.margens.bruta.periodos[p] =
        recLiquida > 0 ? (lucroBruto / recLiquida) * 100 : 0;

      // 6. Despesas Operacionais (Administrativas + Comerciais + Estruturais + Sócios)
      const despesasOp =
        data.DESPESA_ADMINISTRATIVA.periodos[p] +
        data.DESPESA_COMERCIAL.periodos[p] +
        data.DESPESA_ESTRUTURAL.periodos[p] +
        data.DESPESA_SOCIOS.periodos[p];
      result.totais.despesasOperacionais.periodos[p] = despesasOp;

      // 7. Resultado operacional (Lucro bruto - Despesas Operacionais)
      const resultadoOperacional = lucroBruto - despesasOp;
      result.totais.resultadoOperacional.periodos[p] = resultadoOperacional;

      // Margem (4/2) -> Resultado operacional / Receita líquida
      result.margens.resultadoOperacional.periodos[p] =
        recLiquida > 0 ? (resultadoOperacional / recLiquida) * 100 : 0;

      // 8. Despesas financeiras líquidas (Despesas Financeiras - Receitas Financeiras)
      const despesasFin = data.DESPESA_FINANCEIRA.periodos[p];
      const recFin = data.RECEITA_FINANCEIRA.periodos[p];
      const despesasFinLiquidas = despesasFin - recFin;
      result.totais.despesasFinanceirasLiquidas.periodos[p] =
        despesasFinLiquidas;

      // 9. Resultado líquido (Resultado operacional - Despesas financeiras líquidas)
      const resLiq = resultadoOperacional - despesasFinLiquidas;
      result.totais.resultadoLiquido.periodos[p] = resLiq;

      // Margem (5/2) -> Resultado líquido / Receita líquida
      result.margens.liquida.periodos[p] =
        recLiquida > 0 ? (resLiq / recLiquida) * 100 : 0;

      // 10. Investimentos
      const investimentos = data.INVESTIMENTOS.periodos[p];
      result.totais.investimentos.periodos[p] = investimentos;

      // 11. Resultado final (Resultado líquido - Investimentos)
      const resFinal = resLiq - investimentos;
      result.totais.resultadoFinal.periodos[p] = resFinal;

      // Margem final -> Resultado final / Receita líquida
      result.margens.resultadoFinal.periodos[p] =
        recLiquida > 0 ? (resFinal / recLiquida) * 100 : 0;

      // Legacy fields
      result.totais.lair.periodos[p] =
        resultadoOperacional - despesasFin + recFin;
      result.margens.lair.periodos[p] =
        recLiquida > 0
          ? (result.totais.lair.periodos[p] / recLiquida) * 100
          : 0;
    }

    for (const key of Object.keys(result.totais)) {
      result.totais[key].total = Object.values(
        result.totais[key].periodos,
      ).reduce((a: number, b: any) => a + Number(b), 0);
    }

    // Margem do período inteiro = total sobre total; a média dos meses distorce.
    const bases: Record<string, [string, string]> = {
      receitaLiquida: ['receitaLiquida', 'receitaBruta'],
      bruta: ['lucroBruto', 'receitaLiquida'],
      resultadoOperacional: ['resultadoOperacional', 'receitaLiquida'],
      liquida: ['resultadoLiquido', 'receitaLiquida'],
      resultadoFinal: ['resultadoFinal', 'receitaLiquida'],
      lair: ['lair', 'receitaLiquida'],
    };
    for (const [key, [valor, base]] of Object.entries(bases)) {
      const totalBase = result.totais[base].total;
      result.margens[key].total =
        totalBase > 0 ? (result.totais[valor].total / totalBase) * 100 : 0;
    }

    console.log(`[DRE] Finalizando: ${periodos.length} períodos calculados`);
    console.timeEnd(
      `DRE_Generation:${result.regime || ''}:${result.granularidade || ''}`,
    );
    return result;
  }
}
