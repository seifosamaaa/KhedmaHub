import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { AppComponent } from './app.component';
import { AuthService } from './core/auth/auth';

/**
 * Builds a fake (unsigned) dashboard token so AuthService treats the user as logged in.
 * The token is only decoded by the browser code, so the signature part can be any text.
 */
function makeFakeDashboardToken(): string {
  const toBase64Url = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

  const header = toBase64Url({ alg: 'HS256', typ: 'JWT' });
  const payload = toBase64Url({
    sub: 1,
    app: 'dashboard',
    role: 'admin',
    exp: Math.floor(Date.now() / 1000) + 60 * 60,
  });

  return `${header}.${payload}.signature`;
}

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let app: AppComponent;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('khedmahub.lang', 'en');

    await TestBed.configureTestingModule({
      imports: [AppComponent, TranslateModule.forRoot()],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(AppComponent);
    app = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.removeAttribute('dir');
    document.documentElement.removeAttribute('lang');
  });

  it('should create the app', () => {
    expect(app).toBeTruthy();
  });

  it('should render the KhedmaHub brand in the header', () => {
    const header = (fixture.nativeElement as HTMLElement).querySelector('header');

    expect(header).not.toBeNull();
    expect(header?.querySelector('.brand-name')?.textContent?.trim()).toContain('KhedmaHub');
    expect(header?.querySelector('.brand-caption')?.textContent?.trim()).toContain('ADMIN DASHBOARD');
  });

  it('should switch to Arabic (RTL) when the language button is clicked', async () => {
    const root = fixture.nativeElement as HTMLElement;
    const languageButton = root.querySelector(
      'button[title="Switch to Arabic"]',
    ) as HTMLButtonElement;

    expect(languageButton).not.toBeNull();
    expect(root.querySelector('.app-shell')?.getAttribute('dir')).toBe('ltr');

    languageButton.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(root.querySelector('.app-shell')?.getAttribute('dir')).toBe('rtl');
    expect(
      root
        .querySelector('header')
        ?.querySelector('.brand-caption')
        ?.textContent?.trim(),
    ).toContain('لوحة تحكم الإدارة');
    expect(localStorage.getItem('khedmahub.lang')).toBe('ar');
  });

  it('should show identity and sign out in the sidebar only (no header profile)', () => {
    const root = fixture.nativeElement as HTMLElement;
    const header = root.querySelector('header');

    // P3: the header no longer carries a duplicated profile/sign-out dropdown.
    expect(header).not.toBeNull();
    expect(header?.querySelector('.profile, .profile-btn, .profile-menu')).toBeNull();

    // Avatar initials are derived from the *displayed* role label, never hardcoded.
    const ava = root.querySelector('.sidebar-user-ava')?.textContent?.trim();
    expect(ava?.length).toBeGreaterThan(0);

    const menuItem = root.querySelector('button.sidebar-signout') as HTMLButtonElement;
    expect(menuItem).not.toBeNull();
    expect(menuItem.getAttribute('title')).toBe('Sign out');

    // Single identity surface: exactly one sign-out control in the shell.
    expect(root.querySelectorAll('button[title="Sign out"]').length).toBe(1);
  });

  it('should log the user out and go to /login when Sign out is clicked', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    expect(auth.setToken(makeFakeDashboardToken(), false)).toBe(true);
    expect(auth.isLoggedIn()).toBe(true);

    const signOutButton = (fixture.nativeElement as HTMLElement).querySelector(
      'button.sidebar-signout',
    ) as HTMLButtonElement;

    expect(signOutButton).not.toBeNull();

    signOutButton.click();
    await fixture.whenStable();

    expect(auth.isLoggedIn()).toBe(false);
    expect(navigateSpy).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });
});
