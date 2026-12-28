import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Param,
  Delete,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ReconciliationService } from './reconciliation.service';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { RequirePermissions } from '../../auth/permissions.decorator';

@Controller('financial/reconciliation')
@UseGuards(AuthGuard('jwt'), PermissionsGuard)
@RequirePermissions('can_reconcile')
export class ReconciliationController {
  constructor(private readonly service: ReconciliationService) {}

  @Get('statements/:contaBancariaId')
  getStatements(
    @Param('contaBancariaId') contaBancariaId: string,
    @Query() filters: any,
  ) {
    return this.service.getBankStatements(contaBancariaId, filters);
  }

  @Get('suggested-matches/:statementId')
  getSuggestedMatches(@Param('statementId') statementId: string) {
    return this.service.findSuggestedMatches(statementId);
  }

  @Get('receivables/open')
  getOpenReceivables(
    @Query('clienteId') clienteId?: string,
    @Query('search') search?: string,
  ) {
    return this.service.getOpenReceivables({
      clienteId,
      search,
    });
  }

  @Post('receivable-payment')
  linkReceivablePayment(
    @Body()
    data: {
      statementId: string;
      lancamentoId: string;
      confirmacaoManual?: boolean;
    },
    @Req() req: any,
  ) {
    return this.service.linkReceivablePayment(
      data.statementId,
      data.lancamentoId,
      data.confirmacaoManual,
      req.user?.id,
    );
  }

  @Get('payables/open')
  getOpenPayables(
    @Query('fornecedorId') fornecedorId?: string,
    @Query('search') search?: string,
  ) {
    return this.service.getOpenPayables({
      fornecedorId,
      search,
    });
  }

  @Post('payable-payment')
  linkPayablePayment(
    @Body()
    data: {
      statementId: string;
      lancamentoId: string;
      confirmacaoManual?: boolean;
    },
    @Req() req: any,
  ) {
    return this.service.linkPayablePayment(
      data.statementId,
      data.lancamentoId,
      data.confirmacaoManual,
      req.user?.id,
    );
  }

  @Post('link')
  linkManual(
    @Body()
    data: {
      statementId: string;
      lancamentoId: string;
      confirmacaoManual?: boolean;
    },
    @Req() req: any,
  ) {
    return this.service.linkManual(
      data.statementId,
      data.lancamentoId,
      data.confirmacaoManual,
      req.user?.id,
    );
  }

  @Get('alocacoes-dre')
  getAlocacoesDre() {
    return this.service.sugerirAlocacoesDre();
  }

  @Post('create-and-link')
  createAndLink(
    @Body()
    data: {
      statementId: string;
      lancamentoId?: string;
      confirmacaoManual?: boolean;
      [key: string]: any;
    },
    @Req() req: any,
  ) {
    const { statementId, confirmacaoManual, ...rest } = data;
    return this.service.createAndLink(
      statementId,
      rest,
      confirmacaoManual,
      req.user?.id,
    );
  }

  @Delete('unlink/:conciliacaoId')
  unlink(@Param('conciliacaoId') conciliacaoId: string, @Req() req: any) {
    return this.service.unlink(conciliacaoId, req.user?.id);
  }

  @Post('zero-pending')
  zeroPending(
    @Body()
    data: {
      contaBancariaId: string;
      year: number;
      month: number;
    },
    @Req() req: any,
  ) {
    return this.service.zeroPendingStatements(
      data.contaBancariaId,
      Number(data.year),
      Number(data.month),
      req.user?.id,
    );
  }

  @Post('manual-statement')
  createManualStatement(
    @Body()
    data: {
      contaBancariaId: string;
      data: string;
      descricao: string;
      valor: number;
      tipo: 'CREDIT' | 'DEBIT';
    },
  ) {
    return this.service.createManualStatement(
      data.contaBancariaId,
      data.data,
      data.descricao,
      data.valor,
      data.tipo,
    );
  }

  @Post('manual-statement/:id')
  updateManualStatement(
    @Param('id') id: string,
    @Body()
    data: {
      data?: string;
      descricao?: string;
      valor?: number;
      tipo?: 'CREDIT' | 'DEBIT';
    },
  ) {
    return this.service.updateManualStatement(id, data);
  }

  @Delete('manual-statement/:id')
  deleteManualStatement(@Param('id') id: string) {
    return this.service.deleteManualStatement(id);
  }
}
