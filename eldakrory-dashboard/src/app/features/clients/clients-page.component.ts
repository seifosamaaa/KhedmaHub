import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  Input,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Subject,
  catchError,
  of,
  switchMap,
  tap,
  debounceTime,
  distinctUntilChanged,
} from 'rxjs';

import {
  ClientsService,
  ClientRow,
  ClientsListResponse,
} from '../../service/clients/clients-service';
import { I18nService } from '../../core/i18n/i18n.service';

type SortMode = 'newest' | 'oldest';

function safeTime(v?: string | null): number {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

@Component({
  selector: 'app-clients-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './clients-page.component.html',
})
export class ClientsPageComponent {
  private readonly clientsApi = inject(ClientsService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private readonly i18n = inject(I18nService);

  @Input() t?: (key: string) => string;

  tr(key: string): string {
    const v = this.t?.(key);
    if (typeof v === 'string' && v.trim() && v !== key) return v;
    return this.i18n.t(key);
  }

  // ---------- direction ----------
  dir = computed(() => this.i18n.dir());
  isRtl = computed(() => this.i18n.isRtl());

  // ---------- List state ----------
  loading = signal(false);
  error = signal<string | null>(null);

  items = signal<ClientRow[]>([]);
  total = signal(0);

  limit = signal(10);
  offset = signal(0);

  // ✅ 2 Searches
  qMain = signal(''); // id + name + phone
  qPlace = signal(''); // area + address

  sort = signal<SortMode>('newest');
  pageItemsCount = signal(0);

  page = computed(() => Math.floor(this.offset() / this.limit()) + 1);
  pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  normalized = computed(() => this.items().map((c) => this.normalizeClient(c)));

  visible = computed(() => {
    const list = [...this.normalized()];

    const q1 = (this.qMain() || '').trim().toLowerCase();
    const q2 = (this.qPlace() || '').trim().toLowerCase();

    let out = list;

    if (q1) {
      out = out.filter((c) => {
        const idStr = String(this.idOf(c)).toLowerCase();
        const nameStr = String(this.nameOf(c)).toLowerCase();
        const phoneStr = String(this.rawPhoneOf(c)).toLowerCase();
        return idStr.includes(q1) || nameStr.includes(q1) || phoneStr.includes(q1);
      });
    }

    if (q2) {
      out = out.filter((c) => {
        const areaStr = String(this.rawAreaOf(c)).toLowerCase();
        const addrStr = String(this.rawAddressOf(c)).toLowerCase();
        return areaStr.includes(q2) || addrStr.includes(q2);
      });
    }

    out.sort((a, b) => {
      const ta = safeTime(this.updatedAtOf(a)) || safeTime(this.createdAtOf(a)) || this.idOf(a);
      const tb = safeTime(this.updatedAtOf(b)) || safeTime(this.createdAtOf(b)) || this.idOf(b);
      return this.sort() === 'newest' ? tb - ta : ta - tb;
    });

    return out;
  });

  canPrev = computed(() => !this.loading() && this.offset() > 0);

  canNext = computed(() => {
    if (this.loading()) return false;

    const total = this.total();
    const limit = this.limit();
    const offset = this.offset();

    if (total > 0) return offset + limit < total;

    return this.pageItemsCount() === limit && limit > 0;
  });

  // ---------- View Modal ----------
  viewOpen = signal(false);
  viewing = signal<ClientRow | null>(null);

  // ---------- Delete Modal ----------
  deleteOpen = signal(false);
  deletingUser = signal<ClientRow | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);

  // ---------- Streams ----------
  private readonly reload$ = new Subject<void>();
  private readonly qMain$ = new Subject<string>();
  private readonly qPlace$ = new Subject<string>();

  constructor() {
    // body lock (modals)
    effect(() => {
      if (!this.isBrowser) return;
      const any = !!this.viewOpen() || !!this.deleteOpen();
      const body = this.document.body;
      if (!body) return;
      if (any) body.classList.add('overflow-hidden');
      else body.classList.remove('overflow-hidden');
    });

    // ESC close
    if (this.isBrowser) {
      window.addEventListener('keydown', this.onKeyDown);
      this.destroyRef.onDestroy(() =>
        window.removeEventListener('keydown', this.onKeyDown)
      );
    }

    this.destroyRef.onDestroy(() => {
      if (this.isBrowser) this.document.body?.classList?.remove('overflow-hidden');
    });

    // Load stream (server paging)
    this.reload$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() => {
          // ✅ ما نغيرش service — لو السيرفر عنده q عام ممكن تحط this.qMain()
          const serverQ = '';

          return this.clientsApi
            .listClients({
              q: serverQ,
              limit: this.limit(),
              offset: this.offset(),
            })
            .pipe(
              catchError((err) => {
                this.error.set(this.readErr(err));
                return of<ClientsListResponse | null>(null);
              })
            );
        }),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((resp) => {
        if (!resp) return;

        const rows = Array.isArray(resp.items) ? resp.items : [];
        const limit = Number(resp.limit ?? this.limit());
        const offset = Number(resp.offset ?? this.offset());
        const total = Number(resp.total ?? 0);

        this.items.set(rows);
        this.pageItemsCount.set(rows.length);

        this.limit.set(Number.isFinite(limit) && limit > 0 ? limit : this.limit());
        this.offset.set(Number.isFinite(offset) && offset >= 0 ? offset : this.offset());
        this.total.set(Number.isFinite(total) && total >= 0 ? total : 0);
      });

    // Search 1 debounce
    this.qMain$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((val) => {
          this.qMain.set(val);
          this.offset.set(0);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    // Search 2 debounce
    this.qPlace$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((val) => {
          this.qPlace.set(val);
          this.offset.set(0);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    // initial
    this.reload();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;

    if (this.deleteOpen()) this.closeDelete();
    else if (this.viewOpen()) this.closeView();
  };

  // ---------- UI handlers ----------
  onSearchMain(value: string) {
    this.qMain$.next(String(value || '').trim());
  }

  onSearchPlace(value: string) {
    this.qPlace$.next(String(value || '').trim());
  }

  onChangeSort(mode: SortMode) {
    if (this.loading()) return;
    this.sort.set(mode);
    this.offset.set(0);
    this.reload();
  }

  resetFilters() {
    if (this.loading()) return;
    this.qMain.set('');
    this.qPlace.set('');
    this.sort.set('newest');
    this.offset.set(0);
    this.reload();
  }

  prevPage() {
    if (!this.canPrev()) return;
    this.offset.set(Math.max(this.offset() - this.limit(), 0));
    this.reload();
  }

  nextPage() {
    if (!this.canNext()) return;
    const nextOffset = this.offset() + this.limit();
    if (this.total() > 0 && nextOffset >= this.total()) return;
    this.offset.set(nextOffset);
    this.reload();
  }

  // ---------- View Modal ----------
  openView(c: ClientRow) {
    this.deleteOpen.set(false);
    this.deletingUser.set(null);
    this.viewing.set(this.normalizeClient(c));
    this.viewOpen.set(true);
  }

  closeView() {
    this.viewOpen.set(false);
    this.viewing.set(null);
  }

  // ---------- Delete Modal ----------
  openDelete(c: ClientRow) {
    this.viewOpen.set(false);
    this.viewing.set(null);

    this.deletingUser.set(this.normalizeClient(c));
    this.deleteError.set(null);
    this.deleteOpen.set(true);
  }

  closeDelete() {
    if (this.deleting()) return;
    this.deleteOpen.set(false);
    this.deletingUser.set(null);
  }

  confirmDelete() {
    this.deleteError.set(null);

    const u = this.deletingUser();
    if (!u) {
      this.deleteError.set(this.tr('clients.errors.noClientSelected'));
      return;
    }

    this.deleting.set(true);

    this.clientsApi
      .deleteClient(this.idOf(u))
      .pipe(
        tap(() => {
          this.deleteOpen.set(false);

          const remaining = Math.max(0, this.total() - 1);
          const lastOffset =
            remaining <= 0
              ? 0
              : Math.max(0, (Math.ceil(remaining / this.limit()) - 1) * this.limit());

          if (this.offset() > lastOffset) this.offset.set(lastOffset);

          this.reload();
        }),
        catchError((err) => {
          this.deleteError.set(this.readErr(err));
          return of(null);
        }),
        tap(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  // ✅ FIX: trackBy as arrow (keeps this)
  trackById = (_: number, c: ClientRow) => this.idOf(c);

  // ---------- Template-safe getters ----------
  idOf(c: any): number {
    const n = Number(c?.id);
    return Number.isFinite(n) ? n : 0;
  }

  nameOf(c: any): string {
    return String(c?.name ?? '').trim();
  }

  // raw values (for searching)
  private rawPhoneOf(c: any): string {
    const v = c?.phone;
    return v == null ? '' : String(v).trim();
  }
  private rawAreaOf(c: any): string {
    const v = c?.area;
    return v == null ? '' : String(v).trim();
  }
  private rawAddressOf(c: any): string {
    const v = c?.address;
    return v == null ? '' : String(v).trim();
  }

  // display values
  phoneOf(c: any): string {
    const s = this.rawPhoneOf(c);
    return s || '—';
  }
  areaOf(c: any): string {
    const s = this.rawAreaOf(c);
    return s || '—';
  }
  addressOf(c: any): string {
    const s = this.rawAddressOf(c);
    return s || '—';
  }

  createdAtOf(c: any): string | null {
    const v = c?.createdAt;
    return v != null ? String(v) : null;
  }

  updatedAtOf(c: any): string | null {
    const v = c?.updatedAt;
    return v != null ? String(v) : null;
  }

  avatarLetter(name?: string | null) {
    const raw = (name || '').trim();
    if (!raw) return '—';
    const ch = raw.replace(/^[@#\s]+/, '').charAt(0);
    return (ch || '—').toUpperCase();
  }

  formatDate(iso?: string | null) {
    if (!iso) return '—';
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '—';
    const d = new Date(t);

    try {
      return new Intl.DateTimeFormat(this.isRtl() ? 'ar-EG' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      }).format(d);
    } catch {
      return d.toLocaleDateString();
    }
  }

  formatLoc(c: any) {
    const latOk = Number.isFinite(Number(c?.lat));
    const lngOk = Number.isFinite(Number(c?.lng));
    if (!latOk || !lngOk) return '—';
    const lat = Number(c?.lat);
    const lng = Number(c?.lng);
    return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  }

  mapUrl(c: any): string | null {
    const lat = Number(c?.lat);
    const lng = Number(c?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }

  private reload() {
    this.reload$.next();
  }

  private readErr(err: any): string {
    return err?.error?.message || err?.message || this.tr('clients.errors.requestFailed');
  }

  private normalizeClient(raw: any): ClientRow {
    const id = Number(raw?.id);
    const name = String(raw?.name || '').trim();

    const phone = raw?.phone != null ? String(raw.phone).trim() : null;
    const area = raw?.area != null ? String(raw.area).trim() : null;
    const address = raw?.address != null ? String(raw.address).trim() : null;

    const latNum = raw?.lat != null ? Number(raw.lat) : NaN;
    const lngNum = raw?.lng != null ? Number(raw.lng) : NaN;

    const createdAt = raw?.createdAt != null ? String(raw.createdAt) : null;
    const updatedAt = raw?.updatedAt != null ? String(raw.updatedAt) : null;

    return {
      ...(raw || {}),
      id: Number.isFinite(id) ? id : 0,
      name,
      phone,
      area,
      address,
      lat: Number.isFinite(latNum) ? latNum : null,
      lng: Number.isFinite(lngNum) ? lngNum : null,
      createdAt,
      updatedAt,
    } as ClientRow;
  }
}
