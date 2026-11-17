
import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';

import { AuthService } from './core/auth/auth';
import { I18nService } from './core/i18n/i18n.service';
import { environment } from './core/config/enviroment';

import { AppHeaderComponent } from './core/layout/app-header/app-header.component';
import {
  AppSidebarComponent,
  SidebarNavItem,
} from './core/layout/app-sidebar/app-sidebar.component';

/** Longest-prefix route → nav-key/icon mapping for the appbar page chip. Order matters. */
const PAGE_ROUTES: ReadonlyArray<{ match: string; key: string; icon: string }> = [
  { match: '/providers/craftsmen-list', key: 'nav.craftsmenList', icon: 'ri-list-check-2' },
  { match: '/providers/craftsmen', key: 'nav.craftsmen', icon: 'ri-tools-line' },
  { match: '/providers', key: 'nav.providers', icon: 'ri-user-star-line' },
  { match: '/services/service-list', key: 'nav.serviceList', icon: 'ri-list-unordered' },
  { match: '/services/catalog', key: 'nav.catalog', icon: 'ri-layout-grid-line' },
  { match: '/services', key: 'nav.services', icon: 'ri-briefcase-2-line' },
  { match: '/clients', key: 'nav.clients', icon: 'ri-user-3-line' },
  { match: '/users', key: 'nav.users', icon: 'ri-team-line' },
  { match: '/orders', key: 'nav.orders', icon: 'ri-file-list-3-line' },
  { match: '/dashboard', key: 'nav.dashboard', icon: 'ri-dashboard-2-line' },
];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    AppSidebarComponent,
    AppHeaderComponent,
  ],
  templateUrl: './app.html',
})
export class AppComponent {
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);
  private readonly auth = inject(AuthService);
  private readonly translate = inject(TranslateService);

  readonly lang = this.i18n.lang;
  readonly dir = this.i18n.dir;
  readonly isRtl = this.i18n.isRtl;

  readonly t = (key: string) => this.i18n.t(key);

  readonly sidebarOpen = signal(false);
  private readonly url = signal(this.router.url);

  readonly currentPath = computed(() => (this.url() || '/').split('?')[0]);

  readonly showShell = computed(() => {
    const path = this.currentPath();

    // Standalone auth pages render without the Dashboard shell
    // (header/sidebar/nav) — recovery must never appear inside the app layout.
    return !(
      path === '/login' ||
      path === '/register' ||
      path === '/forgot-password' ||
      path.startsWith('/auth')
    );
  });

  readonly userRole = computed(() => this.auth.role() ?? 'user');

  // ---------- Appbar page chip (route-aware, longest prefix wins) ----------
  private readonly page = computed<{ key: string; icon: string } | null>(() => {
    const path = this.currentPath();

    if (!path || path === '/') return null;

    const found = PAGE_ROUTES.find(
      (route) => path === route.match || path.startsWith(route.match + '/'),
    );

    return found ? { key: found.key, icon: found.icon } : null;
  });

  readonly pageKey = computed<string | null>(() => this.page()?.key ?? null);
  readonly pageIcon = computed<string>(() => this.page()?.icon ?? '');

  /** "KhedmaHub · <page>" document title, language-aware. */
  private updateTitle(): void {
    try {
      const page = this.page();

      document.title = page ? `KhedmaHub · ${this.t(page.key)}` : 'KhedmaHub';
    } catch {
      // document may not exist (SSR) — ignore
    }
  }

  private readonly allNavItems: SidebarNavItem[] = [
    {
      id: 'dashboard',
      icon: 'ri-dashboard-2-line',
      labelKey: 'nav.dashboard',
      to: '/dashboard',
    },
    {
      id: 'clients',
      icon: 'ri-user-3-line',
      labelKey: 'nav.clients',
      to: '/clients',
    },
    {
      id: 'users',
      icon: 'ri-team-line',
      labelKey: 'nav.users',
      to: '/users',
    },
    {
      id: 'providers',
      icon: 'ri-user-star-line',
      labelKey: 'nav.providers',
      children: [
        {
          id: 'craftsmen',
          icon: 'ri-tools-line',
          labelKey: 'nav.craftsmen',
          to: '/providers/craftsmen',
        },
        {
          id: 'craftsmenList',
          icon: 'ri-list-check-2',
          labelKey: 'nav.craftsmenList',
          to: '/providers/craftsmen-list',
        },
      ],
    },
    {
      id: 'services',
      icon: 'ri-briefcase-2-line',
      labelKey: 'nav.services',
      children: [
        {
          id: 'catalog',
          icon: 'ri-layout-grid-line',
          labelKey: 'nav.catalog',
          to: '/services/catalog',
        },
        {
          id: 'serviceList',
          icon: 'ri-list-unordered',
          labelKey: 'nav.serviceList',
          to: '/services/service-list',
        },
      ],
    },
    {
      id: 'orders',
      icon: 'ri-file-list-3-line',
      labelKey: 'nav.orders',
      to: '/orders',
    },
  ];

  readonly navItems = computed<SidebarNavItem[]>(() => {
    if (this.auth.role() === 'admin') {
      return this.allNavItems;
    }

    return this.allNavItems.filter((item) => item.id !== 'users');
  });

  constructor() {
    this.router.events
      .pipe(
        filter(
          (event): event is NavigationEnd => event instanceof NavigationEnd,
        ),
      )
      .subscribe((event) => {
        this.url.set(event.urlAfterRedirects);
        this.updateTitle();
      });
  }

  openSidebar(): void {
    this.sidebarOpen.set(true);
  }

  closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  toggleLanguage(): void {
    const next = this.lang() === 'ar' ? 'en' : 'ar';

    this.i18n.set(next);
    this.translate.use(next);
    this.updateTitle();
  }

  async signOut(): Promise<void> {
    // Demo sessions: tell the backend first so the dataset is restored.
    // Best-effort — local sign-out proceeds regardless of the network.
    if (this.auth.isDemoSession()) {
      try {
        const base = environment.apiUrl.replace(/\/+$/, '');
        await fetch(`${base}/dashboard/demo/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.auth.token()}` },
          keepalive: true, // survives tab-close in most cases
        });
      } catch {
        /* the 30-min inactivity sweeper is the safety net */
      }
    }

    this.auth.logout(true);
    this.sidebarOpen.set(false);

    await this.router.navigateByUrl('/login', {
      replaceUrl: true,
    });
  }
}
