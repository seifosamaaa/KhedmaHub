
import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subject, catchError, debounceTime, map, of, switchMap } from 'rxjs';

import { ClientRow, ClientsService } from '../../../service/clients/clients-service';
import { I18nService } from '../../i18n/i18n.service';

/**
 * Full-width application header ("Console" shell):
 * brand on the left, quiet page chip, plain client search (real API),
 * segmented language switch, and a role-based profile with real sign out.
 */
@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app-header.component.html',
  styleUrls: [
    './app-header.component.scss',
    './app-header.responsive.scss',
  ],
})
export class AppHeaderComponent {
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly clientsApi = inject(ClientsService);
  private readonly destroyRef = inject(DestroyRef);

  @Input() isRtl = false;
  @Input() role: 'admin' | 'user' | string | null = null;

  /** Nav dictionary key + icon for the current route (e.g. 'nav.clients'). */
  @Input() pageKey: string | null = null;
  @Input() pageIcon = '';

  @Output() openMenu = new EventEmitter<void>();
  @Output() toggleLanguage = new EventEmitter<void>();
  @Output() signOut = new EventEmitter<void>();

  /** Translation helper backed by the shared KhedmaHub dictionaries. */
  tr(key: string): string {
    return this.i18n.t(key);
  }

  // ---------- Profile identity (role-based; no invented user names) ----------
  readonly roleLabel = computed(() =>
    this.tr(this.role === 'admin' ? 'header.roleAdmin' : 'header.roleUser'),
  );

  /** Initials derived from the *displayed* identity text. */
  readonly initials = computed(() => {
    const label = (this.roleLabel() || '').trim();
    if (!label) return '—';

    const words = label.split(/\s+/).filter(Boolean);

    if (words.length >= 2) {
      return words
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join('');
    }

    const first = Array.from(words[0])[0];

    return /[\u0600-\u06FF]/.test(first) ? first + '\u0640' : first.toUpperCase();
  });

  readonly menuOpen = signal(false);

  toggleMenu(event: Event): void {
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
    if (this.menuOpen()) this.searchOpen.set(false);
  }

  onSignOut(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.menuOpen.set(false);
    this.signOut.emit();
  }

  // ---------- Header search (real clients API, plain suggestions) ----------
  readonly searchQ = signal('');
  readonly searchOpen = signal(false);
  readonly searching = signal(false);
  readonly results = signal<ClientRow[]>([]);

  @ViewChild('searchInput')
  private readonly searchInputRef?: ElementRef<HTMLInputElement>;

  private readonly searchQ$ = new Subject<string>();

  constructor() {
    this.searchQ$
      .pipe(
        debounceTime(250),
        switchMap((raw) => {
          const query = raw.trim();

          if (!query) {
            this.results.set([]);
            this.searching.set(false);

            return of<ClientRow[] | null>(null);
          }

          this.searching.set(true);

          return this.clientsApi.listClients({ q: query, limit: 6 }).pipe(
            map((response) => (Array.isArray(response.items) ? response.items : [])),
            catchError(() => of<ClientRow[]>([])),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => {
        if (rows === null) return;

        this.results.set(rows);
        this.searching.set(false);
      });
  }

  onSearch(value: string): void {
    this.searchQ.set(value);
    this.searchOpen.set(true);
    this.searchQ$.next(value);
  }

  onSearchFocus(): void {
    if (this.searchQ().trim()) this.searchOpen.set(true);
  }

  closeSearch(): void {
    this.searchOpen.set(false);
  }

  clearSearch(): void {
    this.searchQ.set('');
    this.searchQ$.next('');
    this.results.set([]);
    this.searchOpen.set(false);
    this.searchInputRef?.nativeElement.focus();
  }

  /** Hands the selection off to the real Clients page through its `q` filter. */
  pickClient(client: ClientRow): void {
    const query = String(client.name || '').trim();

    this.clearSearch();
    this.searchInputRef?.nativeElement.blur();

    if (query) {
      void this.router.navigate(['/clients'], { queryParams: { q: query } });
    } else {
      void this.router.navigate(['/clients']);
    }
  }

  /** Persian/Arabic-safe initials for a client's avatar chip. */
  clientInitials(client: ClientRow): string {
    const name = String(client.name || '').trim();

    if (!name) return '#';

    const words = name.split(/\s+/).filter(Boolean);

    if (words.length >= 2) {
      return words
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join('');
    }

    const first = Array.from(words[0])[0];

    return /[\u0600-\u06FF]/.test(first) ? first + '\u0640' : first.toUpperCase();
  }

  /** Secondary line under the result name: area · phone, whichever exists. */
  clientMeta(client: ClientRow): string {
    const parts = [
      String(client.area || '').trim(),
      String(client.phone || '').trim(),
    ].filter(Boolean);

    return parts.join(' · ');
  }

  // ---------- Language switch (segmented) ----------
  chooseLanguage(target: 'en' | 'ar', event: Event): void {
    event.stopPropagation();
    const current = this.isRtl ? 'ar' : 'en';

    if (target !== current) this.toggleLanguage.emit();
  }

  // ---------- Global dismissal ----------
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    const target = event.target as HTMLElement | null;

    if (!target) return;

    if (!target.closest('.appbar-search')) this.searchOpen.set(false);
    if (!target.closest('.profile')) this.menuOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.searchOpen()) {
      this.closeSearch();
    } else if (this.menuOpen()) {
      this.menuOpen.set(false);
    }
  }
}
