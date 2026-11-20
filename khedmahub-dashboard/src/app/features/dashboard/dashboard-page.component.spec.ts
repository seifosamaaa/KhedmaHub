import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import {
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  MissingTranslationHandler,
  MissingTranslationHandlerParams,
  TranslateLoader,
  TranslateModule,
  TranslateService,
} from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { vi } from 'vitest';

import { DashboardPageComponent } from './dashboard-page.component';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import ar from '../../core/i18n/ar.json';
import en from '../../core/i18n/en.json';

@Component({ template: '' })
class DummyRouteComponent {}

class InMemoryTranslateLoader implements TranslateLoader {
  private readonly map: Record<string, any> = { ar, en };
  getTranslation(lang: string): Observable<any> {
    return of(this.map[lang] ?? {});
  }
}

class ReturnKeyMissingHandler implements MissingTranslationHandler {
  handle(params: MissingTranslationHandlerParams) {
    return params.key;
  }
}

const OVERVIEW_URL = (r: any) => r.url.includes('/dashboard/overview');

const MOCK_OVERVIEW = {
  generatedAt: '2026-11-20T12:38:12.475Z',
  orders: {
    total: 25,
    perStatus: {
      pending: 7,
      accepted: 6,
      rejected: 5,
      awaiting_client_confirmation: 3,
      completed: 2,
      cancelled: 2,
    },
    createdLast14Days: [{ date: '2026-11-20', count: 0 }],
    recent: [],
  },
  clients: { total: 16, recent: [] },
  providers: {
    total: 14,
    perStatus: { pending: 3, active: 8, rejected: 3 },
    blocked: 2,
    pendingApprovals: 2,
    recent: [],
  },
  services: { total: 5 },
  users: { total: 5 },
  attention: {
    pendingProviderApprovals: 2,
    pendingOrdersOlderThanDays: 7,
    pendingOrdersOldCount: 5,
    awaitingClientConfirmation: 3,
  },
};

