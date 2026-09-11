import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';

import { AuthService } from './core/auth/auth';
import { I18nService } from './core/i18n/i18n.service';
import { AppSidebarComponent, SidebarNavItem } from './core/layout/app-sidebar/app-sidebar.component';
import { TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, AppSidebarComponent],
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
    const p = this.currentPath();
    return !(p === '/login' || p === '/register' || p.startsWith('/auth'));
  });

  readonly navItems: SidebarNavItem[] = [
    { id: 'dashboard', icon: 'ri-dashboard-2-line', labelKey: 'nav.dashboard', to: '/dashboard' },
    { id: 'clients', icon: 'ri-user-3-line', labelKey: 'nav.clients', to: '/clients' },
    { id: 'users', icon: 'ri-team-line', labelKey: 'nav.users', to: '/users' },

    {
      id: 'providers',
      icon: 'ri-user-star-line',
      labelKey: 'nav.providers',
      children: [
        { id: 'craftsmen', icon: 'ri-tools-line', labelKey: 'nav.craftsmen', to: '/providers/craftsmen' },
        { id: 'craftsmenList', icon: 'ri-list-check-2', labelKey: 'nav.craftsmenList', to: '/providers/craftsmen-list' },
      ],
    },

    {
      id: 'services',
      icon: 'ri-briefcase-2-line',
      labelKey: 'nav.services',
      children: [
        { id: 'catalog', icon: 'ri-layout-grid-line', labelKey: 'nav.catalog', to: '/services/catalog' },
        { id: 'serviceList', icon: 'ri-list-unordered', labelKey: 'nav.serviceList', to: '/services/service-list' },
      ],
    },

    { id: 'orders', icon: 'ri-file-list-3-line', labelKey: 'nav.orders', to: '/orders' },
  ];

  readonly brand = computed(() => this.t('app.brand'));

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.url.set(e.urlAfterRedirects));
  }

  openSidebar() { this.sidebarOpen.set(true); }
  closeSidebar() { this.sidebarOpen.set(false); }

  toggleLanguage() {
    // 1) اقلب lang/dir في i18n (ده بيعمل document.dir و localStorage)
    const next = this.lang() === 'ar' ? 'en' : 'ar';
    this.i18n.set(next);

    // 2) لو الصفحات بتستخدم ngx-translate pipe
    this.translate.use(next);
  }

  async signOut() {
    this.auth.logout(true);
    this.sidebarOpen.set(false);
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
