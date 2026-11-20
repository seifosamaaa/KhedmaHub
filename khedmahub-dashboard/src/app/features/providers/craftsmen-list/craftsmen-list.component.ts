// src/app/features/providers/craftsmen-list/craftsmen-list.component.ts
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import {
  ProvidersService,
  ProviderDto,
  CraftCategoryDto,
  ProviderStatus,
  ProviderDocumentDto,
} from '../../../service/providers/providers-service';
import { GlobalSearchService } from '../../../service/search/search-service';
import { KhModalTrapDirective } from '../../../core/directives/kh-modal-trap.directive';
import { serverErrorMessage } from '../../../core/utils/server-error';

type StatusFilter = 'all' | ProviderStatus;
type BlockFilter = 'all' | 'blocked' | 'unblocked';
type SortKey = 'newest' | 'oldest';
type ViewTab = 'details' | 'documents';

@Component({
  selector: 'app-craftsmen-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective],
  templateUrl: './craftsmen-list.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CraftsmenListComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly providersApi = inject(ProvidersService);
  private readonly searchApi = inject(GlobalSearchService);
  private readonly i18n = inject(TranslateService);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly actingId = signal<number | null>(null);
  readonly actingError = signal<string | null>(null);

  readonly items = signal<ProviderDto[]>([]);

  readonly craftCategoryId = signal<number | null>(null);
  readonly craftSlug = signal<string | null>(null);

  readonly status = signal<StatusFilter>('all');
  readonly blocked = signal<BlockFilter>('all');
  readonly sort = signal<SortKey>('newest');

  readonly q = signal('');
  private readonly query$ = new Subject<string>();

  readonly minRating = signal<number>(0);
  readonly areaQ = signal<string>('');
  private readonly areaQuery$ = new Subject<string>();

  readonly limit = signal(10);
  readonly page = signal(1);

  /** Rows-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [10, 20, 50];

  /** Deterministic skeleton-cell widths (percent) for the loading row. */
  readonly skeletonWidths: readonly number[] = [8, 18, 14, 16, 12, 12, 10, 6];

  // ============================
  // Base Price (category-level)
  // ============================
  // View Modal
  // ============================
  readonly viewOpen = signal(false);
  readonly viewProviderId = signal<number | null>(null);

  readonly viewTab = signal<ViewTab>('details');

  readonly viewLoading = signal(false);
  readonly viewError = signal<string | null>(null);
  readonly viewServerProvider = signal<ProviderDto | null>(null);

  readonly viewProvider = computed<ProviderDto | null>(() => {
    const fromServer = this.viewServerProvider();
    if (fromServer?.id) return fromServer;

    const id = this.viewProviderId();
    if (!id) return null;
    return this.items().find((x) => Number((x as any).id) === Number(id)) || null;
  });

  readonly viewHeaderTitle = computed(() => {
    const p: any = this.viewProvider();
    const fallback = String(
      this.i18n.instant('providersPages.viewProviderTitle') || 'View Provider'
    );
    if (!p) return fallback;
    const nm = String(p.name || '').trim();
    const id = p.id ? `#${p.id}` : '';
    return nm ? `${nm} ${id}`.trim() : `${fallback} ${id}`.trim();
  });

  // ============================
  // Documents (inside view modal)
  // ============================
  readonly docLoading = signal(false);
  readonly docError = signal<string | null>(null);
  readonly docData = signal<ProviderDocumentDto | null>(null);

  readonly docStatusKey = computed(() => {
    const d = this.docData();
    const st = d ? (d.reviewStatus || 'pending') : 'pending';
    return `providersPages.docStatus.${st}`;
  });

  readonly craftOptions = computed(() => {
    const map = new Map<number, CraftCategoryDto>();
    for (const p of this.items()) {
      const cc = (p as any)?.CraftCategory;
      if (cc?.id) map.set(cc.id, cc as any);
    }
    return Array.from(map.values()).sort((a, b) =>
      (this.craftLabelFromCategory(a) || '').localeCompare(
        this.craftLabelFromCategory(b) || ''
      )
    );
  });

  readonly activeCraftLabel = computed(() => {
    const cid = this.craftCategoryId();
    const slug = this.craftSlug();

    if (cid) {
      const p = this.items().find((x) => Number((x as any).craftCategoryId) === Number(cid));
      const cc = (p as any)?.CraftCategory;
      if (cc?.slug) return this.craftLabelFromSlug(cc.slug);
      return `#${cid}`;
    }

    if (slug) return this.craftLabelFromSlug(slug);
    return null;
  });

  // ===== filtering
  readonly filtered = computed(() => {
    const term = this.q().toLowerCase().trim();
    const areaTerm = this.areaQ().toLowerCase().trim();
    const blocked = this.blocked();
    const minRating = Number(this.minRating() || 0);

    let rows = this.items().slice();

    if (blocked === 'blocked') rows = rows.filter((x: any) => !!x.isBlocked);
    if (blocked === 'unblocked') rows = rows.filter((x: any) => !x.isBlocked);

    if (minRating > 0) rows = rows.filter((x: any) => Number(x.ratingAvg || 0) >= minRating);

    if (areaTerm) rows = rows.filter((x: any) => String(x.area || '').toLowerCase().includes(areaTerm));

    if (term) {
      rows = rows.filter((x: any) =>
        `${x.id} ${x.name} ${x.phone} ${x.area || ''} ${x.address || ''} ${
          x.CraftCategory?.slug || ''
        } ${x.blockedReason || ''}`
          .toLowerCase()
          .includes(term)
      );
    }

    const sort = this.sort();
    if (sort === 'newest')
      rows.sort((a: any, b: any) => +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
    if (sort === 'oldest')
      rows.sort((a: any, b: any) => +new Date(a.createdAt || 0) - +new Date(b.createdAt || 0));

    return rows;
  });

  readonly total = computed(() => this.filtered().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  /** True when any search/filter deviates from the neutral view. */
  readonly hasFilters = computed(
    () =>
      this.q().trim() !== '' ||
      this.areaQ().trim() !== '' ||
      this.blocked() !== 'all' ||
      this.minRating() > 0 ||
      this.status() !== 'all'
  );

  /** True when the list is loaded, filtered and simply has no matches. */
  readonly noMatches = computed(
    () => !this.loading() && this.hasFilters() && this.filtered().length === 0
  );
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  readonly rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  readonly paged = computed(() => {
    const start = this.offset();
    const end = start + this.limit();
    return this.filtered().slice(start, end);
  });

  readonly starIdx = [1, 2, 3, 4, 5];

  constructor() {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((qm) => {
        const id = qm.get('craftCategoryId');
        const craft = qm.get('craft');
        const num = craft && /^\d+$/.test(craft) ? Number(craft) : null;

        const resolvedId = id ? Number(id) : num ? num : null;
        this.craftCategoryId.set(resolvedId);
        this.craftSlug.set(craft && !num ? String(craft) : null);

        // Seed the status filter from ?status= (Dashboard attention links).
        const statusParam = String(qm.get('status') || '').trim();
        if (
          statusParam === 'all' ||
          statusParam === 'pending' ||
          statusParam === 'active' ||
          statusParam === 'rejected'
        ) {
          this.status.set(statusParam as StatusFilter);
        } else {
          const navigationState = this.router.getCurrentNavigation()?.extras?.state as { status?: string } | undefined;
          const stateStatus = String(navigationState?.status || '').trim();
          if (
            stateStatus === 'all' ||
            stateStatus === 'pending' ||
            stateStatus === 'active' ||
            stateStatus === 'rejected'
          ) {
            this.status.set(stateStatus as StatusFilter);
          }
        }

        // Seed the blocked filter from ?isBlocked= (Dashboard attention links).
        const isBlockedParam = String(qm.get('isBlocked') || '').trim().toLowerCase();
        if (isBlockedParam === 'true') {
          this.blocked.set('blocked');
        } else if (isBlockedParam === 'false') {
          this.blocked.set('unblocked');
        } else {
          const navigationState = this.router.getCurrentNavigation()?.extras?.state as { isBlocked?: boolean } | undefined;
          if (navigationState?.isBlocked === true) this.blocked.set('blocked');
          if (navigationState?.isBlocked === false) this.blocked.set('unblocked');
        }

        // Seed the search box from ?q= (global header search hands off here).
        const seedQ = String(qm.get('q') || '').trim();
        if (seedQ && seedQ !== this.q()) this.onSearch(seedQ);
        // Consume the transport param after seeding (URL stays clean).
        this.searchApi.clearQParam(this.route);

        this.page.set(1);
        this.fetch();
      });

    this.query$
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        this.q.set(val);
        this.page.set(1);
      });

    this.areaQuery$
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        this.areaQ.set(val);
        this.page.set(1);
      });
  }

  resetFilters() {
    this.q.set('');
    this.areaQ.set('');
    this.minRating.set(0);
    this.blocked.set('all');
    this.sort.set('newest');
    this.status.set('all');

    this.page.set(1);
    this.fetch();
  }

  onSearch(value: string) {
    this.query$.next(String(value || '').trim());
  }

  onSearchArea(value: string) {
    this.areaQuery$.next(String(value || '').trim());
  }

  onChangeMinRating(v: string) {
    const n = Math.max(0, Math.min(5, Number(v || 0)));
    this.minRating.set(Number.isFinite(n) ? n : 0);
    this.page.set(1);
  }

  onChangeStatus(v: string) {
    this.status.set((v as StatusFilter) || 'all');
    this.page.set(1);
    this.fetch();
  }

  onChangeBlocked(v: string) {
    this.blocked.set((v as BlockFilter) || 'all');
    this.page.set(1);
  }

  onChangeSort(v: SortKey) {
    this.sort.set(v || 'newest');
    this.page.set(1);
  }

  prevPage() {
    this.page.set(Math.max(1, this.page() - 1));
  }

  nextPage() {
    this.page.set(Math.min(this.pages(), this.page() + 1));
  }

  changeLimit(value: string | number) {
    const size = Number(value);

    if (!Number.isFinite(size) || size <= 0 || size === this.limit()) {
      return;
    }

    this.limit.set(size);
    this.page.set(1);
  }

  trackByProviderId(_: number, row: ProviderDto) {
    return (row as any).id;
  }

  // ===== Craft label
  private normalizeSlug(input: string): string {
    return String(input || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  craftLabelFromSlug(slug: string): string {
    const s = this.normalizeSlug(slug);
    const key = `crafts.${s}`;
    const translated = this.i18n.instant(key);
    if (translated && translated !== key) return translated;
    return slug;
  }

  craftLabelFromCategory(c: CraftCategoryDto | null | undefined): string {
    if (!c) return '—';
    if ((c as any).slug) return this.craftLabelFromSlug((c as any).slug);
    return (c as any).name || `#${(c as any).id}`;
  }

  craftLabelForProvider(p: ProviderDto): string {
    const slug = (p as any)?.CraftCategory?.slug;
    if (slug) return this.craftLabelFromSlug(slug);
    return (p as any)?.CraftCategory?.name || `#${(p as any).craftCategoryId || '—'}`;
  }

  // ✅ rating (Stars عادي + avg/count عادي)
  ratingText(p: ProviderDto) {
    const avg = Number((p as any).ratingAvg || 0);
    const cnt = Number((p as any).ratingCount || 0);
    const a = Number.isFinite(avg) ? avg : 0;
    const c = Number.isFinite(cnt) ? cnt : 0;
    return `${a.toFixed(1)} (${c})`;
  }

  starIconClass(avgRaw: number, idx: number): string {
    const avg = Number(avgRaw || 0);
    if (avg >= idx) return 'ri-star-fill kh-star-on';
    if (avg >= idx - 0.5) return 'ri-star-half-fill kh-star-on';
    return 'ri-star-line kh-star-off';
  }

  // ===== status helpers
  statusLabelKey(p: ProviderDto): string {
    const x: any = p as any;
    if (x.isBlocked) return 'common.status.blocked';
    if (x.status === 'active') return 'common.status.active';
    if (x.status === 'pending') return 'common.status.pending';
    return 'providersPages.statusRejected';
  }

  statusBadgeClass(p: ProviderDto): string {
    const x: any = p as any;
    if (x.isBlocked) return 'kh-badge-danger';
    if (x.status === 'active') return 'kh-badge-success';
    if (x.status === 'pending') return 'kh-badge-warning';
    return 'kh-badge-neutral';
  }

  // ===== View modal
  openView(p: ProviderDto) {
    const id = Number((p as any).id);
    this.viewProviderId.set(id);
    this.viewTab.set('details');
    this.viewOpen.set(true);

    this.loadViewProvider(id);

    this.docLoading.set(false);
    this.docError.set(null);
    this.docData.set(null);
  }

  closeView() {
    this.viewOpen.set(false);
    this.viewProviderId.set(null);
    this.viewTab.set('details');

    this.viewLoading.set(false);
    this.viewError.set(null);
    this.viewServerProvider.set(null);

    this.docLoading.set(false);
    this.docError.set(null);
    this.docData.set(null);
  }

  async switchTab(tab: ViewTab) {
    this.viewTab.set(tab);

    if (tab === 'documents') {
      const id = this.viewProviderId();
      if (!id) return;

      if (this.docData() || this.docLoading()) return;
      await this.loadProviderDocument(id);
    }
  }

  private async loadViewProvider(id: number) {
    this.viewLoading.set(true);
    this.viewError.set(null);
    this.viewServerProvider.set(null);

    try {
      const resp = await this.providersApi.getProvider(id);
      this.viewServerProvider.set(resp?.item || null);
    } catch (e: any) {
      this.viewServerProvider.set(null);
      this.viewError.set(this.readErr(e));
    } finally {
      this.viewLoading.set(false);
    }
  }

  private async loadProviderDocument(providerId: number) {
    this.docLoading.set(true);
    this.docError.set(null);
    this.docData.set(null);

    try {
      const resp = await this.providersApi.getProviderDocument(providerId);
      this.docData.set(resp?.document || null);
    } catch (e: any) {
      this.docError.set(this.readErr(e));
      this.docData.set(null);
    } finally {
      this.docLoading.set(false);
    }
  }

  // ===== data
  async fetch() {
    this.loading.set(true);
    this.error.set(null);
    this.actingError.set(null);

    try {
      const st = this.status();
      const craftCategoryId = this.craftCategoryId();
      const blocked = this.blocked();
      const isBlockedParam =
        blocked === 'blocked' ? true : blocked === 'unblocked' ? false : undefined;

      const resp = await this.providersApi.listProviders({
        status: st === 'all' ? undefined : st,
        craftCategoryId: craftCategoryId ?? undefined,
        isBlocked: isBlockedParam,
      } as any);

      this.items.set(resp?.items || []);
      this.page.set(1);
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  // ===== actions
  async approve(p: ProviderDto) {
    await this.runAction((p as any).id, () => this.providersApi.approveProvider((p as any).id));
  }

  async reject(p: ProviderDto) {
    await this.runAction((p as any).id, () =>
      this.providersApi.rejectProvider(
        (p as any).id,
        String((this.i18n.instant('providersPages.rejectReason') as any) || 'Rejected by dashboard')
      )
    );
  }

  async block(p: ProviderDto) {
    await this.runAction((p as any).id, () =>
      this.providersApi.blockProvider(
        (p as any).id,
        String((this.i18n.instant('providersPages.blockReason') as any) || 'Blocked by dashboard')
      )
    );
  }

  async unblock(p: ProviderDto) {
    await this.runAction((p as any).id, () => this.providersApi.unblockProvider((p as any).id));
  }

  private async runAction(id: number, fn: () => Promise<any>) {
    if (this.actingId()) return;
    this.actingError.set(null);
    this.actingId.set(id);

    try {
      await fn();
      await this.fetch();
      if (this.viewOpen()) await this.loadViewProvider(id);
    } catch (e: any) {
      this.actingError.set(this.readErr(e));
    } finally {
      this.actingId.set(null);
    }
  }

  private readErr(err: any): string {
    return serverErrorMessage(err, this.i18n);
  }
}
