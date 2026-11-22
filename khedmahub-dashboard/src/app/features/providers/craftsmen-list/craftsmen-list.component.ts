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
  CreateProviderDto,
} from '../../../service/providers/providers-service';
import { GlobalSearchService } from '../../../service/search/search-service';
import { KhModalTrapDirective } from '../../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../../core/notification/kh-notice.component';
import { NoticeState } from '../../../core/notification/notice-state';
import { serverErrorMessage } from '../../../core/utils/server-error';
import {
  ResolvedRating,
  adminRatingValue as readAdminRatingValue,
  resolveProviderRating,
} from '../../../core/utils/demo-rating';

type StatusFilter = 'all' | ProviderStatus;
type BlockFilter = 'all' | 'blocked' | 'unblocked';
type SortKey = 'newest' | 'oldest';
type ViewTab = 'details' | 'documents';

@Component({
  selector: 'app-craftsmen-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './craftsmen-list.component.html',
  styleUrls: ['./craftsmen-list.component.scss'],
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

  // ============================
  // Create modal
  // ============================
  readonly createOpen = signal(false);
  readonly createSaving = signal(false);
  readonly createError = signal<string | null>(null);

  readonly createName = signal('');
  readonly createPhone = signal('');
  readonly createPassword = signal('');
  readonly createCraftCategoryId = signal('');
  readonly createArea = signal('');
  readonly createAddress = signal('');
  readonly createLat = signal('');
  readonly createLng = signal('');
  readonly createWorkFrom = signal('');
  readonly createWorkTo = signal('');
  readonly createCraftOptions = signal<CraftCategoryDto[]>([]);

  // ============================
  // Delete modal
  // ============================
  readonly deleteOpen = signal(false);
  readonly deleteSaving = signal(false);
  readonly deleteError = signal<string | null>(null);
  readonly deleteTarget = signal<ProviderDto | null>(null);
  readonly deleteConfirmName = signal('');
  readonly deleteConfirmTouched = signal(false);

  readonly deleteValidity = computed(() => {
    if (!this.deleteOpen()) return { ok: false, message: null };

    const expected = String(this.deleteTarget()?.name || '').trim();
    const value = this.deleteConfirmName().trim();

    if (!value) {
      return {
        ok: false,
        message: this.deleteConfirmTouched()
          ? this.i18n.instant('providersPages.deleteProvider.required')
          : null,
      };
    }
    if (value !== expected) {
      return { ok: false, message: this.i18n.instant('providersPages.deleteProvider.mismatch') };
    }
    return { ok: true, message: null };
  });

  // ============================
  // Full edit modal
  // ============================
  readonly editOpen = signal(false);
  readonly editSaving = signal(false);
  readonly editError = signal<string | null>(null);

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  readonly editId = signal<number | null>(null);
  readonly editName = signal('');
  readonly editPhone = signal('');
  readonly editCraftCategoryId = signal('');
  readonly editArea = signal('');
  readonly editAddress = signal('');
  readonly editLat = signal('');
  readonly editLng = signal('');
  readonly editWorkFrom = signal('');
  readonly editWorkTo = signal('');
  readonly editStatus = signal<ProviderStatus>('pending');
  readonly editAdminRatingOverride = signal('');
  readonly editCraftOptions = signal<CraftCategoryDto[]>([]);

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

    if (minRating > 0) rows = rows.filter((x) => this.ratingOf(x).ratingAvg >= minRating);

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
  readonly statusOptions: readonly ProviderStatus[] = ['pending', 'active', 'rejected'];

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

  craftOptionSelected(id: number | string): boolean {
    return String(id) === this.editCraftCategoryId();
  }

  // Rating precedence: genuine review aggregate → admin override fallback → unrated.
  ratingOf(p: ProviderDto): ResolvedRating {
    return resolveProviderRating(p, false);
  }

  ratingAvgOf(p: ProviderDto): number {
    return this.ratingOf(p).ratingAvg;
  }

  ratingSourceKey(p: ProviderDto): string | null {
    const source = this.ratingOf(p).source;
    if (source === 'admin') return 'providersPages.ratingSourceAdmin';
    if (source === 'review') return 'providersPages.ratingSourceReviews';
    return null;
  }

  /** Admin override shown only when reviews are authoritative; no duplication in fallback mode. */
  separateAdminRatingText(p: ProviderDto): string | null {
    if (this.ratingOf(p).source !== 'review') return null;
    const admin = readAdminRatingValue(p);
    return admin === null ? null : admin.toFixed(1);
  }

  ratingText(p: ProviderDto): string {
    const rating = this.ratingOf(p);
    if (rating.source === 'none') return this.i18n.instant('providersPages.ratingUnrated');
    if (rating.source === 'admin') return rating.ratingAvg.toFixed(1);
    return `${rating.ratingAvg.toFixed(1)} (${rating.ratingCount})`;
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

  // ===== Create modal
  async openCreate() {
    this.viewOpen.set(false);
    this.viewProviderId.set(null);
    this.editOpen.set(false);
    this.deleteOpen.set(false);
    this.deleteTarget.set(null);

    this.createName.set('');
    this.createPhone.set('');
    this.createPassword.set('');
    this.createCraftCategoryId.set('');
    this.createArea.set('');
    this.createAddress.set('');
    this.createLat.set('');
    this.createLng.set('');
    this.createWorkFrom.set('');
    this.createWorkTo.set('');
    this.createError.set(null);
    this.noticeState.dismiss();
    this.createOpen.set(true);

    await this.loadCraftOptions(this.createCraftOptions);
  }

  closeCreate() {
    if (!this.createOpen() || this.createSaving()) return;
    this.createOpen.set(false);
    this.createError.set(null);
  }

  private async loadCraftOptions(target: { set(items: CraftCategoryDto[]): void }) {
    try {
      const resp = await this.providersApi.listCraftCategories();
      target.set(Array.isArray(resp?.items) ? resp.items : []);
    } catch {
      // Fall back to the categories already embedded in loaded provider rows.
      target.set(this.craftOptions());
    }
  }

  async saveCreate() {
    if (this.createSaving()) return;
    this.createError.set(null);

    const name = this.createName().trim();
    const phone = this.createPhone().trim();
    const password = this.createPassword();
    const craftCategoryId = Number(this.createCraftCategoryId());
    const area = this.createArea().trim();
    const address = this.createAddress().trim();
    const workFrom = this.createWorkFrom().trim();
    const workTo = this.createWorkTo().trim();
    const lat = this.optionalNumber(this.createLat());
    const lng = this.optionalNumber(this.createLng());

    if (!name || name.length > 120) {
      this.createError.set(this.i18n.instant('common.validation.nameRequired'));
      return;
    }
    if (!phone || phone.length > 30) {
      this.createError.set(this.i18n.instant('common.validation.phoneRequired'));
      return;
    }
    if (!password || password.length > 72) {
      this.createError.set(this.i18n.instant('common.validation.passwordRequired'));
      return;
    }
    if (!Number.isInteger(craftCategoryId) || craftCategoryId <= 0) {
      this.createError.set(this.i18n.instant('servicesPages.errors.categoryRequired'));
      return;
    }
    if (area.length > 120 || address.length > 255) {
      this.createError.set(this.i18n.instant('common.validation.textTooLong'));
      return;
    }
    if (!this.validTime(workFrom) || !this.validTime(workTo)) {
      this.createError.set(this.i18n.instant('servicesPages.errors.timeInvalid'));
      return;
    }
    if (workFrom && workTo && workFrom > workTo) {
      this.createError.set(this.i18n.instant('servicesPages.errors.timeOrder'));
      return;
    }
    if (
      lat === undefined ||
      lng === undefined ||
      (lat !== null && (lat < -90 || lat > 90)) ||
      (lng !== null && (lng < -180 || lng > 180))
    ) {
      this.createError.set(this.i18n.instant('common.validation.coordinatesInvalid'));
      return;
    }

    const dto: CreateProviderDto = {
      name,
      phone,
      password,
      craftCategoryId,
      area: area || null,
      address: address || null,
      lat,
      lng,
      workFrom: workFrom || null,
      workTo: workTo || null,
    };

    this.createSaving.set(true);
    try {
      const resp = await this.providersApi.createProvider(dto);
      const created = resp?.item;
      if (created?.id) {
        this.items.update((rows) => [created, ...rows]);
      }
      this.createOpen.set(false);
      this.createPassword.set('');
      this.noticeState.success(this.i18n.instant('providersPages.createProvider.success'));
      await this.fetch();
    } catch (e: any) {
      this.createError.set(this.readErr(e));
    } finally {
      this.createSaving.set(false);
    }
  }

  // ===== Delete modal
  openDelete(p: ProviderDto) {
    this.viewOpen.set(false);
    this.editOpen.set(false);
    this.createOpen.set(false);
    this.noticeState.dismiss();

    this.deleteTarget.set(p);
    this.deleteConfirmName.set('');
    this.deleteConfirmTouched.set(false);
    this.deleteError.set(null);
    this.deleteOpen.set(true);
  }

  closeDelete() {
    if (!this.deleteOpen() || this.deleteSaving()) return;
    this.deleteOpen.set(false);
    this.deleteTarget.set(null);
    this.deleteError.set(null);
  }

  onDeleteConfirmName(value: string) {
    this.deleteConfirmName.set(String(value ?? ''));
    this.deleteConfirmTouched.set(true);
  }

  async confirmDelete() {
    if (this.deleteSaving()) return;
    this.deleteError.set(null);

    const target = this.deleteTarget();
    if (!target?.id) return;
    if (!this.deleteValidity().ok) {
      this.deleteConfirmTouched.set(true);
      return;
    }

    this.deleteSaving.set(true);
    try {
      await this.providersApi.deleteProvider(Number(target.id));
      this.deleteOpen.set(false);
      this.deleteTarget.set(null);
      this.noticeState.success(this.i18n.instant('providersPages.deleteProvider.success'));
      await this.fetch();
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleteSaving.set(false);
    }
  }

  // ===== Edit modal
  async openEdit(p: ProviderDto) {
    const id = Number((p as any).id);
    if (!id) return;

    this.viewOpen.set(false);
    this.viewProviderId.set(null);
    this.createOpen.set(false);
    this.deleteOpen.set(false);
    this.deleteTarget.set(null);
    this.noticeState.dismiss();
    this.editError.set(null);

    this.editId.set(id);
    this.editName.set(String(p.name ?? ''));
    this.editPhone.set(String(p.phone ?? ''));
    this.editCraftCategoryId.set(String(p.craftCategoryId ?? ''));
    this.editArea.set(String(p.area ?? ''));
    this.editAddress.set(String(p.address ?? ''));
    this.editLat.set(p.lat == null ? '' : String(p.lat));
    this.editLng.set(p.lng == null ? '' : String(p.lng));
    this.editWorkFrom.set(String(p.workFrom ?? ''));
    this.editWorkTo.set(String(p.workTo ?? ''));
    this.editStatus.set(this.statusOptions.includes(p.status) ? p.status : 'pending');
    this.editAdminRatingOverride.set(
      p.adminRatingOverride == null ? '' : String(p.adminRatingOverride)
    );
    this.editOpen.set(true);

    await this.loadEditCraftOptions(p);
  }

  private async loadEditCraftOptions(p: ProviderDto) {
    try {
      const resp = await this.providersApi.listCraftCategories();
      this.editCraftOptions.set(Array.isArray(resp?.items) ? resp.items : []);
    } catch {
      // Keep the modal usable if the category lookup fails: the categories
      // already embedded in loaded rows are still valid options.
      const map = new Map<number, CraftCategoryDto>();
      for (const c of this.craftOptions()) map.set(c.id, c);
      if (p.CraftCategory?.id) map.set(p.CraftCategory.id, p.CraftCategory);
      this.editCraftOptions.set(Array.from(map.values()));
    }
  }

  closeEdit() {
    if (!this.editOpen() || this.editSaving()) return;
    this.editOpen.set(false);
    this.editError.set(null);
  }

  private validTime(value: string): boolean {
    if (!value) return true;
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  private optionalNumber(value: string): number | null | undefined {
    const text = String(value || '').trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : undefined;
  }

  private optionalAdminRating(value: string): number | null | undefined {
    const text = String(value || '').trim();
    if (!text) return null;
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0 || n > 5 || !Number.isInteger(n * 2)) return undefined;
    return Math.round(n * 100) / 100;
  }

  async saveEdit() {
    if (this.editSaving()) return;
    this.editError.set(null);

    const id = this.editId();
    const name = this.editName().trim();
    const phone = this.editPhone().trim();
    const craftCategoryId = Number(this.editCraftCategoryId());
    const area = this.editArea().trim();
    const address = this.editAddress().trim();
    const workFrom = this.editWorkFrom().trim();
    const workTo = this.editWorkTo().trim();
    const lat = this.optionalNumber(this.editLat());
    const lng = this.optionalNumber(this.editLng());
    const status = this.editStatus();
    const adminRatingOverride = this.optionalAdminRating(this.editAdminRatingOverride());

    if (!id) {
      this.editError.set(this.i18n.instant('common.validation.missingEditId'));
      return;
    }
    if (!name || name.length > 120) {
      this.editError.set(this.i18n.instant('common.validation.nameRequired'));
      return;
    }
    if (!phone || phone.length > 30) {
      this.editError.set(this.i18n.instant('common.validation.phoneRequired'));
      return;
    }
    if (!Number.isInteger(craftCategoryId) || craftCategoryId <= 0) {
      this.editError.set(this.i18n.instant('servicesPages.errors.categoryRequired'));
      return;
    }
    if (area.length > 120 || address.length > 255) {
      this.editError.set(this.i18n.instant('common.validation.textTooLong'));
      return;
    }
    if (!this.validTime(workFrom) || !this.validTime(workTo)) {
      this.editError.set(this.i18n.instant('servicesPages.errors.timeInvalid'));
      return;
    }
    if (workFrom && workTo && workFrom > workTo) {
      this.editError.set(this.i18n.instant('servicesPages.errors.timeOrder'));
      return;
    }
    if (
      lat === undefined ||
      lng === undefined ||
      (lat !== null && (lat < -90 || lat > 90)) ||
      (lng !== null && (lng < -180 || lng > 180))
    ) {
      this.editError.set(this.i18n.instant('common.validation.coordinatesInvalid'));
      return;
    }
    if (!this.statusOptions.includes(status)) {
      this.editError.set(this.i18n.instant('providersPages.errors.statusInvalid'));
      return;
    }
    if (adminRatingOverride === undefined) {
      this.editError.set(this.i18n.instant('providersPages.errors.ratingInvalid'));
      return;
    }

    this.editSaving.set(true);
    try {
      const resp = await this.providersApi.updateProvider(id, {
        status,
        adminRatingOverride,
        name,
        phone,
        craftCategoryId,
        area: area || null,
        address: address || null,
        lat,
        lng,
        workFrom: workFrom || null,
        workTo: workTo || null,
      });

      const updated = resp?.item;
      if (updated) {
        this.items.update((rows) =>
          rows.map((row) => (Number((row as any).id) === id ? updated : row))
        );
        if (this.viewProviderId() === id) this.viewServerProvider.set(updated);
        if (updated.CraftCategory?.id && !this.editCraftOptions().some((c) => c.id === updated.CraftCategory?.id)) {
          this.editCraftOptions.update((opts) => [...opts, updated.CraftCategory as CraftCategoryDto]);
        }
      }

      this.editOpen.set(false);
      this.noticeState.success(this.i18n.instant('common.saved'));
    } catch (e: any) {
      this.editError.set(this.readErr(e));
    } finally {
      this.editSaving.set(false);
    }
  }

  // ===== View modal
  openView(p: ProviderDto) {
    const id = Number((p as any).id);
    this.viewProviderId.set(id);
    this.viewTab.set('details');
    this.editOpen.set(false);
    this.createOpen.set(false);
    this.deleteOpen.set(false);
    this.deleteTarget.set(null);
    this.noticeState.dismiss();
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
      this.noticeState.success(this.i18n.instant('common.statusUpdated'));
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
