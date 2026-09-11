import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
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

import { UsersService, AdminUser, UserRole } from '../../service/users/users-service';
import { I18nService } from '../../core/i18n/i18n.service';

type RoleFilter = 'all' | 'admin' | 'user';
type SortMode = 'newest' | 'oldest';

function safeTime(v?: string | null): number {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './admin-users.html',
  styleUrls: ['./admin-users.css'],
})
export class AdminUsers {
  private readonly users = inject(UsersService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(I18nService);

  // Direction
  dir = computed(() => this.i18n.dir());
  isRtl = computed(() => this.i18n.isRtl());

  // List state (server-side pagination)
  loading = signal(false);
  error = signal<string | null>(null);

  items = signal<AdminUser[]>([]);
  total = signal(0);

  limit = signal(20);
  offset = signal(0);
  q = signal(''); // ✅ this will search email + id only (client-side filter below)

  // ✅ Filters
  roleFilter = signal<RoleFilter>('all');
  sort = signal<SortMode>('newest');

  // pagination computed
  page = computed(() => Math.floor(this.offset() / this.limit()) + 1);
  pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  rangeStart = computed(() => (this.total() === 0 ? 0 : this.offset() + 1));
  rangeEnd = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  // ✅ Visible list after (email+id search) + role filter + sort
  visible = computed(() => {
    const term = (this.q() || '').trim().toLowerCase();
    const rf = this.roleFilter();
    const mode = this.sort();

    let list = this.items();

    // ✅ search ONLY on email + id
    if (term) {
      list = list.filter((u) => {
        const email = String((u as any)?.email || '').toLowerCase();
        const idStr = String((u as any)?.id ?? '').toLowerCase();
        return email.includes(term) || idStr.includes(term);
      });
    }

    // role filter
    if (rf !== 'all') {
      list = list.filter((u) => String((u as any)?.role || '').toLowerCase() === rf);
    }

    // sort
    const out = [...list];
    out.sort((a, b) => {
      const ta = safeTime((a as any)?.createdAt) || Number((a as any)?.id) || 0;
      const tb = safeTime((b as any)?.createdAt) || Number((b as any)?.id) || 0;
      return mode === 'newest' ? tb - ta : ta - tb;
    });

    return out;
  });

  // Create/Edit Modal state
  modalOpen = signal(false);
  mode = signal<'create' | 'edit'>('create');
  editing = signal<AdminUser | null>(null);
  saving = signal(false);
  modalError = signal<string | null>(null);

  // Delete Modal state
  deleteOpen = signal(false);
  deletingUser = signal<AdminUser | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);

  // Streams
  private readonly reload$ = new Subject<void>();
  private readonly query$ = new Subject<string>();

