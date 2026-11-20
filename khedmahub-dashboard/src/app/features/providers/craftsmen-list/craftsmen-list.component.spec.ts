import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { CraftsmenListComponent } from './craftsmen-list.component';
import { ProvidersService } from '../../../service/providers/providers-service';

describe('CraftsmenListComponent status filter', () => {
  let fixture: ComponentFixture<CraftsmenListComponent>;
  let component: CraftsmenListComponent;
  let capturedRequests: any[] = [];

  const pendingProvider = {
    id: 1,
    name: 'Pending Provider',
    phone: '123',
    status: 'pending',
    isBlocked: false,
    createdAt: '2026-11-20T10:15:00.000Z',
  } as any;

  const blockedPendingProvider = {
    id: 3,
    name: 'Blocked Pending Provider',
    phone: '789',
    status: 'pending',
    isBlocked: true,
    createdAt: '2026-11-20T10:15:00.000Z',
  } as any;

  const activeProvider = {
    id: 2,
    name: 'Active Provider',
    phone: '456',
    status: 'active',
    isBlocked: false,
    createdAt: '2026-11-20T10:15:00.000Z',
  } as any;

  beforeEach(async () => {
    const queryParamMap = {
      get: (key: string) => (key === 'status' ? 'pending' : key === 'isBlocked' ? 'false' : null),
      has: (key: string) => key === 'status' || key === 'isBlocked',
    };

    const captured: any[] = [];
    capturedRequests = captured;

    await TestBed.configureTestingModule({
      imports: [CraftsmenListComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: ProvidersService,
          useValue: {
            listProviders: async (params?: any) => {
              captured.push(params);
              const items = [pendingProvider, blockedPendingProvider, activeProvider].filter((item) => {
                if (params?.status && item.status !== params.status) return false;
                if (params?.isBlocked != null && item.isBlocked !== params.isBlocked) return false;
                return true;
              });
              return { items };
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
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CraftsmenListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('reads status=pending from the initial query parameter', () => {
    expect(component.status()).toBe('pending');
  });

  it('reads isBlocked=false from the initial query parameter', () => {
    expect(component.blocked()).toBe('unblocked');
  });

  it('sends both status and isBlocked in the first API request', () => {
    expect(capturedRequests[0]).toEqual(
      expect.objectContaining({ status: 'pending', isBlocked: false }),
    );
  });

  it('does not issue an unfiltered initial request', () => {
    expect(capturedRequests[0]?.status).toBe('pending');
    expect(capturedRequests[0]?.isBlocked).toBe(false);
  });

  it('displays only pending unblocked providers when filtered', () => {
    expect(component.items().map((item: any) => item.id)).toEqual([1]);
  });

  it('excludes blocked pending providers from the displayed list', () => {
    expect(component.items().some((item: any) => item.isBlocked === true)).toBe(false);
  });
});
