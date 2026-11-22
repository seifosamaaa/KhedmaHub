// src/app/features/services/catalog/services-catalog.component.ts
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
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
} from '../../../service/services/services.service';
import { GlobalSearchService } from '../../../service/search/search-service';

type ModalMode = 'create' | 'edit';

/** Form-level error: either a translation key or a raw (server) message. */
type CatalogFormError =
  | { kind: 'key'; key: string }
  | { kind: 'text'; text: string };

@Component({
  selector: 'app-services-catalog',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './services-catalog.component.html',
})
export class ServicesCatalogComponent {
  private readonly api = inject(ServicesService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchApi = inject(GlobalSearchService);
  private readonly i18n = inject(TranslateService);

  /** Card-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [12, 24, 48];

  /** Skeleton card placeholders shown while the first fetch resolves. */
  readonly skeletonCards: readonly number[] = [1, 2, 3, 4];

  // list state
  readonly loading = signal(false);
  readonly error = signal<string>('');

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  readonly items = signal<ServiceCategoryDto[]>([]);

  // search
  readonly q = signal('');
  private readonly q$ = new Subject<string>();

  // ===== Pagination (client-side)
  readonly limit = signal(12);
  readonly page = signal(1);

  // ===== filtered list
  readonly filtered = computed(() => {
    const term = this.q().toLowerCase().trim();
    if (!term) return this.items();

    // ✅ search by: name + id + slug
    return this.items().filter((x) =>
      `${x.id} ${x.name || ''} ${x.slug || ''}`.toLowerCase().includes(term)
    );
  });

  readonly total = computed(() => this.filtered().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  readonly rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  /** True when the search deviates from the neutral view. */
  readonly hasFilters = computed(() => this.q().trim() !== '');

  /** True when the list is loaded, filtered and simply has no matches. */
  readonly noMatches = computed(
    () => !this.loading() && this.hasFilters() && this.filtered().length === 0
  );

  readonly paged = computed(() => {
    const start = this.offset();
    const end = start + this.limit();
    return this.filtered().slice(start, end);
  });

  // modal state
  readonly modalOpen = signal(false);
  readonly modalMode = signal<ModalMode>('create');

  readonly saving = signal(false);
  readonly formError = signal<CatalogFormError | null>(null);

  readonly editId = signal<number | null>(null);
  readonly formName = signal('');
  readonly formSlug = signal('');

  // delete state
  readonly deleteOpen = signal(false);
  readonly deleting = signal(false);
  readonly deleteError = signal('');
  readonly deleteId = signal<number | null>(null);
  readonly deleteConfirmName = signal('');
  readonly deleteConfirmTouched = signal(false);

  /** Typed-name confirmation, matching the Clients/Providers delete drawers. */
  readonly deleteValidity = computed<{ ok: boolean; message: string | null }>(() => {
    if (!this.deleteOpen()) return { ok: false, message: null };

    const expected = this.deleteName().trim();
    const value = this.deleteConfirmName().trim();

    if (!value) {
      return {
        ok: false,
        message: this.deleteConfirmTouched()
          ? this.i18n.instant('common.deleteConfirm.required')
          : null,
      };
    }
    if (value !== expected) {
      return { ok: false, message: this.i18n.instant('common.deleteConfirm.mismatch') };
    }
    return { ok: true, message: null };
  });

  constructor() {
    // Seed the client-side search from ?q= (global header search hands off here).
    const seedQ = String(this.route.snapshot.queryParamMap.get('q') || '').trim();
    if (seedQ) this.onSearch(seedQ);
    // Consume the transport param: the URL stays clean (e.g. /services/catalog).
    this.searchApi.clearQParam(this.route);

    this.q$
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((v) => {
        this.q.set(v);
        this.page.set(1); // ✅ reset page when search changes
      });

    this.fetch();

    // Dashboard quick-action handoff: /services/catalog?action=add opens the create modal.
    if (this.route.snapshot.queryParamMap.get('action') === 'add') {
      this.openCreate();
    }
  }

  // ===== UI helpers
  trackById(_: number, row: ServiceCategoryDto) {
    return row.id;
  }

  onSearch(v: string) {
    this.q$.next(String(v || '').trim());
  }

  displayCategoryName(c: ServiceCategoryDto) {
    return (c?.name || '').trim() || `#${c?.id}`;
  }

  /** Remix icon class by category slug/name (Arabic/English) */
  categoryIconClass(c: ServiceCategoryDto) {
    const slug = String(c?.slug || '').toLowerCase();
    const name = String(c?.name || '').toLowerCase();
    const s = `${slug} ${name}`;

    // Restaurants
    if (s.includes('restaurant') || s.includes('restaurants') || s.includes('مطعم') || s.includes('مطاعم')) {
      return 'ri-restaurant-2-line';
    }

    // Pharmacies
    if (s.includes('pharmacy') || s.includes('pharmacies') || s.includes('صيدلية') || s.includes('صيدليات') || s.includes('drug')) {
      return 'ri-medicine-bottle-line';
    }

    // Supermarkets / groceries
    if (
      s.includes('supermarket') || s.includes('supermarkets') || s.includes('market') || s.includes('grocery') ||
      s.includes('سوبر') || s.includes('سوبرماركت') || s.includes('ماركت')
    ) {
      return 'ri-shopping-basket-line';
    }

    return 'ri-store-2-line';
  }

  // ===== Pagination handlers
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

  // ===== Modal (Create/Edit)
  openCreate() {
    this.modalMode.set('create');
    this.editId.set(null);
    this.formName.set('');
    this.formSlug.set('');
    this.formError.set(null);
    this.modalOpen.set(true);
  }

  openEdit(c: ServiceCategoryDto) {
    this.modalMode.set('edit');
    this.editId.set(c.id);
    this.formName.set(c.name || '');
    this.formSlug.set(c.slug || '');
    this.formError.set(null);
    this.modalOpen.set(true);
  }

  closeModal() {
    if (this.saving()) return;
    this.modalOpen.set(false);
  }

  async save() {
    if (this.saving()) return;
    this.formError.set(null);

    const name = String(this.formName() || '').trim();
    const slugRaw = String(this.formSlug() || '').trim();

    if (!name) {
      this.formError.set({ kind: 'key', key: 'servicesPages.errors.nameRequired' });
      return;
    }

    this.saving.set(true);
    try {
      if (this.modalMode() === 'create') {
        const dto: any = { name };
        if (slugRaw) dto.slug = slugRaw;
        await this.api.createServiceCategory(dto);
      } else {
        const id = this.editId();
        if (!id) {
          this.formError.set({ kind: 'key', key: 'servicesPages.errors.missingEditId' });
          return;
        }

        const patch: any = { name };
        if (slugRaw) patch.slug = slugRaw;

        await this.api.updateServiceCategory(id, patch);
      }

      this.modalOpen.set(false);
      await this.fetch();
      this.noticeState.success(this.i18n.instant('common.saved'));
    } catch (e: any) {
      this.formError.set({ kind: 'text', text: this.readErr(e) });
    } finally {
      this.saving.set(false);
    }
  }

  // ===== Delete
  openDelete(c: ServiceCategoryDto) {
    this.deleteId.set(c.id);
    this.deleteError.set('');
    this.deleteConfirmName.set('');
    this.deleteConfirmTouched.set(false);
    this.deleteOpen.set(true);
  }

  closeDelete() {
    if (this.deleting()) return;
    this.deleteOpen.set(false);
    this.deleteConfirmName.set('');
    this.deleteConfirmTouched.set(false);
  }

  onDeleteConfirmName(value: string): void {
    this.deleteConfirmName.set(String(value ?? ''));
    this.deleteConfirmTouched.set(true);
  }

  deleteName() {
    const id = this.deleteId();
    if (!id) return '—';
    const c = this.items().find((x) => Number(x.id) === Number(id));
    return c?.name || `#${id}`;
  }

  async confirmDelete() {
    if (this.deleting()) return;
    const id = this.deleteId();
    if (!id) return;

    // Enforce the typed gate in TS as well as on the button.
    if (!this.deleteValidity().ok) {
      this.deleteConfirmTouched.set(true);
      return;
    }

    this.deleting.set(true);
    this.deleteError.set('');
    try {
      await this.api.deleteServiceCategory(id);
      this.deleteOpen.set(false);
      await this.fetch();
      this.noticeState.success(this.i18n.instant('common.deleted'));
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleting.set(false);
    }
  }

  // ===== Navigate
  openList(c: ServiceCategoryDto) {
    this.router.navigate(['/services/service-list'], {
      queryParams: { catalog: c.slug, categoryId: c.id },
    });
  }

  // =========================
  // ✅ Data
  // =========================
  async fetch() {
    this.loading.set(true);
    this.error.set('');

    try {
      // 1) categories زي ما هي
      const resp = await this.api.listServiceCategories();
      const categories = (resp?.items || []).map((c) => ({
        ...c,
        servicesCount: Number((c as any).servicesCount ?? 0) || 0,
      }));

      // اعرضهم فوراً
      this.items.set(categories);
      this.page.set(1);
      this.loading.set(false); // release the skeleton; counts merge below

      // 2) request إضافي يجمع counts من public-services
      try {
        const servicesResp = await this.api.listPublicServices();
        const counts = new Map<number, number>();

        for (const s of servicesResp?.items || []) {
          const cid = Number((s as any)?.categoryId);
          if (!Number.isFinite(cid)) continue;
          counts.set(cid, (counts.get(cid) || 0) + 1);
        }

        const merged = categories.map((c) => ({
          ...c,
          servicesCount: counts.get(Number(c.id)) ?? (Number((c as any).servicesCount ?? 0) || 0),
        }));

        this.items.set(merged);
      } catch {
        // ignore counts error
      }
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  private readErr(err: any): string {
    return serverErrorMessage(err, this.i18n);
  }
}
