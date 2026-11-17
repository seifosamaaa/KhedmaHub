import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Component } from '@angular/core';

import { AppHeaderComponent } from './app-header.component';
import { SearchResultItem } from '../../../service/search/search-service';

/** Minimal catch-all target so test navigations emit NavigationEnd. */
@Component({ template: '' })
class DummyRouteComponent {}

describe('AppHeaderComponent — global search', () => {
  let fixture: ComponentFixture<AppHeaderComponent>;
  let component: AppHeaderComponent;
  let http: HttpTestingController;
  let navigateSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    localStorage.setItem('khedmahub.lang', 'en');

    await TestBed.configureTestingModule({
      imports: [AppHeaderComponent],
      providers: [
        provideRouter([{ path: '**', component: DummyRouteComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppHeaderComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    navigateSpy = vi.spyOn(component['router'], 'navigate');
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  /** Drives the debounced header search pipeline (250ms). */
  const runSearch = async (raw: string) => {
    component.onSearch(raw);
    await new Promise((r) => setTimeout(r, 300));
  };

  it('creates', () => {
    expect(component).toBeTruthy();
  });

  it('matches dashboard sections by label and keywords', () => {
    component.searchQ.set('client');

    const titles = component.sectionResults().map((s) => s.title);
    expect(titles).toContain('Clients');
    expect(titles.length).toBeGreaterThan(0);
  });

  it('returns no sections for an unrelated term', () => {
    component.searchQ.set('zzz-nothing-matches-this');
    expect(component.sectionResults().length).toBe(0);
  });

  it('sends one debounced request and groups backend results', async () => {
    await runSearch('cairo');

    const req = http.expectOne(
      (r) => r.url === '/api/dashboard/search' && r.params.get('q') === 'cairo',
    );
    expect(req.request.params.get('limit')).toBe('5');
    req.flush({
      q: 'cairo',
      groups: [
        {
          type: 'client',
          items: [
            {
              id: 1,
              title: 'Cairo Client',
              meta: 'Nasr City · 0799…',
              nav: { path: '/clients', q: 'Cairo Client' },
            },
          ],
        },
        { type: 'order', items: [] }, // empty group must be dropped
      ],
    });

    const groups = component.results();
    expect(groups.length).toBe(1);
    expect(groups[0].type).toBe('client');
    expect(component.searching()).toBe(false);
    expect(component.searchError()).toBe(false);
  });

  it('shows a distinct error state when the backend fails', async () => {
    await runSearch('cairo');

    http
      .expectOne((r) => r.url === '/api/dashboard/search')
      .flush(null, { status: 500, statusText: 'Server Error' });

    expect(component.searchError()).toBe(true);
    expect(component.results().length).toBe(0);
  });

  it('clears everything on clearSearch (close + reset + no stale state)', async () => {
    await runSearch('cairo');
    http
      .expectOne((r) => r.url === '/api/dashboard/search')
      .flush({ q: 'cairo', groups: [] });

    component.clearSearch();

    expect(component.searchQ()).toBe('');
    expect(component.results().length).toBe(0);
    expect(component.searchOpen()).toBe(false);
  });

  it('navigates to the record listing page with the prefilled q filter', async () => {
    await runSearch('cairo');
    http
      .expectOne((r) => r.url === '/api/dashboard/search')
      .flush({
        q: 'cairo',
        groups: [
          {
            type: 'client',
            items: [
              {
                id: 1,
                title: 'Cairo Client',
                meta: '',
                nav: { path: '/clients', q: 'Cairo Client' },
              },
            ],
          },
        ],
      });

    const item = component.results()[0].items[0];
    component.pickResult(item as SearchResultItem);

    expect(navigateSpy).toHaveBeenCalledWith(['/clients'], {
      queryParams: { q: 'Cairo Client' },
    });
    expect(component.searchQ()).toBe('');
    expect(component.searchOpen()).toBe(false);
  });

  it('navigates sections without a q param', () => {
    component.pickResult({ id: 'x', title: 'Orders', nav: { path: '/orders' } });

    expect(navigateSpy).toHaveBeenCalledWith(['/orders'], {});
  });

  it('falls back to /dashboard for items without a nav path', () => {
    component.pickResult({ id: 'x', title: 'Broken' });

    expect(navigateSpy).toHaveBeenCalledWith(['/dashboard']);
  });

  it('labels result groups via the header.* i18n keys', () => {
    expect(component.groupLabel('client')).toBe('Clients');
    expect(component.groupLabel('order')).toBe('Orders');
    expect(component.groupLabel('user')).toBe('Users');
  });

  it('derives a consistent type icon per resource group', () => {
    expect(component.typeIcon('client')).toBe('ri-user-3-line');
    expect(component.typeIcon('provider')).toBe('ri-group-line');
    expect(component.typeIcon('order')).toBe('ri-file-list-3-line');
    expect(component.typeIcon('user')).toBe('ri-shield-user-line');
    expect(component.typeIcon('unknown-type')).toBe('ri-file-list-3-line');
  });

  it('Enter opens the first visible suggestion', async () => {
    await runSearch('cairo');

    http
      .expectOne((r) => r.url === '/api/dashboard/search')
      .flush({
        q: 'cairo',
        groups: [
          {
            type: 'client',
            items: [
              { id: 9, title: 'Cairo Client', meta: '', nav: { path: '/clients', q: 'Cairo Client' } },
            ],
          },
        ],
      });

    component.pickFirst();

    expect(navigateSpy).toHaveBeenCalledWith(['/clients'], {
      queryParams: { q: 'Cairo Client' },
    });
  });

  // ---------- context-aware behavior ----------

  it('switches context on navigation and clears the previous search state', async () => {
    const router = TestBed.inject(Router);

    // Simulate results from the previous (global) page, then navigate away.
    component.results.set([{ type: 'client', items: [{ id: 1, title: 'Old' }] }]);
    component.onSearch('stale');
    await router.navigateByUrl('/clients');

    expect(component.searchContext()).toBe('client');
    expect(component.isGlobal()).toBe(false);
    expect(component.searchQ()).toBe('');
    expect(component.results().length).toBe(0);
    expect(component.searchOpen()).toBe(false);
  });

  it('resolves each dashboard route to the right scope', async () => {
    const router = TestBed.inject(Router);

    const cases: Array<[string, 'global' | string]> = [
      ['/dashboard', 'global'],
      ['/clients', 'client'],
      ['/orders', 'order'],
      ['/users', 'user'],
      ['/providers/craftsmen-list', 'provider'],
      ['/providers/craftsmen', 'craft'],
      ['/services/service-list', 'service'],
      ['/services/catalog', 'serviceCategory'],
    ];

    for (const [url, expected] of cases) {
      await router.navigateByUrl(url);
      const actual: string = component.searchContext();
      if (actual !== expected) {
        throw new Error(`${url} should resolve to ${expected}, got ${actual}`);
      }
      expect(true).toBe(true);
    }
  });

  it('sends a scoped request (type + limit 8) on resource pages', async () => {
    await TestBed.inject(Router).navigateByUrl('/orders');

    await runSearch('ahmed');

    const req = http.expectOne((r) => r.url === '/api/dashboard/search');
    expect(req.request.params.get('q')).toBe('ahmed');
    expect(req.request.params.get('type')).toBe('order');
    expect(req.request.params.get('limit')).toBe('8');

    req.flush({
      q: 'ahmed',
      type: 'order',
      groups: [
        {
          type: 'order',
          items: [{ id: 5, title: '#5', meta: 'Nasr City', nav: { path: '/orders', q: '5' } }],
        },
      ],
    });

    expect(component.results().length).toBe(1);
    expect(component.results()[0].type).toBe('order');
  });

  it('shows no section shortcuts outside the dashboard', async () => {
    await TestBed.inject(Router).navigateByUrl('/clients');
    component.searchQ.set('clients');

    expect(component.sectionResults().length).toBe(0);
  });

  it('updates the placeholder per context (and back to global)', async () => {
    expect(component.searchPlaceholder()).toContain('Search orders, clients, providers');

    await TestBed.inject(Router).navigateByUrl('/users');
    expect(component.searchPlaceholder()).toBe('Search users by email…');

    await TestBed.inject(Router).navigateByUrl('/dashboard');
    expect(component.searchPlaceholder()).toContain('Search orders, clients, providers');
  });
});
