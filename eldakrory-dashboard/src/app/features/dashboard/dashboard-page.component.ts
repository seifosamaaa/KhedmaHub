import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { forkJoin, of, timer } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

type StatsKey = 'users' | 'services' | 'providers' | 'orders' | 'clients';

type KpiDef = {
  key: StatsKey;
  label: string;
  hint?: string;
  icon: string;
  endpoint: string;
  params?: Record<string, string | number | boolean>;
  paging?: 'page' | 'offset';
  suffix?: string;
};

type DashboardStats = Record<StatsKey, number>;

type AnyListResponse = {
  total?: number;
  count?: number;
  items?: unknown[];
  data?: unknown[];
  rows?: unknown[];
  meta?: any;
  pagination?: any;
  result?: any;
};

const API_DASHBOARD = 'http://localhost:4000/api/dashboard';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  templateUrl: './dashboard-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPageComponent {
  private router = inject(Router);
  private http = inject(HttpClient);
  private destroyRef = inject(DestroyRef);

  loading = signal(true);
  error = signal<string | null>(null);

  // KPIs
  kpis = signal<KpiDef[]>([
    {
      key: 'users',
      label: 'Users',
      hint: 'Total users',
      icon: 'ri-user-3-line',
      endpoint: `${API_DASHBOARD}/auth/users`,
      paging: 'offset',
      suffix: 'TOTAL',
    },
    {
      key: 'clients',
      label: 'Clients',
      hint: 'Total clients',
      icon: 'ri-team-line',
      endpoint: `${API_DASHBOARD}/clients`,
      paging: 'offset',
      suffix: 'TOTAL',
    },
    {
      key: 'services',
      label: 'Services',
      hint: 'Public services',
      icon: 'ri-store-2-line',
      endpoint: `${API_DASHBOARD}/catalog/public-services`,
      paging: 'offset',
      suffix: 'TOTAL',
    },
    {
      key: 'providers',
      label: 'Craftsmen',
      hint: 'Providers list',
      icon: 'ri-tools-line',
      endpoint: `${API_DASHBOARD}/providers`,
      paging: 'page',
      suffix: 'TOTAL',
    },
    {
      key: 'orders',
      label: 'Requests',
      hint: 'Orders/requests',
      icon: 'ri-file-list-3-line',
      endpoint: `${API_DASHBOARD}/requests`,
      paging: 'offset',
      suffix: 'TOTAL',
    },
  ]);

  stats = signal<DashboardStats>({
    users: 0,
    clients: 0,
    services: 0,
    providers: 0,
    orders: 0,
  });

  private pollMs = 30_000;

  constructor() {
    timer(0, this.pollMs)
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(() => this.fetchAllStats()),
        tap(() => {
          this.loading.set(false);
          this.error.set(null);
        }),
        catchError(() => {
          this.loading.set(false);
          this.error.set('Failed to load KPIs');
          return of({ users: 0, clients: 0, services: 0, providers: 0, orders: 0 } as DashboardStats);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((s) => this.stats.set(s));
  }

  refreshNow() {
    this.loading.set(true);
    this.fetchAllStats()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.stats.set(s);
          this.loading.set(false);
          this.error.set(null);
        },
        error: () => {
          this.loading.set(false);
          this.error.set('Failed to load KPIs');
        },
      });
  }

  statOf(key: StatsKey): number {
    return this.stats()[key] ?? 0;
  }

  trackByKpi = (_: number, k: KpiDef) => k.key;

  // ✅ KPI bar width based on max value in stats
  barPercent(key: StatsKey): number {
    const s = this.stats();
    const max = this.maxStatValue();

    const v = Number(s[key] ?? 0);
    if (!Number.isFinite(v) || v <= 0) return 0;
    if (max <= 0) return 0;

    const raw = (v / max) * 100;

    const min = 12; // keep visible if non-zero
    const clamped = Math.max(min, Math.min(100, raw));
    return Math.round(clamped);
  }

  private maxStatValue(): number {
    const s = this.stats();
    const keys: StatsKey[] = ['users', 'clients', 'services', 'providers', 'orders'];

    let max = 0;
    for (const k of keys) {
      const v = Number(s[k] ?? 0);
      if (Number.isFinite(v) && v > max) max = v;
    }
    return max;
  }

  private fetchAllStats() {
    const defs = this.kpis();
    const tasks = defs.map((k) => this.fetchTotal(k));
    return forkJoin(tasks).pipe(
      map((values) => {
        const out: DashboardStats = { users: 0, clients: 0, services: 0, providers: 0, orders: 0 };
        defs.forEach((k, i) => (out[k.key] = values[i] ?? 0));
        return out;
      })
    );
  }

  private fetchTotal(def: KpiDef) {
    const params = this.buildLightParams(def);
    return this.http.get<AnyListResponse>(def.endpoint, { params }).pipe(
      map((res) => this.extractTotal(res)),
      catchError(() => of(0))
    );
  }

  private buildLightParams(def: KpiDef): HttpParams {
    let params = new HttpParams();

    if ((def.paging ?? 'page') === 'offset') {
      params = params.set('limit', '1').set('offset', '0');
    } else {
      params = params.set('page', '1').set('limit', '1');
    }

    if (def.params) {
      for (const [k, v] of Object.entries(def.params)) params = params.set(k, String(v));
    }

    return params;
  }

  private extractTotal(res: AnyListResponse): number {
    if (typeof res?.total === 'number' && Number.isFinite(res.total)) return res.total;
    if (typeof res?.count === 'number' && Number.isFinite(res.count)) return res.count;

    const metaTotal =
      res?.meta?.total ??
      res?.meta?.count ??
      res?.meta?.totalItems ??
      res?.meta?.totalCount ??
      res?.result?.total ??
      res?.result?.count;
    if (typeof metaTotal === 'number' && Number.isFinite(metaTotal)) return metaTotal;

    const pagTotal =
      res?.pagination?.total ??
      res?.pagination?.count ??
      res?.pagination?.totalItems ??
      res?.pagination?.totalCount;
    if (typeof pagTotal === 'number' && Number.isFinite(pagTotal)) return pagTotal;

    const arr = res?.items ?? res?.data ?? res?.rows;
    if (Array.isArray(arr)) return arr.length;

    if (Array.isArray(res as any)) return (res as any).length;

    return 0;
  }

  // Quick Actions
  goToAddUser() {
    this.router.navigate(['/users'], { queryParams: { action: 'add' }, fragment: 'add-user' });
  }

  goToAddServiceCategory() {
    this.router.navigate(['/services'], {
      queryParams: { action: 'add-category' },
      fragment: 'add-service-category',
    });
  }

  goToAddCraftsmenCategory() {
    this.router.navigate(['/providers'], {
      queryParams: { action: 'add-category' },
      fragment: 'add-craftsmen-category',
    });
  }
}
