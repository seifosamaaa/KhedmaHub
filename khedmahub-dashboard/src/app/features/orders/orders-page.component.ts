import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { KhModalTrapDirective } from '../../core/directives/kh-modal-trap.directive';
import { translatedServerError } from '../../core/utils/server-error';

import {
  OrdersService,
  PerStatusCounts,
  REQUEST_STATUSES,
  RequestStatus,
  ServiceRequestDto,
} from '../../service/orders/orders.service';
import { GlobalSearchService } from '../../service/search/search-service';

type StatusFilter = 'all' | RequestStatus;
type SortKey = 'newest' | 'oldest';
type ModalState = 'none' | 'view' | 'delete';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective],
  templateUrl: './orders-page.component.html',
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
  readonly skeletonWidths: readonly number[] = [8, 20, 20, 16, 12, 14, 6];

  // ===== UI state
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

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
  readonly deleteLoading = signal(false);
  readonly deleteError = signal<string | null>(null);

  // quick action loading per row
  readonly quickActionLoadingId = signal<number | null>(null);

  // ===== helpers
  private normalize(v: any): string {
    return String(v ?? '').trim().toLowerCase();
  }

  private matchesSearch(row: ServiceRequestDto, queryRaw: string): boolean {
    const q = this.normalize(queryRaw);
    if (!q) return true;

    const id = this.normalize((row as any).id);
    const clientName = this.normalize((row as any).Client?.name);
    const providerName = this.normalize((row as any).Provider?.name);
    const craftName = this.normalize((row as any).Provider?.CraftCategory?.name);

    // search only in: order id, provider name, client name, craft name
    return (
      id.includes(q) ||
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

  // ===== data
  async fetch() {
    this.loading.set(true);
    this.error.set(null);

    try {
      const query: any = {};
      if (this.status() !== 'all') query.status = this.status();
      if (this.olderThanDays() != null) query.olderThanDays = this.olderThanDays();

      // IMPORTANT: do NOT send q to backend anymore (search is local and restricted)
      const resp = await this.api.listRequests(query);

      this.items.set(resp?.items || []);
      this.page.set(1);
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

  // ===== Delete modal
  openDelete(o: ServiceRequestDto) {
    this.modal.set('delete');
    this.deleteTargetId.set(o.id);
    this.deleteError.set(null);
    this.deleteLoading.set(false);
  }

  async confirmDelete() {
    const id = this.deleteTargetId();
    if (!id) return;

    this.deleteLoading.set(true);
    this.deleteError.set(null);

    try {
      await this.api.deleteRequest(id);
      this.closeModal();
      await this.fetch();
      await this.fetchStats();
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleteLoading.set(false);
    }
  }

  // ===== Status quick actions (inside view)
  async quickSetStatus(o: ServiceRequestDto, status: RequestStatus) {
    if (this.quickActionLoadingId() != null) return;

    this.quickActionLoadingId.set(o.id);
    try {
      const resp = await this.api.setStatus(o.id, status);

      this.items.update((rows) => rows.map((r) => (r.id === o.id ? { ...r, ...resp.item } : r)));
      if (this.selected()?.id === o.id) this.selected.set(resp.item);

      await this.fetchStats();
    } catch (e: any) {
      this.error.set(this.readErr(e));
    } finally {
      this.quickActionLoadingId.set(null);
    }
  }

  closeModal() {
    this.modal.set('none');

    this.selectedId.set(null);
    this.selected.set(null);
    this.selectedError.set(null);
    this.selectedLoading.set(false);

    this.deleteTargetId.set(null);
    this.deleteError.set(null);
    this.deleteLoading.set(false);
  }

  private readErr(err: any): string {
    // Known backend messages map to translated keys; unknown ones get the
    // translated generic fallback — raw server text is never shown.
    return translatedServerError(err, this.translate);
  }
}
