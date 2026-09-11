import { CommonModule, DOCUMENT } from '@angular/common';
import { ChangeDetectorRef, Component, Inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { AuthService } from '../../core/auth/auth';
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
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './login-page.component.html',
})
export class LoginPageComponent implements OnInit {
  dir: 'rtl' | 'ltr' = 'rtl';

  showPassword = signal(false);
  submitting = signal(false);
  errorMsg = signal<string | null>(null);

  form: LoginForm;

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private route: ActivatedRoute,
    private i18n: TranslateService,
    private cdr: ChangeDetectorRef,
    private http: HttpClient,
    private auth: AuthService,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.form = this.fb.nonNullable.group({
      email: this.fb.nonNullable.control('', [Validators.required, Validators.email]),
      password: this.fb.nonNullable.control('', [Validators.required, Validators.minLength(6)]),
      remember: this.fb.nonNullable.control(true),
    });
  }

  ngOnInit(): void {
    const saved = localStorage.getItem('eldakrory.lang');
    const lang: 'ar' | 'en' = saved === 'en' ? 'en' : 'ar';
    void this.applyLanguage(lang);

    // ✅ لو already logged in -> ارجع لنفس returnUrl لو موجود
    if (this.auth.isLoggedIn()) {
      const returnUrl = this.getSafeReturnUrl();
      this.router.navigateByUrl(returnUrl, { replaceUrl: true });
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

  t(ar: string, en: string): string {
    return this.isRtl() ? ar : en;
  }

  togglePassword() {
    this.showPassword.set(!this.showPassword());
  }

  toggleLanguage() {
    const current: 'ar' | 'en' = localStorage.getItem('eldakrory.lang') === 'en' ? 'en' : 'ar';
    const next: 'ar' | 'en' = current === 'ar' ? 'en' : 'ar';
    void this.applyLanguage(next);
  }

  private async applyLanguage(lang: 'ar' | 'en') {
    localStorage.setItem('eldakrory.lang', lang);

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
      this.errorMsg.set(this.t('من فضلك أدخل بريد إلكتروني صحيح.', 'Please enter a valid email.'));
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
        this.errorMsg.set(this.t('لم يتم استلام Token من السيرفر.', 'No token received from server.'));
        return;
      }

      const ok = this.auth.setToken(token, remember);

      if (!ok) {
        this.errorMsg.set(
          this.t(
            'تم استلام Token لكن بدون role (admin/user). لازم حساب الـ Dashboard يكون له role داخل الـ JWT.',
            'Token received but missing role (admin/user). Dashboard JWT must include role.'
          )
        );
        // ✅ يساعدك تشوف payload بسرعة في console
        try {
          const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          console.log('JWT payload:', payload);
        } catch {}
        return;
      }

      // ✅ ارجع لنفس الصفحة اللي كنت رايحها (مثلاً /users)
      const returnUrl = this.getSafeReturnUrl();
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } catch (err: any) {
      // ✅ اعرض رسالة السيرفر لو موجودة
      const serverMsg = err?.error?.message;
      if (serverMsg) {
        this.errorMsg.set(String(serverMsg));
      } else if (err?.status === 401) {
        this.errorMsg.set(this.t('بيانات الدخول غير صحيحة.', 'Invalid credentials.'));
      } else if (err?.status === 0) {
        this.errorMsg.set(this.t('السيرفر غير متاح (اتأكد إن backend شغال على 4000).', 'Server is unreachable.'));
      } else {
        this.errorMsg.set(this.t('فشل تسجيل الدخول.', 'Login failed.'));
      }
    } finally {
      this.submitting.set(false);
    }
  }

  get emailCtrl() {
    return this.form.controls.email;
  }
  get passwordCtrl() {
    return this.form.controls.password;
  }
}
