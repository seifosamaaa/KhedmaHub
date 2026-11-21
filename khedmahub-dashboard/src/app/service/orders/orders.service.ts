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

/**
 * Statuses the dashboard is allowed to SET through the dedicated status route.
 * Mirrors `SETTABLE_STATUSES` in requests.controller.js — the backend remains
 * authoritative; this list only shapes the UI.
 */
export const DASHBOARD_SETTABLE_STATUSES = ['pending', 'accepted', 'rejected'] as const;
export type DashboardSettableStatus = (typeof DASHBOARD_SETTABLE_STATUSES)[number];

/**
 * New statuses offered for each current status. Self-transitions are accepted
 * idempotently by the backend but are deliberately excluded here: the selector
 * is for a *new* status, and an empty list means "no transition available".
 *
 * Other flow-owned statuses (awaiting_client_confirmation / completed /
 * cancelled) have no dashboard-settable next step.
 */
export const STATUS_TRANSITIONS: Readonly<
  Record<RequestStatus, readonly DashboardSettableStatus[]>
> = {
  pending: ['accepted', 'rejected'],
  accepted: ['rejected'],
  rejected: ['accepted'],
  awaiting_client_confirmation: [],
  completed: [],
  cancelled: [],
};

export function allowedStatusTransitions(
  current: RequestStatus | null | undefined
): readonly DashboardSettableStatus[] {
  if (!current) return [];
  return STATUS_TRANSITIONS[current] ?? [];
}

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
  orderNumber?: string | null;
  clientId: number;
  providerId: number;

  note?: string | null;
  status: RequestStatus;
  price?: number;

  createdAt?: string;
  updatedAt?: string;
  acceptedAt?: string | null;
  rejectedAt?: string | null;
  cancelledAt?: string | null;
  providerCompletedAt?: string | null;
  clientConfirmedAt?: string | null;
  completedAt?: string | null;

  Client?: ClientDto;
  Provider?: ProviderDto;
};

/** Options for the administrative Create/Edit Order form. */
export type OrderFormOptions = {
  clients: ClientDto[];
  crafts: CraftCategoryDto[];
  providers: ProviderDto[];
};

export type CreateOrderDto = {
  clientId: number;
  providerId: number;
  craftCategoryId: number;
  status: RequestStatus;
  price: number;
  note: string | null;
};

export type UpdateOrderDto = CreateOrderDto;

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

  // ===== Administrative form option loaders (existing records only) =====
  listClients(): Promise<{ items: ClientDto[] }> {
    const params = new HttpParams().set('limit', '200');
    return firstValueFrom(
      this.http.get<{ items: ClientDto[] }>(this.url('/clients'), { params })
    );
  }

  listCraftCategories(): Promise<{ items: CraftCategoryDto[] }> {
    return firstValueFrom(
      this.http.get<{ items: CraftCategoryDto[] }>(this.url('/catalog/craft-categories'))
    );
  }

  listProviders(craftCategoryId: number | null): Promise<{ items: ProviderDto[] }> {
    let params = new HttpParams().set('limit', '200');
    if (craftCategoryId != null) {
      params = params.set('craftCategoryId', String(craftCategoryId));
    }
    return firstValueFrom(
      this.http.get<{ items: ProviderDto[] }>(this.url('/providers'), { params })
    );
  }

  /** Full administrative create. The backend generates the order number. */
  createOrder(dto: CreateOrderDto): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.post<{ item: ServiceRequestDto }>(this.url('/requests'), dto));
  }

  /** Full administrative edit — uses the dedicated PATCH /:id endpoint. */
  updateOrder(id: Id, dto: UpdateOrderDto): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(
      this.http.patch<{ item: ServiceRequestDto }>(this.url(`/requests/${id}`), dto)
    );
  }

  /** Note-only edit — status/ownership/timestamps are never sent here. */
  updateNote(id: Id, note: string | null): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.patch<{ item: ServiceRequestDto }>(this.url(`/requests/${id}/note`), { note }));
  }

  setStatus(id: Id, status: RequestStatus): Promise<{ item: ServiceRequestDto }> {
    return firstValueFrom(this.http.patch<{ item: ServiceRequestDto }>(this.url(`/requests/${id}/status`), { status }));
  }

  deleteRequest(id: Id): Promise<{ ok: true }> {
    return firstValueFrom(this.http.delete<{ ok: true }>(this.url(`/requests/${id}`)));
  }
}
