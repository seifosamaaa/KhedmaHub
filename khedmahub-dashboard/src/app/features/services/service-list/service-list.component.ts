// src/app/features/services/service-list/service-list.component.ts
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { KhModalTrapDirective } from '../../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../../core/notification/kh-notice.component';
import { NoticeState } from '../../../core/notification/notice-state';
import { serverErrorMessage } from '../../../core/utils/server-error';

import {
  ServicesService,
  ServiceCategoryDto,
  PublicServiceDto,
  CreatePublicServiceDto,
} from '../../../service/services/services.service';
import { GlobalSearchService } from '../../../service/search/search-service';

type SortKey = 'newest' | 'oldest';

@Component({
  selector: 'app-service-list',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './service-list.component.html',
  styleUrls: ['./service-list.component.scss'],
})
export class ServiceListComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly servicesApi = inject(ServicesService);
  private readonly searchApi = inject(GlobalSearchService);
  private readonly i18n = inject(TranslateService);

  /** Rows-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [10, 20, 50];

  /** Deterministic skeleton-cell widths (percent) for the loading row. */
  readonly skeletonWidths: readonly number[] = [8, 18, 20, 14, 14, 12, 6];

  // ===== UI state
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ===== raw data
  readonly items = signal<PublicServiceDto[]>([]);

  // ===== categories
  readonly categories = signal<ServiceCategoryDto[]>([]);
  readonly categoriesLoading = signal(false);

  // ===== URL filter
  readonly catalogSlug = signal<string | null>(null);

  // ===== filters (client-side)
  readonly q = signal('');
  private readonly query$ = new Subject<string>();

  readonly areaQ = signal('');
  private readonly areaQuery$ = new Subject<string>();

  readonly minRating = signal<number>(0);
  readonly categoryPick = signal<number | 'all'>('all');

  readonly sort = signal<SortKey>('newest');

  // ===== pagination (client-side)
  readonly limit = signal(20);
  readonly page = signal(1);

  // ===== View Modal
  readonly viewOpen = signal(false);
  readonly viewId = signal<number | null>(null);

  readonly viewItem = computed(() => {
    const id = this.viewId();
    if (!id) return null;
    return this.items().find((x) => Number(x.id) === Number(id)) || null;
  });

  openView(x: PublicServiceDto) {
    this.viewId.set(Number(x.id));
    this.viewOpen.set(true);
  }

  closeView() {
    this.viewOpen.set(false);
  }

  // ===== Create Modal
  readonly createOpen = signal(false);
  readonly createSaving = signal(false);
  readonly createError = signal<string | null>(null);

  readonly createName = signal('');
  readonly createCategoryId = signal('');
  readonly createPhone = signal('');
  readonly createArea = signal('');
  readonly createAddress = signal('');
  readonly createOpenFrom = signal('');
  readonly createOpenTo = signal('');
  readonly createMenuUrl = signal('');
  readonly createLat = signal('');
  readonly createLng = signal('');

  // ===== Delete Modal
  readonly deleteOpen = signal(false);
  readonly deleteSaving = signal(false);
  readonly deleteError = signal<string | null>(null);
  readonly deleteTarget = signal<PublicServiceDto | null>(null);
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
          ? this.i18n.instant('servicesPages.deleteService.required')
          : null,
      };
    }
    if (value !== expected) {
      return { ok: false, message: this.i18n.instant('servicesPages.deleteService.mismatch') };
    }
    return { ok: true, message: null };
  });

  // ===== Edit Modal
  readonly editOpen = signal(false);
  readonly editSaving = signal(false);
  readonly editError = signal<string | null>(null);

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  readonly editId = signal<number | null>(null);
  readonly editName = signal('');
  readonly editCategoryId = signal('');
  readonly editPhone = signal('');
  readonly editArea = signal('');
  readonly editAddress = signal('');
  readonly editOpenFrom = signal('');
  readonly editOpenTo = signal('');
  readonly editMenuUrl = signal('');
  readonly editLat = signal('');
  readonly editLng = signal('');

  async openEdit(x: PublicServiceDto) {
    this.noticeState.dismiss();
    this.editError.set(null);
    this.editId.set(Number(x.id));
    this.editName.set(String(x.name ?? ''));
    this.editCategoryId.set(String(x.categoryId ?? ''));
    this.editPhone.set(String(x.phone ?? ''));
    this.editArea.set(String(x.area ?? ''));
    this.editAddress.set(String(x.address ?? ''));
    this.editOpenFrom.set(String(x.openFrom ?? ''));
    this.editOpenTo.set(String(x.openTo ?? ''));
    this.editMenuUrl.set(String(x.menuUrl ?? ''));
    this.editLat.set(x.lat == null ? '' : String(x.lat));
    this.editLng.set(x.lng == null ? '' : String(x.lng));

    // Make sure the category options are available before the modal renders.
    try {
      await this.loadCategoriesIfNeeded();
    } catch {
      // Keep the row's category id; save validation still reports bad input.
    }
    this.editOpen.set(true);
  }

  /**
   * The edit <select> binds [selected] on each option rather than [value] on
   * the select: Angular applies the select binding before *ngFor creates the
   * options, which silently reset a stored category to "N/A" on open.
   */
  isEditCategory(id: number | string): boolean {
    return Number(this.editCategoryId()) === Number(id);
  }

  closeEdit() {
    if (this.editSaving()) return;
    this.editOpen.set(false);
  }

  async openCreate() {
    if (this.createSaving()) return;

    this.viewOpen.set(false);
    this.editOpen.set(false);
    this.deleteOpen.set(false);
    this.noticeState.dismiss();
    this.createError.set(null);

    this.createName.set('');
    this.createCategoryId.set('');
    this.createPhone.set('');
    this.createArea.set('');
    this.createAddress.set('');
    this.createOpenFrom.set('');
    this.createOpenTo.set('');
    this.createMenuUrl.set('');
    this.createLat.set('');
    this.createLng.set('');
    this.createOpen.set(true);

    try {
      await this.loadCategoriesIfNeeded();
    } catch {
      // The select can start empty; saveCreate still validates the category.
    }
  }

  closeCreate() {
    if (!this.createOpen() || this.createSaving()) return;
    this.createOpen.set(false);
    this.createError.set(null);
  }

  async saveCreate() {
    if (this.createSaving()) return;
    this.createError.set(null);

    const name = this.createName().trim();
    const categoryId = Number(this.createCategoryId());
    const phone = this.createPhone().trim();
    const area = this.createArea().trim();
    const address = this.createAddress().trim();
    const openFrom = this.createOpenFrom().trim();
    const openTo = this.createOpenTo().trim();
    const menuUrl = this.createMenuUrl().trim();
    const lat = this.optionalNumber(this.createLat().trim());
    const lng = this.optionalNumber(this.createLng().trim());

    const validationError = this.validateServiceFields({
      name,
      categoryId,
      phone,
      area,
      address,
      openFrom,
      openTo,
      menuUrl,
      lat,
      lng,
    });
    if (validationError) {
      this.createError.set(validationError);
      return;
    }

    const dto: CreatePublicServiceDto = {
      name,
      categoryId,
      phone: phone || null,
      area: area || null,
      address: address || null,
      openFrom: openFrom || null,
      openTo: openTo || null,
      menuUrl: menuUrl || null,
      lat,
      lng,
    };

    this.createSaving.set(true);
    try {
      const resp = await this.servicesApi.createPublicService(dto);
      const created = resp?.item;
      if (created?.id) {
        this.items.update((rows) => [created, ...rows]);
      }
      this.createOpen.set(false);
      this.noticeState.success(this.i18n.instant('servicesPages.createService.success'));
      await this.fetch();
    } catch (e: any) {
      this.createError.set(this.readErr(e));
    } finally {
      this.createSaving.set(false);
    }
  }

  openDelete(x: PublicServiceDto) {
    this.viewOpen.set(false);
    this.editOpen.set(false);
    this.createOpen.set(false);
    this.noticeState.dismiss();

    this.deleteTarget.set(x);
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
      await this.servicesApi.deletePublicService(Number(target.id));
      this.deleteOpen.set(false);
      this.deleteTarget.set(null);
      this.noticeState.success(this.i18n.instant('servicesPages.deleteService.success'));
      await this.fetch();
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleteSaving.set(false);
    }
  }

  private validTime(value: string): boolean {
    if (!value) return true;
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  private optionalNumber(value: string): number | null | undefined {
    if (value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }

  private validateServiceFields(fields: {
    name: string;
    categoryId: number;
    phone: string;
    area: string;
    address: string;
    openFrom: string;
    openTo: string;
    menuUrl: string;
    lat: number | null | undefined;
    lng: number | null | undefined;
  }): string | null {
    if (!fields.name || fields.name.length > 160) {
      return this.i18n.instant('common.validation.nameRequired');
    }
    if (!Number.isInteger(fields.categoryId) || fields.categoryId <= 0) {
      return this.i18n.instant('servicesPages.errors.categoryRequired');
    }
    if (
      fields.phone.length > 30 ||
      fields.area.length > 120 ||
      fields.address.length > 255 ||
      fields.menuUrl.length > 255
    ) {
      return this.i18n.instant('common.validation.textTooLong');
    }
    if (!this.validTime(fields.openFrom) || !this.validTime(fields.openTo)) {
      return this.i18n.instant('servicesPages.errors.timeInvalid');
    }
    if (fields.openFrom && fields.openTo && fields.openFrom > fields.openTo) {
      return this.i18n.instant('servicesPages.errors.timeOrder');
    }
    if (
      fields.lat === undefined ||
      fields.lng === undefined ||
      (fields.lat !== null && (fields.lat < -90 || fields.lat > 90)) ||
      (fields.lng !== null && (fields.lng < -180 || fields.lng > 180))
    ) {
      return this.i18n.instant('common.validation.coordinatesInvalid');
    }
    return null;
  }

  async saveEdit() {
    if (this.editSaving()) return;
    this.editError.set(null);

    const id = this.editId();
    const name = this.editName().trim();
    const categoryId = Number(this.editCategoryId());
    const phone = this.editPhone().trim();
    const area = this.editArea().trim();
    const address = this.editAddress().trim();
    const openFrom = this.editOpenFrom().trim();
    const openTo = this.editOpenTo().trim();
    const menuUrl = this.editMenuUrl().trim();
    const lat = this.optionalNumber(this.editLat().trim());
    const lng = this.optionalNumber(this.editLng().trim());

    if (!id) {
      this.editError.set(this.i18n.instant('common.validation.missingEditId'));
      return;
    }
    const validationError = this.validateServiceFields({
      name,
      categoryId,
      phone,
      area,
      address,
      openFrom,
      openTo,
      menuUrl,
      lat,
      lng,
    });
    if (validationError) {
      this.editError.set(validationError);
      return;
    }

    this.editSaving.set(true);
    try {
      const resp = await this.servicesApi.updatePublicService(id, {
        name,
        categoryId,
        phone: phone || null,
        area: area || null,
        address: address || null,
        openFrom: openFrom || null,
        openTo: openTo || null,
        menuUrl: menuUrl || null,
        lat,
        lng,
      });

      const updated = resp?.item;
      if (updated && Number(updated.id) === id) {
        this.items.update((rows) => rows.map((row) => (Number(row.id) === id ? updated : row)));
      }

      this.editOpen.set(false);

      // Re-read the record from the server so the table cannot keep showing a
      // pre-edit value when the response shape changes or another fetch races.
      await this.fetch();
      if (!this.error()) {
        this.noticeState.success(this.i18n.instant('servicesPages.editServiceSuccess'));
      }
    } catch (e: any) {
      this.editError.set(this.readErr(e));
    } finally {
      this.editSaving.set(false);
    }
  }

  // ===== derived
  readonly filtered = computed(() => {
    // ✅ Search الأساسي: name + phone + id + type
    const term = this.q().toLowerCase().trim();

    // ✅ Search area: area فقط
    const areaTerm = this.areaQ().toLowerCase().trim();

    const minRating = Number(this.minRating() || 0);

    let rows = this.items().slice();

    // (Category filtering is server-side via the `categoryId` query param;
    // `onChangeCategory` reloads the dataset from the API.)

    // min rating
    if (minRating > 0) rows = rows.filter((x) => Number(x.ratingAvg || 0) >= minRating);

    // area filter (contains)
    if (areaTerm) {
      rows = rows.filter((x) => String(x.area || '').toLowerCase().includes(areaTerm));
    }

    // ✅ search (name + phone + id + type)
    if (term) {
      rows = rows.filter((x: any) => {
        const name = String(x.name || '').toLowerCase();
        const phone = String(x.phone || '').toLowerCase();
        const id = String(x.id ?? '').toLowerCase();

        // ⚠️ لو اسم الحقل مختلف غيّر السطر ده فقط
        const type = String((x as any).type || '').toLowerCase();

        return name.includes(term) || phone.includes(term) || id.includes(term) || type.includes(term);
      });
    }

    // sort
    const sort = this.sort();
    if (sort === 'newest') {
      rows.sort((a: any, b: any) => +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
    }
    if (sort === 'oldest') {
      rows.sort((a: any, b: any) => +new Date(a.createdAt || 0) - +new Date(b.createdAt || 0));
    }

    return rows;
  });

  readonly total = computed(() => this.filtered().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  readonly rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  /** True when any search/filter deviates from the neutral view. */
  readonly hasFilters = computed(
    () =>
      this.q().trim() !== '' ||
      this.areaQ().trim() !== '' ||
      this.minRating() > 0 ||
      this.categoryPick() !== 'all'
  );

  /** True when the list is loaded, filtered and simply has no matches. */
  readonly noMatches = computed(
    () => !this.loading() && this.hasFilters() && this.filtered().length === 0
  );

  readonly paged = computed(() => {
    const start = this.offset();
    const end = start + this.limit();
    return this.filtered().slice(start, end);
  });

  readonly activeCategoryLabel = computed(() => {
    const id = this.categoryPick();
    if (id === 'all') return null;
    const c = this.categories().find((x) => Number(x.id) === Number(id));
    return c?.name || `#${id}`;
  });

  constructor() {
    // URL params
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((qm) => {
        const slug = qm.get('catalog');
        const categoryIdRaw = qm.get('categoryId');

        this.catalogSlug.set(slug ? String(slug) : null);

        if (categoryIdRaw && /^\d+$/.test(categoryIdRaw)) {
          this.categoryPick.set(Number(categoryIdRaw));
        } else {
          this.categoryPick.set('all');
        }

        // Seed the search box from ?q= (global header search hands off here).
        const seedQ = String(qm.get('q') || '').trim();
        if (seedQ && seedQ !== this.q()) this.onSearch(seedQ);
        // Consume the transport param after seeding (URL stays clean).
        this.searchApi.clearQParam(this.route);

        this.page.set(1);
        this.fetch();
      });

    // search debounce (client-side)
    this.query$
      .pipe(debounceTime(180), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        this.q.set(val);
        this.page.set(1);
      });

    // area debounce (client-side)
    this.areaQuery$
      .pipe(debounceTime(180), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((val) => {
        this.areaQ.set(val);
        this.page.set(1);
      });

    this.fetch();
  }

  // ===== handlers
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

  onChangeCategory(v: string) {
    this.categoryPick.set(v === 'all' ? 'all' : Number(v));
    this.page.set(1);
    // reload dataset
    this.loadServices();
  }

  onChangeSort(v: SortKey) {
    this.sort.set(v || 'newest');
    this.page.set(1);
  }

  resetFilters() {
    this.q.set('');
    this.areaQ.set('');
    this.minRating.set(0);
    this.sort.set('newest');
    this.page.set(1);

    // Category is a server-side filter: releasing it requires a reload.
    if (this.categoryPick() !== 'all') {
      this.categoryPick.set('all');
      void this.loadServices();
    }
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

  trackById(_: number, row: PublicServiceDto) {
    return row.id;
  }

  trackByCatId(_: number, row: ServiceCategoryDto) {
    return row.id;
  }

  categoryNameById(categoryId: number | null | undefined) {
    if (!categoryId) return '—';
    const c = this.categories().find((x) => Number(x.id) === Number(categoryId));
    return c?.name || `#${categoryId}`;
  }

  workHoursText(x: PublicServiceDto) {
    const from = String(x.openFrom || '').trim();
    const to = String(x.openTo || '').trim();
    if (!from && !to) return '—';
    if (from && to) return `${from} - ${to}`;
    return from || to || '—';
  }

  // ===== Rating helpers
  private clampRating(v: any): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(5, n));
  }

  ratingLabel(x: PublicServiceDto) {
    const avg = this.clampRating(x.ratingAvg);
    const cnt = Number.isFinite(Number(x.ratingCount)) ? Number(x.ratingCount) : 0;
    return `${avg.toFixed(1)} (${cnt})`;
  }

  starFullCount(x: PublicServiceDto): number {
    const avg = this.clampRating(x.ratingAvg);
    return Math.floor(avg);
  }

  starHasHalf(x: PublicServiceDto): boolean {
    const avg = this.clampRating(x.ratingAvg);
    const frac = avg - Math.floor(avg);
    return frac >= 0.25 && frac < 0.75;
  }

  starEmptyCount(x: PublicServiceDto): number {
    const full = this.starFullCount(x);
    const half = this.starHasHalf(x) ? 1 : 0;
    return Math.max(0, 5 - full - half);
  }

  fullStarsArray(x: PublicServiceDto) {
    return Array.from({ length: this.starFullCount(x) });
  }

  emptyStarsArray(x: PublicServiceDto) {
    return Array.from({ length: this.starEmptyCount(x) });
  }

  // ===== Coordinates helpers
  private toNum(v: any): number | null {
    // `Number(null)` is 0 in JS - guard null/'' coordinates explicitly
    // so missing lat/lng stay null instead of becoming "0.000000".
    if (v === null || v === undefined || v === '') return null;

    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return n;
  }

  coordsText(x: PublicServiceDto): string | null {
    const lat = this.toNum(x.lat);
    const lng = this.toNum(x.lng);
    if (lat == null || lng == null) return null;
    return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  }

  mapUrl(x: PublicServiceDto): string | null {
    const lat = this.toNum(x.lat);
    const lng = this.toNum(x.lng);
    if (lat == null || lng == null) return null;
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }

  /**
   * Server-stored URL made safe for [href]: only http(s) URLs are rendered,
   * anything else (javascript:, data:, garbage) is treated as "no link".
   */
  safeHref(url: string | null | undefined): string | null {
    const value = String(url ?? '').trim();
    return /^https?:\/\//i.test(value) ? value : null;
  }

  // ===== Date helpers
  dateText(v?: string | null): string {
    const s = String(v || '').trim();
    if (!s) return '—';
    const d = new Date(s);
    if (!Number.isFinite(+d)) return s;
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  }

  // ===== data
  async fetch() {
    this.loading.set(true);
    this.error.set(null);

    try {
      await this.loadCategoriesIfNeeded();

      const slug = (this.catalogSlug() || '').trim();
      if (slug && this.categoryPick() === 'all') {
        const match = this.categories().find((c) => (c.slug || '') === slug);
        if (match?.id) this.categoryPick.set(match.id);
      }

      await this.loadServices();
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadServices() {
    this.loading.set(true);
    this.error.set(null);

    try {
      const categoryId = this.categoryPick() === 'all' ? undefined : Number(this.categoryPick());
      const resp = await this.servicesApi.listPublicServices({ categoryId });
      this.items.set(resp?.items || []);
      this.page.set(1);
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadCategoriesIfNeeded() {
    if (this.categories().length > 0) return;
    if (this.categoriesLoading()) return;

    this.categoriesLoading.set(true);
    try {
      const catsResp = await this.servicesApi.listServiceCategories();
      this.categories.set(catsResp?.items || []);
    } finally {
      this.categoriesLoading.set(false);
    }
  }

  private readErr(err: any): string {
    return serverErrorMessage(err, this.i18n);
  }
}
