
import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  IsActiveMatchOptions,
  Router,
  RouterLink,
  RouterLinkActive,
} from '@angular/router';
import { I18nService } from '../../i18n/i18n.service';

export interface SidebarNavItem {
  id: string;
  icon: string;
  labelKey: string;
  to?: string;
  children?: SidebarNavItem[];
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  templateUrl: './app-sidebar.component.html',
  styleUrls: [
    './app-sidebar.component.scss',
    './app-sidebar.drawer.scss',
  ],
})
export class AppSidebarComponent implements OnChanges {
  private readonly i18n = inject(I18nService);

  @Input() isRtl = false;
  @Input() isOpen = false;
  @Input() t: (key: string) => string = (key) => key;
  @Input() navItems: SidebarNavItem[] = [];
  /** Role of the signed-in user ('admin' | 'user') — drives the profile block. */
  @Input() role: 'admin' | 'user' | string | null = null;

  /**
   * Developer credit rendered at the very bottom of the rail.
   * Reusable branding hook: override per project, or leave the default.
   */
  @Input() developerCredit = 'Developed by Seif Osama';

  @Output() close = new EventEmitter<void>();
  @Output() signOut = new EventEmitter<void>();

  /** Translation helper for fixed sidebar strings. */
  tr(key: string): string {
    return this.i18n.t(key);
  }

  // ---------- Profile identity (role-based; no invented user names) ----------
  readonly roleLabel = computed(() =>
    this.tr(this.role === 'admin' ? 'header.roleAdmin' : 'header.roleUser'),
  );

  /** Raw role code rendered as latin tag (ADMIN / USER). */
  readonly roleTag = computed(() =>
    String(this.role === 'admin' ? 'ADMIN' : 'USER'),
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

  onSignOut(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.signOut.emit();
  }

  readonly expandedItems = signal<string[]>([]);
  readonly isMobileView = signal(false);

  readonly exactMatchOptions: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };

  constructor(private readonly router: Router) {
    this.updateMobileView();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updateMobileView();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isMobileView() && this.isOpen) {
      this.close.emit();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['navItems'] || changes['isOpen']) {
      this.expandActiveParent();
    }
  }

  isExpanded(itemId: string): boolean {
    return this.expandedItems().includes(itemId);
  }

  toggleGroup(item: SidebarNavItem): void {
    if (!item.children?.length) {
      return;
    }

    const currentlyExpanded = this.isExpanded(item.id);

    this.expandedItems.update((items) =>
      currentlyExpanded
        ? items.filter((id) => id !== item.id)
        : [...items, item.id],
    );
  }

  isItemActive(item: SidebarNavItem): boolean {
    if (item.to) {
      return this.router.isActive(item.to, this.exactMatchOptions);
    }

    return !!item.children?.some((child) => this.isItemActive(child));
  }

  isChildActive(item: SidebarNavItem): boolean {
    return !!item.to && this.router.isActive(item.to, this.exactMatchOptions);
  }

  itemLabel(item: SidebarNavItem): string {
    return this.t(item.labelKey);
  }

  onNavigate(): void {
    if (this.isMobileView()) {
      this.close.emit();
    }
  }

  trackById(_index: number, item: SidebarNavItem): string {
    return item.id;
  }

  private updateMobileView(): void {
    this.isMobileView.set(
      typeof window !== 'undefined' && window.innerWidth < 1024,
    );
  }

  private expandActiveParent(): void {
    const activeParents = this.navItems
      .filter((item) =>
        item.children?.some((child) => this.isItemActive(child)),
      )
      .map((item) => item.id);

    if (activeParents.length) {
      this.expandedItems.update((current) => [
        ...new Set([...current, ...activeParents]),
      ]);
    }
  }
}
