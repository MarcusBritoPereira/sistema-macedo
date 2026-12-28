import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
    IonHeader, IonToolbar, IonButtons, IonButton, IonTitle, IonContent,
    IonItem, IonLabel, IonInput, IonSelect, IonSelectOption, IonTextarea,
    IonDatetime, IonDatetimeButton, IonModal, IonIcon, ModalController
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, calendarOutline, cashOutline, addOutline } from 'ionicons/icons';
import { FinancialService, Transaction } from '../../../services/financial/financial';
import { ALOCACOES_DRE } from '../../../services/financial/alocacao-dre';
import { ReconciliationService } from '../../../services/financial/reconciliation.service';
import { CategoriesService } from '../../../services/financial/categories.service';
import { CostCentersService } from '../../../services/financial/cost-centers.service';
import { ClientsService } from '../../../services/clients/clients';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { QuickCreateModalComponent } from '../quick-create-modal/quick-create-modal.component';

@Component({
    selector: 'app-transaction-modal',
    templateUrl: './transaction-modal.component.html',
    styleUrls: ['./transaction-modal.component.scss'],
    standalone: true,
    imports: [
        CommonModule, FormsModule, QuickCreateModalComponent,
        IonHeader, IonToolbar, IonButtons, IonButton, IonTitle, IonContent,
        IonItem, IonLabel, IonInput, IonSelect, IonSelectOption, IonTextarea,
        IonDatetime, IonDatetimeButton, IonModal, IonIcon
    ]
})
export class TransactionModalComponent implements OnInit {
    @Input() transaction: Transaction | null = null;
    @Input() presetData: Partial<Transaction> | null = null;
    @Input() type: 'RECEITA' | 'DESPESA' = 'DESPESA'; // Default if creating new

    title: string = 'Nova Transação';
    mode: 'CREATE' | 'EDIT' = 'CREATE';
    valorStr: string = '';

    /** Valor, tipo, data e status vêm do banco quando o lançamento está conciliado. */
    get isConciliado(): boolean {
        return this.transaction?.status === 'CONCILIADO';
    }

    // Form Data
    formData: Partial<Transaction> = {
        descricao: '',
        valor: 0,
        tipo: 'DESPESA',
        dataVencimento: new Date().toISOString(),
        status: 'PREVISTO',
        categoriaId: undefined,
        centroCustoId: undefined,
        contaBancariaId: undefined,
        observacoes: ''
    };

    readonly alocacoesDre = ALOCACOES_DRE;
    private alocacoesSugeridas: Record<string, string> = {};

    categories: any[] = [];
    costCenters: any[] = [];
    bankAccounts: any[] = [];
    clients: any[] = [];
    obras: any[] = [];

    constructor(
        private modalCtrl: ModalController,
        private categoriesService: CategoriesService,
        private costCentersService: CostCentersService,
        private financialService: FinancialService,
        private clientsService: ClientsService,
        private reconciliationService: ReconciliationService,
        private http: HttpClient
    ) {
        addIcons({ closeOutline, calendarOutline, cashOutline, addOutline });
    }

    ngOnInit() {
        this.loadOptions();
        if (this.transaction) {
            this.mode = 'EDIT';
            this.title = 'Editar Transação';
            this.formData = { ...this.transaction };
            this.valorStr = this.formatValor(this.formData.valor);
            // <input type="date"> só aceita yyyy-MM-dd
            this.formData.dataVencimento = this.formData.dataVencimento?.slice(0, 10);
        } else {
            this.mode = 'CREATE';
            this.title = this.type === 'RECEITA' ? 'Nova Receita' : 'Nova Despesa';
            this.formData.tipo = this.type;
            if (this.presetData) {
                this.formData = { ...this.formData, ...this.presetData };
            }
            this.valorStr = '';
        }
    }

    /** Ao trocar a categoria, traz a alocação usada nela; sem sugestão, mantém a atual. */
    onCategoriaChange() {
        const sugerida = this.alocacoesSugeridas[this.formData.categoriaId || ''];
        if (sugerida) this.formData.alocacaoDre = sugerida;
    }

