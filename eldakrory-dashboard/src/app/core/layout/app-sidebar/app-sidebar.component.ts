import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs/operators';

export type SidebarNavItem = {
  id: string;
  icon: string; // remix icon class
  labelKey: string; // i18n key only
  to?: string; // leaf route
  children?: SidebarNavItem[]; // group children (can be nested)
};

type Variant = 'main' | 'sub';
type VisualState = 'inactive' | 'open' | 'active';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './app-sidebar.component.html',
})
export class AppSidebarComponent implements OnInit, OnChanges {
  @Input() isRtl = false;
  @Input() isOpen = false;
  @Input() t?: (key: string) => string;
  @Input() navItems: SidebarNavItem[] = [];

  @Output() close = new EventEmitter<void>();

  private currentUrl = '/';

 
  openPath: string[] = [];

  constructor(private router: Router) {
    this.currentUrl = this.normalizeUrl(this.router.url);

    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        this.currentUrl = this.normalizeUrl(e.urlAfterRedirects);
        this.autoOpenActivePath();
      });
  }

  ngOnInit() {
    this.autoOpenActivePath();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['navItems']) {
      this.autoOpenActivePath();
    }
  }

  trackById(_: number, x: SidebarNavItem) {
    return x.id;
  }

  closeDrawer() {
    this.close.emit();
  }

  onLeafClick(ancestors: string[]) {
    this.openPath = [...ancestors];

    this.close.emit();
  }

  toggleGroup(id: string, depth: number, ancestors: string[]) {
    if (this.openPath[depth] === id) {
      this.openPath = this.openPath.slice(0, depth);
      return;
    }

    this.openPath = [...ancestors, id];
  }

  isGroupOpen(id: string, depth: number) {
    return this.openPath[depth] === id;
  }


  isRouteMatch(to?: string) {
    if (!to) return false;
    const target = this.normalizeUrl(to);

    if (target === '/' || target === '/dashboard') {
      return this.currentUrl === target;
    }

    if (this.currentUrl === target) return true;
    return this.currentUrl.startsWith(target + '/');
  }

  isActiveGroup(item: SidebarNavItem): boolean {
    if (!item.children?.length) return false;

    for (const c of item.children) {
      if (c.to && this.isRouteMatch(c.to)) return true;
      if (c.children?.length && this.isActiveGroup(c)) return true;
    }
    return false;
  }

  groupState(item: SidebarNavItem, id: string, depth: number): VisualState {
    if (this.isActiveGroup(item)) return 'active';
    if (this.isGroupOpen(id, depth)) return 'open';
    return 'inactive';
  }

  /** Translation helper */
  tr(key: string, fallback?: string) {
    const v = this.t?.(key);
    if (typeof v === 'string' && v.trim() && v !== key) return v;
    return fallback ?? key;
  }

  /** ===== UI helpers (professional spacing) ===== */

  chevronIcon() {
    return this.isRtl ? 'ri-arrow-left-s-line' : 'ri-arrow-right-s-line';
  }

  groupChevronIcon() {
    return 'ri-arrow-down-s-line';
  }

  rowBaseClass(variant: Variant) {
    const base =
      'relative w-full flex items-center gap-3 rounded-xl border transition-colors ' +
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-200 focus-visible:ring-offset-2';

    // reserved inline-start space for indicator (ps-4)
    if (variant === 'main') {
      return `${base} px-3 ps-4 py-2.5 min-h-[44px] text-[13px] font-semibold`;
    }
    return `${base} px-3 ps-4 py-2.25 min-h-[40px] text-[13px] font-medium`;
  }

  rowStateClass(state: VisualState) {
    if (state === 'active') return 'bg-slate-50 border-slate-200 text-slate-900 shadow-sm';
    if (state === 'open') return 'bg-slate-50 border-slate-200 text-slate-900';
    return 'bg-white border-transparent text-slate-700 hover:bg-slate-50 hover:border-slate-200 hover:text-slate-900';
  }

  indicatorClass(active: boolean) {
    const base = 'absolute start-2 top-1/2 -translate-y-1/2 h-5 w-1 rounded-full transition-colors';
    return active ? `${base} bg-slate-900` : `${base} bg-transparent`;
  }

  iconWrapClass(active: boolean, variant: Variant) {
    const size = variant === 'main' ? 'h-9 w-9' : 'h-8 w-8';
    const base = `shrink-0 inline-flex ${size} items-center justify-center rounded-lg transition-colors`;
    return active
      ? `${base} bg-white border border-slate-200`
      : `${base} bg-slate-100 group-hover:bg-white group-hover:border group-hover:border-slate-200`;
  }

  iconClass(icon: string, variant: Variant) {
    const size = variant === 'main' ? 'text-[18px]' : 'text-[16px]';
    return `${icon} ${size} text-slate-900`;
  }

  textClass() {
    return 'min-w-0 flex-1 truncate text-start';
  }

  endChevronClass(active: boolean) {
    const base = 'shrink-0 text-lg transition-colors';
    return active ? `${base} text-slate-700` : `${base} text-slate-400 group-hover:text-slate-600`;
  }

  groupChevronRotateClass(open: boolean) {
    return `text-lg text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`;
  }

  submenuWrapClass() {
    return 'mt-1 rounded-xl border border-slate-200 bg-slate-50 p-2 space-y-1';
  }

  indentStyle(depth: number) {
    // depth 0 => 0px, depth 1 => 10px, etc.
    return depth <= 0 ? 0 : depth * 10;
  }

  ariaExpanded(id: string, depth: number) {
    return this.isGroupOpen(id, depth) ? 'true' : 'false';
  }

  /** Auto-open chain for the current active route */
  private autoOpenActivePath() {
    const ancestors = this.findAncestorsForActiveLeaf(this.navItems, []);
    this.openPath = ancestors ?? [];
  }

  private findAncestorsForActiveLeaf(items: SidebarNavItem[], ancestors: string[]): string[] | null {
    for (const it of items) {
      // leaf match
      if (it.to && this.isRouteMatch(it.to)) return ancestors;

      // group search
      if (it.children?.length) {
        const res = this.findAncestorsForActiveLeaf(it.children, [...ancestors, it.id]);
        if (res) return res;
      }
    }
    return null;
  }

  private normalizeUrl(u: string) {
    const clean = (u || '/').split('?')[0].split('#')[0];
    if (clean.length > 1 && clean.endsWith('/')) return clean.slice(0, -1);
    return clean;
  }
}
