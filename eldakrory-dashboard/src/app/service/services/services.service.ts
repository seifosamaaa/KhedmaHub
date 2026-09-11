// src/app/service/services/services.service.ts
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../core/config/enviroment';

export type Id = number;

export type ServiceCategoryDto = {
  id: number;
  name: string;
  slug: string;
  servicesCount?: number;
  createdAt?: string;
  updatedAt?: string;
};

export type PublicServiceDto = {
  id: number;
  categoryId: number;

  name: string;
  phone?: string | null;

  area?: string | null;
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;

  openFrom?: string | null;
  openTo?: string | null;

  menuUrl?: string | null; // ✅ matches backend

  ratingAvg?: number;
  ratingCount?: number;

  createdAt?: string;
  updatedAt?: string;

  ServiceCategory?: ServiceCategoryDto;
};

export type ListServiceCategoriesResponse = { items: ServiceCategoryDto[] };
export type CreateServiceCategoryResponse = { item: ServiceCategoryDto };
export type UpdateServiceCategoryResponse = { item: ServiceCategoryDto };
export type DeleteResponse = { message: string };

export type ListPublicServicesQuery = {
  categoryId?: number;
  search?: string; // backend supports name LIKE
  area?: string;   // backend uses exact match, but we won't use it now
};

export type ListPublicServicesResponse = { items: PublicServiceDto[] };
export type CreatePublicServiceResponse = { item: PublicServiceDto };
export type UpdatePublicServiceResponse = { item: PublicServiceDto };

export type CreateServiceCategoryDto = {
  name: string;
  slug?: string;
};

export type UpdateServiceCategoryDto = {
  name?: string;
  slug?: string;
};

export type CreatePublicServiceDto = {
  categoryId: number;
  name: string;
  phone?: string | null;
  area?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  openFrom?: string | null;
  openTo?: string | null;
  menuUrl?: string | null; // ✅ matches backend
};

export type UpdatePublicServiceDto = Partial<CreatePublicServiceDto>;

@Injectable({ providedIn: 'root' })
export class ServicesService {
  private readonly http = inject(HttpClient);

  private readonly BASE = String(environment.apiUrl || '').replace(/\/$/, '');
  private readonly DASHBOARD_PREFIX = '/dashboard';
  private readonly CATALOG_PREFIX = '/catalog';

  private url(path: string) {
    return `${this.BASE}${this.DASHBOARD_PREFIX}${this.CATALOG_PREFIX}${path}`;
  }

  // =========================
  // Service Categories CRUD
  // =========================
  listServiceCategories(): Promise<ListServiceCategoriesResponse> {
    return firstValueFrom(
      this.http.get<ListServiceCategoriesResponse>(this.url('/service-categories'))
    );
  }

  createServiceCategory(dto: CreateServiceCategoryDto): Promise<CreateServiceCategoryResponse> {
    return firstValueFrom(
      this.http.post<CreateServiceCategoryResponse>(this.url('/service-categories'), dto)
    );
  }

  updateServiceCategory(id: Id, patch: UpdateServiceCategoryDto): Promise<UpdateServiceCategoryResponse> {
    return firstValueFrom(
      this.http.put<UpdateServiceCategoryResponse>(this.url(`/service-categories/${id}`), patch)
    );
  }

  deleteServiceCategory(id: Id): Promise<DeleteResponse> {
    return firstValueFrom(
      this.http.delete<DeleteResponse>(this.url(`/service-categories/${id}`))
    );
  }

  // =========================
  // Public Services CRUD
  // =========================
  listPublicServices(query?: ListPublicServicesQuery): Promise<ListPublicServicesResponse> {
    let params = new HttpParams();

    if (query?.categoryId != null) params = params.set('categoryId', String(query.categoryId));
    if (query?.search) params = params.set('search', String(query.search));
    if (query?.area) params = params.set('area', String(query.area));

    return firstValueFrom(
      this.http.get<ListPublicServicesResponse>(this.url('/public-services'), { params })
    );
  }

  createPublicService(dto: CreatePublicServiceDto): Promise<CreatePublicServiceResponse> {
    return firstValueFrom(
      this.http.post<CreatePublicServiceResponse>(this.url('/public-services'), dto)
    );
  }

  updatePublicService(id: Id, patch: UpdatePublicServiceDto): Promise<UpdatePublicServiceResponse> {
    return firstValueFrom(
      this.http.put<UpdatePublicServiceResponse>(this.url(`/public-services/${id}`), patch)
    );
  }

  deletePublicService(id: Id): Promise<DeleteResponse> {
    return firstValueFrom(
      this.http.delete<DeleteResponse>(this.url(`/public-services/${id}`))
    );
  }
}