  // Form (Create/Edit)
  form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    role: ['user' as UserRole, [Validators.required]],
    password: ['', [Validators.minLength(8)]],
  });

  constructor() {
    // Load stream
    this.reload$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() =>
          this.users
            .listUsers({
              q: this.q(), // if backend uses it, fine. Our UI search still restricted.
              limit: this.limit(),
              offset: this.offset(),
            })
            .pipe(
              catchError((err) => {
                this.error.set(this.readErr(err));
                return of(null);
              })
            )
        ),
        tap(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((resp) => {
        if (!resp) return;
        this.items.set(resp.items || []);
        this.total.set(Number(resp.total || 0));
      });

    // Search debounce
    this.query$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        tap((val) => {
          this.q.set(val);
          this.offset.set(0);
        }),
        tap(() => this.reload()),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    // initial
    this.reload();
  }

  // i18n helper
  tr(key: string, fallback?: string) {
    const v = this.i18n.t(key);
    if (typeof v === 'string' && v.trim() && v !== key) return v;
    return fallback ?? key;
  }

  // ✅ Role filter
  setRoleFilter(v: RoleFilter) {
    this.roleFilter.set(v);
  }

  // ✅ Sort
  onChangeSort(v: SortMode) {
    this.sort.set(v);
  }

  resetFilters() {
    this.q.set('');
    this.roleFilter.set('all');
    this.sort.set('newest');
    this.offset.set(0);
    this.reload();
  }

  // UI handlers
  onSearch(value: string) {
    this.query$.next(String(value || '').trim());
  }

  prevPage() {
    const nextOffset = Math.max(this.offset() - this.limit(), 0);
    this.offset.set(nextOffset);
    this.reload();
  }

  nextPage() {
    const nextOffset = this.offset() + this.limit();
    if (nextOffset >= this.total()) return;
    this.offset.set(nextOffset);
    this.reload();
  }

  // Create/Edit Modal
  openCreate() {
    this.mode.set('create');
    this.editing.set(null);
    this.modalError.set(null);

    this.form.reset({ email: '', role: 'user', password: '' });
    this.setPasswordRequired(true);

    this.modalOpen.set(true);
  }

  openEdit(u: AdminUser) {
    this.mode.set('edit');
    this.editing.set(u);
    this.modalError.set(null);

    this.form.reset({ email: u.email, role: u.role, password: '' });
    this.setPasswordRequired(false);

    this.modalOpen.set(true);
  }

  closeModal() {
    if (this.saving()) return;
    this.modalOpen.set(false);
  }

  submit() {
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
            this.reload();
          }),
          catchError((err) => {
            this.modalError.set(this.readErr(err));
            return of(null);
          }),
          tap(() => this.saving.set(false)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe();
      return;
    }

    const current = this.editing();
    if (!current) {
      this.saving.set(false);
      this.modalError.set(this.tr('adminUsers.errors.noUserSelected', 'No user selected for edit.'));
      return;
    }

    const patch: any = { email, role };
    if (password) patch.password = password;

    this.users
      .updateUser(current.id, patch)
      .pipe(
        tap(() => {
          this.modalOpen.set(false);
          this.reload();
        }),
        catchError((err) => {
          this.modalError.set(this.readErr(err));
          return of(null);
        }),
        tap(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  // Delete Modal
  openDelete(u: AdminUser) {
    this.deletingUser.set(u);
    this.deleteError.set(null);
    this.deleteOpen.set(true);
  }

  closeDeleteModal() {
    if (this.deleting()) return;
    this.deleteOpen.set(false);
    this.deletingUser.set(null);
  }

  confirmDelete() {
    this.deleteError.set(null);

    const u = this.deletingUser();
    if (!u) {
      this.deleteError.set(this.tr('adminUsers.errors.noUserSelected', 'No user selected.'));
      return;
    }

    this.deleting.set(true);
    this.error.set(null);

    this.users
      .deleteUser(u.id)
      .pipe(
        tap(() => {
          this.deleteOpen.set(false);
          this.deletingUser.set(null);

          const remaining = Math.max(0, this.total() - 1);
          const lastOffset =
            remaining <= 0 ? 0 : Math.max(0, (Math.ceil(remaining / this.limit()) - 1) * this.limit());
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

  trackById(_: number, row: AdminUser) {
    return row.id;
  }

  isAdminRole(role: UserRole) {
    return role === 'admin';
  }

  roleLabel(role: UserRole) {
    return role === 'admin'
      ? this.tr('adminUsers.roles.admin', 'Admin')
      : this.tr('adminUsers.roles.user', 'User');
  }

  private reload() {
    this.reload$.next();
  }

  private setPasswordRequired(required: boolean) {
    const ctrl = this.form.controls.password;
    if (required) ctrl.setValidators([Validators.required, Validators.minLength(8)]);
    else ctrl.setValidators([Validators.minLength(8)]);
    ctrl.updateValueAndValidity({ emitEvent: false });
  }

  private readErr(err: any): string {
    return err?.error?.message || err?.message || this.tr('adminUsers.errors.requestFailed', 'Request failed.');
  }
}
