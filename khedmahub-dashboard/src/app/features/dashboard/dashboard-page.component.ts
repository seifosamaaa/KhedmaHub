import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, RouterModule } from '@angular/router';
import { catchError, map, switchMap, tap } from 'rxjs';
import { forkJoin, of, Subject, timer } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { environment } from '../../core/config/enviroment';
import { I18nService } from '../../core/i18n/i18n.service';

type StatsKey = 'users' | 'services' | 'providers' | 'orders' | 'clients';

type KpiDef = {
  key: StatsKey;
  icon: string;
  endpoint: string;
  params?: Record<string, string | number | boolean>;
  paging?: 'page' | 'offset';
  /** In-app route the KPI card links to. */
  link: string[];
};

type DashboardStats = Record<StatsKey, number>;

type AnyListResponse = {
  total?: number;
  count?: number;
  items?: unknown[];
  data?: unknown[];
  rows?: unknown[];
  meta?: {
    total?: number;
    count?: number;
    totalItems?: number;
    totalCount?: number;
  };
  pagination?: {
    total?: number;
    count?: number;
    totalItems?: number;
    totalCount?: number;
  };
  result?: {
    total?: number;
    count?: number;
  };
};

type StatsResult = {
  stats: DashboardStats;
  failedKeys: StatsKey[];
};

