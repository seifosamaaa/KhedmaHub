import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import {
  OrdersService,
  RequestStatus,
  ServiceRequestDto,
} from '../../service/orders/orders.service';

type StatusFilter = 'all' | RequestStatus;
type SortKey = 'newest' | 'oldest';
type ModalState = 'none' | 'view' | 'delete';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './orders-page.component.html',
})
export class OrdersPageComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(OrdersService);

  // ===== UI state
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ===== stats
  readonly statsLoading = signal(false);
  readonly statsError = signal<string | null>(null);
  readonly totalRequests = signal(0);
  readonly perStatus = signal<{ pending: number; accepted: number; rejected: number }>({
    pending: 0,
    accepted: 0,
    rejected: 0,
  });

  // ===== filters
  readonly status = signal<StatusFilter>('all');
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

  // ===== computed: local status filter + local q filter + local sort
  readonly filtered = computed(() => {
    const st = this.status();
    const sort = this.sort();
    const q = this.q();

    let rows = this.items().slice();

    // status filter
    if (st !== 'all') rows = rows.filter((x) => x.status === st);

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
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  readonly rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  readonly paged = computed(() => {
    const start = this.offset();
    const end = start + this.limit();
    return this.filtered().slice(start, end);
  });

  constructor() {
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
    this.sort.set('newest');
    this.page.set(1);
    this.fetch();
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
        return 'border-amber-200 bg-amber-50 text-amber-700';
      case 'accepted':
        return 'border-emerald-200 bg-emerald-50 text-emerald-700';
      case 'rejected':
        return 'border-rose-200 bg-rose-50 text-rose-700';
      default:
        return 'border-slate-200 bg-slate-100 text-slate-700';
    }
  }

  // ===== data
  async fetch() {
    this.loading.set(true);
    this.error.set(null);

    try {
      const query: any = {};
      if (this.status() !== 'all') query.status = this.status();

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
      this.perStatus.set(s?.perStatus || { pending: 0, accepted: 0, rejected: 0 });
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
    return err?.error?.message || err?.message || 'Request failed. Please check console/server logs.';
  }
}