    loadOptions() {
        this.reconciliationService.getAlocacoesDre().subscribe({
            next: (sugestoes) => this.alocacoesSugeridas = sugestoes || {},
            error: (err) => console.error('Erro ao buscar alocações da DRE', err)
        });
        this.categoriesService.findAll().subscribe((cats: any[]) => this.categories = cats);
        this.costCentersService.findAll().subscribe((ccs: any[]) => this.costCenters = ccs.filter((c: any) => c.ativo !== false && c.aceitaLancamento !== false));
        this.financialService.getBankAccounts().subscribe({
            next: (accounts: any[]) => this.bankAccounts = accounts,
            error: (err: any) => console.error('Error loading accounts in modal', err)
        });
        this.clientsService.findAll().subscribe((c: any[]) => this.clients = c);
        this.http.get<any[]>(`${environment.apiUrl}/financial/obras`).subscribe((o: any[]) => this.obras = o);
    }

    isValid() {
        return this.formData.descricao &&
            this.formData.valor &&
            this.formData.valor > 0 &&
            this.formData.dataVencimento &&
            this.isFilled('categoriaId') &&
            this.isFilled('centroCustoId') &&
            this.isFilled('contaBancariaId');
    }

    /**
     * Lançamentos criados pela conciliação podem não ter conta ou centro de custo;
     * exigir esses campos impediria corrigir só a categoria.
     */
    private isFilled(field: 'categoriaId' | 'centroCustoId' | 'contaBancariaId'): boolean {
        return !!this.formData[field] || (this.mode === 'EDIT' && !this.transaction?.[field]);
    }

    /** Só os campos alterados: a API recusa os dados extras (id, categoria, cliente...) da listagem. */
    private getChanges(): Partial<Transaction> {
        const original = this.transaction!;
        const form = this.formData;
        const changes: Record<string, unknown> = {};

        if (form.descricao !== original.descricao) changes['descricao'] = form.descricao;
        if ((form.observacoes || '') !== (original.observacoes || '')) changes['observacoes'] = form.observacoes || '';
        if ((form.alocacaoDre || null) !== (original.alocacaoDre || null)) changes['alocacaoDre'] = form.alocacaoDre || null;
        if ((form.obraId || null) !== (original.obraId || null)) changes['obraId'] = form.obraId || null;
        for (const field of ['categoriaId', 'centroCustoId', 'contaBancariaId'] as const) {
            if (form[field] && form[field] !== original[field]) changes[field] = form[field];
        }
        if (!this.isConciliado) {
            if (Number(form.valor) !== Number(original.valor)) changes['valor'] = Number(form.valor);
            if (form.tipo !== original.tipo) changes['tipo'] = form.tipo;
            if (form.status !== original.status) changes['status'] = form.status;
            if (form.dataVencimento !== original.dataVencimento?.slice(0, 10)) changes['dataVencimento'] = form.dataVencimento;
        }
        return changes as Partial<Transaction>;
    }

    async quickCreateCategory() {
        const modal = await this.modalCtrl.create({
            component: QuickCreateModalComponent,
            componentProps: {
                entityType: 'CATEGORY',
                parentContext: this.formData.tipo
            }
        });
        await modal.present();
        const { data } = await modal.onWillDismiss();
        if (data) {
            this.categories.push(data);
            this.formData.categoriaId = data.id;
        }
    }

    save() {
        if (!this.isValid()) return;
        const data = this.mode === 'EDIT'
            ? this.getChanges()
            : { ...this.formData, obraId: this.formData.obraId || undefined };
        this.modalCtrl.dismiss(data, 'save');
    }

    cancel() {
        this.modalCtrl.dismiss(null, 'cancel');
    }

    formatValor(value: number | undefined | null): string {
        if (value === undefined || value === null || value === 0) return '';
        return new Intl.NumberFormat('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(value);
    }

    onValorInput(event: any) {
        const val = event.target.value;
        this.valorStr = val;
        
        if (!val) {
            this.formData.valor = 0;
            return;
        }

        let cleaned = val.replace(/\s/g, '').replace('R$', '');
        const hasComma = cleaned.includes(',');
        const hasDot = cleaned.includes('.');

        if (hasComma && hasDot) {
            cleaned = cleaned.replace(/\./g, '').replace(',', '.');
        } else if (hasComma) {
            cleaned = cleaned.replace(',', '.');
        }

        const parsed = parseFloat(cleaned);
        this.formData.valor = isNaN(parsed) ? 0 : parsed;
    }

    onValorBlur(event: any) {
        this.valorStr = this.formatValor(this.formData.valor);
        event.target.value = this.valorStr;
    }

    onValorFocus(event: any) {
        if (this.formData.valor && this.formData.valor > 0) {
            this.valorStr = this.formData.valor.toString().replace('.', ',');
            event.target.value = this.valorStr;
        }
    }
}