const EMPTY_STATS: DashboardStats = {
  users: 0,
  clients: 0,
  services: 0,
  providers: 0,
  orders: 0,
};

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './dashboard-page.component.html',
  styleUrls: [
    './dashboard-page.component.scss',
    './dashboard-page.metrics.scss',
    './dashboard-page.responsive.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPageComponent {
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);

  /** Translation helper backed by the shared KhedmaHub dictionaries. */
  tr(key: string): string {
    return this.i18n.t(key);
  }

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  /** Epoch ms of the last completed load. */
  readonly lastUpdated = signal<number | null>(null);

  /** Seconds since the last completed load — refreshed by a small ticker. */
  readonly secondsAgo = signal(0);

  isRtl = () => this.i18n.isRtl();
  dir = () => this.i18n.dir();

  readonly kpis = signal<KpiDef[]>([
    {
      key: 'users',
      icon: 'ri-user-3-line',
      endpoint: `${environment.apiUrl}/dashboard/auth/users`,
      paging: 'offset',
      link: ['/users'],
    },
    {
      key: 'clients',
      icon: 'ri-team-line',
      endpoint: `${environment.apiUrl}/dashboard/clients`,
      paging: 'offset',
      link: ['/clients'],
    },
    {
      key: 'services',
      icon: 'ri-store-2-line',
      endpoint: `${environment.apiUrl}/dashboard/catalog/public-services`,
      paging: 'offset',
      link: ['/services', 'service-list'],
    },
    {
      key: 'providers',
      icon: 'ri-tools-line',
      endpoint: `${environment.apiUrl}/dashboard/providers`,
      paging: 'page',
      link: ['/providers', 'craftsmen-list'],
    },
    {
      key: 'orders',
      icon: 'ri-file-list-3-line',
      endpoint: `${environment.apiUrl}/dashboard/requests`,
      paging: 'offset',
      link: ['/orders'],
    },
  ]);

  readonly stats = signal<DashboardStats>({ ...EMPTY_STATS });

  private readonly pollMs = 30_000;
  private readonly tickMs = 5_000;
  private readonly load$ = new Subject<void>();
  private firstLoad = true;

  constructor() {
    // Single load path: the poll timer, the refresh button and the retry
    // button all trigger the same stream.
    this.load$
      .pipe(
        tap(() => {
          // Only surface the blocking loading state before the first result.
          if (this.firstLoad) {
            this.loading.set(true);
          }
        }),
        switchMap(() => this.fetchAllStats()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => this.onLoadDone(result),
        error: () => this.onLoadFailed(),
      });

    timer(0, this.pollMs)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());

    // Ticker for the relative "Updated Xs ago" indicator.
    timer(this.tickMs, this.tickMs)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const last = this.lastUpdated();

        if (last != null) {
          this.secondsAgo.set(Math.max(0, Math.round((Date.now() - last) / 1000)));
        }
      });
  }

  /** Triggers the shared load stream; used by poll, refresh and retry. */
  load(): void {
    this.load$.next();
  }

  refreshNow(): void {
    this.load();
  }

  updatedLabel(): string {
    if (this.loading()) {
      return this.tr('dashboardPages.hero.updating');
    }

    const last = this.lastUpdated();

    if (last == null || this.secondsAgo() < 5) {
      return this.tr('dashboardPages.hero.updatedJustNow');
    }

    return this.tr('dashboardPages.hero.updatedAgo').replace(
      '{s}',
      String(this.secondsAgo()),
    );
  }

  isArabic(): boolean {
    return this.i18n.isRtl();
  }

  metricLabel(key: StatsKey): string {
    return this.tr(`dashboardPages.kpis.${key}`);
  }

  metricHint(key: StatsKey): string {
    return this.tr(`dashboardPages.kpisHint.${key}`);
  }

  kpiRoute(kpi: KpiDef): string[] {
    return kpi.link;
  }

  /** True when a load finished and every metric is still zero. */
  hasNoData(): boolean {
    if (this.loading()) return false;

    return Object.values(this.stats()).every((value) => !Number(value));
  }

  statOf(key: StatsKey): number {
    return this.stats()[key] ?? 0;
  }

  trackByKpi = (_: number, kpi: KpiDef): StatsKey => kpi.key;

  /** Percent of the largest current count (pure comparison, no floor). */
  barPercent(key: StatsKey): number {
    const value = Number(this.stats()[key] ?? 0);
    const max = this.maxStatValue();

    if (!Number.isFinite(value) || value <= 0 || max <= 0) {
      return 0;
    }

    return Math.round(Math.min(100, (value / max) * 100));
  }

  private maxStatValue(): number {
    return Math.max(
      0,
      ...Object.values(this.stats()).map((value) =>
        Number.isFinite(value) ? value : 0,
      ),
    );
  }

  /** The one and only fetch path for dashboard data. */
  private fetchAllStats() {
    const definitions = this.kpis();

    return forkJoin(
      definitions.map((definition) => this.fetchTotal(definition)),
    ).pipe(
      map((results) => {
        const stats: DashboardStats = { ...EMPTY_STATS };
        const failedKeys: StatsKey[] = [];

        definitions.forEach((definition, index) => {
          const result = results[index];

          if (result.failed) {
            failedKeys.push(definition.key);
          } else {
            stats[definition.key] = result.total;
          }
        });

        return { stats, failedKeys } satisfies StatsResult;
      }),
    );
  }

  private fetchTotal(definition: KpiDef) {
    const params = this.buildLightParams(definition);

    return this.http
      .get<AnyListResponse | unknown[]>(definition.endpoint, { params })
      .pipe(
        map((response) => ({
          total: this.extractTotal(response),
          failed: false,
        })),
        catchError(() => of({ total: 0, failed: true })),
      );
  }

  private buildLightParams(definition: KpiDef): HttpParams {
    let params = new HttpParams();

    if ((definition.paging ?? 'page') === 'offset') {
      params = params.set('limit', '1').set('offset', '0');
    } else {
      params = params.set('page', '1').set('limit', '1');
    }

    if (definition.params) {
      for (const [key, value] of Object.entries(definition.params)) {
        params = params.set(key, String(value));
      }
    }

    return params;
  }

  private extractTotal(response: AnyListResponse | unknown[]): number {
    if (Array.isArray(response)) {
      return response.length;
    }

    if (!response || typeof response !== 'object') {
      return 0;
    }

    const res = response as AnyListResponse;

    const candidates = [
      res.total,
      res.count,
      res.meta?.total,
      res.meta?.count,
      res.meta?.totalItems,
      res.meta?.totalCount,
      res.result?.total,
      res.result?.count,
      res.pagination?.total,
      res.pagination?.count,
      res.pagination?.totalItems,
      res.pagination?.totalCount,
    ];

    for (const candidate of candidates) {
      if (
        typeof candidate === 'number' &&
        Number.isFinite(candidate) &&
        candidate >= 0
      ) {
        return candidate;
      }
    }

    const list = res.items ?? res.data ?? res.rows;

    if (Array.isArray(list)) {
      return list.length;
    }

    return 0;
  }

  private onLoadDone(result: StatsResult): void {
    this.stats.set(result.stats);
    this.firstLoad = false;
    this.loading.set(false);
    this.lastUpdated.set(Date.now());
    this.secondsAgo.set(0);
    this.error.set(result.failedKeys.length > 0 ? 'partial' : null);
  }

  private onLoadFailed(): void {
    this.firstLoad = false;
    this.loading.set(false);
    this.error.set('full');
  }

  goToAddUser(): void {
    void this.router.navigate(['/users'], {
      queryParams: { action: 'add' },
      fragment: 'add-user',
    });
  }

  goToAddServiceCategory(): void {
    void this.router.navigate(['/services'], {
      queryParams: { action: 'add-category' },
      fragment: 'add-service-category',
    });
  }

  goToAddCraftsmenCategory(): void {
    void this.router.navigate(['/providers'], {
      queryParams: { action: 'add-category' },
      fragment: 'add-craftsmen-category',
    });
  }
}
