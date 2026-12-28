import { Component, OnInit } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonicModule, LoadingController, ModalController, ToastController } from '@ionic/angular';
import { DreService } from '../../services/financial/dre.service';
import { FinancialService, BankAccount } from '../../services/financial/financial';
import { CostCenter } from '../../services/financial/cost-centers.service';
import { ALOCACOES_DRE, RELATORIO_DRE, rotuloAlocacaoDre } from '../../services/financial/alocacao-dre';
import { DREParams, DREResult } from '../../services/financial/dre';
import { CategoriesService, Category } from '../../services/financial/categories.service';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { DreDrilldownModalComponent } from './components/dre-drilldown-modal/dre-drilldown-modal.component';
import { addIcons } from 'ionicons';
import { chevronDownOutline, chevronForwardOutline } from 'ionicons/icons';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

@Component({
  selector: 'app-dre',
  templateUrl: './dre.page.html',
  styleUrls: ['./dre.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, DecimalPipe, DreDrilldownModalComponent]
})
export class DrePage implements OnInit {
  filters: DREParams = {
    regime: 'caixa',
    dataInicio: format(subMonths(new Date(), 3), 'yyyy-MM-dd'),
    dataFim: format(new Date(), 'yyyy-MM-dd'),
    granularidade: 'mensal',
    incluirRateios: true,
    centroCustoId: '',
    contaBancariaId: ''
  };

  dreResult?: DREResult;
  loading = false;
  bankAccounts: BankAccount[] = [];
  costCenters: any[] = [];
  subcatCache: { [cat: string]: any[] } = {};
  
  charts: { [key: string]: Chart } = {};

  readonly linhas = RELATORIO_DRE;
  readonly rotulo = rotuloAlocacaoDre;

  expandedBlocks: { [key: string]: boolean } = {
    receitaBruta: true,
    custosDiretos: true
  };

  // Tabs navigation
  activeTab: 'dre' | 'config' = 'dre';

  // Categories list & search state
  categories: Category[] = [];
  searchTerm = '';

  readonly dreClassifications = ALOCACOES_DRE;

  constructor(
    private dreService: DreService,
    private financialService: FinancialService,
    private categoriesService: CategoriesService,
    private modalCtrl: ModalController,
    route: ActivatedRoute,
    private toastController: ToastController
  ) {
    addIcons({ chevronDownOutline, chevronForwardOutline });
    if (route.snapshot.queryParamMap.get('aba') === 'config') this.activeTab = 'config';
    const today = new Date();
    const startDate = subMonths(today, 6);
    const firstDay = startOfMonth(startDate);
    this.filters.dataInicio = format(firstDay, 'yyyy-MM-dd');
    this.filters.dataFim = format(today, 'yyyy-MM-dd');
  }

  ngOnInit() {
    this.carregarFiltros();
    this.gerarDRE();
    this.carregarCategorias();
  }

  carregarFiltros() {
    this.financialService.getBankAccounts().subscribe((accs: BankAccount[]) => this.bankAccounts = accs);
    this.financialService.getCostCenters().subscribe((ccs: any[]) => this.costCenters = ccs);
  }

  carregarCategorias() {
    this.categoriesService.findAll().subscribe({
      next: (cats: Category[]) => {
        // Flatten categories and subcategories so the user can map subcategories directly as well
        this.categories = cats;
      },
      error: (err: any) => {
        console.error('Erro ao carregar categorias', err);
      }
    });
  }

  salvarAlocacao(cat: any, alocacaoDre: string) {
    if (!cat.id) return;
    this.categoriesService.update(cat.id, { alocacaoDre: alocacaoDre || null }).subscribe({
      next: () => {
        cat.alocacaoDre = alocacaoDre || null;
        this.gerarDRE(); // Regenerate DRE report
      },
      error: (err: any) => {
        console.error('Erro ao salvar alocação da categoria', err);
        this.avisar(`Não foi possível salvar a alocação de ${cat.nome}. Tente de novo.`);
        this.carregarCategorias();
      }
    });
  }

  private async avisar(message: string) {
    const toast = await this.toastController.create({ message, duration: 4000, color: 'danger' });
    await toast.present();
  }

  get filteredCategories() {
    if (!this.searchTerm.trim()) {
      return this.categories;
    }
    const term = this.searchTerm.toLowerCase();
    return this.categories.filter(c => 
      c.nome.toLowerCase().includes(term) ||
      (c.descricao && c.descricao.toLowerCase().includes(term))
    );
  }

  gerarDRE() {
    this.loading = true;
    
    // Clean empty strings for API
    const params = { ...this.filters };
    if (!params.centroCustoId) delete params.centroCustoId;
    if (!params.contaBancariaId) delete params.contaBancariaId;

    this.dreService.gerarDRE(params).subscribe({
      next: (res: DREResult) => {
        this.dreResult = res;
        this.cacheSubcategorias();
        this.loading = false;
        setTimeout(() => this.renderCharts(), 100);
      },
      error: (err: any) => {
        console.error('Erro ao gerar DRE', err);
        this.loading = false;
      }
    });
  }

  renderCharts() {
    if (!this.dreResult) return;

    this.renderExpenseChart();
    this.renderEvolutionChart();
  }

  renderExpenseChart() {
    const ctx = document.getElementById('expenseChart') as HTMLCanvasElement;
    if (!ctx) return;

    if (this.charts['expenses']) this.charts['expenses'].destroy();

    const linhas = this.linhas
      .filter(l => ['custosDiretos', 'custosIndiretos', 'despesasOperacionais'].includes(l.total))
      .reduce<string[]>((todas, l) => [...todas, ...this.itensVisiveis(l.itens)], [])
      .filter(chave => Number(this.dreResult!.data[chave].total) > 0);
    const data = linhas.map(chave => Number(this.dreResult!.data[chave].total));
    const labels = linhas.map(rotuloAlocacaoDre);

    this.charts['expenses'] = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: [
            '#1d4ed8', '#0891b2', '#7c3aed', '#d97706', '#94a3b8', '#be123c', '#15803d', '#a16207', '#db2777', '#64748b'
          ]
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { position: 'bottom' },
          title: { display: true, text: 'Distribuição de Despesas' }
        }
      }
    } as any);
  }

  renderEvolutionChart() {
    const ctx = document.getElementById('evolutionChart') as HTMLCanvasElement;
    if (!ctx) return;

    if (this.charts['evolution']) this.charts['evolution'].destroy();

    const labels = this.dreResult!.periodos;
    const revenues = labels.map(p => Number(this.dreResult!.totais['receitaBruta'].periodos[p]) || 0);
    const profits = labels.map(p => Number(this.dreResult!.totais['resultadoLiquido'].periodos[p]) || 0);

    this.charts['evolution'] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Receita Bruta',
            data: revenues,
            backgroundColor: 'rgba(54, 162, 235, 0.5)',
            borderColor: 'rgb(54, 162, 235)',
            borderWidth: 1
          },
          {
            label: 'Resultado Líquido',
            data: profits,
            backgroundColor: 'rgba(75, 192, 192, 0.5)',
            borderColor: 'rgb(75, 192, 192)',
            borderWidth: 1
          }
        ]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { position: 'bottom' },
          title: { display: true, text: 'Evolução Mensal' }
        },
        scales: {
          y: { beginAtZero: true }
        }
      }
    } as any);
  }

  /** "A detalhar" é resto da classificação antiga: some quando zera. */
  itensVisiveis(itens: string[] = []): string[] {
    return itens.filter(chave => !chave.endsWith('_A_DETALHAR') || this.dreResult?.data[chave]?.detalhes?.quantidade_lancamentos);
  }

  toggleBlock(block: string) {
    this.expandedBlocks[block] = !this.expandedBlocks[block];
  }

  isNegative(val: number): boolean {
    return val < 0;
  }

  cacheSubcategorias() {
    this.subcatCache = {};
    if (!this.dreResult || !this.dreResult.data) return;
    
    for (const cat in this.dreResult.data) {
      if (this.dreResult.data[cat].subcategorias) {
        this.subcatCache[cat] = Object.entries(this.dreResult.data[cat].subcategorias)
          .sort((a: any, b: any) => b[1].total - a[1].total);
      }
    }
  }

  getSubcategorias(categoria: string) {
    return this.subcatCache[categoria] || [];
  }

  async abrirDetalhes(categoria: string, subcategoria?: string) {
    const modal = await this.modalCtrl.create({
      component: DreDrilldownModalComponent,
      componentProps: {
        categoria,
        subcategoria,
        dataInicio: this.filters.dataInicio,
        dataFim: this.filters.dataFim,
        regime: this.filters.regime,
        centroCustoId: this.filters.centroCustoId,
        contaBancariaId: this.filters.contaBancariaId
      }
    });
    await modal.present();
  }
}
