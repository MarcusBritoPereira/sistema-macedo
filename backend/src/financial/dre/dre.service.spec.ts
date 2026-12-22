import { DreService } from './dre.service';
import { DREGranularidade, DRERegime } from './dto/gerar-dre.dto';

describe('DreService', () => {
  const lancamento = (over: object = {}) => ({
    id: 'l1',
    tipo: 'DESPESA',
    status: 'CONCILIADO',
    valor: 100,
    descricao: 'X',
    dataPagamento: new Date('2026-04-10T12:00:00Z'),
    dataCompetencia: new Date('2026-04-10T12:00:00Z'),
    centroCustoId: 'cc1',
    categoria: { nome: 'Cimento', classificacao: 'CUSTO_SERVICOS_PRESTADOS' },
    recebimentos: [],
    rateios: [],
    ...over,
  });
  const receita = (over: object = {}) =>
    lancamento({
      tipo: 'RECEITA',
      categoria: { nome: 'Obra', classificacao: 'RECEITA_RECORRENTE' },
      ...over,
    });
  const montar = (lancamentos: any[]) => {
    const findMany = jest.fn().mockResolvedValue(lancamentos);
    const service = new DreService({
      lancamentoFinanceiro: { findMany },
      centroCusto: { findMany: jest.fn().mockResolvedValue([]) },
      dreCache: { findUnique: jest.fn(), upsert: jest.fn() },
    } as any);
    return { service, findMany };
  };
  const dto = {
    regime: DRERegime.CAIXA,
    dataInicio: '2026-04-01',
    dataFim: '2026-05-31',
    granularidade: DREGranularidade.MENSAL,
  };

  it('includes reconciled entries in the cash basis', async () => {
    const { service, findMany } = montar([lancamento()]);
    const dre = await service.gerar(dto);
    expect(dre.totais.custoServicos.total).toBe(100);
    expect(findMany.mock.calls[0][0].where.AND.OR[0].status).toEqual({
      in: ['REALIZADO', 'CONCILIADO'],
    });
  });

  it('counts partial receipts by the date each one came in', async () => {
    const { service } = montar([
      receita({
        status: 'PARCIAL',
        valor: 1000,
        recebimentos: [
          { valor: 300, dataRecebimento: new Date('2026-04-15T12:00:00Z') },
          { valor: 200, dataRecebimento: new Date('2026-07-15T12:00:00Z') },
        ],
      }),
    ]);
    const dre = await service.gerar(dto);
    expect(dre.totais.receitaBruta.total).toBe(300);
  });

  it('uses the current classification of the allocated category', async () => {
    const { service } = montar([
      lancamento({
        categoria: null,
        rateios: [
          {
            valor: 60,
            categoria: 'OUTROS',
            centroCustoId: 'cc1',
            categoriaFinanceira: {
              nome: 'Areia',
              classificacao: 'CUSTO_SERVICOS_PRESTADOS',
            },
          },
          { valor: 40, categoria: 'OUTROS', centroCustoId: 'cc2' },
        ],
      }),
    ]);
    const dre = await service.gerar(dto);
    expect(dre.totais.custoServicos.total).toBe(60);
    expect(dre.naoClassificado).toEqual({ receitas: 0, despesas: 40 });

    const filtrado = await service.gerar({ ...dto, centroCustoId: 'cc2' });
    expect(filtrado.totais.custoServicos.total).toBe(0);
    expect(filtrado.naoClassificado.despesas).toBe(40);
  });

  it('calculates the total margin from totals, not from monthly averages', async () => {
    const maio = new Date('2026-05-10T12:00:00Z');
    const { service } = montar([
      receita({ valor: 1000 }),
      lancamento({ valor: 500 }),
      receita({ valor: 100, dataPagamento: maio }),
    ]);
    const dre = await service.gerar(dto);
    expect(dre.margens.bruta.total).toBeCloseTo((600 / 1100) * 100);
  });

  it.each([
    [DREGranularidade.MENSAL, 3],
    [DREGranularidade.TRIMESTRAL, 2],
    [DREGranularidade.ANUAL, 1],
  ])(
    'keeps the last period when it ends on an earlier day (%s)',
    async (granularidade, periodos) => {
      const { service } = montar([
        receita({ dataPagamento: new Date('2026-07-05T12:00:00Z') }),
      ]);
      const dre = await service.gerar({
        ...dto,
        granularidade,
        dataInicio: '2026-05-15',
        dataFim: '2026-07-10',
      });
      expect(dre.periodos).toHaveLength(periodos);
      expect(dre.totais.receitaBruta.total).toBe(100);
    },
  );

  it('lists details that add up to the report line', async () => {
    const { service } = montar([
      lancamento(),
      lancamento({ id: 'l2', valor: 50 }),
      receita({ id: 'l3' }),
    ]);
    const detalhes = await service.obterDetalhesDRE({
      ...dto,
      categoria: 'CUSTO_SERVICOS_PRESTADOS',
    });
    expect(detalhes.map((d: any) => d.id)).toEqual(['l1', 'l2']);
  });
});
