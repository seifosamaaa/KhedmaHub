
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
import { NavigationEnd, Router } from '@angular/router';
import { Subject, catchError, debounceTime, filter, map, of, switchMap } from 'rxjs';

import { GlobalSearchService, SearchGroup, SearchGroupType, SearchResultItem } from '../../../service/search/search-service';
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
    './app-header.search.scss',
    './app-header.responsive.scss',
  ],
})
export class AppHeaderComponent {
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly searchApi = inject(GlobalSearchService);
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

  // ---------- Header search (context-aware: global on dashboard, scoped per resource page) ----------
  readonly searchQ = signal('');
  readonly searchOpen = signal(false);
  readonly searching = signal(false);
  readonly searchError = signal(false);
  readonly results = signal<SearchGroup[]>([]);

  /** Search scope derived from the active route ('global' = dashboard-wide). */
  readonly searchContext = signal<'global' | SearchGroupType>('global');

  /** True only on the dashboard home route (full global search with sections). */
  readonly isGlobal = computed(() => this.searchContext() === 'global');

  /** Search box placeholder follows the active context (i18n dictionary key). */
  readonly searchPlaceholder = computed(() =>
    this.tr(
      this.isGlobal() ? 'header.searchPlaceholder' : `header.ctxPlaceholder_${this.searchContext()}`,
    ),
  );

  /**
   * Route → search scope. Longest prefix wins so `/providers/craftsmen-list`
   * (providers) is not swallowed by `/providers/craftsmen` (crafts).
   * Existing dashboard routes only — anything unknown stays global.
   */
  private resolveContext(path: string): 'global' | SearchGroupType {
    const p = (path || '').split('?')[0].replace(/\/+$/, '') || '/';

    if (p === '/' || p === '/dashboard') return 'global';

    const matches: Array<[string, SearchGroupType]> = [
      ['/providers/craftsmen-list', 'provider'],
      ['/providers/craftsmen', 'craft'],
      ['/services/service-list', 'service'],
      ['/services/catalog', 'serviceCategory'],
      ['/clients', 'client'],
      ['/orders', 'order'],
      ['/users', 'user'],
    ];

    return matches.find(([prefix]) => p === prefix || p.startsWith(prefix + '/'))?.[1] ?? 'global';
  }

  /** Dashboard sections/pages matching the query (global search only). */
  readonly sectionResults = computed<SearchResultItem[]>(() => {
    if (!this.isGlobal()) return [];

    const query = this.searchQ().trim().toLowerCase();
    if (!query) return [];

    return this.sections()
      .filter((s) => {
        const label = this.tr(s.labelKey).toLowerCase();
        return label.includes(query) || s.keywords.some((k) => k.includes(query));
      })
      .slice(0, 4)
      .map((s) => ({ id: s.path, title: this.tr(s.labelKey), meta: '', nav: { path: s.path } }));
  });

  /** Existing dashboard routes only — no invented destinations. */
  private readonly sections = computed(() => [
    { path: '/dashboard', labelKey: 'nav.dashboard', keywords: ['dashboard', 'home', 'stats'] },
    { path: '/clients', labelKey: 'nav.clients', keywords: ['clients', 'customer'] },
    { path: '/providers/craftsmen', labelKey: 'nav.craftsmen', keywords: ['providers', 'craftsmen', 'craft'] },
    { path: '/providers/craftsmen-list', labelKey: 'nav.craftsmenList', keywords: ['providers', 'craftsmen', 'list'] },
    { path: '/services/catalog', labelKey: 'nav.catalog', keywords: ['services', 'catalog', 'categories'] },
    { path: '/services/service-list', labelKey: 'nav.serviceList', keywords: ['services', 'public'] },
    { path: '/orders', labelKey: 'nav.orders', keywords: ['orders', 'requests'] },
    { path: '/users', labelKey: 'nav.users', keywords: ['users', 'admins', 'accounts'] },
  ]);

  @ViewChild('searchInput')
  private readonly searchInputRef?: ElementRef<HTMLInputElement>;

  private readonly searchQ$ = new Subject<string>();

  constructor() {
    // Scope matches the route the header first mounts on (e.g. page refresh).
    this.searchContext.set(this.resolveContext(this.router.url));

    // Re-resolve the scope and drop stale results on every navigation.
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.searchContext.set(this.resolveContext(this.router.url));
        this.resetSearch();
      });

    this.searchQ$
      .pipe(
        debounceTime(250),
        switchMap((raw) => {
          const query = raw.trim();

          if (!query) {
            this.results.set([]);
            this.searching.set(false);
            this.searchError.set(false);

            return of<SearchGroup[] | null>(null);
          }

          this.searching.set(true);
          this.searchError.set(false);

          // Global (dashboard home): every resource group + section shortcuts.
          // Resource pages: one request scoped to the active resource only.
          const context = this.searchContext();
          const request = this.isGlobal()
            ? this.searchApi.search(query, 5)
            : this.searchApi.search(query, 8, context as SearchGroupType);

          return request.pipe(
            map((response) => (Array.isArray(response.groups) ? response.groups : [])),
            catchError(() => {
              // Distinct error state (shown instead of a fake "no results").
              this.searchError.set(true);
              return of<SearchGroup[]>([]);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((groups) => {
        if (groups === null) return;

        // Keep only groups that actually have results.
        this.results.set(groups.filter((g) => Array.isArray(g.items) && g.items.length > 0));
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

  /** Route-change reset: clears query/results/scope leftovers silently (no focus steal). */
  private resetSearch(): void {
    this.searchQ.set('');
    this.searchQ$.next('');
    this.results.set([]);
    this.searchError.set(false);
    this.searchOpen.set(false);
  }

  clearSearch(): void {
    this.searchQ.set('');
    this.searchQ$.next('');
    this.results.set([]);
    this.searchOpen.set(false);
    this.searchInputRef?.nativeElement.focus();
  }

  /** Navigate to a result: record → its listing page with the prefilled `q`
   * filter; section → the page itself. Falls back to /dashboard. */
  pickResult(item: SearchResultItem): void {
    this.clearSearch();
    this.searchInputRef?.nativeElement.blur();

    const path = item?.nav?.path;
    const q = String(item?.nav?.q || '').trim();

    if (path) {
      void this.router.navigate([path], q ? { queryParams: { q } } : {});
    } else {
      void this.router.navigate(['/dashboard']);
    }
  }

  /** i18n label for a result group (resource type). */
  groupLabel(type: string): string {
    return this.tr(`header.searchGroup_${type}`);
  }

  /** Subtle, consistent resource-type indicator for each result row. */
  typeIcon(type: string): string {
    const icons: Record<string, string> = {
      section: 'ri-navigation-line',
      client: 'ri-user-3-line',
      provider: 'ri-group-line',
      order: 'ri-file-list-3-line',
      service: 'ri-store-2-line',
      craft: 'ri-hammer-line',
      serviceCategory: 'ri-folder-3-line',
      user: 'ri-shield-user-line',
    };

    return icons[type] ?? 'ri-file-list-3-line';
  }

  /** Enter opens the first visible suggestion (keyboard parity with mouse/touch). */
  pickFirst(): void {
    if (!this.searchOpen()) return;

    const first =
      this.sectionResults()[0] ?? this.results().flatMap((g) => g.items)[0] ?? null;

    if (first) this.pickResult(first);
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
