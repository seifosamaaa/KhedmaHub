// orders.service.ts
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../core/config/enviroment';

export type Id = number;

// All six statuses of the backend service_requests enum (requests.controller.js).
export const REQUEST_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'awaiting_client_confirmation',
  'completed',
  'cancelled',
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type PerStatusCounts = Record<RequestStatus, number>;

export type CraftCategoryDto = {
  id: number;
  name: string;
  slug: string;
};

export type ClientDto = {
  id: number;
  name: string;
  phone?: string | null;
  area?: string | null;
  address?: string | null;
};

export type ProviderDto = {
  id: number;
  name: string;
  phone?: string | null;
  area?: string | null;
  address?: string | null;
  craftCategoryId?: number | null;
  CraftCategory?: CraftCategoryDto;
};

export type ServiceRequestDto = {
  id: number;
  clientId: number;
  providerId: number;

  note?: string | null;
  status: RequestStatus;

  createdAt?: string;
  updatedAt?: string;
  acceptedAt?: string | null;
  rejectedAt?: string | null;

  Client?: ClientDto;
  Provider?: ProviderDto;
};

export type ListRequestsQuery = {
  status?: RequestStatus;
  clientId?: number;
  providerId?: number;
  craftCategoryId?: number;
  area?: string;
  q?: string;
  olderThanDays?: number;
};

export type ListRequestsResponse = { items: ServiceRequestDto[] };

export type StatsResponse = {
  totalRequests: number;
  perStatus: PerStatusCounts;
  perCraft: Array<{ craftCategoryId: number; craftName: string | null; count: number }>;
};

export type CreateRequestDto = {
  clientId: number;
  providerId: number;
  note?: string | null;
};

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);

  private readonly BASE = String(environment.apiUrl || '').replace(/\/$/, '');
  private readonly DASHBOARD_PREFIX = '/dashboard';

  private url(path: string) {
    return `${this.BASE}${this.DASHBOARD_PREFIX}${path}`;
  }

  listRequests(query?: ListRequestsQuery): Promise<ListRequestsResponse> {
    let params = new HttpParams();

    if (query?.status) params = params.set('status', String(query.status));
    if (query?.clientId != null) params = params.set('clientId', String(query.clientId));
    if (query?.providerId != null) params = params.set('providerId', String(query.providerId));
    if (query?.craftCategoryId != null) params = params.set('craftCategoryId', String(query.craftCategoryId));
    if (query?.area) params = params.set('area', String(query.area));
    if (query?.q) params = params.set('q', String(query.q));
    if (query?.olderThanDays != null) params = params.set('olderThanDays', String(query.olderThanDays));

    return firstValueFrom(this.http.get<ListRequestsResponse>(this.url('/requests'), { params }));
  }

  stats(): Promise<StatsResponse> {
    return firstValueFrom(this.http.get<StatsResponse>(this.url('/requests/stats')));
  }

  getRequest(id: Id): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.get<{ item: ServiceRequestDto }>(this.url(`/requests/${id}`)));
  }

  // ✅ POST (backend added)
  createRequest(dto: CreateRequestDto): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.post<{ item: ServiceRequestDto }>(this.url('/requests'), dto));
  }

  setStatus(id: Id, status: RequestStatus): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.patch<{ item: ServiceRequestDto }>(this.url(`/requests/${id}/status`), { status }));
  }

  deleteRequest(id: Id): Promise<{ ok: true }> {
    return firstValueFrom(this.http.delete<{ ok: true }>(this.url(`/requests/${id}`)));
  }
}
