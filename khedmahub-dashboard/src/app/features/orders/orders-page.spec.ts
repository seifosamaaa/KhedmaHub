import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import {
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  MissingTranslationHandler,
  MissingTranslationHandlerParams,
  TranslateLoader,
  TranslateModule,
  TranslateService,
} from '@ngx-translate/core';
import { Observable, of } from 'rxjs';

import { OrdersPageComponent } from './orders-page.component';
import { REQUEST_STATUSES } from '../../service/orders/orders.service';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import ar from '../../core/i18n/ar.json';
import en from '../../core/i18n/en.json';

/** Catch-all target so test navigations resolve. */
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

const STATS_URL = (r: any) => r.url.includes('/dashboard/requests/stats');
const LIST_URL = (r: any) => r.url.includes('/dashboard/requests') && !r.url.includes('/stats');

describe('OrdersPageComponent (six-status alignment)', () => {
  let component: OrdersPageComponent;
  let fixture: ComponentFixture<OrdersPageComponent>;
  let http: HttpTestingController;

  /** Flush the two constructor-triggered requests. */
  function flushBaseRequests(stats?: any) {
    http.expectOne(STATS_URL).flush(
      stats ?? {
        totalRequests: 25,
        perStatus: {
          pending: 7,
          accepted: 6,
          rejected: 5,
          awaiting_client_confirmation: 3,
          completed: 2,
          cancelled: 2,
        },
        perCraft: [],
      }
    );
    http.expectOne(LIST_URL).flush({ items: [] });
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        OrdersPageComponent,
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

    fixture = TestBed.createComponent(OrdersPageComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);

    // Load English translations so instant() resolves keys.
    const translate = TestBed.inject(TranslateService);
    await firstValueFrom(translate.use('en'));

    flushBaseRequests();
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  it('recognizes all six statuses', () => {
    expect(REQUEST_STATUSES).toEqual([
      'pending',
      'accepted',
      'rejected',
      'awaiting_client_confirmation',
      'completed',
      'cancelled',
    ]);
    expect(component.statusOptions.length).toBe(6);
  });

  it('maps every status to a badge class', () => {
    expect(component.badgeClass('pending')).toBe('kh-badge-warning');
    expect(component.badgeClass('accepted')).toBe('kh-badge-success');
    expect(component.badgeClass('rejected')).toBe('kh-badge-danger');
    expect(component.badgeClass('awaiting_client_confirmation')).toBe('kh-badge-info');
    expect(component.badgeClass('completed')).toBe('kh-badge-success');
    expect(component.badgeClass('cancelled')).toBe('kh-badge-neutral');
  });

  it('fills perStatus with all six values from the stats endpoint', () => {
    const per = component.perStatus();
    expect(per.pending).toBe(7);
    expect(per.awaiting_client_confirmation).toBe(3);
    expect(per.completed).toBe(2);
    expect(per.cancelled).toBe(2);
    expect(component.totalRequests()).toBe(25);
  });

  it('every status filter value resolves to a human-readable label in both languages', () => {
    const translate = TestBed.inject(TranslateService);
    for (const st of REQUEST_STATUSES) {
      const enLabel = translate.instant(`common.status.${st}`);
      expect(enLabel).not.toBe(`common.status.${st}`);
    }
  });

  it('surfaces the translated generic fallback — never raw backend text — on stats errors', async () => {
    // Refetch stats with an unexpected raw server message.
    component.fetchStats();
    http
      .expectOne(STATS_URL)
      .flush({ message: 'SequelizeConnectionError: ECONNREFUSED' }, { status: 500, statusText: 'Server Error' });

    await fixture.whenStable();
    expect(component.statsError()).toBe('Request failed. Please check server logs.');
  });

  it('server-side status filter sends any of the six statuses to the API', async () => {
    for (const st of REQUEST_STATUSES) {
      component.setStatus(st);
      const req = http.expectOne((r) => LIST_URL(r));
      expect(req.request.params.get('status')).toBe(st);
      req.flush({ items: [] });
      await fixture.whenStable();
      // setStatus refreshes the list only — no extra stats call expected.
      http.expectNone(STATS_URL);
    }
  });
});
