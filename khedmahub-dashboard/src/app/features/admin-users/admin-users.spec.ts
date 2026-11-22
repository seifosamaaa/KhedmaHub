import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { AdminUsers } from './admin-users';

/** Catch-all target so test navigations (e.g. /users?q=…) resolve. */
@Component({ template: '' })
class DummyRouteComponent {}

describe('AdminUsers', () => {
  let component: AdminUsers;
  let fixture: ComponentFixture<AdminUsers>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminUsers, TranslateModule.forRoot()],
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

  it('renders the shared success notice through NoticeState', () => {
    component.noticeState.success('Saved successfully.');
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector('.kh-notice') as HTMLElement | null;
    expect(notice).toBeTruthy();
    expect(notice!.classList.contains('kh-alert-success')).toBe(true);
    expect(notice!.textContent).toContain('Saved successfully.');
  });

  it('renders role counts in summary cards and toggles the table filter', async () => {
    const http = TestBed.inject(HttpTestingController);

    http
      .match((r) => r.url.endsWith('/dashboard/auth/users/stats'))
      .forEach((r) => r.flush({ total: 5, admins: 3, users: 2, other: 0 }));

    http
      .match((r) => r.url.endsWith('/dashboard/auth/users'))
      .forEach((r) => r.flush({ total: 0, limit: 20, offset: 0, items: [] }));

    fixture.detectChanges();
    await fixture.whenStable();

    const cards = fixture.nativeElement.querySelectorAll('.kh-summary-card') as NodeListOf<HTMLButtonElement>;
    expect(cards.length).toBe(2);
    expect(cards[0].textContent).toContain('3');
    expect(cards[1].textContent).toContain('2');

    cards[0].click();
    fixture.detectChanges();
    expect(component.roleFilter()).toBe('admin');

    http
      .match((r) => r.url.endsWith('/dashboard/auth/users') && r.params.get('role') === 'admin')
      .forEach((r) => r.flush({ total: 0, limit: 20, offset: 0, items: [] }));

    // The role change also refreshes stats; cards stay disabled until that resolves.
    http
      .match((r) => r.url.endsWith('/dashboard/auth/users/stats'))
      .forEach((r) => r.flush({ total: 5, admins: 3, users: 2, other: 0 }));
    fixture.detectChanges();

    cards[0].click();
    fixture.detectChanges();
    expect(component.roleFilter()).toBe('all');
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

    http
      .match((r) => r.url.endsWith('/dashboard/auth/users/stats'))
      .forEach((r) => r.flush({ total: 5, admins: 3, users: 2, other: 0 }));

    // Initial (pre-debounce) fetches carry no q yet; the debounced one is not awaited.
    http
      .match((r) => r.url.endsWith('/dashboard/auth/users') && !r.params.has('q'))
      .forEach((r) => r.flush({ total: 0, limit: 20, offset: 0, items: [] }));
  });
});
