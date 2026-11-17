import { CommonModule, DOCUMENT } from '@angular/common';
import { ChangeDetectorRef, Component, Inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { AuthService } from '../../core/auth/auth';
import { I18nService } from '../../core/i18n/i18n.service';
import { environment } from '../../core/config/enviroment';

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

type LoginForm = FormGroup<{
  email: FormControl<string>;
  password: FormControl<string>;
  remember: FormControl<boolean>;
}>;

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule],
  templateUrl: './login-page.component.html',
})
export class LoginPageComponent implements OnInit {
  dir: 'rtl' | 'ltr' = 'rtl';

  showPassword = signal(false);
  submitting = signal(false);
  errorMsg = signal<string | null>(null);

  /** Public demo credentials (fetched from the backend; hidden when unset). */
  demo = signal<{ email: string; password: string } | null>(null);
  copied = signal<'email' | 'password' | ''>('');

  form: LoginForm;

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private i18n: TranslateService,
    private cdr: ChangeDetectorRef,
    private http: HttpClient,
    private auth: AuthService,
    private langStore: I18nService,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.form = this.fb.nonNullable.group({
      email: this.fb.nonNullable.control('', [Validators.required, Validators.email]),
      password: this.fb.nonNullable.control('', [Validators.required, Validators.minLength(6)]),
      remember: this.fb.nonNullable.control(true),
    });
  }

  ngOnInit(): void {
    const lang = this.langStore.lang();
    void this.applyLanguage(lang);

    // ✅ لو already logged in -> ارجع لنفس returnUrl لو موجود
    if (this.auth.isLoggedIn()) {
      const returnUrl = this.getSafeReturnUrl();
      this.router.navigateByUrl(returnUrl, { replaceUrl: true });
      return;
    }

    // Best-effort: fetch the public demo credentials for the login card.
    // Hidden entirely when the deployment has no demo account configured.
    void this.loadDemoInfo();
  }

  private loadDemoInfo(): void {
    const base = String(environment.apiUrl || '').replace(/\/+$/, '');
    const url = base.endsWith('/api')
      ? `${base}/dashboard/demo/info`
      : `${base}/api/dashboard/demo/info`;
    this.http
      .get<{ enabled: boolean; email?: string; password?: string }>(url, {
        headers: new HttpHeaders({ Accept: 'application/json' }),
      })
      .subscribe({
        next: (info) => {
          if (info?.enabled && info.email && info.password) {
            this.demo.set({ email: String(info.email), password: String(info.password) });
          }
        },
        error: () => {
          /* no demo info -> keep the box hidden */
        },
      });
  }

  async copyDemo(kind: 'email' | 'password'): Promise<void> {
    const demo = this.demo();
    if (!demo) return;
    const value = kind === 'email' ? demo.email : demo.password;
    try {
      await navigator.clipboard.writeText(value);
      this.copied.set(kind);
      setTimeout(() => this.copied.set(''), 1600);
    } catch {
      /* clipboard unavailable */
    }
  }

  private getSafeReturnUrl(): string {
    const raw = String(this.route.snapshot.queryParamMap.get('returnUrl') || '').trim();
    // منع open redirect
    if (raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login')) return raw;
    return '/dashboard';
  }

  private authLoginUrl(): string {
    const base = String(environment.apiUrl || '').replace(/\/+$/, '');

    if (base.endsWith('/api')) return `${base}/dashboard/auth/login`;
    if (base.endsWith('/api/dashboard/auth')) return `${base}/login`;

    return `${base}/dashboard/auth/login`;
  }

  isRtl(): boolean {
    return this.dir === 'rtl';
  }

  togglePassword() {
    this.showPassword.set(!this.showPassword());
  }

  toggleLanguage() {
    const current = this.langStore.lang();
    const next: 'ar' | 'en' = current === 'ar' ? 'en' : 'ar';
    void this.applyLanguage(next);
  }

  private async applyLanguage(lang: 'ar' | 'en') {
    this.langStore.set(lang);

    const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';
    this.dir = dir;

    this.document.documentElement.lang = lang;
    this.document.documentElement.dir = dir;
    this.document.body.dir = dir;

    try {
      if (!this.i18n.getDefaultLang?.()) this.i18n.setDefaultLang('ar');
      await firstValueFrom(this.i18n.use(lang));
    } catch {}

    this.cdr.detectChanges();
  }

  async submit() {
    this.errorMsg.set(null);

    const email = this.form.controls.email.value.trim().toLowerCase();
    const password = this.form.controls.password.value;
    const remember = this.form.controls.remember.value;

    if (!email || !isValidEmail(email)) {
      this.form.controls.email.setErrors({ email: true });
    }

    if (this.form.invalid || !isValidEmail(email)) {
      this.form.markAllAsTouched();
      this.errorMsg.set(this.i18n.instant('common.login.emailInvalid'));
      return;
    }

    this.submitting.set(true);

    try {
      // ✅ امسح أي توكن قديم قبل تسجيل الدخول
      this.auth.clearToken(true);

      const headers = new HttpHeaders({ Accept: 'application/json' });

      const res = await firstValueFrom(
        this.http.post<{ token: string; admin?: any }>(
          this.authLoginUrl(),
          { email, password },
          { headers }
        )
      );

      const token = String(res?.token || '').trim();
      if (!token) {
        this.errorMsg.set(this.i18n.instant('common.login.errors.failed'));
        return;
      }

      const ok = this.auth.setToken(token, remember);

      if (!ok) {
        this.errorMsg.set(
          this.i18n.instant('common.login.errors.failed')
        );
        return;
      }

      // ✅ ارجع لنفس الصفحة اللي كنت رايحها (مثلاً /users)
      const returnUrl = this.getSafeReturnUrl();
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } catch (err: any) {
      // Known auth failures (invalid credentials) are localized; the backend's
      // own message is only surfaced for unexpected server-side errors.
      if (err?.status === 401) {
        this.errorMsg.set(this.i18n.instant('common.login.errors.invalidCredentials'));
      } else if (err?.status === 0) {
        this.errorMsg.set(this.i18n.instant('common.login.errors.unreachable'));
      } else {
        const serverMsg = err?.error?.message;
        if (serverMsg) {
          this.errorMsg.set(String(serverMsg));
        } else {
          this.errorMsg.set(this.i18n.instant('common.login.errors.failed'));
        }
      }
    } finally {
      this.submitting.set(false);
    }
  }

  get emailCtrl() {
    return this.form.controls.email;
  }

  goToForgotPassword() {
    this.router.navigateByUrl('/forgot-password');
  }  get passwordCtrl() {
    return this.form.controls.password;
  }
}
