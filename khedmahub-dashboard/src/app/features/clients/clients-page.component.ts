import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  ViewChild,
  ChangeDetectionStrategy,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { ActivatedRoute } from '@angular/router';

import {
  ClientsService,
  ClientRow,
  ClientsListResponse,
  CreateClientDto,
} from '../../service/clients/clients-service';
import { GlobalSearchService } from '../../service/search/search-service';
import { I18nService } from '../../core/i18n/i18n.service';
import { KhModalTrapDirective } from '../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../core/notification/kh-notice.component';
import { NoticeState } from '../../core/notification/notice-state';

type SortMode = 'newest' | 'oldest';

function safeTime(value?: string | null): number {
  if (!value) return 0;

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : 0;
}

@Component({
  selector: 'app-clients-page',
  standalone: true,
  imports: [CommonModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './clients-page.component.html',
  styleUrls: [
    './clients-page.component.scss',
    './clients-page.blocks.scss',
    './clients-page.modals.scss',
    './clients-page.responsive.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientsPageComponent {
  private readonly clientsApi = inject(ClientsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly searchApi = inject(GlobalSearchService);

  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private readonly i18n = inject(I18nService);

  /** Translation helper backed by the shared KhedmaHub dictionaries. */
  tr(key: string): string {
    return this.i18n.t(key);
  }

  // ---------- Direction ----------
  dir = computed(() => this.i18n.dir());
  isRtl = computed(() => this.i18n.isRtl());

  // ---------- List state ----------
  loading = signal(false);
  error = signal<string | null>(null);

  items = signal<ClientRow[]>([]);
  total = signal(0);

  limit = signal(10);
  offset = signal(0);

  /**
   * Main search (id / name / phone).
   *
   * - Text queries are pushed to the server (`q` filter on name/phone),
   *   so results are searched across ALL pages, not just the loaded one.
   * - Numeric queries stay page-local (ids are not server-searchable),
   *   exactly like the previous behavior.
   */
  qMain = signal('');

  /** Location search (area / address) — filtered client-side on the loaded page. */
  qPlace = signal('');

  private readonly serverQ = computed(() => {
    const query = (this.qMain() || '').trim();

    return /^\d+$/.test(query) ? '' : query;
  });

  sort = signal<SortMode>('newest');
  pageItemsCount = signal(0);

  page = computed(() => Math.floor(this.offset() / this.limit()) + 1);

  pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));

  rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  /** Available page sizes for the rows-per-page selector. */
  readonly limitSizes = [10, 20, 50];

  /**
   * True when any of the two search filters currently holds a value.
   * Drives the × clear affordance and the empty-state differentiation.
   */
  hasFilters = computed(() => {
    return Boolean((this.qMain() || '').trim() || (this.qPlace() || '').trim());
  });

  /**
   * Empty-state differentiation:
   * - `serverEmpty`: no clients exist at all (the list is genuinely empty).
   * - `noMatches`: filters are active and matched nothing — offers a «clear search» action.
   */
  serverEmpty = computed(
    () => !this.loading() && !this.error() && !this.hasFilters() && this.total() === 0,
  );

  noMatches = computed(
    () => !this.loading() && !this.error() && this.hasFilters() && this.visible().length === 0,
  );

  normalized = computed(() => this.items().map((client) => this.normalizeClient(client)));

  /** Client-side filtering on the loaded server page for the pieces the API does not cover. */
  visible = computed(() => {
    const list = [...this.normalized()];

    const mainQuery = (this.qMain() || '').trim().toLowerCase();
    const placeQuery = (this.qPlace() || '').trim().toLowerCase();

    let result = list;

    if (mainQuery) {
      result = result.filter((client) => {
        const id = String(this.idOf(client)).toLowerCase();
        const name = this.nameOf(client).toLowerCase();
        const phone = this.rawPhoneOf(client).toLowerCase();

        return id.includes(mainQuery) || name.includes(mainQuery) || phone.includes(mainQuery);
      });
    }

    if (placeQuery) {
      result = result.filter((client) => {
        const area = this.rawAreaOf(client).toLowerCase();
        const address = this.rawAddressOf(client).toLowerCase();

        return area.includes(placeQuery) || address.includes(placeQuery);
      });
    }

    result.sort((a, b) => {
      const timeA = safeTime(this.updatedAtOf(a)) || safeTime(this.createdAtOf(a)) || this.idOf(a);

      const timeB = safeTime(this.updatedAtOf(b)) || safeTime(this.createdAtOf(b)) || this.idOf(b);

      return this.sort() === 'newest' ? timeB - timeA : timeA - timeB;
    });

    return result;
  });

  canPrev = computed(() => !this.loading() && this.offset() > 0);

  canNext = computed(() => {
    if (this.loading()) return false;

    const currentTotal = this.total();
    const currentLimit = this.limit();
    const currentOffset = this.offset();

    if (currentTotal > 0) {
      return currentOffset + currentLimit < currentTotal;
    }

    return this.pageItemsCount() === currentLimit && currentLimit > 0;
  });

  // ---------- View modal ----------
  viewOpen = signal(false);
  viewing = signal<ClientRow | null>(null);

  // ---------- Create modal ----------
  createOpen = signal(false);
  createSaving = signal(false);
  createError = signal<string | null>(null);

  createName = signal('');
  createPhone = signal('');
  createArea = signal('');
  createAddress = signal('');
  createLat = signal('');
  createLng = signal('');

  // ---------- Edit modal ----------
  editOpen = signal(false);
  editSaving = signal(false);
  editError = signal<string | null>(null);

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  editId = signal<number | null>(null);
  editName = signal('');
  editPhone = signal('');
  editArea = signal('');
  editAddress = signal('');
  editLat = signal('');
  editLng = signal('');

  // ---------- Delete modal ----------
  deleteOpen = signal(false);
  deletingUser = signal<ClientRow | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);

  /** Typed-name confirmation state. */
  confirmName = signal('');
  confirmTouched = signal(false);

  /** Availability + message of the typed-name confirmation. */
  deleteValidity = computed<{ ok: boolean; message: string | null }>(() => {
    if (!this.deleteOpen()) return { ok: false, message: null };

    const expected = this.nameOf(this.deletingUser());
    const value = this.confirmName().trim();

    if (!value) {
      return { ok: false, message: this.confirmTouched() ? this.tr('clients.deleteModal.required') : null };
    }

    if (value !== expected) {
      return { ok: false, message: this.tr('clients.deleteModal.mismatch') };
    }

    return { ok: true, message: null };
  });

  // ---------- Skeleton state ----------
  readonly skeletonRows = [0, 1, 2, 3, 4];
  readonly skeletonCards = [0, 1, 2];

  // ---------- Streams ----------
  private readonly reload$ = new Subject<void>();
  private readonly qMain$ = new Subject<string>();
  private readonly qPlace$ = new Subject<string>();

  // ---------- Modal focus management ----------
  @ViewChild('viewPanel')
  private readonly viewPanel?: ElementRef<HTMLElement>;

  @ViewChild('createPanel')
  private readonly createPanel?: ElementRef<HTMLElement>;

  @ViewChild('createNameInput')
  private readonly createNameInput?: ElementRef<HTMLInputElement>;

  @ViewChild('deletePanel')
  private readonly deletePanel?: ElementRef<HTMLElement>;

  @ViewChild('editPanel')
  private readonly editPanel?: ElementRef<HTMLElement>;

  @ViewChild('editNameInput')
  private readonly editNameInput?: ElementRef<HTMLInputElement>;

  @ViewChild('deleteConfirm')
  private readonly deleteConfirmInput?: ElementRef<HTMLInputElement>;

  private lastFocused: HTMLElement | null = null;

  constructor() {
    // Lock background scrolling while a modal is open.
    // The shell's scroll owner is `main` (overflow-auto), so the lock must
    // also cover `main` — the shared `.kh-scroll-lock` primitive in styles.css.
    effect(() => {
      if (!this.isBrowser) return;

      const modalOpen =
        this.viewOpen() || this.createOpen() || this.editOpen() || this.deleteOpen();
      const body = this.document.body;

      if (!body) return;

      if (modalOpen) {
        body.classList.add('overflow-hidden');
        this.document.querySelector('main')?.classList.add('kh-scroll-lock');
      } else {
        body.classList.remove('overflow-hidden');
        this.document.querySelector('main')?.classList.remove('kh-scroll-lock');
      }
    });

    if (this.isBrowser) {
      window.addEventListener('keydown', this.onKeyDown);

      this.destroyRef.onDestroy(() => {
        window.removeEventListener('keydown', this.onKeyDown);
      });
    }

    // Restore background scrolling when the component is destroyed.
    this.destroyRef.onDestroy(() => {
      if (this.isBrowser) {
        this.document.body?.classList?.remove('overflow-hidden');
        this.document.querySelector('main')?.classList.remove('kh-scroll-lock');
      }
    });

    // Server-side pagination and loading stream.
    this.reload$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() => {
          // Server filters name/phone for text queries (see `serverQ`).
          const serverQuery = this.serverQ();

          return this.clientsApi
            .listClients({
              q: serverQuery,
              limit: this.limit(),
              offset: this.offset(),
            })
            .pipe(
              catchError((err) => {
                this.error.set(this.readErr(err));

                return of<ClientsListResponse | null>(null);
              }),
            );
        }),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        if (!response) return;

        const rows = Array.isArray(response.items) ? response.items : [];

        const responseLimit = Number(response.limit ?? this.limit());

        const responseOffset = Number(response.offset ?? this.offset());

        const responseTotal = Number(response.total ?? 0);

        this.items.set(rows);
        this.pageItemsCount.set(rows.length);

        this.limit.set(
          Number.isFinite(responseLimit) && responseLimit > 0 ? responseLimit : this.limit(),
        );

        this.offset.set(
          Number.isFinite(responseOffset) && responseOffset >= 0 ? responseOffset : this.offset(),
        );

        this.total.set(Number.isFinite(responseTotal) && responseTotal >= 0 ? responseTotal : 0);
      });

    // Main search debounce → server query (offset resets to the first page).
    this.qMain$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((value) => {
          this.qMain.set(value);
          this.offset.set(0);
          this.reload();
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    // Location search debounce (client-side only).
    this.qPlace$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((value) => {
          this.qPlace.set(value);
          this.offset.set(0);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    // Query-param handoff from the appbar search (`/clients?q=<name>`):
    // replays the current `q` on subscribe, so it covers both a fresh
    // navigation into this page and in-component navigation while open.
    let queryPreset = false;

    if (this.isBrowser) {
      this.route.queryParamMap
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((params) => {
          const preset = String(params.get('q') || '').trim();

          if (preset && preset !== this.qMain()) {
            queryPreset = true;
            this.qMain.set(preset);
            this.offset.set(0);
            this.reload();
          }

          // Consume the transport param after seeding (URL stays clean).
          this.searchApi.clearQParam(this.route);
        });
    }

    // Initial load (skipped when a query preset already triggered one).
    if (!queryPreset) this.reload();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (this.deleteOpen()) {
        this.closeDelete();
      } else if (this.editOpen()) {
        this.closeEdit();
      } else if (this.createOpen()) {
        this.closeCreate();
      } else if (this.viewOpen()) {
        this.closeView();
      }

      return;
    }

    if (event.key === 'Tab') {
      this.trapTab(event);
    }
  };

  // ---------- Keyboard focus trap ----------
  private openPanelElement(): HTMLElement | null {
    if (this.deleteOpen()) return this.deletePanel?.nativeElement ?? null;
    if (this.editOpen()) return this.editPanel?.nativeElement ?? null;
    if (this.createOpen()) return this.createPanel?.nativeElement ?? null;
    if (this.viewOpen()) return this.viewPanel?.nativeElement ?? null;

    return null;
  }

  private trapTab(event: KeyboardEvent): void {
    const panel = this.openPanelElement();

    if (!panel) return;

    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => this.isVisible(element));

    if (focusable.length === 0) {
      event.preventDefault();

      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = this.document.activeElement;

    if (event.shiftKey && (active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  private isVisible(element: HTMLElement): boolean {
    return element.offsetParent !== null || element === this.document.activeElement;
  }

  // ---------- UI handlers ----------
  onSearchMain(value: string): void {
    this.qMain$.next(String(value || '').trim());
  }

  onSearchPlace(value: string): void {
    this.qPlace$.next(String(value || '').trim());
  }

  /**
   * Sorting stays client-side (the loaded page is already ordered by the API);
   * toggling the sort no longer fires a redundant server request.
   */
  onChangeSort(mode: SortMode): void {
    if (this.loading()) return;

    this.sort.set(mode);
  }

  resetFilters(): void {
    if (this.loading()) return;

    this.qMain.set('');
    this.qPlace.set('');

    this.sort.set('newest');
    this.offset.set(0);

    this.reload();
  }

  /** Clear the main search input only (the × affordance inside the field). */
  clearMain(): void {
    if (!this.qMain().trim()) return;

    this.qMain.set('');
    this.offset.set(0);

    this.reload();
  }

  /** Clear the location search input only (the × affordance inside the field). */
  clearPlace(): void {
    if (!this.qPlace().trim()) return;

    this.qPlace.set('');
    this.offset.set(0);
  }

  /**
   * Change the page size (rows per page) and refetch from the first page.
   * The API already accepts `limit`, so this only re-issues the list request.
   */
  changeLimit(size: number | string): void {
    if (this.loading()) return;

    const next = Number(size);

    if (!Number.isFinite(next) || next <= 0 || next === this.limit()) return;

    this.limit.set(next);
    this.offset.set(0);

    this.reload();
  }

  onConfirmName(value: string): void {
    this.confirmName.set(String(value ?? ''));
    this.confirmTouched.set(true);
  }

  prevPage(): void {
    if (!this.canPrev()) return;

    this.offset.set(Math.max(this.offset() - this.limit(), 0));

    this.reload();
  }

  nextPage(): void {
    if (!this.canNext()) return;

    const nextOffset = this.offset() + this.limit();

    if (this.total() > 0 && nextOffset >= this.total()) {
      return;
    }

    this.offset.set(nextOffset);
    this.reload();
  }

  // ---------- View modal ----------
  openView(client: ClientRow): void {
    this.deleteOpen.set(false);
    this.deletingUser.set(null);
    this.editOpen.set(false);
    this.createOpen.set(false);

    this.viewing.set(this.normalizeClient(client));
    this.viewOpen.set(true);
    this.scheduleFocus('view');
  }

  closeView(): void {
    if (!this.viewOpen()) return;

    this.viewOpen.set(false);
    this.viewing.set(null);
    this.restoreFocus();
  }

  // ---------- Create modal ----------
  openCreate(): void {
    this.viewOpen.set(false);
    this.viewing.set(null);
    this.editOpen.set(false);
    this.deleteOpen.set(false);
    this.deletingUser.set(null);

    this.createName.set('');
    this.createPhone.set('');
    this.createArea.set('');
    this.createAddress.set('');
    this.createLat.set('');
    this.createLng.set('');
    this.createError.set(null);
    this.noticeState.dismiss();
    this.createOpen.set(true);
    this.scheduleFocus('create');
  }

  closeCreate(): void {
    if (!this.createOpen() || this.createSaving()) return;

    this.createOpen.set(false);
    this.createError.set(null);
    this.restoreFocus();
  }

  saveCreate(): void {
    if (this.createSaving()) return;
    this.createError.set(null);

    const name = this.createName().trim();
    const phone = this.createPhone().trim();
    const area = this.createArea().trim();
    const address = this.createAddress().trim();
    const lat = this.optionalCoordinate(this.createLat());
    const lng = this.optionalCoordinate(this.createLng());

    if (!name || name.length > 120) {
      this.createError.set(this.tr('clients.errors.nameRequired'));
      return;
    }
    if (!phone || phone.length > 30) {
      this.createError.set(this.tr('clients.errors.phoneRequired'));
      return;
    }
    if (area.length > 120 || address.length > 255) {
      this.createError.set(this.tr('common.validation.textTooLong'));
      return;
    }
    if (lat === undefined || lng === undefined) {
      this.createError.set(this.tr('clients.errors.coordinatesInvalid'));
      return;
    }

    const dto: CreateClientDto = {
      name,
      phone,
      area: area || null,
      address: address || null,
      lat,
      lng,
    };

    this.createSaving.set(true);

    this.clientsApi
      .createClient(dto)
      .pipe(
        tap((response) => {
          const created = this.normalizeClient(response?.client);

          if (this.idOf(created)) {
            this.items.update((rows) => [created, ...rows]);
            this.total.update((count) => count + 1);
          }

          this.createOpen.set(false);
          this.noticeState.success(this.tr('clients.create.success'));
          this.restoreFocus();
          this.reload();
        }),
        catchError((err) => {
          this.createError.set(this.readErr(err));

          return of(null);
        }),
        tap(() => this.createSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  // ---------- Edit modal ----------
  openEdit(client: ClientRow): void {
    const row = this.normalizeClient(client);

    this.viewOpen.set(false);
    this.viewing.set(null);
    this.createOpen.set(false);
    this.deleteOpen.set(false);
    this.noticeState.dismiss();
    this.editError.set(null);

    this.editId.set(this.idOf(row));
    this.editName.set(row.name || '');
    this.editPhone.set(row.phone || '');
    this.editArea.set(row.area || '');
    this.editAddress.set(row.address || '');
    this.editLat.set(row.lat == null ? '' : String(row.lat));
    this.editLng.set(row.lng == null ? '' : String(row.lng));
    this.editOpen.set(true);
    this.scheduleFocus('edit');
  }

  closeEdit(): void {
    if (!this.editOpen() || this.editSaving()) return;

    this.editOpen.set(false);
    this.restoreFocus();
  }

  private optionalCoordinate(value: string): number | null | undefined {
    const text = String(value || '').trim();
    if (!text) return null;

    const n = Number(text);
    return Number.isFinite(n) ? n : undefined;
  }

  saveEdit(): void {
    if (this.editSaving()) return;
    this.editError.set(null);

    const id = this.editId();
    const name = this.editName().trim();
    const phone = this.editPhone().trim();
    const lat = this.optionalCoordinate(this.editLat());
    const lng = this.optionalCoordinate(this.editLng());

    if (!id) {
      this.editError.set(this.tr('clients.errors.noClientSelected'));
      return;
    }
    if (!name || name.length > 120) {
      this.editError.set(this.tr('clients.errors.nameRequired'));
      return;
    }
    if (!phone || phone.length > 30) {
      this.editError.set(this.tr('clients.errors.phoneRequired'));
      return;
    }
    if (lat === undefined || lng === undefined) {
      this.editError.set(this.tr('clients.errors.coordinatesInvalid'));
      return;
    }

    this.editSaving.set(true);

    this.clientsApi
      .updateClient(id, {
        name,
        phone,
        area: this.editArea().trim() || null,
        address: this.editAddress().trim() || null,
        lat,
        lng,
      })
      .pipe(
        tap((response) => {
          const updated = this.normalizeClient(response?.client);

          this.items.update((rows) => rows.map((row) => (this.idOf(row) === id ? updated : row)));
          if (this.idOf(this.viewing()) === id) this.viewing.set(updated);

          this.editOpen.set(false);
          this.noticeState.success(this.tr('common.saved'));
          this.restoreFocus();
        }),
        catchError((err) => {
          this.editError.set(this.readErr(err));

          return of(null);
        }),
        tap(() => this.editSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  // ---------- Delete modal ----------
  openDelete(client: ClientRow): void {
    this.viewOpen.set(false);
    this.viewing.set(null);
    this.editOpen.set(false);
    this.createOpen.set(false);

    this.deletingUser.set(this.normalizeClient(client));
    this.deleteError.set(null);
    this.confirmName.set('');
    this.confirmTouched.set(false);
    this.deleteOpen.set(true);
    this.scheduleFocus('delete');
  }

  closeDelete(): void {
    if (!this.deleteOpen() || this.deleting()) return;

    this.deleteOpen.set(false);
    this.deletingUser.set(null);
    this.restoreFocus();
  }

  confirmDelete(): void {
    this.deleteError.set(null);

    const client = this.deletingUser();

    if (!client) {
      this.deleteError.set(this.tr('clients.errors.noClientSelected'));

      return;
    }

    if (!this.deleteValidity().ok) {
      this.confirmTouched.set(true);

      return;
    }

    this.deleting.set(true);

    this.clientsApi
      .deleteClient(this.idOf(client))
      .pipe(
        tap(() => {
          this.deleteOpen.set(false);

          const remaining = Math.max(0, this.total() - 1);

          const lastOffset =
            remaining <= 0
              ? 0
              : Math.max(0, (Math.ceil(remaining / this.limit()) - 1) * this.limit());

          if (this.offset() > lastOffset) {
            this.offset.set(lastOffset);
          }

          this.noticeState.success(this.tr('clients.delete.success'));
          this.restoreFocus();
          this.reload();
        }),
        catchError((err) => {
          this.deleteError.set(this.readErr(err));

          return of(null);
        }),
        tap(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  // ---------- Modal focus helpers ----------
  private scheduleFocus(which: 'view' | 'create' | 'edit' | 'delete'): void {
    if (!this.isBrowser) return;

    this.lastFocused = (this.document.activeElement as HTMLElement | null) ?? null;

    window.setTimeout(() => {
      if (!this.viewOpen() && !this.createOpen() && !this.editOpen() && !this.deleteOpen()) return;

      if (which === 'view') {
        this.viewPanel?.nativeElement.focus();
      } else if (which === 'create') {
        const input = this.createNameInput?.nativeElement;
        if (input) {
          input.focus();
        } else {
          this.createPanel?.nativeElement.focus();
        }
      } else if (which === 'edit') {
        const input = this.editNameInput?.nativeElement;
        if (input) {
          input.focus();
        } else {
          this.editPanel?.nativeElement.focus();
        }
      } else {
        const input = this.deleteConfirmInput?.nativeElement;

        if (input) {
          input.focus();
        } else {
          this.deletePanel?.nativeElement.focus();
        }
      }
    });
  }

  private restoreFocus(): void {
    if (!this.isBrowser) return;

    const target = this.lastFocused;
    this.lastFocused = null;

    if (target && this.document.contains(target)) {
      target.focus();
    }
  }

  // Stable row identity for Angular rendering.
  trackById = (_index: number, client: ClientRow): number => this.idOf(client);

  // ---------- Template-safe getters ----------

  idOf(client: any): number {
    const id = Number(client?.id);

    return Number.isFinite(id) ? id : 0;
  }

  nameOf(client: any): string {
    return String(client?.name ?? '').trim();
  }

  // ---------- Raw values used for searching ----------

  private rawPhoneOf(client: any): string {
    const value = client?.phone;

    return value == null ? '' : String(value).trim();
  }

  private rawAreaOf(client: any): string {
    const value = client?.area;

    return value == null ? '' : String(value).trim();
  }

  private rawAddressOf(client: any): string {
    const value = client?.address;

    return value == null ? '' : String(value).trim();
  }

  // ---------- Display values ----------

  phoneOf(client: any): string {
    return this.rawPhoneOf(client) || '—';
  }

  areaOf(client: any): string {
    return this.rawAreaOf(client) || '—';
  }

  /** True when the client has an area value (drives the area badge vs «—»). */
  hasArea(client: any): boolean {
    return Boolean(this.rawAreaOf(client));
  }

  addressOf(client: any): string {
    return this.rawAddressOf(client) || '—';
  }

  createdAtOf(client: any): string | null {
    const value = client?.createdAt;

    return value != null ? String(value) : null;
  }

  updatedAtOf(client: any): string | null {
    const value = client?.updatedAt;

    return value != null ? String(value) : null;
  }

  avatarLetter(name?: string | null): string {
    const raw = (name || '').trim();

    if (!raw) return '—';

    const character = raw.replace(/^[@#\s]+/, '').charAt(0);

    return (character || '—').toLocaleUpperCase(this.isRtl() ? 'ar-EG' : 'en-US');
  }

  formatDate(iso?: string | null): string {
    if (!iso) return '—';

    const timestamp = Date.parse(iso);

    if (!Number.isFinite(timestamp)) return '—';

    const date = new Date(timestamp);

    try {
      return new Intl.DateTimeFormat(this.isRtl() ? 'ar-EG' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      }).format(date);
    } catch {
      return date.toLocaleDateString(this.isRtl() ? 'ar-EG' : 'en-US');
    }
  }

  formatLoc(client: any): string {
    // `Number(null)` is 0 in JS — guard null/'' coordinates explicitly.
    if (client?.lat == null || client?.lng == null) return '—';

    const latitude = Number(client.lat);
    const longitude = Number(client.lng);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return '—';
    }

    return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
  }

  mapUrl(client: any): string | null {
    if (client?.lat == null || client?.lng == null) return null;

    const latitude = Number(client.lat);
    const longitude = Number(client.lng);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return null;
    }

    return `https://www.google.com/maps?q=${latitude},${longitude}`;
  }

  // ---------- Data helpers ----------

  private reload(): void {
    this.reload$.next();
  }

  private readErr(error: any): string {
    const message = error?.error?.message || error?.message;

    if (typeof message === 'string' && message.trim()) {
      /**
       * If the backend returns a translated message key, translate it.
       * Otherwise preserve the server-provided message.
       */
      const translated = this.tr(message);

      return translated !== message ? translated : message;
    }

    return this.tr('clients.errors.requestFailed');
  }

  private normalizeClient(raw: any): ClientRow {
    const id = Number(raw?.id);
    const name = String(raw?.name || '').trim();

    const phone = raw?.phone != null ? String(raw.phone).trim() : null;

    const area = raw?.area != null ? String(raw.area).trim() : null;

    const address = raw?.address != null ? String(raw.address).trim() : null;

    const latitude = raw?.lat != null ? Number(raw.lat) : NaN;

    const longitude = raw?.lng != null ? Number(raw.lng) : NaN;

    const createdAt = raw?.createdAt != null ? String(raw.createdAt) : null;

    const updatedAt = raw?.updatedAt != null ? String(raw.updatedAt) : null;

    return {
      ...(raw || {}),
      id: Number.isFinite(id) ? id : 0,
      name,
      phone,
      area,
      address,
      lat: Number.isFinite(latitude) ? latitude : null,
      lng: Number.isFinite(longitude) ? longitude : null,
      createdAt,
      updatedAt,
    } as ClientRow;
  }
}
