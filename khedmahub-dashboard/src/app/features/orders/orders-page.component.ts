import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { KhModalTrapDirective } from '../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../core/notification/kh-notice.component';
import { NoticeKind, NoticeState } from '../../core/notification/notice-state';
import { translatedServerError } from '../../core/utils/server-error';

import {
  allowedStatusTransitions,
  ClientDto,
  CreateOrderDto,
  CraftCategoryDto,
  DashboardSettableStatus,
  OrdersService,
  PerStatusCounts,
  ProviderDto,
  REQUEST_STATUSES,
  RequestStatus,
  ServiceRequestDto,
  UpdateOrderDto,
} from '../../service/orders/orders.service';
import { GlobalSearchService } from '../../service/search/search-service';

type StatusFilter = 'all' | RequestStatus;
type SortKey = 'newest' | 'oldest';
type ModalState = 'none' | 'view' | 'create' | 'edit' | 'delete';
@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './orders-page.component.html',
  styleUrls: ['./orders-page.component.scss'],
})
export class OrdersPageComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(OrdersService);
  private readonly translate = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly searchApi = inject(GlobalSearchService);

  /** Rows-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [10, 20, 50];

  /** Deterministic skeleton-cell widths (percent) for the loading row. */
  readonly skeletonWidths: readonly number[] = [8, 14, 8, 18, 18, 12, 10, 10, 10, 6];

  // ===== UI state
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  /** Shared, timer-backed notice state provided by this page. */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;
  readonly noticeKind = this.noticeState.kind;

  // ===== stats
  readonly statsLoading = signal(false);
  readonly statsError = signal<string | null>(null);
  readonly totalRequests = signal(0);
  readonly perStatus = signal<PerStatusCounts>({
    pending: 0,
    accepted: 0,
    rejected: 0,
    awaiting_client_confirmation: 0,
    completed: 0,
    cancelled: 0,
  });

  /** All six statuses (for the filter buttons and stats band). */
  readonly statusOptions = REQUEST_STATUSES;

  // ===== filters
  readonly status = signal<StatusFilter>('all');
  readonly olderThanDays = signal<number | null>(null);
  readonly q = signal('');
  private readonly q$ = new Subject<string>();

  readonly sort = signal<SortKey>('newest');

  // ===== raw data (from backend)
  readonly items = signal<ServiceRequestDto[]>([]);

  // ===== pagination (client-side)
  readonly limit = signal(10);
  readonly page = signal(1);

  // ===== modal/view
  readonly modal = signal<ModalState>('none');

  readonly selectedId = signal<number | null>(null);
  readonly selected = signal<ServiceRequestDto | null>(null);
  readonly selectedLoading = signal(false);
  readonly selectedError = signal<string | null>(null);

  // ===== delete modal
  readonly deleteTargetId = signal<number | null>(null);
  readonly deleteTargetNumber = signal('');
  readonly deleteConfirmValue = signal('');
  readonly deleteConfirmTouched = signal(false);
  readonly deleteLoading = signal(false);
  readonly deleteError = signal<string | null>(null);

  /** Typed order-number confirmation, matching the other delete drawers. */
  readonly deleteValidity = computed<{ ok: boolean; message: string | null }>(() => {
    if (this.modal() !== 'delete') return { ok: false, message: null };

    const expected = this.deleteTargetNumber().trim();
    const value = this.deleteConfirmValue().trim();

    if (!value) {
      return {
        ok: false,
        message: this.deleteConfirmTouched()
          ? this.translate.instant('common.deleteConfirm.required')
          : null,
      };
    }
    if (value !== expected) {
      return { ok: false, message: this.translate.instant('common.deleteConfirm.mismatch') };
    }
    return { ok: true, message: null };
  });

  // ===== full Create / Edit form (administrative order management)
  /** All six statuses are available for administrative selection. */
  readonly formStatusOptions = REQUEST_STATUSES;

  readonly formEditId = signal<number | null>(null);
  readonly formOrderNumber = signal<string | null>(null);
  readonly formOriginalStatus = signal<RequestStatus | null>(null);
  readonly formClientId = signal<number | null>(null);
  readonly formCraftCategoryId = signal<number | null>(null);
  readonly formProviderId = signal<number | null>(null);
  readonly formStatus = signal<RequestStatus>('pending');
  readonly formPrice = signal(0);
  readonly formNote = signal('');

  readonly clients = signal<ClientDto[]>([]);
  readonly crafts = signal<CraftCategoryDto[]>([]);
  readonly providers = signal<ProviderDto[]>([]);
  readonly optionsLoading = signal(false);
  readonly optionsError = signal<string | null>(null);

  readonly formSaving = signal(false);
  readonly formConfirming = signal(false);
  readonly formError = signal<string | null>(null);

  readonly formCanReview = computed(
    () =>
      !!this.formClientId() &&
      !!this.formCraftCategoryId() &&
      !!this.formProviderId() &&
      REQUEST_STATUSES.includes(this.formStatus()) &&
      Number.isInteger(this.formPrice()) &&
      this.formPrice() >= 0 &&
      !this.optionsLoading() &&
      !this.formSaving()
  );

  /** A status change is significant enough to require explicit confirmation. */
  readonly formStatusChanged = computed(() =>
    this.formEditId() != null
      ? this.formStatus() !== this.formOriginalStatus()
      : this.formStatus() !== 'pending'
  );

  readonly isCreateMode = computed(() => this.modal() === 'create');

  // quick action loading per row
  readonly quickActionLoadingId = signal<number | null>(null);

  // ===== helpers
  private normalize(v: any): string {
    return String(v ?? '').trim().toLowerCase();
  }

  private toPositiveId(value: string | number | null | undefined): number | null {
    if (value === '' || value == null) return null;
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? n : null;
  }

  private matchesSearch(row: ServiceRequestDto, queryRaw: string): boolean {
    const q = this.normalize(queryRaw);
    if (!q) return true;

    const id = this.normalize((row as any).id);
    const orderNumber = this.normalize((row as any).orderNumber);
    const clientName = this.normalize((row as any).Client?.name);
    const providerName = this.normalize((row as any).Provider?.name);
    const craftName = this.normalize((row as any).Provider?.CraftCategory?.name);

    // search only in: order id/number, provider name, client name, craft name
    return (
      id.includes(q) ||
      orderNumber.includes(q) ||
      clientName.includes(q) ||
      providerName.includes(q) ||
      craftName.includes(q)
    );
  }

  // ===== computed: local q filter + local sort (status is filtered server-side)
  readonly filtered = computed(() => {
    const sort = this.sort();
    const q = this.q();

    let rows = this.items().slice();

    // (Status filtering is server-side via the `status` query param.)

    // search filter (ONLY these fields)
    if (this.normalize(q)) rows = rows.filter((r) => this.matchesSearch(r, q));

    // sort
    if (sort === 'newest') {
      rows.sort((a: any, b: any) => +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
    } else {
      rows.sort((a: any, b: any) => +new Date(a.createdAt || 0) - +new Date(b.createdAt || 0));
    }

    return rows;
  });

  readonly total = computed(() => this.filtered().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  /** True when any search/filter deviates from the neutral view. */
  readonly hasFilters = computed(() => this.q() !== '' || this.status() !== 'all');

  /** True when the list is loaded, filtered and simply has no matches. */
  readonly noMatches = computed(() => !this.loading() && this.hasFilters() && this.total() === 0);
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  readonly rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  readonly paged = computed(() => {
    const start = this.offset();
    const end = start + this.limit();
    return this.filtered().slice(start, end);
  });

  constructor() {
    // Seed the local search from ?q= (global header search hands off here).
    const seedQ = String(this.route.snapshot.queryParamMap.get('q') || '').trim();
    if (seedQ) this.onSearch(seedQ);

    // Seed filters from Dashboard attention links.
    const statusParam = String(this.route.snapshot.queryParamMap.get('status') || '').trim();
    if (REQUEST_STATUSES.includes(statusParam as RequestStatus)) {
      this.status.set(statusParam as StatusFilter);
    }
    const olderRaw = this.route.snapshot.queryParamMap.get('olderThanDays');
    const olderNum = Number(olderRaw);
    if (olderRaw && Number.isInteger(olderNum) && olderNum > 0 && olderNum <= 3650) {
      this.olderThanDays.set(olderNum);
    }

    // Support clean Dashboard navigation through router state.
    const navigationState = this.router.getCurrentNavigation()?.extras?.state as
      | { status?: string; olderThanDays?: number }
      | undefined;
    if (!statusParam) {
      const stateStatus = String(navigationState?.status || '').trim();
      if (REQUEST_STATUSES.includes(stateStatus as RequestStatus)) {
        this.status.set(stateStatus as StatusFilter);
      }
    }
    if (!olderRaw && navigationState?.olderThanDays != null) {
      const stateOlder = Number(navigationState.olderThanDays);
      if (Number.isInteger(stateOlder) && stateOlder > 0 && stateOlder <= 3650) {
        this.olderThanDays.set(stateOlder);
      }
    }

    // Consume the transport param: the URL stays clean (e.g. /orders).
    this.searchApi.clearQParam(this.route);

    // search debounce -> local filter only (NO server fetch)
    this.q$
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((v) => {
        this.q.set(v);
        this.page.set(1);
      });

    this.fetchStats();
    this.fetch();
  }

  // ===== handlers
  onSearch(v: string) {
    this.q$.next(String(v || '').trim());
  }

  setStatus(st: StatusFilter) {
    if (this.loading()) return;
    this.status.set(st);
    this.page.set(1);
    this.fetch(); // server fetch only by status (optional)
  }

  onChangeSort(v: SortKey) {
    this.sort.set(v || 'newest');
    this.page.set(1);
  }

  resetFilters() {
    this.q.set('');
    this.status.set('all');
    this.olderThanDays.set(null);
    this.sort.set('newest');
    this.page.set(1);
    this.fetch();
  }

  changeLimit(value: string | number) {
    const size = Number(value);

    if (!Number.isFinite(size) || size <= 0 || size === this.limit()) {
      return;
    }

    this.limit.set(size);
    this.page.set(1);
  }

  prevPage() {
    this.page.set(Math.max(1, this.page() - 1));
  }

  nextPage() {
    this.page.set(Math.min(this.pages(), this.page() + 1));
  }

  trackById(_: number, row: ServiceRequestDto) {
    return row.id;
  }

  // ===== Notifications (shared NoticeState; 4000ms success auto-dismiss)
  setNotice(message: string, kind: NoticeKind = 'success'): void {
    this.noticeState.show(message, kind);
  }

  dismissNotice(): void {
    this.noticeState.dismiss();
  }

  // ===== UI helpers
  badgeClass(status: RequestStatus) {
    switch (status) {
      case 'pending':
        return 'kh-badge-warning';
      case 'accepted':
      case 'completed':
        return 'kh-badge-success';
      case 'rejected':
        return 'kh-badge-danger';
      case 'awaiting_client_confirmation':
        return 'kh-badge-info';
      default:
        // cancelled (and any future unmapped status)
        return 'kh-badge-neutral';
    }
  }

  /** Uses the dashboard's existing `$` price copy; missing values use N/A. */
  formatPrice(price: unknown): string {
    if (price == null || price === '') return this.translate.instant('common.na');

    const value = Number(price);
    if (!Number.isFinite(value)) return this.translate.instant('common.na');

    return this.translate.instant('ordersPages.priceValue', { value });
  }

  // ===== data
  async fetch(options?: { resetPage?: boolean }) {
    this.loading.set(true);
    this.error.set(null);

    try {
      const query: any = {};
      if (this.status() !== 'all') query.status = this.status();
      if (this.olderThanDays() != null) query.olderThanDays = this.olderThanDays();

      // IMPORTANT: do NOT send q to backend anymore (search is local and restricted)
      const resp = await this.api.listRequests(query);

      this.items.set(resp?.items || []);
      if (options?.resetPage !== false) this.page.set(1);
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  async fetchStats() {
    this.statsLoading.set(true);
    this.statsError.set(null);

    try {
      const s = await this.api.stats();
      this.totalRequests.set(Number(s?.totalRequests || 0));
      // merge defensively: any missing status key falls back to 0
      this.perStatus.set({ ...this.perStatus(), ...(s?.perStatus || {}) });
    } catch (e: any) {
      this.statsError.set(this.readErr(e));
    } finally {
      this.statsLoading.set(false);
    }
  }

  // ===== View modal
  async openView(id: number) {
    this.modal.set('view');
    this.selectedId.set(id);
    this.selected.set(null);
    this.selectedError.set(null);
    this.selectedLoading.set(true);

    try {
      const resp = await this.api.getRequest(id);
      this.selected.set(resp?.item || null);
    } catch (e: any) {
      this.selectedError.set(this.readErr(e));
    } finally {
      this.selectedLoading.set(false);
    }
  }

  // ===== Full Create / Edit form =====
  private resetForm() {
    this.formEditId.set(null);
    this.formOrderNumber.set(null);
    this.formOriginalStatus.set(null);
    this.formClientId.set(null);
    this.formCraftCategoryId.set(null);
    this.formProviderId.set(null);
    this.formStatus.set('pending');
    this.formPrice.set(0);
    this.formNote.set('');
    this.providers.set([]);
    this.optionsLoading.set(false);
    this.optionsError.set(null);
    this.formSaving.set(false);
    this.formConfirming.set(false);
    this.formError.set(null);
  }

  /** Existing clients + crafts are loaded once; providers depend on craft. */
  private async loadOptions(craftCategoryId: number | null) {
    this.optionsLoading.set(true);
    this.optionsError.set(null);
    try {
      const [clientResp, craftResp, providerResp] = await Promise.all([
        this.api.listClients(),
        this.api.listCraftCategories(),
        this.api.listProviders(craftCategoryId),
      ]);
      this.clients.set(clientResp?.items || []);
      this.crafts.set(craftResp?.items || []);
      this.providers.set(providerResp?.items || []);
    } catch (e: any) {
      this.optionsError.set(this.readErr(e));
      this.clients.set([]);
      this.crafts.set([]);
      this.providers.set([]);
    } finally {
      this.optionsLoading.set(false);
    }
  }

  private async reloadProviders(craftCategoryId: number | null) {
    this.optionsLoading.set(true);
    this.optionsError.set(null);
    try {
      const resp = await this.api.listProviders(craftCategoryId);
      this.providers.set(resp?.items || []);
    } catch (e: any) {
      this.optionsError.set(this.readErr(e));
      this.providers.set([]);
    } finally {
      this.optionsLoading.set(false);
    }
  }

  async openCreate() {
    this.resetForm();
    this.modal.set('create');
    this.dismissNotice();
    await this.loadOptions(null);
  }

  async openEdit(o: ServiceRequestDto) {
    const id = Number((o as any).id);
    if (!id) return;

    this.resetForm();
    const craftCategoryId = Number(o.Provider?.craftCategoryId) || null;

    this.modal.set('edit');
    this.formEditId.set(id);
    this.formOrderNumber.set(o.orderNumber || null);
    this.formOriginalStatus.set(o.status ?? null);
    this.formClientId.set(Number(o.clientId) || null);
    this.formCraftCategoryId.set(craftCategoryId);
    this.formProviderId.set(Number(o.providerId) || null);
    this.formStatus.set(o.status ?? 'pending');
    this.formPrice.set(Number(o.price) || 0);
    this.formNote.set(String(o.note ?? ''));
    this.dismissNotice();

    await this.loadOptions(craftCategoryId);
  }

  /** Craft changes invalidate the selected provider and reload options. */
  async onFormCraftChange(value: string | number | null) {
    const craftCategoryId = this.toPositiveId(value);
    this.formCraftCategoryId.set(craftCategoryId);
    this.formProviderId.set(null);
    await this.reloadProviders(craftCategoryId);
  }

  onFormClientChange(value: string | number | null) {
    this.formClientId.set(this.toPositiveId(value));
  }

  onFormProviderChange(value: string | number | null) {
    this.formProviderId.set(this.toPositiveId(value));
  }

  onFormStatusChange(value: string | number | null) {
    const status = String(value ?? '');
    if (REQUEST_STATUSES.includes(status as RequestStatus)) {
      this.formStatus.set(status as RequestStatus);
    }
  }

  onFormNoteChange(value: string) {
    this.formNote.set(String(value ?? ''));
  }

  onFormPriceChange(value: string | number) {
    const parsed = Number(value);
    this.formPrice.set(Number.isInteger(parsed) && parsed >= 0 ? parsed : 0);
  }

  /** Translated label for a status, used in the confirmation copy. */
  statusLabel(status: RequestStatus | '' | null | undefined): string {
    if (!status) return this.translate.instant('common.na');
    return this.translate.instant(`common.status.${status}`);
  }

  /** First click reviews a significant status change; second click commits. */
  async saveForm() {
    if (this.formSaving() || this.optionsLoading()) return;
    if (!this.formCanReview()) {
      this.formError.set(this.translate.instant('ordersPages.errors.requiredFields'));
      return;
    }

    const id = this.formEditId();
    const noteRaw = this.formNote().trim();
    const dto: CreateOrderDto | UpdateOrderDto = {
      clientId: Number(this.formClientId()),
      providerId: Number(this.formProviderId()),
      craftCategoryId: Number(this.formCraftCategoryId()),
      status: this.formStatus(),
      price: Number(this.formPrice()),
      note: noteRaw || null,
    };

    if (this.formStatusChanged() && !this.formConfirming()) {
      this.formError.set(null);
      this.formConfirming.set(true);
      return;
    }

    this.formSaving.set(true);
    this.formError.set(null);
    try {
      const resp =
        id != null
          ? await this.api.updateOrder(id, dto)
          : await this.api.createOrder(dto);

      const item = resp?.item;
      if (id != null) {
        this.items.update((rows) => rows.map((r) => (r.id === id ? { ...r, ...item } : r)));
        if (this.selected()?.id === id) this.selected.set(item);
      } else if (item) {
        this.items.update((rows) => [item, ...rows]);
      }

      this.closeModal(true);
      this.setNotice(
        id != null
          ? this.translate.instant('ordersPages.edit.success')
          : this.translate.instant('ordersPages.create.success', { number: item?.orderNumber || '' }),
        'success'
      );

      // Background refresh keeps current page/filters; optimistic patch is immediate.
      void this.fetch({ resetPage: false });
      void this.fetchStats();
    } catch (e: any) {
      this.formError.set(
        e?.status === 409
          ? this.translate.instant('ordersPages.errors.relationConflict')
          : this.readErr(e)
      );
      this.formConfirming.set(false);
    } finally {
      this.formSaving.set(false);
    }
  }

  /** Back from confirmation, or close the form. */
  cancelForm() {
    if (this.formSaving()) return;
    if (this.formConfirming()) {
      this.formConfirming.set(false);
      this.formError.set(null);
      return;
    }
    this.closeModal();
  }

  // ===== Delete modal
  openDelete(o: ServiceRequestDto) {
    this.modal.set('delete');
    this.deleteTargetId.set(o.id);
    this.deleteTargetNumber.set(
      String(o.orderNumber || `#${o.id}`).trim()
    );
    this.deleteConfirmValue.set('');
    this.deleteConfirmTouched.set(false);
    this.deleteError.set(null);
    this.deleteLoading.set(false);
  }

  onDeleteConfirmValue(value: string): void {
    this.deleteConfirmValue.set(String(value ?? ''));
    this.deleteConfirmTouched.set(true);
  }

  async confirmDelete() {
    const id = this.deleteTargetId();
    if (!id) return;

    // Enforce the typed gate in TS as well as on the button.
    if (!this.deleteValidity().ok) {
      this.deleteConfirmTouched.set(true);
      return;
    }

    this.deleteLoading.set(true);
    this.deleteError.set(null);

    try {
      await this.api.deleteRequest(id);
      this.closeModal();
      this.setNotice(this.translate.instant('common.deleted'));
      await this.fetch();
      await this.fetchStats();
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleteLoading.set(false);
    }
  }

  // ===== Status quick actions (inside view)
  /** Quick actions use the exact same transition set as the status modal. */
  isQuickActionAllowed(
    current: RequestStatus | null | undefined,
    next: DashboardSettableStatus
  ): boolean {
    return allowedStatusTransitions(current).includes(next);
  }

  async quickSetStatus(o: ServiceRequestDto, status: DashboardSettableStatus) {
    if (this.quickActionLoadingId() != null) return;

    // Defense in depth: an invalid quick action is never sent, even if a
    // caller bypasses the template. The backend remains authoritative.
    if (!this.isQuickActionAllowed(o.status, status)) return;

    this.quickActionLoadingId.set(o.id);
    try {
      const resp = await this.api.setStatus(o.id, status);

      this.items.update((rows) => rows.map((r) => (r.id === o.id ? { ...r, ...resp.item } : r)));
      if (this.selected()?.id === o.id) this.selected.set(resp.item);

      this.setNotice(this.translate.instant('common.statusUpdated'));
      await this.fetchStats();
    } catch (e: any) {
      this.error.set(this.readErr(e));
    } finally {
      this.quickActionLoadingId.set(null);
    }
  }

  closeModal(force = false) {
    if (
      !force &&
      (
        ((this.modal() === 'create' || this.modal() === 'edit') && this.formSaving()) ||
        (this.modal() === 'delete' && this.deleteLoading())
      )
    ) {
      return;
    }

    this.modal.set('none');

    this.selectedId.set(null);
    this.selected.set(null);
    this.selectedError.set(null);
    this.selectedLoading.set(false);

    this.resetForm();

    this.deleteTargetId.set(null);
    this.deleteTargetNumber.set('');
    this.deleteConfirmValue.set('');
    this.deleteConfirmTouched.set(false);
    this.deleteError.set(null);
    this.deleteLoading.set(false);
  }

  private readErr(err: any): string {
    // Known backend messages map to translated keys; unknown ones get the
    // translated generic fallback — raw server text is never shown.
    return translatedServerError(err, this.translate);
  }
}
