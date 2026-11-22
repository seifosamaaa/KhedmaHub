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
  CraftCategoryDto,
  ProviderDto,
} from '../../../service/providers/providers-service';
import { GlobalSearchService } from '../../../service/search/search-service';
import { KhModalTrapDirective } from '../../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../../core/notification/kh-notice.component';
import { NoticeState } from '../../../core/notification/notice-state';
import { serverErrorMessage } from '../../../core/utils/server-error';

type ModalMode = 'create' | 'edit';
type CraftRow = CraftCategoryDto & { providersCount?: number };

@Component({
  selector: 'app-craftsmen-categories',
  standalone: true,
  imports: [CommonModule, TranslateModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './craftsmen-categories.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CraftsmenCategoriesComponent {
  private readonly api = inject(ProvidersService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchApi = inject(GlobalSearchService);
  private readonly i18n = inject(TranslateService);

  /** Card-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [12, 24, 48];

  /** Skeleton card placeholders shown while the first fetch resolves. */
  readonly skeletonCards: readonly number[] = [1, 2, 3, 4];

  readonly loading = signal(false);
  readonly error = signal<string>('');

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  readonly items = signal<CraftRow[]>([]);

  // search
  readonly q = signal('');
  private readonly q$ = new Subject<string>();

  // pagination  ✅ 12
  readonly limit = signal(12);
  readonly page = signal(1);

  // ✅ SEARCH: id + name + slug فقط
  readonly filtered = computed(() => {
    const term = this.q().toLowerCase().trim();
    if (!term) return this.items();

    return this.items().filter((x: any) => {
      const idStr = String(x?.id ?? '').toLowerCase();
      const nameStr = String(x?.name ?? '').toLowerCase();
      const slugStr = String(x?.slug ?? '').toLowerCase();
      return idStr.includes(term) || nameStr.includes(term) || slugStr.includes(term);
    });
  });

  readonly total = computed(() => this.filtered().length);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.limit()))
  );
  readonly offset = computed(() => (this.page() - 1) * this.limit());
  readonly rangeStart = computed(() =>
    this.total() === 0 ? 0 : this.offset() + 1
  );
  readonly rangeEnd = computed(() =>
    Math.min(this.offset() + this.limit(), this.total())
  );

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
  readonly formError = signal('');

  readonly editId = signal<number | null>(null);
  readonly formName = signal('');
  readonly formSlug = signal('');
  readonly formBasePrice = signal<string>('200');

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
    this.q$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((v) => {
        this.q.set(v);
        this.page.set(1);
      });

    this.fetch();

    // Seed the local search from ?q= (global header search hands off here).
    const seedQ = String(this.route.snapshot.queryParamMap.get('q') || '').trim();
    if (seedQ) this.onSearch(seedQ);
    // Consume the transport param: the URL stays clean (e.g. /providers/craftsmen).
    this.searchApi.clearQParam(this.route);

    // Dashboard quick-action handoff: /providers/craftsmen?action=add opens the create modal.
    if (this.route.snapshot.queryParamMap.get('action') === 'add') {
      this.openCreate();
    }
  }

  trackById(_: number, row: CraftRow) {
    return row.id;
  }

  onSearch(v: string) {
    this.q$.next(String(v || '').trim());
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

  displayName(c: CraftRow) {
    return (c?.name || '').trim() || `#${c?.id}`;
  }

  providersCountOf(c: CraftRow) {
    const n = Number((c as any).providersCount ?? 0);
    return Number.isFinite(n) ? n : 0;
  }

  basePriceOf(c: CraftRow) {
    const n = Number((c as any).basePrice ?? (c as any)?.CraftCategory?.basePrice);
    return Number.isFinite(n) ? n : null;
  }

  openList(c: CraftRow) {
    this.router.navigate(['/providers/craftsmen-list'], {
      queryParams: { craftCategoryId: c.id, craft: (c as any).slug },
    });
  }

  // ===== Modal (Create/Edit)
  openCreate() {
    this.modalMode.set('create');
    this.editId.set(null);
    this.formName.set('');
    this.formSlug.set('');
    this.formBasePrice.set('200');
    this.formError.set('');
    this.modalOpen.set(true);
  }

  openEdit(c: CraftRow) {
    this.modalMode.set('edit');
    this.editId.set(Number(c.id));
    this.formName.set((c as any).name || '');
    this.formSlug.set((c as any).slug || '');
    this.formBasePrice.set(String(this.basePriceOf(c) ?? 200));
    this.formError.set('');
    this.modalOpen.set(true);
  }

  closeModal() {
    if (this.saving()) return;
    this.modalOpen.set(false);
  }

  async save() {
    if (this.saving()) return;
    this.formError.set('');

    const name = String(this.formName() || '').trim();
    const slugRaw = String(this.formSlug() || '').trim();
    const basePriceRaw = String(this.formBasePrice() || '').trim();

    if (!name) {
      this.formError.set(
        String(this.i18n.instant('common.validation.nameRequired') || 'Name is required')
      );
      return;
    }

    const basePrice = Number(basePriceRaw);
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      this.formError.set(
        String(
          this.i18n.instant('common.validation.basePriceInvalid') ||
            'Base Price must be a valid number (>= 0)'
        )
      );
      return;
    }

    this.saving.set(true);
    try {
      if (this.modalMode() === 'create') {
        const dto: any = { name, basePrice };
        if (slugRaw) dto.slug = slugRaw;
        await this.api.createCraftCategory(dto);
      } else {
        const id = this.editId();
        if (!id) {
          this.formError.set(
            String(this.i18n.instant('common.validation.missingEditId') || 'Missing edit id')
          );
          return;
        }

        const patch: any = { name, basePrice };
        if (slugRaw) patch.slug = slugRaw;

        await this.api.updateCraftCategory(id, patch);
      }

      this.modalOpen.set(false);
      await this.fetch();
      this.noticeState.success(this.i18n.instant('common.saved'));
    } catch (e: any) {
      this.formError.set(this.readErr(e));
    } finally {
      this.saving.set(false);
    }
  }

  // ===== Delete
  openDelete(c: CraftRow) {
    this.deleteId.set(Number(c.id));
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
    return (c as any)?.name || `#${id}`;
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
      await this.api.deleteCraftCategory(id);
      this.deleteOpen.set(false);
      await this.fetch();
      this.noticeState.success(this.i18n.instant('common.deleted'));
    } catch (e: any) {
      this.deleteError.set(this.readErr(e));
    } finally {
      this.deleting.set(false);
    }
  }

  // ===== Data
  async fetch() {
    this.loading.set(true);
    this.error.set('');
    try {
      const resp = await this.api.listCraftCategories();
      const rows: CraftRow[] = (resp?.items || []).map((c: any) => ({
        ...c,
        providersCount: Number(c?.providersCount ?? 0) || 0,
      }));

      this.items.set(rows);
      this.page.set(1);

      // Fallback count from providers list (parallel: do not block the grid).
      void this.refreshCountsFallback();
    } catch (e: any) {
      this.items.set([]);
      this.error.set(this.readErr(e));
    } finally {
      this.loading.set(false);
    }
  }

  private async refreshCountsFallback() {
    try {
      const resp = await this.api.listProviders({});
      const providers: ProviderDto[] = resp?.items || [];

      const map = new Map<number, number>();
      for (const p of providers) {
        const cid = Number((p as any).craftCategoryId ?? (p as any)?.CraftCategory?.id);
        if (!cid) continue;
        map.set(cid, (map.get(cid) || 0) + 1);
      }

      this.items.set(
        this.items().map((c) => ({
          ...c,
          providersCount: map.get(Number(c.id)) || 0,
        }))
      );
    } catch {
      // ignore
    }
  }

  private readErr(err: any): string {
    return serverErrorMessage(err, this.i18n);
  }
}
