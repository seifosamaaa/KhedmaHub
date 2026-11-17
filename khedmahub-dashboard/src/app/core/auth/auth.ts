import { Injectable, computed, signal } from '@angular/core';

export type DashboardRole = 'admin' | 'user';

type JwtPayload = {
  sub?: number | string;
  role?: DashboardRole;
  app?: string;
  exp?: number;
  /** Present only on managed public-demo session tokens. */
  sid?: string;
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly storageKey = 'dashboard_token';
  private readonly roleStorageKey = 'dashboard_role';

  // Storage keys from the retired Eldakrory build. These strings are
  // intentionally NOT renamed: this list exists to migrate (read) and purge
  // (remove) tokens stored under the old identity, so it must keep matching
  // the legacy browser data exactly. Never write new values under these keys.
  private readonly legacyKeys = [
    'eldakrory.dashboard.token',
    'dashboardToken',
    'dashboard.token',
    'token',
    'access_token',
    'eldakrory.session',
  ];

  private readonly _token = signal<string>(this.loadInitialToken());
  private readonly _storedRole = signal<DashboardRole | null>(this.loadInitialRole());

  // ===== Public computed signals =====
  readonly token = computed(() => this._token());

  /** True while the active token is a managed public-demo session (has sid). */
  readonly isDemoSession = computed(() => {
    const p = this.parseJwt(this._token());
    return !!p && !!p.sid;
  });

  /**
   * role:
   * 1) Ù…Ù† JWT Ù„Ùˆ Ù…ÙˆØ¬ÙˆØ¯ ÙˆØµØ§Ù„Ø­
   * 2) fallback Ù…Ù† storage Ù„Ùˆ JWT Ù…ÙÙŠÙ‡ÙˆØ´ role (Ø¹Ù„Ø´Ø§Ù† login Ù…Ø§ÙŠÙ‚Ø¹Ø´)
   */
  readonly role = computed<DashboardRole | null>(() => {
    const t = this._token();
    const p = this.parseJwt(t);

    if (p && p.app === 'dashboard' && !this.isExpired(p)) {
      if (p.role === 'admin' || p.role === 'user') return p.role;
    }

    // fallback Ù…Ù† storage
    const r = this._storedRole();
    return r === 'admin' || r === 'user' ? r : null;
  });

  /**
   * âœ… isLoggedIn:
   * token Ù…ÙˆØ¬ÙˆØ¯ + app=dashboard + not expired
   * (Ù…Ø§ Ù†Ø¹ØªÙ…Ø¯Ø´ Ø¹Ù„Ù‰ role Ø¬ÙˆÙ‡ Ø§Ù„ØªÙˆÙƒÙ† Ø¹Ù„Ø´Ø§Ù† Ø§Ù„ØªÙˆÙƒÙ† Ø§Ù„Ù‚Ø¯ÙŠÙ…/Ø§Ù„Ù†Ø§Ù‚Øµ Ù…Ø§ÙŠÙƒØ³Ø±Ø´ Ø§Ù„Ø¯Ø®ÙˆÙ„)
   */
  readonly isLoggedIn = computed(() => {
    const t = this._token();
    if (!t) return false;

    const p = this.parseJwt(t);
    if (!p) return false;

    if (p.app !== 'dashboard') return false;
    if (this.isExpired(p)) return false;

    return true;
  });

  /**
   * âœ… remember=true  -> localStorage
   * âœ… remember=false -> sessionStorage
   *
   * Ø¨ÙŠØ±Ø¬Ø¹ true Ù„Ùˆ token ØµØ§Ù„Ø­ (dashboard + Ù…Ø´ expired)
   */
  setToken(token: string, remember: boolean = true): boolean {
    const t = String(token || '').trim();

    // clear stored token first
    this.removeStoredToken();

    this._token.set(t);
    if (!t) return false;

    const p = this.parseJwt(t);

    // Ù„Ø§Ø²Ù… ÙŠÙƒÙˆÙ† dashboard + Ù…Ø´ expired (role optional Ù‡Ù†Ø§)
    const ok = !!p && p.app === 'dashboard' && !this.isExpired(p);

    if (!ok) {
      this._token.set('');
      this.clearRoleStorage();
      return false;
    }

    // Ù„Ùˆ Ø§Ù„ØªÙˆÙƒÙ† ÙÙŠÙ‡ role Ø®Ø²Ù‘Ù†Ù‡ Ø¨Ø±Ø¶Ù‡
    const tokenRole =
      p?.role === 'admin' || p?.role === 'user' ? (p.role as DashboardRole) : null;
    if (tokenRole) this.setRole(tokenRole, remember);

    try {
      if (remember) localStorage.setItem(this.storageKey, t);
      else sessionStorage.setItem(this.storageKey, t);
    } catch {
      // ignore storage errors
    }

    return true;
  }

  /**
   * âœ… setRole Ù…Ù†ÙØµÙ„Ø©
   * Ù…ÙÙŠØ¯Ø© Ù„Ùˆ backend Ø¨ÙŠØ±Ø¬Ø¹ role ÙÙŠ response Ù„ÙƒÙ† Ø§Ù„ØªÙˆÙƒÙ† Ù†Ø§Ù‚Øµ role (Ø­Ø§Ù„Ø© ØºÙŠØ± Ù…Ø«Ø§Ù„ÙŠØ©)
   */
  setRole(role: DashboardRole, remember: boolean = true) {
    const r = role === 'admin' || role === 'user' ? role : null;
    this._storedRole.set(r);

    try {
      if (remember) localStorage.setItem(this.roleStorageKey, r || '');
      else sessionStorage.setItem(this.roleStorageKey, r || '');
    } catch {}
  }

  clearToken(clearLegacy: boolean = true) {
    this.logout(clearLegacy);
  }

  logout(clearLegacy: boolean = true) {
    this._token.set('');
    this._storedRole.set(null);

    this.removeStoredToken();
    this.clearRoleStorage();

    if (clearLegacy) {
      for (const k of this.legacyKeys) {
        try {
          localStorage.removeItem(k);
        } catch {}
        try {
          sessionStorage.removeItem(k);
        } catch {}
      }
    }
  }

  // ===== Internal helpers =====
  private loadInitialToken(): string {
    // 1) canonical key
    const direct = this.readFromAny(this.storageKey);
    if (direct && this.isValidDashboardToken(direct)) return direct;

    // 2) legacy migration
    for (const k of this.legacyKeys) {
      const v = this.readFromAny(k);
      if (v && this.isValidDashboardToken(v)) {
        try {
          localStorage.setItem(this.storageKey, v);
        } catch {}
        return v;
      }
    }

    return '';
  }

  private loadInitialRole(): DashboardRole | null {
    const r = this.readFromAny(this.roleStorageKey);
    if (r === 'admin' || r === 'user') return r as DashboardRole;
    return null;
  }

  private removeStoredToken() {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {}
    try {
      sessionStorage.removeItem(this.storageKey);
    } catch {}
  }

  private clearRoleStorage() {
    try {
      localStorage.removeItem(this.roleStorageKey);
    } catch {}
    try {
      sessionStorage.removeItem(this.roleStorageKey);
    } catch {}
  }

  private readFromAny(key: string): string {
    try {
      const a = String(localStorage.getItem(key) || '').trim();
      if (a) return a;
    } catch {}

    try {
      const b = String(sessionStorage.getItem(key) || '').trim();
      if (b) return b;
    } catch {}

    return '';
  }

  private isValidDashboardToken(token: string): boolean {
    const p = this.parseJwt(token);
    if (!p) return false;
    if (p.app !== 'dashboard') return false;
    if (this.isExpired(p)) return false;
    return true; // âœ… role optional
  }

  private isExpired(p: JwtPayload): boolean {
    const exp = Number(p.exp || 0);
    if (!exp) return false;
    const now = Math.floor(Date.now() / 1000);
    return exp <= now;
  }

  private parseJwt(token: string): JwtPayload | null {
    try {
      if (!token) return null;
      const parts = token.split('.');
      if (parts.length < 2) return null;

      const payloadPart = parts[1];
      const json = this.base64UrlDecodeToString(payloadPart);
      const obj = JSON.parse(json);

      if (!obj || typeof obj !== 'object') return null;
      return obj as JwtPayload;
    } catch {
      return null;
    }
  }

  private base64UrlDecodeToString(input: string): string {
    let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4;
    if (pad) base64 += '='.repeat(4 - pad);

    const decoded = atob(base64);

    try {
      return decodeURIComponent(
        decoded
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
    } catch {
      return decoded;
    }
  }
}
