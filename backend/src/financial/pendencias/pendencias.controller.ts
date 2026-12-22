import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { PendenciasService } from './pendencias.service';

@Controller('financial/pendencias')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('ADMIN', 'FINANCEIRO')
export class PendenciasController {
  constructor(private readonly pendenciasService: PendenciasService) {}

  @Get()
  listar() {
    return this.pendenciasService.listar();
  }
}
