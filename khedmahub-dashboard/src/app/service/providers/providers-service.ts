import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../core/config/enviroment';

export type ProviderStatus = 'pending' | 'active' | 'rejected';

export type CraftCategoryDto = {
  id: number;
  name: string;
  slug: string;
  basePrice: number;
  createdAt?: string;
  updatedAt?: string;

  // Optional (لو الباك بيرجعها)
  providersCount?: number;
};

export type ProviderDocumentDto = {
  id: number;
  providerId: number;

  idFrontUrl: string;
  idBackUrl: string;

  reviewStatus?: 'pending' | 'approved' | 'rejected';
  reviewNote?: string | null;

  createdAt?: string;
  updatedAt?: string;
};

export type ProviderDto = {
  id: number;

  name: string;
  phone: string;

  status: ProviderStatus;

  area?: string | null;
  address?: string | null;

  workFrom?: string | null;
  workTo?: string | null;

  ratingAvg?: number | null;
  ratingCount?: number | null;

  createdAt?: string;

  isBlocked?: boolean;
  blockedAt?: string | null;
  blockedReason?: string | null;

  craftCategoryId?: number | null;

  CraftCategory?: CraftCategoryDto | null;
  ProviderDocument?: ProviderDocumentDto | null;
};

export type ListProvidersParams = {
  status?: ProviderStatus;
  craftCategoryId?: number;
  isBlocked?: boolean;
};

export type ListProvidersResponse = {
  items: ProviderDto[];
};

@Injectable({ providedIn: 'root' })
export class ProvidersService {
  private http = inject(HttpClient);

  /**
   * ✅ Source of truth: environment.apiUrl
   * environment.apiUrl مثال: http://localhost:4000/api
   */
  private readonly apiBase = environment.apiUrl;

  // =========================
  // Helpers
  // =========================
  private url(path: string): string {
    const base = String(this.apiBase || '').replace(/\/+$/, '');
    const p = String(path || '').replace(/^\/+/, '');
    return `${base}/${p}`;
  }

  // =========================
  // Providers (dashboard)
  // =========================
  async listProviders(params?: ListProvidersParams): Promise<ListProvidersResponse> {
    let hp = new HttpParams();

    if (params?.status) hp = hp.set('status', params.status);
    if (params?.craftCategoryId != null) hp = hp.set('craftCategoryId', String(params.craftCategoryId));
    if (params?.isBlocked != null) hp = hp.set('isBlocked', String(params.isBlocked));

    return await firstValueFrom(
      this.http.get<ListProvidersResponse>(this.url('dashboard/providers'), { params: hp })
    );
  }

  async getProvider(id: number): Promise<{ item: ProviderDto }> {
    return await firstValueFrom(
      this.http.get<{ item: ProviderDto }>(this.url(`dashboard/providers/${id}`))
    );
  }

  async approveProvider(id: number): Promise<any> {
    return await firstValueFrom(
      this.http.post(this.url(`dashboard/providers/${id}/approve`), {})
    );
  }

  async rejectProvider(id: number, reason: string): Promise<any> {
    return await firstValueFrom(
      this.http.post(this.url(`dashboard/providers/${id}/reject`), { reason })
    );
  }

  async blockProvider(id: number, reason: string): Promise<any> {
    return await firstValueFrom(
      this.http.post(this.url(`dashboard/providers/${id}/block`), { reason })
    );
  }

  async unblockProvider(id: number): Promise<any> {
    return await firstValueFrom(
      this.http.post(this.url(`dashboard/providers/${id}/unblock`), {})
    );
  }

  async getProviderDocument(id: number): Promise<{ document: ProviderDocumentDto | null }> {
    return await firstValueFrom(
      this.http.get<{ document: ProviderDocumentDto | null }>(this.url(`dashboard/providers/${id}/document`))
    );
  }

  // =========================
  // Craft Categories (dashboard)
  // =========================
  async listCraftCategories(): Promise<{ items: CraftCategoryDto[] }> {
    return await firstValueFrom(
      this.http.get<{ items: CraftCategoryDto[] }>(this.url('dashboard/providers/craft-categories'))
    );
  }

  async createCraftCategory(dto: { name: string; slug?: string; basePrice?: number }): Promise<{ item: CraftCategoryDto }> {
    return await firstValueFrom(
      this.http.post<{ item: CraftCategoryDto }>(this.url('dashboard/providers/craft-categories'), dto)
    );
  }

  async updateCraftCategory(
    id: number,
    patch: Partial<{ name: string; slug: string; basePrice: number }>
  ): Promise<{ item: CraftCategoryDto }> {
    return await firstValueFrom(
      this.http.patch<{ item: CraftCategoryDto }>(this.url(`dashboard/providers/craft-categories/${id}`), patch)
    );
  }

  async deleteCraftCategory(id: number): Promise<any> {
    return await firstValueFrom(
      this.http.delete(this.url(`dashboard/providers/craft-categories/${id}`))
    );
  }
}
