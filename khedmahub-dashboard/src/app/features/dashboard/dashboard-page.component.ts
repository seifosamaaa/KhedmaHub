import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { map, switchMap, tap } from 'rxjs';
import { fromEvent, timer, Subject } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { I18nService } from '../../core/i18n/i18n.service';
import { AuthService } from '../../core/auth/auth';
import { DashboardService } from '../../service/dashboard/dashboard.service';
import type { DashboardOverview } from '../../service/dashboard/dashboard.service';

type StatsKey =
  | 'totalOrders'
  | 'pendingOrders'
  | 'completedOrders'
  | 'totalClients'
  | 'totalProviders'
  | 'publicServices'
  | 'dashboardUsers';

type KpiDef = {
  key: StatsKey;
  icon: string;
  /** In-app route the KPI card links to. */
  link: string[];
};

type DashboardStats = Record<StatsKey, number>;

type StatsResult = {
  stats: DashboardStats;
  failedKeys: StatsKey[];
  overview: DashboardOverview | null;
};

const EMPTY_STATS: DashboardStats = {
  totalOrders: 0,
  pendingOrders: 0,
  completedOrders: 0,
  totalClients: 0,
  totalProviders: 0,
  publicServices: 0,
  dashboardUsers: 0,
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
    './dashboard-page.insights.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPageComponent {
  private readonly router = inject(Router);
  private readonly dashboard = inject(DashboardService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);

  /** Translation helper backed by the shared KhedmaHub dictionaries. */
  tr(key: string): string {
    return this.i18n.t(key);
  }

  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal<string | null>(null);

  /** Epoch ms of the last completed load. */
  readonly lastUpdated = signal<number | null>(null);

  /** Seconds since the last completed load — refreshed by a small ticker. */
  readonly secondsAgo = signal(0);

  isRtl = () => this.i18n.isRtl();
  dir = () => this.i18n.dir();

  readonly kpis = signal<KpiDef[]>([
    {
      key: 'totalOrders',
      icon: 'ri-file-list-3-line',
      link: ['/orders'],
    },
    {
      key: 'pendingOrders',
      icon: 'ri-time-line',
      link: ['/orders'],
    },
    {
      key: 'completedOrders',
      icon: 'ri-checkbox-circle-line',
      link: ['/orders'],
    },
    {
      key: 'totalClients',
      icon: 'ri-team-line',
      link: ['/clients'],
    },
    {
      key: 'totalProviders',
      icon: 'ri-tools-line',
      link: ['/providers', 'craftsmen-list'],
    },
    {
      key: 'publicServices',
      icon: 'ri-store-2-line',
      link: ['/services', 'service-list'],
    },
    {
      key: 'dashboardUsers',
      icon: 'ri-user-3-line',
      link: ['/users'],
    },
  ]);

  readonly stats = signal<DashboardStats>({ ...EMPTY_STATS });
  readonly overview = signal<DashboardOverview | null>(null);

  readonly attention = computed(() => this.overview()?.attention ?? null);
  readonly recentOrders = computed(() => this.overview()?.orders.recent ?? []);
  readonly recentClients = computed(() => this.overview()?.clients.recent ?? []);
  readonly recentProviders = computed(() => this.overview()?.providers.recent ?? []);
  readonly orderStatusEntries = computed(() =>
    this.statusEntries(this.overview()?.orders.perStatus, [
      'pending',
      'accepted',
      'rejected',
      'awaiting_client_confirmation',
      'completed',
      'cancelled',
    ]),
  );
  readonly providerStatusEntries = computed(() =>
    this.statusEntries(this.overview()?.providers.perStatus, ['pending', 'active', 'rejected']),
  );
  readonly trendPoints = computed(() => this.overview()?.orders.createdLast14Days ?? []);
  readonly maxOrderStatusCount = computed(() =>
    Math.max(1, ...this.orderStatusEntries().map((entry) => entry.count)),
  );
  readonly maxProviderStatusCount = computed(() =>
    Math.max(1, ...this.providerStatusEntries().map((entry) => entry.count)),
  );
  readonly maxTrendCount = computed(() =>
    Math.max(1, ...this.trendPoints().map((point) => point.count)),
  );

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
          // Surface a blocking loading state only before the first result.
          if (this.firstLoad) {
            this.loading.set(true);
          }
          this.refreshing.set(true);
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
      .subscribe(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        this.load();
      });

    if (typeof document !== 'undefined') {
      fromEvent(document, 'visibilitychange')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          if (document.visibilityState !== 'visible') return;

          const last = this.lastUpdated();
          if (last == null || Date.now() - last >= this.pollMs) {
            this.load();
          }
        });
    }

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
    if (this.loading() || this.refreshing()) {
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

  isAdmin(): boolean {
    return this.auth.role() === 'admin';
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

  statusEntries<T extends string>(source: Record<T, number> | undefined, order: readonly T[]): { status: T; count: number }[] {
    if (!source) return [];
    return order.map((status) => ({ status, count: Number(source[status] ?? 0) }));
  }

  formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    return String(value).slice(0, 10);
  }

  staleDaysText(): string {
    return String(this.attention()?.pendingOrdersOlderThanDays ?? 7);
  }

  statusLabel(status: string): string {
    return this.tr(`common.status.${status}`);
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
    return this.dashboard.getOverview().pipe(
      map((overview: DashboardOverview) => {
        const stats: DashboardStats = {
          totalOrders: overview.orders.total,
          pendingOrders: overview.orders.perStatus.pending,
          completedOrders: overview.orders.perStatus.completed,
          totalClients: overview.clients.total,
          totalProviders: overview.providers.total,
          publicServices: overview.services.total,
          dashboardUsers: overview.users.total,
        };

        return { stats, failedKeys: [], overview } satisfies StatsResult;
      }),
    );
  }

  private onLoadDone(result: StatsResult): void {
    this.stats.set(result.stats);
    this.overview.set(result.overview);
    this.firstLoad = false;
    this.loading.set(false);
    this.refreshing.set(false);
    this.lastUpdated.set(Date.now());
    this.secondsAgo.set(0);
    this.error.set(result.failedKeys.length > 0 ? 'partial' : null);
  }

  private onLoadFailed(): void {
    this.firstLoad = false;
    this.loading.set(false);
    this.refreshing.set(false);
    this.error.set('full');
  }

  goToAddUser(): void {
    void this.router.navigate(['/users'], {
      queryParams: { action: 'add' },
      fragment: 'add-user',
    });
  }

  goToAddServiceCategory(): void {
    void this.router.navigate(['/services', 'catalog'], {
      queryParams: { action: 'add' },
      fragment: 'add-service-category',
    });
  }

  goToAddCraftsmenCategory(): void {
    void this.router.navigate(['/providers', 'craftsmen'], {
      queryParams: { action: 'add' },
      fragment: 'add-craftsmen-category',
    });
  }

  goToPendingProviders(): void {
    void this.router.navigate(['/providers', 'craftsmen-list'], {
      state: { status: 'pending', isBlocked: false },
    });
  }

  goToStalePendingOrders(): void {
    void this.router.navigate(['/orders'], {
      state: {
        status: 'pending',
        olderThanDays: this.attention()?.pendingOrdersOlderThanDays ?? 7,
      },
    });
  }

  goToAwaitingConfirmation(): void {
    void this.router.navigate(['/orders'], {
      state: { status: 'awaiting_client_confirmation' },
    });
  }
}
