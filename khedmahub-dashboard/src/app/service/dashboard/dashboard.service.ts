import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { environment } from '../../core/config/enviroment';
import type { RequestStatus } from '../orders/orders.service';
import type { ProviderStatus } from '../providers/providers-service';

export type DashboardRequestStatus = RequestStatus;
export type DashboardProviderStatus = ProviderStatus;

export interface DashboardOverviewRecentClient {
  id: number;
  name: string;
  createdAt: string;
}

export interface DashboardOverviewRecentProvider {
  id: number;
  name: string;
  status: DashboardProviderStatus;
  createdAt: string;
}

export interface DashboardOverviewRecentOrder {
  id: number;
  status: DashboardRequestStatus;
  createdAt: string;
  client: { id: number; name: string } | null;
  provider: { id: number; name: string } | null;
}

export interface DashboardOverviewTrendPoint {
  date: string;
  count: number;
}

export interface DashboardOverview {
  generatedAt: string;

  orders: {
    total: number;
    perStatus: Record<DashboardRequestStatus, number>;
    createdLast14Days: DashboardOverviewTrendPoint[];
    recent: DashboardOverviewRecentOrder[];
  };

  clients: {
    total: number;
    recent: DashboardOverviewRecentClient[];
  };

  providers: {
    total: number;
    perStatus: Record<DashboardProviderStatus, number>;
    blocked: number;
    pendingApprovals: number;
    recent: DashboardOverviewRecentProvider[];
  };

  services: {
    total: number;
  };

  users: {
    total: number;
  };

  attention: {
    pendingProviderApprovals: number;
    pendingOrdersOlderThanDays: number;
    pendingOrdersOldCount: number;
    awaitingClientConfirmation: number;
  };
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  private readonly base = String(environment.apiUrl || '').replace(/\/+$/, '');

  getOverview(): Observable<DashboardOverview> {
    return this.http.get<DashboardOverview>(`${this.base}/dashboard/overview`);
  }
}
