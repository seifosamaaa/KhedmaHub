
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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
  UsersService,
  AdminUser,
  UserRole,
  UsersStats,
} from '../../service/users/users-service';
import { GlobalSearchService } from '../../service/search/search-service';
import { I18nService } from '../../core/i18n/i18n.service';
import { KhModalTrapDirective } from '../../core/directives/kh-modal-trap.directive';
import { KhNoticeComponent } from '../../core/notification/kh-notice.component';
import { NoticeState } from '../../core/notification/notice-state';

type RoleFilter = 'all' | 'admin' | 'user';
type SortMode = 'newest' | 'oldest';

function safeTime(value?: string | null): number {
  if (!value) return 0;

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, KhModalTrapDirective, KhNoticeComponent],
  providers: [NoticeState],
  templateUrl: './admin-users.html',
  styleUrls: ['./admin-users.css'],
})
export class AdminUsers {
  private readonly users = inject(UsersService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly searchApi = inject(GlobalSearchService);

  // Localization
  readonly dir = computed(() => this.i18n.dir());
  readonly isRtl = computed(() => this.i18n.isRtl());

  // Server-side list state
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  /** Shared, timer-backed notice state (success auto-dismisses after 4000ms). */
  readonly noticeState = inject(NoticeState);
  readonly notice = this.noticeState.message;

  readonly items = signal<AdminUser[]>([]);
  readonly total = signal(0);

  // Account overview cards (backend role counts, never derived from the paged list).
  readonly statsLoading = signal(false);
  readonly statsError = signal<string | null>(null);
  readonly stats = signal<UsersStats>({ total: 0, admins: 0, users: 0, other: 0 });
  readonly adminsCount = computed(() => this.stats().admins);
  readonly usersCount = computed(() => this.stats().users);

  readonly limit = signal(20);
  readonly offset = signal(0);
  readonly q = signal('');

  /** Rows-per-page options for the pager size selector. */
  readonly limitSizes: readonly number[] = [10, 20, 50];

  /** Deterministic skeleton-cell widths (percent), reused on every reload. */
  readonly skeletonWidths: readonly number[] = [42, 88, 30, 64, 24];

  // Client-side filters and sorting
  readonly roleFilter = signal<RoleFilter>('all');
  readonly sort = signal<SortMode>('newest');

  readonly page = computed(
    () => Math.floor(this.offset() / this.limit()) + 1
  );

  /** Whether any search/filter/sort deviates from the neutral view. */
  readonly hasFilters = computed(
    () => this.q().trim() !== '' || this.roleFilter() !== 'all'
  );

  /** True when the list is loaded, filtered and simply has no matches. */
  readonly noMatches = computed(
    () => !this.loading() && this.hasFilters() && this.visible().length === 0
  );

  readonly pages = computed(
    () => Math.max(1, Math.ceil(this.total() / this.limit()))
  );

  readonly rangeStart = computed(
    () => (this.total() === 0 ? 0 : this.offset() + 1)
  );

  readonly rangeEnd = computed(
    () => Math.min(this.offset() + this.limit(), this.total())
  );

  readonly visible = computed(() => {
    const sortMode = this.sort();

    // The search term is filtered server-side (`q` query param) — no client
    // re-filter here, otherwise an already-filtered server page could get
    // filtered twice and show a false "no results" state.
    // (Role filtering is also server-side via the `role` query param.)

    // Sort without mutating the original signal value.
    const sorted = [...this.items()];

    sorted.sort((a, b) => {
      const timeA =
        safeTime((a as any)?.createdAt) || Number(a.id) || 0;

      const timeB =
        safeTime((b as any)?.createdAt) || Number(b.id) || 0;

      return sortMode === 'newest'
        ? timeB - timeA
        : timeA - timeB;
    });

    return sorted;
  });

  // Create/edit modal state
  readonly modalOpen = signal(false);
  readonly mode = signal<'create' | 'edit'>('create');
  readonly editing = signal<AdminUser | null>(null);
  readonly saving = signal(false);
  readonly modalError = signal<string | null>(null);

  // Delete modal state
  readonly deleteOpen = signal(false);
  readonly deletingUser = signal<AdminUser | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal<string | null>(null);
  readonly deleteConfirmEmail = signal('');
  readonly deleteConfirmTouched = signal(false);

  // RxJS streams
  private readonly reload$ = new Subject<void>();
  private readonly query$ = new Subject<string>();

  // Create/edit form
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    role: ['user' as UserRole, [Validators.required]],
    password: ['', [Validators.minLength(8)]],
  });

  constructor() {
    this.reload$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() => {
          const roleFilter = this.roleFilter();

          return this.users
            .listUsers({
              q: this.q(),
              // Server-side role filter ('' = no filter).
              role: roleFilter === 'all' ? '' : roleFilter,
              limit: this.limit(),
              offset: this.offset(),
            })
            .pipe(
              catchError((error) => {
                this.error.set(this.readErr(error));
                return of(null);
              })
            );
        }),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((response) => {
        if (!response) return;

        this.items.set(response.items || []);
        this.total.set(Number(response.total || 0));
      });

    this.query$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((value) => {
          this.q.set(value);
          this.offset.set(0);
        }),
        tap(() => this.reload()),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    this.reload();

    // Seed the server-side search from ?q= (global header search hands off here).
    const seedQ = String(this.route.snapshot.queryParamMap.get('q') || '').trim();
    if (seedQ) {
      this.q.set(seedQ);
      this.onSearch(seedQ);
    }
    // Consume the transport param: the URL stays clean (e.g. /users).
    this.searchApi.clearQParam(this.route);

    // Dashboard quick-action handoff: /users?action=add opens the create modal.
    if (this.route.snapshot.queryParamMap.get('action') === 'add') {
      this.openCreate();
    }
  }

  // Translation helper
  tr(key: string, fallback?: string): string {
    const value = this.i18n.t(key);

    if (
      typeof value === 'string' &&
      value.trim().length > 0 &&
      value !== key
    ) {
      return value;
    }

    return fallback ?? key;
  }

  // Filters
  setRoleFilter(value: RoleFilter): void {
    if (value === this.roleFilter()) return;

    this.roleFilter.set(value);
    this.offset.set(0);
    this.reload();
  }

  /** Clicking an active summary card clears the role filter. */
  toggleRoleFilterFromCard(role: Exclude<RoleFilter, 'all'>): void {
    const next: RoleFilter = this.roleFilter() === role ? 'all' : role;
    this.setRoleFilter(next);
  }

  isRoleFilterActive(role: Exclude<RoleFilter, 'all'>): boolean {
    return this.roleFilter() === role;
  }

  onChangeSort(value: SortMode): void {
    this.sort.set(value);
  }

  resetFilters(): void {
    this.q.set('');
    this.roleFilter.set('all');
    this.sort.set('newest');
    this.offset.set(0);
    this.reload();
  }

  onSearch(value: string): void {
    this.query$.next(String(value || '').trim());
  }

  // Rows-per-page
  changeLimit(value: string | number): void {
    const size = Number(value);

    if (!Number.isFinite(size) || size <= 0 || size === this.limit()) {
      return;
    }

    this.limit.set(size);
    this.offset.set(0);
    this.reload();
  }

  // Pagination
  prevPage(): void {
    const nextOffset = Math.max(
      this.offset() - this.limit(),
      0
    );

    this.offset.set(nextOffset);
    this.reload();
  }

  nextPage(): void {
    const nextOffset = this.offset() + this.limit();

    if (nextOffset >= this.total()) return;

    this.offset.set(nextOffset);
    this.reload();
  }

  // Create modal
  openCreate(): void {
    this.mode.set('create');
    this.editing.set(null);
    this.modalError.set(null);

    this.form.reset({
      email: '',
      role: 'user',
      password: '',
    });

    this.setPasswordRequired(true);
    this.modalOpen.set(true);
  }

  // Edit modal
  openEdit(user: AdminUser): void {
    this.mode.set('edit');
    this.editing.set(user);
    this.modalError.set(null);

    this.form.reset({
      email: user.email,
      role: user.role,
      password: '',
    });

    this.setPasswordRequired(false);
    this.modalOpen.set(true);
  }

  closeModal(): void {
    if (this.saving()) return;

    this.modalOpen.set(false);
    this.modalError.set(null);
  }

  submit(): void {
    this.modalError.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const email = String(raw.email || '').trim().toLowerCase();
    const role = raw.role;
    const password = String(raw.password || '');

    this.saving.set(true);

    if (this.mode() === 'create') {
      this.users
        .createUser({ email, role, password })
        .pipe(
          tap(() => {
            this.modalOpen.set(false);
            this.noticeState.success(this.tr('common.saved'));
            this.reload();
          }),
          catchError((error) => {
            this.modalError.set(this.readErr(error));
            return of(null);
          }),
          tap(() => this.saving.set(false)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe();

      return;
    }

    const currentUser = this.editing();

    if (!currentUser) {
      this.saving.set(false);
      this.modalError.set(
        this.tr(
          'adminUsers.errors.noUserSelected',
          'No user selected for edit.'
        )
      );
      return;
    }

    const patch: {
      email: string;
      role: UserRole;
      password?: string;
    } = { email, role };

    if (password) {
      patch.password = password;
    }

    this.users
      .updateUser(currentUser.id, patch)
      .pipe(
        tap(() => {
          this.modalOpen.set(false);
          this.noticeState.success(this.tr('common.saved'));
          this.reload();
        }),
        catchError((error) => {
          this.modalError.set(this.readErr(error));
          return of(null);
        }),
        tap(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  // Delete modal (typed-email confirmation — Clients' pattern)
  openDelete(user: AdminUser): void {
    this.deletingUser.set(user);
    this.deleteError.set(null);
    this.deleteConfirmEmail.set('');
    this.deleteConfirmTouched.set(false);
    this.deleteOpen.set(true);
  }

  onDeleteConfirm(value: string): void {
    this.deleteConfirmEmail.set(String(value ?? ''));
    this.deleteConfirmTouched.set(true);
  }

  /** Availability + message of the typed-email confirmation. */
  deleteValidity = computed<{ ok: boolean; message: string | null }>(() => {
    if (!this.deleteOpen()) return { ok: false, message: null };

    const expected = String(this.deletingUser()?.email ?? '').trim();
    const value = this.deleteConfirmEmail().trim();

    if (!value) {
      return {
        ok: false,
        message: this.deleteConfirmTouched()
          ? this.tr('adminUsers.deleteModal.required', 'This field is required.')
          : null,
      };
    }

    if (value.toLowerCase() !== expected.toLowerCase()) {
      return {
        ok: false,
        message: this.tr('adminUsers.deleteModal.mismatch', 'Email does not match the user email.'),
      };
    }

    return { ok: true, message: null };
  });

  closeDeleteModal(): void {
    if (this.deleting()) return;

    this.deleteOpen.set(false);
    this.deletingUser.set(null);
    this.deleteError.set(null);
    this.deleteConfirmEmail.set('');
  }

  confirmDelete(): void {
    this.deleteError.set(null);

    const user = this.deletingUser();

    if (!user) {
      this.deleteError.set(
        this.tr(
          'adminUsers.errors.noUserSelected',
          'No user selected.'
        )
      );
      return;
    }

    // Defense in depth: the typed confirmation is enforced here as well as on
    // the button, so a programmatic call cannot bypass the delete gate.
    if (!this.deleteValidity().ok) {
      this.deleteConfirmTouched.set(true);
      return;
    }

    this.deleting.set(true);
    this.error.set(null);

    this.users
      .deleteUser(user.id)
      .pipe(
        tap(() => {
          this.deleteOpen.set(false);
          this.deletingUser.set(null);

          const remaining = Math.max(0, this.total() - 1);

          const lastOffset =
            remaining <= 0
              ? 0
              : Math.max(
                  0,
                  (Math.ceil(remaining / this.limit()) - 1) *
                    this.limit()
                );

          if (this.offset() > lastOffset) {
            this.offset.set(lastOffset);
          }

          this.noticeState.success(this.tr('common.deleted'));
          this.reload();
        }),
        catchError((error) => {
          this.deleteError.set(this.readErr(error));
          return of(null);
        }),
        tap(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  // Template helpers
  trackById(_: number, user: AdminUser): AdminUser['id'] {
    return user.id;
  }

  isAdminRole(role: UserRole): boolean {
    return role === 'admin';
  }

  roleLabel(role: UserRole): string {
    return role === 'admin'
      ? this.tr('adminUsers.roles.admin', 'Admin')
      : this.tr('adminUsers.roles.user', 'User');
  }

  private reload(): void {
    this.reload$.next();
    this.loadStats();
  }

  /** Total role counts from /users/stats; independent of search and pagination. */
  private loadStats(): void {
    this.statsLoading.set(true);
    this.statsError.set(null);

    this.users
      .getUsersStats()
      .pipe(
        catchError((error) => {
          this.statsError.set(this.readErr(error));
          return of(null);
        }),
        tap(() => this.statsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((response) => {
        if (!response) return;
        this.stats.set({
          total: Number(response.total || 0),
          admins: Number(response.admins || 0),
          users: Number(response.users || 0),
          other: Number(response.other || 0),
        });
      });
  }

  private setPasswordRequired(required: boolean): void {
    const control = this.form.controls.password;

    if (required) {
      control.setValidators([
        Validators.required,
        Validators.minLength(8),
      ]);
    } else {
      control.setValidators([Validators.minLength(8)]);
    }

    control.updateValueAndValidity({ emitEvent: false });
  }

  private readErr(error: any): string {
    return (
      error?.error?.message ||
      error?.message ||
      this.tr(
        'adminUsers.errors.requestFailed',
        'Request failed.'
      )
    );
  }
}
