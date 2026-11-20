import { TestBed } from '@angular/core/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { DashboardService } from './dashboard.service';
import type { DashboardOverview } from './dashboard.service';

describe('DashboardService', () => {
  let service: DashboardService;
  let http: HttpTestingController;

  const mockOverview: DashboardOverview = {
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

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        DashboardService,
      ],
    });

    service = TestBed.inject(DashboardService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('requests the overview endpoint exactly once', () => {
    let result: DashboardOverview | undefined;

    service.getOverview().subscribe((value) => {
      result = value;
    });

    const req = http.expectOne('/api/dashboard/overview');
    expect(req.request.method).toBe('GET');
    req.flush(mockOverview);

    expect(result).toEqual(mockOverview);
  });

  it('propagates HTTP 401 responses', () => {
    let errorStatus: number | undefined;

    service.getOverview().subscribe({
      error: (error) => {
        errorStatus = error.status;
      },
    });

    const req = http.expectOne('/api/dashboard/overview');
    req.flush({ message: 'Missing token' }, { status: 401, statusText: 'Unauthorized' });

    expect(errorStatus).toBe(401);
  });

  it('propagates HTTP 500 responses', () => {
    let errorStatus: number | undefined;

    service.getOverview().subscribe({
      error: (error) => {
        errorStatus = error.status;
      },
    });

    const req = http.expectOne('/api/dashboard/overview');
    req.flush({ message: 'Server error' }, { status: 500, statusText: 'Internal Server Error' });

    expect(errorStatus).toBe(500);
  });
});
