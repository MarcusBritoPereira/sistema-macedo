import { PendenciasService } from './pendencias.service';

describe('PendenciasService', () => {
  it('reports what is pending for the current year', async () => {
    const gerar = jest.fn().mockResolvedValue({
      naoClassificado: { receitas: 10, despesas: 20 },
    });
    const service = new PendenciasService(
      {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ id: 'extrato' }])
          .mockResolvedValueOnce([{ id: 'duplicado' }]),
        categoriaFinanceira: { count: jest.fn().mockResolvedValue(3) },
      } as any,
      { gerar } as any,
    );

    expect(await service.listar(new Date('2027-01-01T01:00:00Z'))).toEqual({
      desconciliados: [{ id: 'extrato' }],
      duplicados: [{ id: 'duplicado' }],
      dre: { ano: 2027, categorias: 3, receitas: 10, despesas: 20 },
    });
    expect(gerar).toHaveBeenCalledWith(
      expect.objectContaining({ dataInicio: '2027-01-01' }),
    );
  });
});