describe('DashboardPageComponent (Phase 2.2 KPIs)', () => {
  let component: DashboardPageComponent;
  let fixture: ComponentFixture<DashboardPageComponent>;
  let http: HttpTestingController;
  let router: Router;

  async function flushOverview(overview: any = MOCK_OVERVIEW) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    const req = http.expectOne(OVERVIEW_URL);
    expect(req.request.method).toBe('GET');
    req.flush(overview);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        DashboardPageComponent,
        TranslateModule.forRoot({
          fallbackLang: 'en',
          loader: {
            provide: TranslateLoader,
            useFactory: () => new InMemoryTranslateLoader(),
            deps: [],
          },
          missingTranslationHandler: {
            provide: MissingTranslationHandler,
            useClass: ReturnKeyMissingHandler,
          },
        }),
      ],
      providers: [
        provideRouter([{ path: '**', component: DummyRouteComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    await firstValueFrom(translate.use('en'));

    fixture = TestBed.createComponent(DashboardPageComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);

    fixture.detectChanges();
    await flushOverview();
  });

  afterEach(() => {
    http.verify();
  });

  it('displays all seven KPI values from the overview response', () => {
    expect(component.statOf('totalOrders')).toBe(25);
    expect(component.statOf('pendingOrders')).toBe(7);
    expect(component.statOf('completedOrders')).toBe(2);
    expect(component.statOf('totalClients')).toBe(16);
    expect(component.statOf('totalProviders')).toBe(14);
    expect(component.statOf('publicServices')).toBe(5);
    expect(component.statOf('dashboardUsers')).toBe(5);
  });

  it('uses pending and completed status fields for order KPIs', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      orders: {
        ...MOCK_OVERVIEW.orders,
        perStatus: { ...MOCK_OVERVIEW.orders.perStatus, pending: 9, completed: 4 },
      },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.statOf('pendingOrders')).toBe(9);
    expect(component.statOf('completedOrders')).toBe(4);
  });

  it('uses overview.users.total for Dashboard Users', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      users: { total: 42 },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.statOf('dashboardUsers')).toBe(42);
  });

  it('updates all KPI values after a successful refresh', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      orders: { ...MOCK_OVERVIEW.orders, total: 30 },
      clients: { ...MOCK_OVERVIEW.clients, total: 17 },
      providers: { ...MOCK_OVERVIEW.providers, total: 15 },
      services: { total: 6 },
      users: { total: 6 },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.statOf('totalOrders')).toBe(30);
    expect(component.statOf('totalClients')).toBe(17);
    expect(component.statOf('totalProviders')).toBe(15);
    expect(component.statOf('publicServices')).toBe(6);
    expect(component.statOf('dashboardUsers')).toBe(6);
  });

  it('maps KPI navigation targets', () => {
    const byKey = new Map(component.kpis().map((kpi) => [kpi.key, kpi]));
    expect(byKey.get('totalOrders')?.link).toEqual(['/orders']);
    expect(byKey.get('pendingOrders')?.link).toEqual(['/orders']);
    expect(byKey.get('completedOrders')?.link).toEqual(['/orders']);
    expect(byKey.get('totalClients')?.link).toEqual(['/clients']);
    expect(byKey.get('totalProviders')?.link).toEqual(['/providers', 'craftsmen-list']);
    expect(byKey.get('publicServices')?.link).toEqual(['/services', 'service-list']);
    expect(byKey.get('dashboardUsers')?.link).toEqual(['/users']);
  });

  it('navigates pending provider approvals with clean URL and router state', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.goToPendingProviders();

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/providers', 'craftsmen-list'],
      { state: { status: 'pending', isBlocked: false } },
    );
  });

  it('navigates stale pending orders with clean URL and router state', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.goToStalePendingOrders();

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/orders'],
      { state: { status: 'pending', olderThanDays: 7 } },
    );
  });

  it('navigates awaiting confirmation with clean URL and router state', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.goToAwaitingConfirmation();

    expect(navigateSpy).toHaveBeenCalledWith(
      ['/orders'],
      { state: { status: 'awaiting_client_confirmation' } },
    );
  });

  it('navigates Quick Actions to the corrected destinations', async () => {

    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.goToAddServiceCategory();
    expect(navigateSpy).toHaveBeenCalledWith(
      ['/services', 'catalog'],
      { queryParams: { action: 'add' }, fragment: 'add-service-category' },
    );

    component.goToAddCraftsmenCategory();
    expect(navigateSpy).toHaveBeenCalledWith(
      ['/providers', 'craftsmen'],
      { queryParams: { action: 'add' }, fragment: 'add-craftsmen-category' },
    );
  });

  it('resolves every KPI label in both Arabic and English', async () => {
    const translate = TestBed.inject(TranslateService);
    const keys = component.kpis().map((kpi) => `dashboardPages.kpis.${kpi.key}`);

    await firstValueFrom(translate.use('en'));
    for (const key of keys) {
      expect(translate.instant(key)).not.toBe(key);
    }

    await firstValueFrom(translate.use('ar'));
    for (const key of keys) {
      expect(translate.instant(key)).not.toBe(key);
    }
  });

  it('exposes attention values from the overview response', () => {
    expect(component.attention()?.pendingProviderApprovals).toBe(2);
    expect(component.attention()?.pendingOrdersOldCount).toBe(5);
    expect(component.attention()?.pendingOrdersOlderThanDays).toBe(7);
    expect(component.attention()?.awaitingClientConfirmation).toBe(3);
  });

  it('handles zero attention values', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      attention: {
        pendingProviderApprovals: 0,
        pendingOrdersOlderThanDays: 7,
        pendingOrdersOldCount: 0,
        awaitingClientConfirmation: 0,
      },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.attention()?.pendingProviderApprovals).toBe(0);
    expect(component.attention()?.pendingOrdersOldCount).toBe(0);
    expect(component.attention()?.awaitingClientConfirmation).toBe(0);
  });

  it('exposes recent orders, clients, and providers from the overview response', () => {
    expect(component.recentOrders().length).toBe(0);
    expect(component.recentClients().length).toBe(0);
    expect(component.recentProviders().length).toBe(0);
  });

  it('handles nullable recent order relationships without errors', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      orders: {
        ...MOCK_OVERVIEW.orders,
        recent: [
          {
            id: 99,
            status: 'pending',
            createdAt: '2026-11-20T10:15:00.000Z',
            client: null,
            provider: null,
          },
        ],
      },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.recentOrders().length).toBe(1);
    expect(component.recentOrders()[0].client).toBeNull();
    expect(component.recentOrders()[0].provider).toBeNull();
    expect(component.formatDate(component.recentOrders()[0].createdAt)).toBe('2026-11-20');
  });

  it('handles empty recent lists', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      orders: { ...MOCK_OVERVIEW.orders, recent: [] },
      clients: { ...MOCK_OVERVIEW.clients, recent: [] },
      providers: { ...MOCK_OVERVIEW.providers, recent: [] },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.recentOrders()).toEqual([]);
    expect(component.recentClients()).toEqual([]);
    expect(component.recentProviders()).toEqual([]);
  });

  it('builds order and provider status distributions from overview data', () => {
    const orderEntries = component.orderStatusEntries();
    const providerEntries = component.providerStatusEntries();

    expect(orderEntries.map((entry) => entry.status)).toEqual([
      'pending',
      'accepted',
      'rejected',
      'awaiting_client_confirmation',
      'completed',
      'cancelled',
    ]);
    expect(orderEntries.find((entry) => entry.status === 'pending')?.count).toBe(7);
    expect(providerEntries.map((entry) => entry.status)).toEqual(['pending', 'active', 'rejected']);
    expect(providerEntries.find((entry) => entry.status === 'active')?.count).toBe(8);
  });

  it('uses the 14-day trend dates and values from the overview response', async () => {
    component.refreshNow();
    const req = http.expectOne(OVERVIEW_URL);
    req.flush({
      ...MOCK_OVERVIEW,
      orders: {
        ...MOCK_OVERVIEW.orders,
        createdLast14Days: [
          { date: '2026-11-19', count: 1 },
          { date: '2026-11-20', count: 2 },
        ],
      },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.trendPoints()).toEqual([
      { date: '2026-11-19', count: 1 },
      { date: '2026-11-20', count: 2 },
    ]);
  });

  it('hides Add User quick action for non-admin dashboard users', () => {
    const actionCards = fixture.nativeElement.querySelectorAll('.action-card');
    expect(actionCards.length).toBe(2);
  });
  it('resolves Phase 2.3 translation keys in both Arabic and English', async () => {
    const translate = TestBed.inject(TranslateService);
    const keys = [
      'dashboardPages.sections.attention.title',
      'dashboardPages.sections.analytics.title',
      'dashboardPages.sections.recent.title',
      'dashboardPages.attention.pendingProviderApprovals',
      'dashboardPages.attention.stalePendingOrders',
      'dashboardPages.attention.awaitingClientConfirmation',
      'dashboardPages.analytics.ordersByStatus',
      'dashboardPages.analytics.providersByStatus',
      'dashboardPages.analytics.ordersCreated14Days',
      'dashboardPages.analytics.ordersCreated14DaysTitle',
      'dashboardPages.analytics.ordersCreated14DaysHint',
      'dashboardPages.recent.orders',
      'dashboardPages.recent.clients',
      'dashboardPages.recent.providers',
      'dashboardPages.recent.empty',
      'common.viewAll',
    ];

    await firstValueFrom(translate.use('en'));
    for (const key of keys) {
      expect(translate.instant(key)).not.toBe(key);
    }

    await firstValueFrom(translate.use('ar'));
    for (const key of keys) {
      expect(translate.instant(key)).not.toBe(key);
    }
  });

});
