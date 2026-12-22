import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonButtons,
  IonBackButton,
  IonButton,
  IonIcon,
  IonCard,
  IonCardContent,
  IonGrid,
  IonRow,
  IonCol,
  IonItem,
  IonLabel,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonTextarea,
  ToastController,
  LoadingController,
  IonList,
  AlertController,
} from '@ionic/angular/standalone';
import { ActivatedRoute, Router } from '@angular/router';
import {
  CategoriesService,
  Category,
  Subcategory,
} from '../../../services/financial/categories.service';
import { addIcons } from 'ionicons';
import {
  saveOutline,
  trashOutline,
  arrowBackOutline,
  listOutline,
  createOutline,
  addOutline,
} from 'ionicons/icons';

@Component({
  selector: 'app-category-detail',
  templateUrl: './category-detail.page.html',
  styleUrls: ['./category-detail.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonButton,
    IonIcon,
    IonCard,
    IonCardContent,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonLabel,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonList,
  ],
})
export class CategoryDetailPage implements OnInit {
  category: Category = {
    nome: '',
    tipo: 'DESPESA',
    descricao: '',
  };
  isNew = true;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private categoriesService: CategoriesService,
    private toastCtrl: ToastController,
    private loadingCtrl: LoadingController,
    private alertCtrl: AlertController,
  ) {
    addIcons({
      saveOutline,
      trashOutline,
      arrowBackOutline,
      listOutline,
      createOutline,
      addOutline,
    });
  }

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    if (id && id !== 'new') {
      this.isNew = false;
      this.loadCategory(id);
    }
  }

  loadCategory(id: string) {
    this.categoriesService.findOne(id).subscribe({
      next: (category) => {
        this.category = {
          ...category,
          subcategorias: category.subcategorias || category.children || [],
        };
      },
      error: (err) => {
        console.error(err);
        this.showToast('Erro ao carregar categoria.', 'danger');
      },
    });
  }

  private buildCategoryPayload(): Category {
    return {
      nome: this.category.nome?.trim() || '',
      tipo: this.category.tipo,
      descricao: this.category.descricao?.trim() || undefined,
      classificacao: this.category.classificacao || undefined,
      parentId: this.category.parentId || null,
    };
  }

  async save() {
    const loading = await this.loadingCtrl.create({ message: 'Salvando...' });
    await loading.present();

    if (this.isNew) {
      this.categoriesService.create(this.buildCategoryPayload()).subscribe({
        next: async () => {
          await loading.dismiss();
          this.router.navigate(['/financial/categories']);
          this.showToast('Categoria criada com sucesso!');
        },
        error: async (err) => {
          await loading.dismiss();
          console.error(err);
          this.showToast(
            err.error?.message ||
              'Erro ao criar categoria. Verifique os dados.',
            'danger',
          );
        },
      });
    } else {
      if (this.category.id) {
        this.categoriesService
          .update(this.category.id, this.buildCategoryPayload())
          .subscribe({
            next: async () => {
              await loading.dismiss();
              this.router.navigate(['/financial/categories']);
              this.showToast('Categoria atualizada com sucesso!');
            },
            error: async (err) => {
              await loading.dismiss();
              console.error(err);
              this.showToast(
                err.error?.message || 'Erro ao atualizar categoria.',
                'danger',
              );
            },
          });
      }
    }
  }

  async showToast(msg: string | string[], color: string = 'success') {
    const message = Array.isArray(msg) ? msg.join(' ') : msg;
    const toast = await this.toastCtrl.create({
      message,
      duration: 3000,
      color: color,
      position: 'bottom',
    });
    toast.present();
  }

  async delete() {
    if (!this.category.id) return;

    const id = this.category.id;
    const alert = await this.alertCtrl.create({
      header: 'Excluir Categoria',
      message: `Deseja realmente excluir '${this.category.nome}'?`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Excluir',
          role: 'destructive',
          handler: () => {
            this.categoriesService.delete(id).subscribe({
              next: () => this.router.navigate(['/financial/categories']),
              error: (err) => {
                console.error(err);
                this.showToast(
                  err?.error?.message || 'Erro ao excluir categoria',
                  'danger',
                );
              },
            });
          },
        },
      ],
    });
    await alert.present();
  }

  // --- Subcategory Management ---

  async addSubcategory() {
    if (!this.category.id) return;

    const alert = await this.alertCtrl.create({
      header: 'Nova Subcategoria',
      inputs: [
        {
          name: 'nome',
          type: 'text',
          placeholder: 'Nome da subcategoria',
        },
        {
          name: 'descricao',
          type: 'text',
          placeholder: 'Breve descrição (opcional)',
        },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Adicionar',
          handler: (data) => {
            if (data.nome && data.nome.trim() !== '') {
              this.categoriesService
                .createSubcategory(
                  this.category.id!,
                  data.nome,
                  data.descricao,
                  this.category.tipo,
                )
                .subscribe({
                  next: () => this.loadCategory(this.category.id!),
                  error: (err) => {
                    console.error(err);
                    this.showToast('Erro ao criar subcategoria', 'danger');
                  },
                });
            }
          },
        },
      ],
    });
    await alert.present();
  }

  async editSubcategory(sub: Subcategory) {
    const alert = await this.alertCtrl.create({
      header: 'Editar Subcategoria',
      inputs: [
        {
          name: 'nome',
          type: 'text',
          value: sub.nome,
          placeholder: 'Nome da subcategoria',
        },
        {
          name: 'descricao',
          type: 'text',
          value: sub.descricao || '',
          placeholder: 'Breve descrição (opcional)',
        },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Salvar',
          handler: (data) => {
            if (data.nome && data.nome.trim() !== '') {
              this.categoriesService
                .updateSubcategory(sub.id, data.nome, data.descricao)
                .subscribe({
                  next: () => this.loadCategory(this.category.id!),
                  error: (err) => {
                    console.error(err);
                    this.showToast('Erro ao atualizar subcategoria', 'danger');
                  },
                });
            }
          },
        },
      ],
    });
    await alert.present();
  }

  async deleteSubcategory(sub: Subcategory) {
    const alert = await this.alertCtrl.create({
      header: 'Excluir Subcategoria',
      message: `Deseja realmente excluir '${sub.nome}'?`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Excluir',
          role: 'destructive',
          handler: () => {
            this.categoriesService.deleteSubcategory(sub.id).subscribe({
              next: () => this.loadCategory(this.category.id!),
              error: (err) => {
                console.error(err);
                this.showToast(
                  err?.error?.message || 'Erro ao excluir subcategoria',
                  'danger',
                );
              },
            });
          },
        },
      ],
    });
    await alert.present();
  }
  dreOptions = [
    { value: 'RECEITA_RECORRENTE', label: 'Receita Recorrente' },
    { value: 'RECEITA_NAO_RECORRENTE', label: 'Receita Não Recorrente' },
    { value: 'DEDUCOES_RECEITA', label: 'Deduções da Receita' },
    {
      value: 'CUSTO_SERVICOS_PRESTADOS',
      label: 'Custo dos Serviços Prestados',
    },
    { value: 'DESPESA_ADMINISTRATIVA', label: 'Despesa Administrativa' },
    { value: 'DESPESA_COMERCIAL', label: 'Despesa Comercial' },
    { value: 'DESPESA_ESTRUTURAL', label: 'Despesa Estrutural' },
    { value: 'DESPESA_SOCIOS', label: 'Despesa Sócios' },
    { value: 'DESPESA_FINANCEIRA', label: 'Despesa Financeira' },
    { value: 'RECEITA_FINANCEIRA', label: 'Receita Financeira' },
    { value: 'IMPOSTOS_LUCRO', label: 'Impostos s/ Lucro' },
    { value: 'OUTROS', label: 'Outros' },
  ];
}
