import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { Component } from '@angular/core';

import { GlobalSearchService } from './search-service';

/** Catch-all target so test navigations resolve. */
@Component({ template: '' })
class DummyRouteComponent {}

describe('GlobalSearchService', () => {
  let service: GlobalSearchService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: DummyRouteComponent }]),
      ],
    });
    service = TestBed.inject(GlobalSearchService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('GETs /api/dashboard/search with q and limit params', () => {
    let response: unknown;
    service.search('cairo', 5).subscribe((r) => (response = r));

    const req = http.expectOne(
      (r) => r.url === '/api/dashboard/search' && r.method === 'GET',
    );
    expect(req.request.params.get('q')).toBe('cairo');
    expect(req.request.params.get('limit')).toBe('5');

    req.flush({
      q: 'cairo',
      groups: [
        {
          type: 'client',
          items: [{ id: 1, title: 'Cairo Client', meta: 'Nasr City', nav: { path: '/clients', q: 'Cairo Client' } }],
        },
      ],
    });

    const res = response as { groups: Array<{ type: string }> };
    expect(res.groups.length).toBe(1);
    expect(res.groups[0].type).toBe('client');
  });

  it('defaults the limit to 5 when omitted', () => {
    service.search('ahmed').subscribe();

    const req = http.expectOne((r) => r.url === '/api/dashboard/search');
    expect(req.request.params.get('q')).toBe('ahmed');
    expect(req.request.params.get('limit')).toBe('5');

    req.flush({ q: 'ahmed', groups: [] });
  });

  it('encodes special characters in the query', () => {
    service.search("' OR 1=1--").subscribe();

    const req = http.expectOne((r) => r.url === '/api/dashboard/search');
    expect(req.request.params.get('q')).toBe("' OR 1=1--");

    req.flush({ q: "' OR 1=1--", groups: [] });
  });

  it('clearQParam strips only q, keeps other params, uses replaceUrl', async () => {
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/clients?q=ahmed%20ali&action=add&categoryId=2');
    expect(router.url).toBe('/clients?q=ahmed%20ali&action=add&categoryId=2');

    service.clearQParam(router.routerState.root);
    await new Promise((r) => setTimeout(r, 0));

    expect(router.url).toBe('/clients?action=add&categoryId=2');
  });

  it('clearQParam is a no-op when q is absent', async () => {
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/clients?action=add');
    service.clearQParam(router.routerState.root);
    await new Promise((r) => setTimeout(r, 0));

    expect(router.url).toBe('/clients?action=add');
  });
});
