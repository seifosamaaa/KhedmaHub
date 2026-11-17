import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';

import { AdminUsers } from './admin-users';

/** Catch-all target so test navigations (e.g. /users?q=…) resolve. */
@Component({ template: '' })
class DummyRouteComponent {}

describe('AdminUsers', () => {
  let component: AdminUsers;
  let fixture: ComponentFixture<AdminUsers>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminUsers],
      // The component reads ?action=add / ?q from ActivatedRoute in its constructor.
      providers: [
        provideRouter([{ path: '**', component: DummyRouteComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminUsers);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('seeds the server-side search from ?q= and cleans the URL', async () => {
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);

    // Fresh fixture created after navigation, so the snapshot carries ?q=.
    await router.navigateByUrl('/users?q=ahmed%40x.com');
    const f2 = TestBed.createComponent(AdminUsers);
    const c2 = f2.componentInstance;

    // Search term reached the page even though the URL is cleaned right after.
    expect(c2.q()).toBe('ahmed@x.com');
    f2.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(router.url).toBe('/users');

    // Initial (pre-debounce) fetches carry no q yet; the debounced one is not awaited.
    http
      .match((r) => r.url.includes('/dashboard/auth/users') && !r.params.has('q'))
      .forEach((r) => r.flush({ total: 0, limit: 20, offset: 0, items: [] }));
  });
});
