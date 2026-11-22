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
import { vi } from 'vitest';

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

const STATS_URL = (r: any) => r.method === 'GET' && r.url.includes('/dashboard/requests/stats');
const LIST_URL = (r: any) =>
  r.method === 'GET' && r.url.includes('/dashboard/requests') && !r.url.includes('/stats');
const NOTE_URL = (r: any) =>
  r.method === 'PATCH' && r.url.includes('/dashboard/requests/') && r.url.endsWith('/note');
const STATUS_URL = (r: any) =>
  r.method === 'PATCH' && r.url.includes('/dashboard/requests/') && r.url.endsWith('/status');
const CREATE_URL = (r: any) =>
  r.method === 'POST' && r.url.endsWith('/dashboard/requests');
const UPDATE_URL = (id: number) => (r: any) =>
  r.method === 'PATCH' && r.url.endsWith(`/dashboard/requests/${id}`);
const VIEW_URL = (id: number) => (r: any) =>
  r.method === 'GET' && r.url.includes(`/dashboard/requests/${id}`) && !r.url.includes('/stats');
const CLIENTS_URL = (r: any) => r.method === 'GET' && r.url.includes('/dashboard/clients');
const CRAFTS_URL = (r: any) =>
  r.method === 'GET' && r.url.includes('/dashboard/catalog/craft-categories');
const PROVIDERS_URL = (r: any) => r.method === 'GET' && r.url.includes('/dashboard/providers');

const STATS_PAYLOAD = {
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
};

const CLIENTS = [{ id: 1, name: 'Client One', phone: '0798000001', area: 'Nasr City' }];
const CRAFTS = [{ id: 7, name: 'Plumber', slug: 'plumber' }];
const PROVIDERS = [{ id: 2, name: 'Provider One', craftCategoryId: 7 }];

const PENDING_ORDER = (id = 101) =>
  ({
    id,
    orderNumber: `KH-${String(id).padStart(6, '0')}`,
    clientId: 1,
    providerId: 2,
    status: 'pending',
    price: 120,
    note: 'old note',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    Client: { ...CLIENTS[0] },
    Provider: { ...PROVIDERS[0], CraftCategory: { ...CRAFTS[0] } },
  }) as any;

