import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../../services/api/api.service';

interface Pendencias {
  desconciliados: {
    id: string;
    data: string;
    descricao: string;
    valor: number;
    contaBancariaId: string | null;
  }[];
  duplicados: {
    id: string;
    data: string;
    descricao: string;
    valor: number;
    categoria: string | null;
    descricaoConciliado: string;
    categoriaConciliado: string | null;
  }[];
  dre: { ano: number; categorias: number; receitas: number; despesas: number };
}

@Component({
  selector: 'app-pendencias-alert',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './pendencias-alert.component.html',
  styleUrls: ['./pendencias-alert.component.scss'],
})
export class PendenciasAlertComponent implements OnInit {
  pendencias?: Pendencias;
  totalDuplicado = 0;

  constructor(private api: ApiService) {}

  ngOnInit(): void {
    this.api.get<Pendencias>('financial/pendencias').subscribe({
      next: (pendencias) => {
        this.pendencias = pendencias;
        this.totalDuplicado = pendencias.duplicados.reduce(
          (total, item) => total + item.valor,
          0,
        );
      },
      // O alerta é complementar: se falhar, o painel continua funcionando.
      error: (err) => console.error('Erro ao carregar pendências', err),
    });
  }

  get dreIncompleto(): boolean {
    const dre = this.pendencias?.dre;
    return !!dre && (dre.despesas > 0 || dre.receitas > 0);
  }

  get quantidade(): number {
    if (!this.pendencias) return 0;
    return [
      this.pendencias.desconciliados.length > 0,
      this.dreIncompleto,
      this.pendencias.duplicados.length > 0,
    ].filter(Boolean).length;
  }
}
