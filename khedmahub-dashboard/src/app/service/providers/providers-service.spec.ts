import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { ProvidersService } from './providers-service';

describe('ProvidersService', () => {
  let service: ProvidersService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        ProvidersService,
      ],
    });

    service = TestBed.inject(ProvidersService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('serializes isBlocked=true', async () => {
    const promise = service.listProviders({ status: 'pending', isBlocked: true });
    const req = http.expectOne((request) => request.url.includes('/dashboard/providers'));
    expect(req.request.params.get('isBlocked')).toBe('true');
    req.flush({ items: [] });
    await promise;
  });

  it('serializes isBlocked=false', async () => {
    const promise = service.listProviders({ status: 'pending', isBlocked: false });
    const req = http.expectOne((request) => request.url.includes('/dashboard/providers'));
    expect(req.request.params.get('isBlocked')).toBe('false');
    req.flush({ items: [] });
    await promise;
  });

  it('omits isBlocked when undefined', async () => {
    const promise = service.listProviders({ status: 'pending' });
    const req = http.expectOne((request) => request.url.includes('/dashboard/providers'));
    expect(req.request.params.has('isBlocked')).toBe(false);
    req.flush({ items: [] });
    await promise;
  });
});