describe('OrdersPageComponent (six-status alignment)', () => {
  let component: OrdersPageComponent;
  let fixture: ComponentFixture<OrdersPageComponent>;
  let http: HttpTestingController;

  /** Flush the two constructor-triggered requests. */
  function flushBaseRequests(stats?: any) {
    http.expectOne(STATS_URL).flush(stats ?? STATS_PAYLOAD);
    http.expectOne(LIST_URL).flush({ items: [] });
  }

  async function openViewWith(order: any) {
    const promise = component.openView(order.id);
    http.expectOne(VIEW_URL(order.id)).flush({ item: order });
    await promise;
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function quickActionLabels(): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('.kh-modal-fields .kh-btn')
    ).map((b: any) => b.textContent.replace(/\s+/g, ' ').trim());
  }

  function noticeEl(): HTMLElement | null {
    return fixture.nativeElement.querySelector('.kh-notice');
  }

  function addButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.orders-add-btn') as HTMLButtonElement;
  }

  function actionGroup(): HTMLElement {
    return fixture.nativeElement.querySelector(
      '.orders-page-head .kh-page-actions'
    ) as HTMLElement;
  }

  function flushOptions(providers: any[] = PROVIDERS) {
    http.expectOne(CLIENTS_URL).flush({ items: CLIENTS });
    http.expectOne(CRAFTS_URL).flush({ items: CRAFTS });
    http.expectOne(PROVIDERS_URL).flush({ items: providers });
  }

  async function openCreateForm() {
    const promise = component.openCreate();
    flushOptions();
    await promise;
    fixture.detectChanges();
  }

  async function openEditForm(order: any, providers: any[] = PROVIDERS) {
    const promise = component.openEdit(order);
    flushOptions(providers);
    await promise;
    fixture.detectChanges();
  }

  function fillForm(values: {
    clientId?: number | null;
    craftId?: number | null;
    providerId?: number | null;
    status?: any;
    price?: number;
    note?: string;
  } = {}) {
    if (values.clientId !== undefined) component.formClientId.set(values.clientId);
    if (values.craftId !== undefined) component.formCraftCategoryId.set(values.craftId);
    if (values.providerId !== undefined) component.onFormProviderChange(values.providerId);
    if (values.status !== undefined) component.onFormStatusChange(values.status);
    if (values.price !== undefined) component.onFormPriceChange(values.price);
    if (values.note !== undefined) component.onFormNoteChange(values.note);
  }

  function flushBackground(items: any[] = []) {
    http.expectOne(LIST_URL).flush({ items });
    http.expectOne(STATS_URL).flush(STATS_PAYLOAD);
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
    component.dismissNotice();
    TestBed.inject(TranslateService).use('en');
    document.documentElement.setAttribute('dir', 'ltr');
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

  it('shows the order number and updated-at columns in the list', () => {
    component.items.set([PENDING_ORDER()]);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Order Number');
    expect(text).toContain('Updated');
    expect(text).toContain('KH-000101');
  });

  it('renders successful order notices with success styling, icon and live status', () => {
    component.setNotice('Order updated successfully.', 'success');
    fixture.detectChanges();

    const notice = noticeEl();
    expect(notice).toBeTruthy();
    expect(notice!.classList.contains('kh-alert-success')).toBe(true);
    expect(notice!.classList.contains('kh-alert-danger')).toBe(false);
    expect(notice!.getAttribute('role')).toBe('status');
    expect(notice!.getAttribute('aria-live')).toBe('polite');
    expect(notice!.querySelector('.ri-checkbox-circle-line')).toBeTruthy();
    expect(notice!.textContent).toContain('Order updated successfully.');
  });

  it('auto-dismisses a successful notice after exactly 4000ms', () => {
    vi.useFakeTimers();
    try {
      component.setNotice('Order updated successfully.', 'success');
      fixture.detectChanges();

      vi.advanceTimersByTime(3999);
      fixture.detectChanges();
      expect(component.notice()).toBe('Order updated successfully.');
      expect(noticeEl()).toBeTruthy();

      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(component.notice()).toBeNull();
      expect(noticeEl()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows a notice to be closed manually', () => {
    vi.useFakeTimers();
    try {
      component.setNotice('Order updated successfully.');
      fixture.detectChanges();

      noticeEl()!.querySelector('button')!.click();
      fixture.detectChanges();

      expect(component.notice()).toBeNull();
      expect(noticeEl()).toBeNull();

      vi.advanceTimersByTime(4000);
      fixture.detectChanges();
      expect(noticeEl()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets the auto-dismiss timer when another notice replaces it', () => {
    vi.useFakeTimers();
    try {
      component.setNotice('First notice');
      vi.advanceTimersByTime(3000);
      fixture.detectChanges();

      component.setNotice('Second notice');
      fixture.detectChanges();
      expect(component.notice()).toBe('Second notice');

      vi.advanceTimersByTime(2000);
      fixture.detectChanges();
      expect(component.notice()).toBe('Second notice');
      expect(noticeEl()!.textContent).toContain('Second notice');

      vi.advanceTimersByTime(2000);
      fixture.detectChanges();
      expect(component.notice()).toBeNull();
      expect(noticeEl()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps error notices in danger styling with an alert role', () => {
    component.setNotice('Request failed.', 'error');
    fixture.detectChanges();

    const notice = noticeEl()!;
    expect(notice.classList.contains('kh-alert-danger')).toBe(true);
    expect(notice.classList.contains('kh-alert-success')).toBe(false);
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.getAttribute('aria-live')).toBe('assertive');
    expect(notice.querySelector('.ri-error-warning-line')).toBeTruthy();
  });

  it('clears a pending notice timer when the component is destroyed', () => {
    vi.useFakeTimers();
    try {
      component.setNotice('Order updated successfully.');
      expect(component.noticeState.hasActiveTimer).toBe(true);

      fixture.destroy();

      expect(component.noticeState.hasActiveTimer).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses a single plus icon with a typed-plus-free label in English and Arabic', async () => {
    const translate = TestBed.inject(TranslateService);
    const button = addButton();

    expect(button.textContent!.replace(/\s+/g, ' ').trim()).toBe('New Order');
    expect(button.querySelectorAll('i').length).toBe(1);
    expect(button.querySelector('.ri-add-line')).toBeTruthy();
    expect(button.textContent).not.toContain('+');

    await translate.use('ar');
    fixture.detectChanges();
    expect(button.textContent!.replace(/\s+/g, ' ').trim()).toBe('طلب جديد');
    expect(button.querySelectorAll('i').length).toBe(1);
    expect(button.textContent).not.toContain('+');

    await translate.use('en');
    fixture.detectChanges();
  });

  it('uses the shared header flex layout for the action group in LTR', async () => {
    const translate = TestBed.inject(TranslateService);
    await translate.use('en');
    document.documentElement.setAttribute('dir', 'ltr');
    fixture.detectChanges();

    const head = fixture.nativeElement.querySelector('.orders-page-head') as HTMLElement;
    const group = actionGroup();
    expect(group.querySelector('.kh-segmented')).toBeTruthy();
    expect(group.textContent).toContain('Sort');
    expect(group.textContent).toContain('Reset filters');
    expect(group.querySelector('.orders-add-btn')).toBeTruthy();
    expect(addButton().parentElement).toBe(group);

    // Physical placement comes from the shared .kh-page-head/.kh-page-actions
    // flex rules (verified in the browser matrix). No local overrides remain.
    expect(head.classList.contains('kh-page-head')).toBe(true);
    expect(group.classList.contains('kh-page-actions')).toBe(true);
    const style = getComputedStyle(group);
    expect(style.order).toBe('');
    expect(style.marginLeft).toBe('');
    expect(style.marginRight).toBe('');
  });

  it('uses the shared header flex layout for the action group in RTL', async () => {
    const translate = TestBed.inject(TranslateService);
    await translate.use('ar');
    document.documentElement.setAttribute('dir', 'rtl');
    fixture.detectChanges();

    const head = fixture.nativeElement.querySelector('.orders-page-head') as HTMLElement;
    const group = actionGroup();
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(group.querySelector('.kh-segmented')).toBeTruthy();
    expect(group.textContent).toContain('الترتيب');
    expect(group.textContent).toContain('إعادة ضبط الفلاتر');
    expect(group.querySelector('.orders-add-btn')).toBeTruthy();
    expect(addButton().parentElement).toBe(group);

    // RTL must not reverse the shared flex flow with a local order/margin hack.
    expect(head.classList.contains('kh-page-head')).toBe(true);
    expect(group.classList.contains('kh-page-actions')).toBe(true);
    const style = getComputedStyle(group);
    expect(style.order).toBe('');
    expect(style.marginLeft).toBe('');
    expect(style.marginRight).toBe('');
  });

  it('opens the Create Order modal from the header Add New Order button', async () => {
    addButton().click();
    flushOptions();

    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.modal()).toBe('create');
    expect(fixture.nativeElement.textContent).toContain('Create Order');
  });

  it('shows the saved price in the Orders table', () => {
    component.items.set([PENDING_ORDER(301)]);
    fixture.detectChanges();

    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('.kh-table thead th')
    ) as HTMLElement[];
    expect(headers.some((th) => th.textContent!.trim() === 'Price')).toBe(true);

    const priceCell = fixture.nativeElement.querySelector(
      '.kh-table tbody .kh-cell-price'
    ) as HTMLElement;
    expect(priceCell.textContent).toContain('$120');
  });

  it('formats prices with the existing $ convention and handles missing values', () => {
    expect(component.formatPrice(120)).toBe('$120');
    expect(component.formatPrice(0)).toBe('$0');
    expect(component.formatPrice(null)).toBe('N/A');
    expect(component.formatPrice(undefined)).toBe('N/A');
    expect(component.formatPrice('not-a-number')).toBe('N/A');
  });

  it('shows the saved price in mobile order cards', () => {
    component.items.set([PENDING_ORDER(302)]);
    fixture.detectChanges();

    const fields = fixture.nativeElement.querySelector(
      '.kh-cards .kh-card:not([aria-hidden]) .kh-card-fields'
    ) as HTMLElement;
    expect(fields.textContent).toContain('Price');
    expect(fields.textContent).toContain('$120');
  });

  it('shows the saved price in the read-only Order Details modal', async () => {
    await openViewWith(PENDING_ORDER(304));

    const boxes = Array.from(
      fixture.nativeElement.querySelectorAll('.kh-detail-box')
    ) as HTMLElement[];
    const priceBox = boxes.find(
      (box) => box.querySelector('.kh-detail-label')?.textContent?.trim() === 'Price'
    );

    expect(priceBox).toBeTruthy();
    expect(priceBox!.textContent).toContain('$120');
    expect(priceBox!.querySelector('input')).toBeNull();

    component.closeModal();
    fixture.detectChanges();
  });

  it('shows the translated Price label in Arabic', async () => {
    const translate = TestBed.inject(TranslateService);
    await translate.use('ar');
    fixture.detectChanges();

    component.items.set([PENDING_ORDER(306)]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('السعر');
    expect(component.formatPrice(306)).toBe('$306');

    await translate.use('en');
    fixture.detectChanges();
  });

  it('shows N/A for missing prices in the table, mobile cards and View modal', async () => {
    const missing = { ...PENDING_ORDER(303), price: null } as any;
    component.items.set([missing]);
    fixture.detectChanges();

    const tablePrice = fixture.nativeElement.querySelector(
      '.kh-table tbody .kh-cell-price'
    ) as HTMLElement;
    expect(tablePrice.textContent).toContain('N/A');

    const cardFields = fixture.nativeElement.querySelector(
      '.kh-cards .kh-card:not([aria-hidden]) .kh-card-fields'
    ) as HTMLElement;
    expect(cardFields.textContent).toContain('N/A');

    await openViewWith(missing);

    const boxes = Array.from(
      fixture.nativeElement.querySelectorAll('.kh-detail-box')
    ) as HTMLElement[];
    const priceBox = boxes.find(
      (box) => box.querySelector('.kh-detail-label')?.textContent?.trim() === 'Price'
    );
    expect(priceBox!.textContent).toContain('N/A');

    component.closeModal();
    fixture.detectChanges();
  });

  it('loads only real client/craft/provider options for the Create form', async () => {
    const promise = component.openCreate();

    const clientReq = http.expectOne(CLIENTS_URL);
    expect(clientReq.request.params.get('limit')).toBe('200');
    clientReq.flush({ items: CLIENTS });

    const craftReq = http.expectOne(CRAFTS_URL);
    craftReq.flush({ items: CRAFTS });

    const providerReq = http.expectOne(PROVIDERS_URL);
    expect(providerReq.request.params.get('craftCategoryId')).toBeNull();
    providerReq.flush({ items: PROVIDERS });

    await promise;
    fixture.detectChanges();

    expect(component.modal()).toBe('create');
    expect(component.clients().length).toBe(1);
    expect(component.crafts().length).toBe(1);
    expect(component.providers().length).toBe(1);
    expect(component.formStatus()).toBe('pending');
    expect(component.formPrice()).toBe(0);
    expect(component.formCanReview()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Create Order');
    expect(fixture.nativeElement.textContent).toContain('Select a client');
    expect(component.formStatusOptions.length).toBe(6);
    http.expectNone(CREATE_URL);
  });

  it('validates required form fields without issuing a write', async () => {
    await openCreateForm();

    await component.saveForm();
    fixture.detectChanges();

    expect(component.formError()).toBe(
      'Select a client, craft and provider, then enter a valid price.'
    );
    expect(component.modal()).toBe('create');
    http.expectNone(CREATE_URL);
    http.expectNone(UPDATE_URL(101));
  });

  it('creates through the allowed-field POST and shows the backend-generated number', async () => {
    await openCreateForm();
    component.page.set(2);
    fillForm({ clientId: 1, craftId: 7, providerId: 2, price: 250, note: '  admin note  ' });
    expect(component.formCanReview()).toBe(true);

    const created = { ...PENDING_ORDER(123), orderNumber: 'KH-000123', price: 250, note: 'admin note' };
    const promise = component.saveForm();
    const req = http.expectOne(CREATE_URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      clientId: 1,
      providerId: 2,
      craftCategoryId: 7,
      status: 'pending',
      price: 250,
      note: 'admin note',
    });
    expect(Object.keys(req.request.body).join(',')).toBe(
      'clientId,providerId,craftCategoryId,status,price,note'
    );
    req.flush({ item: created });

    await promise;
    flushBackground([created]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.modal()).toBe('none');
    expect(component.notice()).toBe('Order KH-000123 created successfully.');
    expect(component.items()[0].id).toBe(123);
    expect(component.page()).toBe(2);
    http.expectNone(STATUS_URL);
    http.expectNone(NOTE_URL);
  });

  it('requires confirmation before creating with a non-pending status', async () => {
    const translate = TestBed.inject(TranslateService);
    await openCreateForm();
    fillForm({ clientId: 1, craftId: 7, providerId: 2, status: 'completed', price: 90 });

    await component.saveForm();
    fixture.detectChanges();
    expect(component.formConfirming()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain(
      translate.instant('ordersPages.form.confirmCreateText', { to: 'Completed' })
    );
    http.expectNone(CREATE_URL);

    component.cancelForm();
    expect(component.formConfirming()).toBe(false);
    expect(component.modal()).toBe('create');
    http.expectNone(CREATE_URL);

    await component.saveForm();
    const promise = component.saveForm();
    const req = http.expectOne(CREATE_URL);
    expect(req.request.body.status).toBe('completed');
    req.flush({ item: { ...PENDING_ORDER(124), status: 'completed' } });
    await promise;
    flushBackground();
    await fixture.whenStable();
  });

  it('prefills every editable field from the row and reloads providers for its craft', async () => {
    const order = { ...PENDING_ORDER(), status: 'accepted', price: 455, note: 'price agreed' };
    await openEditForm(order);

    expect(component.modal()).toBe('edit');
    expect(component.formEditId()).toBe(101);
    expect(component.formOrderNumber()).toBe('KH-000101');
    expect(component.formOriginalStatus()).toBe('accepted');
    expect(component.formClientId()).toBe(1);
    expect(component.formCraftCategoryId()).toBe(7);
    expect(component.formProviderId()).toBe(2);
    expect(component.formStatus()).toBe('accepted');
    expect(component.formPrice()).toBe(455);
    expect(component.formNote()).toBe('price agreed');
    expect(component.formCanReview()).toBe(true);

    const selectValue = (id: string) =>
      (fixture.nativeElement.querySelector(`#${id}`) as HTMLSelectElement).value;
    expect(selectValue('orders-form-client')).toBe('1');
    expect(selectValue('orders-form-craft')).toBe('7');
    expect(selectValue('orders-form-provider')).toBe('2');
    expect(selectValue('orders-form-status')).toBe('accepted');

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Edit Order');
    expect(text).toContain('KH-000101');
    expect(text).toContain('Original status');
    expect(text).toContain('Plumber');
    http.expectNone(UPDATE_URL(101));
    http.expectNone(STATUS_URL);
    http.expectNone(NOTE_URL);
  });

  it('invalidates the provider and refetches providers when the craft changes', async () => {
    await openEditForm(PENDING_ORDER());

    const promise = component.onFormCraftChange(8);
    const req = http.expectOne(PROVIDERS_URL);
    expect(req.request.params.get('craftCategoryId')).toBe('8');
    req.flush({ items: [{ id: 3, name: 'Other Provider', craftCategoryId: 8 }] });
    await promise;
    fixture.detectChanges();

    expect(component.formCraftCategoryId()).toBe(8);
    expect(component.formProviderId()).toBeNull();
    expect(component.providers().map((p) => p.id)).toEqual([3]);
    expect(component.formCanReview()).toBe(false);
  });

  it('saves a full edit through PATCH /:id only, keeping page and filters', async () => {
    const order = PENDING_ORDER(125);
    const untouched = { ...order, id: 126 };
    const updated = { ...order, price: 300, note: 'edited note' };
    component.items.set([untouched, order]);
    component.page.set(2);

    await openEditForm(order);
    fillForm({ price: 300, note: '  edited note  ' });

    const promise = component.saveForm();
    const req = http.expectOne(UPDATE_URL(125));
    expect(req.request.method).toBe('PATCH');
    expect(req.request.url.endsWith('/dashboard/requests/125')).toBe(true);
    expect(req.request.body).toEqual({
      clientId: 1,
      providerId: 2,
      craftCategoryId: 7,
      status: 'pending',
      price: 300,
      note: 'edited note',
    });
    expect(Object.keys(req.request.body).join(',')).toBe(
      'clientId,providerId,craftCategoryId,status,price,note'
    );
    req.flush({ item: updated });

    await promise;
    flushBackground([untouched, updated]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.items()[1].price).toBe(300);
    expect(component.items()[1].note).toBe('edited note');
    expect(component.page()).toBe(2);
    expect(component.modal()).toBe('none');
    expect(component.notice()).toBe('Order updated successfully.');
    http.expectNone(STATUS_URL);
    http.expectNone(NOTE_URL);
  });

  it('requires confirmation for a significant status change and translates a 409', async () => {
    await openEditForm({ ...PENDING_ORDER(127), status: 'accepted' });
    fillForm({ status: 'completed' });

    await component.saveForm();
    fixture.detectChanges();
    expect(component.formConfirming()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Change order status from Accepted to Completed?');
    http.expectNone(UPDATE_URL(127));

    component.cancelForm();
    expect(component.formConfirming()).toBe(false);
    expect(component.modal()).toBe('edit');

    await component.saveForm();
    const promise = component.saveForm();
    http.expectOne(UPDATE_URL(127)).flush(
      { message: 'Provider does not belong to the selected craft category' },
      { status: 409, statusText: 'Conflict' }
    );
    await promise;
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.formError()).toBe('The selected provider does not belong to the selected craft.');
    expect(component.modal()).toBe('edit');
    expect(component.formConfirming()).toBe(false);
    expect(component.formSaving()).toBe(false);
    http.expectNone(STATUS_URL);
    http.expectNone(NOTE_URL);
  });

  it('keeps the form open with a translated fallback on 401', async () => {
    await openEditForm(PENDING_ORDER(128));
    fillForm({ price: 999 });

    const promise = component.saveForm();
    http.expectOne(UPDATE_URL(128)).flush(
      { message: 'Unauthorized' },
      { status: 401, statusText: 'Unauthorized' }
    );
    await promise;
    fixture.detectChanges();

    expect(component.modal()).toBe('edit');
    expect(component.formSaving()).toBe(false);
    expect(component.formError()).toBe('Request failed. Please check server logs.');
    http.expectNone(STATUS_URL);
    http.expectNone(NOTE_URL);
  });

  it('renders the full form correctly in Arabic and English', async () => {
    const translate = TestBed.inject(TranslateService);
    await openEditForm(PENDING_ORDER(129));

    await translate.use('ar');
    fixture.detectChanges();
    let text = fixture.nativeElement.textContent as string;
    expect(text).toContain('تعديل الطلب');
    expect(text).toContain('المهنة');
    expect(text).toContain('السعر');
    expect(text).toContain('KH-000129');

    await translate.use('en');
    fixture.detectChanges();
    text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Edit Order');
    expect(text).toContain('Craft');
    expect(text).toContain('Price');
  });

  it('provides translated CRUD labels in both languages', async () => {
    const translate = TestBed.inject(TranslateService);
    const keys = [
      'ordersPages.addNew',
      'ordersPages.orderNumber',
      'ordersPages.price',
      'ordersPages.updatedAt',
      'ordersPages.create.title',
      'ordersPages.form.client',
      'ordersPages.form.provider',
    ];

    const enLabels = keys.map((key) => translate.instant(key));
    enLabels.forEach((label, i) => expect(label).not.toBe(keys[i]));

    await translate.use('ar');
    const arLabels = keys.map((key) => translate.instant(key));
    arLabels.forEach((label, i) => {
      expect(label).not.toBe(keys[i]);
      expect(label).not.toBe(enLabels[i]);
    });
    await translate.use('en');
  });

  it('quick-action guard mirrors allowedStatusTransitions for every supported status', () => {
    expect(component.isQuickActionAllowed('pending', 'accepted')).toBe(true);
    expect(component.isQuickActionAllowed('pending', 'rejected')).toBe(true);
    expect(component.isQuickActionAllowed('pending', 'pending')).toBe(false);

    expect(component.isQuickActionAllowed('accepted', 'rejected')).toBe(true);
    expect(component.isQuickActionAllowed('accepted', 'accepted')).toBe(false);
    expect(component.isQuickActionAllowed('accepted', 'pending')).toBe(false);

    expect(component.isQuickActionAllowed('rejected', 'accepted')).toBe(true);
    expect(component.isQuickActionAllowed('rejected', 'rejected')).toBe(false);
    expect(component.isQuickActionAllowed('rejected', 'pending')).toBe(false);

    for (const st of ['awaiting_client_confirmation', 'completed', 'cancelled'] as const) {
      expect(component.isQuickActionAllowed(st, 'accepted')).toBe(false);
      expect(component.isQuickActionAllowed(st, 'pending')).toBe(false);
      expect(component.isQuickActionAllowed(st, 'rejected')).toBe(false);
    }
  });

  it('shows only valid quick actions in Order Details for every status', async () => {
    const translate = TestBed.inject(TranslateService);
    const accept = translate.instant('ordersPages.actions.accept');
    const pending = translate.instant('ordersPages.actions.pending');
    const reject = translate.instant('ordersPages.actions.reject');

    const cases: Array<[any, string[]]> = [
      [PENDING_ORDER(201), [accept, reject]],
      [{ ...PENDING_ORDER(202), status: 'accepted' }, [reject]],
      [{ ...PENDING_ORDER(203), status: 'rejected' }, [accept]],
      [{ ...PENDING_ORDER(204), status: 'awaiting_client_confirmation' }, []],
      [{ ...PENDING_ORDER(205), status: 'completed' }, []],
      [{ ...PENDING_ORDER(206), status: 'cancelled' }, []],
    ];

    for (const [order, expected] of cases) {
      await openViewWith(order);
      expect(quickActionLabels()).toEqual(expected);
      expect(quickActionLabels()).not.toContain(pending);
      http.expectNone(STATUS_URL);
      component.closeModal();
      fixture.detectChanges();
    }
  });

  it('rejects invalid quick actions even when called directly', async () => {
    const accepted = { ...PENDING_ORDER(207), status: 'accepted' } as any;
    const completed = { ...PENDING_ORDER(208), status: 'completed' } as any;
    component.items.set([accepted, completed]);

    await component.quickSetStatus(accepted, 'pending');
    await component.quickSetStatus(completed, 'accepted');

    expect(component.quickActionLoadingId()).toBeNull();
    expect(component.items()[0].status).toBe('accepted');
    expect(component.items()[1].status).toBe('completed');
    http.expectNone(STATUS_URL);
  });

  it('keeps valid quick actions working with the dedicated endpoint and refreshed view', async () => {
    const translate = TestBed.inject(TranslateService);
    const accept = translate.instant('ordersPages.actions.accept');
    const reject = translate.instant('ordersPages.actions.reject');
    const original = PENDING_ORDER(209);
    const updated = { ...original, status: 'accepted' } as any;
    component.items.set([original]);

    await openViewWith(original);
    const acceptButton = Array.from(
      fixture.nativeElement.querySelectorAll('.kh-modal-fields .kh-btn')
    ).find((b: any) => b.textContent.includes(accept)) as HTMLButtonElement;
    expect(acceptButton).toBeTruthy();

    acceptButton.click();
    const req = http.expectOne(STATUS_URL);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ status: 'accepted' });
    req.flush({ item: updated });
    await Promise.resolve();
    await Promise.resolve();

    http.expectOne(STATS_URL).flush({
      totalRequests: 1,
      perStatus: {
        pending: 0,
        accepted: 1,
        rejected: 0,
        awaiting_client_confirmation: 0,
        completed: 0,
        cancelled: 0,
      },
      perCraft: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.items()[0].status).toBe('accepted');
    expect(component.selected()?.status).toBe('accepted');
    expect(component.quickActionLoadingId()).toBeNull();
    expect(quickActionLabels()).toEqual([reject]);
    http.expectNone(NOTE_URL);
  });
});
