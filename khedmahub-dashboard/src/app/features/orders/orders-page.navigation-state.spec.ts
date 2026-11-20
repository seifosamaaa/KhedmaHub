import { ComponentFixture, TestBed } from '@angular/core/testing';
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

import { OrdersPageComponent } from './orders-page.component';
import { OrdersService } from '../../service/orders/orders.service';
import { GlobalSearchService } from '../../service/search/search-service';
import ar from '../../core/i18n/ar.json';
import en from '../../core/i18n/en.json';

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

describe('OrdersPageComponent navigation state', () => {
  it('applies status and olderThanDays from router state before the first request', async () => {
    const captured: any[] = [];
    const queryParamMap = {
      get: () => null,
      has: () => false,
    };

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
        provideRouter([]),
        {
          provide: OrdersService,
          useValue: {
            listRequests: async (query: any) => {
              captured.push(query);
              return { items: [] };
            },
            stats: async () => ({
              totalRequests: 0,
              perStatus: {
                pending: 0,
                accepted: 0,
                rejected: 0,
                awaiting_client_confirmation: 0,
                completed: 0,
                cancelled: 0,
              },
              perCraft: [],
            }),
          },
        },
        {
          provide: GlobalSearchService,
          useValue: { clearQParam: () => {} },
        },
        {
          provide: (await import('@angular/router')).ActivatedRoute,
          useValue: { snapshot: { queryParamMap } },
        },
        {
          provide: (await import('@angular/router')).Router,
          useValue: {
            getCurrentNavigation: () => ({
              extras: { state: { status: 'pending', olderThanDays: 7 } },
            }),
          },
        },
      ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    await firstValueFrom(translate.use('en'));

    const fixture = TestBed.createComponent(OrdersPageComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.status()).toBe('pending');
    expect(fixture.componentInstance.olderThanDays()).toBe(7);
    expect(captured[0]?.status).toBe('pending');
    expect(captured[0]?.olderThanDays).toBe(7);
  });
});
