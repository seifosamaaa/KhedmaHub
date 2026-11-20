import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { CraftsmenListComponent } from './craftsmen-list.component';
import { ProvidersService } from '../../../service/providers/providers-service';

describe('CraftsmenListComponent navigation state', () => {
  it('applies pending/unblocked filters from router state before the first request', async () => {
    const captured: any[] = [];
    const queryParamMap = {
      get: () => null,
      has: () => false,
    };

    await TestBed.configureTestingModule({
      imports: [CraftsmenListComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        {
          provide: ProvidersService,
          useValue: {
            listProviders: async (params?: any) => {
              captured.push(params);
              return { items: [] };
            },
            listCraftCategories: async () => ({ items: [] }),
          },
        },
        {
          provide: (await import('@angular/router')).ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap },
            queryParamMap: of(queryParamMap),
          },
        },
        {
          provide: Router,
          useValue: {
            getCurrentNavigation: () => ({
              extras: { state: { status: 'pending', isBlocked: false } },
            }),
          },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CraftsmenListComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.status()).toBe('pending');
    expect(fixture.componentInstance.blocked()).toBe('unblocked');
    expect(captured[0]).toEqual(expect.objectContaining({ status: 'pending', isBlocked: false }));
  });
});
