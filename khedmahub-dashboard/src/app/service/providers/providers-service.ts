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
  lat?: number | string | null;
  lng?: number | string | null;

  workFrom?: string | null;
  workTo?: string | null;

  ratingAvg?: number | null;
  ratingCount?: number | null;
  /** Admin-managed display override. Genuine review aggregates stay untouched. */
  adminRatingOverride?: number | string | null;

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

/** Explicit create payload. Status/blocking values are always set by the backend. */
export type CreateProviderDto = {
  name: string;
  phone: string;
  password: string;
  craftCategoryId: number;
  area?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  workFrom?: string | null;
  workTo?: string | null;
};

/**
 * Explicit full-edit payload. Blocking, credentials, ids, timestamps and the
 * genuine rating aggregate are intentionally excluded.
 */
export type UpdateProviderDto = Partial<
  Pick<
    ProviderDto,
    | 'name'
    | 'phone'
    | 'craftCategoryId'
    | 'area'
    | 'address'
    | 'lat'
    | 'lng'
    | 'workFrom'
    | 'workTo'
    | 'status'
    | 'adminRatingOverride'
  >
>;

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

  async createProvider(dto: CreateProviderDto): Promise<{ item: ProviderDto }> {
    return await firstValueFrom(
      this.http.post<{ item: ProviderDto }>(this.url('dashboard/providers'), dto)
    );
  }

  async getProvider(id: number): Promise<{ item: ProviderDto }> {
    return await firstValueFrom(
      this.http.get<{ item: ProviderDto }>(this.url(`dashboard/providers/${id}`))
    );
  }

  async updateProvider(id: number, patch: UpdateProviderDto): Promise<{ item: ProviderDto }> {
    return await firstValueFrom(
      this.http.patch<{ item: ProviderDto }>(this.url(`dashboard/providers/${id}`), patch)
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

  async deleteProvider(id: number): Promise<{ ok: boolean }> {
    return await firstValueFrom(
      this.http.delete<{ ok: boolean }>(this.url(`dashboard/providers/${id}`))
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
