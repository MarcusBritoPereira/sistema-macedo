import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DreService } from '../dre/dre.service';
import { DREGranularidade, DRERegime } from '../dre/dto/gerar-dre.dto';

type Desconciliado = {
  id: string;
  data: Date;
  descricao: string;
  valor: number;
  contaBancariaId: string | null;
};

type Duplicado = {
  id: string;
  data: Date;
  descricao: string;
  valor: number;
  categoria: string | null;
  descricaoConciliado: string;
  categoriaConciliado: string | null;
};

type ResumoDre = {
  ano: number;
  categorias: number;
  receitas: number;
  despesas: number;
};

type RelatorioDre = {
  naoClassificado: { receitas: number; despesas: number };
};

/** Calculadas a partir dos dados: cada pendência some quando é resolvida. */
@Injectable()
export class PendenciasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dreService: DreService,
  ) {}

  async listar(hoje = new Date()) {
    const [desconciliados, duplicados, dre] = await Promise.all([
      this.listarDesconciliados(),
      this.listarDuplicados(),
      this.resumirDre(hoje.getUTCFullYear()),
    ]);
    return { desconciliados, duplicados, dre };
  }

  /** Extratos que já foram conciliados, foram desfeitos e continuam esperando. */
  private listarDesconciliados() {
    return this.prisma.$queryRaw<Desconciliado[]>`
      SELECT e.id, e.data, e.descricao, ABS(e.valor)::float8 AS valor,
             i."contaBancariaId"
      FROM extratos_bancarios e
      LEFT JOIN importacoes_bancarias i ON i.id = e."importacaoId"
      WHERE e.conciliado = false
        AND EXISTS (
          SELECT 1
          FROM logs_auditoria criou
          JOIN logs_auditoria desfez
            ON desfez."registroId" = criou."registroId"
           AND desfez.acao = 'DESCONCILIACAO'
          WHERE criou.acao = 'CRIACAO_E_CONCILIACAO'
            AND criou.motivo = 'Criação e conciliação via extrato ' || e.id
        )
      ORDER BY e.data, e.id`;
  }

  /** Lançamentos soltos cujo pagamento do banco já está ligado a outro igual. */
  private listarDuplicados() {
    return this.prisma.$queryRaw<Duplicado[]>`
      SELECT DISTINCT ON (l."dataVencimento", l.id)
             l.id, l."dataVencimento" AS data, l.descricao,
             l.valor::float8 AS valor, k.nome AS categoria,
             l2.descricao AS "descricaoConciliado",
             k2.nome AS "categoriaConciliado"
      FROM logs_auditoria criou
      JOIN lancamentos_financeiros l ON l.id = criou."registroId"
      JOIN extratos_bancarios e
        ON criou.motivo = 'Criação e conciliação via extrato ' || e.id
      JOIN conciliacoes_bancarias c ON c."extratoBancarioId" = e.id
      JOIN lancamentos_financeiros l2 ON l2.id = c."lancamentoFinanceiroId"
      LEFT JOIN categorias_financeiras k ON k.id = l."categoriaId"
      LEFT JOIN categorias_financeiras k2 ON k2.id = l2."categoriaId"
      WHERE criou.acao = 'CRIACAO_E_CONCILIACAO'
        AND l.status = 'REALIZADO'
        AND l2.id <> l.id AND l2.valor = l.valor AND l2.tipo = l.tipo
        AND NOT EXISTS (
          SELECT 1 FROM conciliacoes_bancarias x
          WHERE x."lancamentoFinanceiroId" = l.id
        )
      ORDER BY l."dataVencimento", l.id`;
  }

  private async resumirDre(ano: number): Promise<ResumoDre> {
    const semAlocacao = {
      alocacaoDre: null,
      OR: [{ classificacao: null }, { classificacao: 'OUTROS' as const }],
    };
    const usadaSemAlocacao = { some: { alocacaoDre: null } };
    const [categorias, relatorio]: [number, unknown] = await Promise.all([
      this.prisma.categoriaFinanceira.count({
        where: {
          AND: [
            semAlocacao,
            {
              OR: [
                { lancamentos: usadaSemAlocacao },
                { rateios: usadaSemAlocacao },
              ],
            },
          ],
        },
      }),
      this.dreService.gerar({
        regime: DRERegime.CAIXA,
        dataInicio: `${ano}-01-01`,
        dataFim: `${ano}-12-31`,
        granularidade: DREGranularidade.ANUAL,
      }),
    ]);
    const { receitas, despesas } = (relatorio as RelatorioDre).naoClassificado;
    return { ano, categorias, receitas, despesas };
  }
}
