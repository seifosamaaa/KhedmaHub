import { CommonModule, DOCUMENT } from '@angular/common';
import { ChangeDetectorRef, Component, Inject, OnDestroy, OnInit, signal, ViewChild, ElementRef } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { I18nService } from '../../core/i18n/i18n.service';
import { translatedServerError } from '../../core/utils/server-error';
import { environment } from '../../core/config/enviroment';

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * Visible checklist rules (user-facing). The backend also enforces a silent
 * 72-character maximum (bcrypt's safe input limit) but that is NOT shown as a
 * password "requirement" — see docs/reports/PRODUCTION-READINESS-REPORT.md §9.
 */
interface PwRule {
  key: string;
  test: (pw: string) => boolean;
}

const PW_RULES: PwRule[] = [
  { key: 'minLength', test: (pw) => pw.length >= 8 },
  { key: 'uppercase', test: (pw) => /[A-Z]/.test(pw) },
  { key: 'lowercase', test: (pw) => /[a-z]/.test(pw) },
  { key: 'digit', test: (pw) => /[0-9]/.test(pw) },
  { key: 'special', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
  { key: 'noWhitespace', test: (pw) => !/\s/.test(pw) },
];

const OTP_LENGTH = 6;

type Step = 'email' | 'otp' | 'newPassword' | 'done';

@Component({
  selector: 'app-forgot-password-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule],
  templateUrl: './forgot-password-page.component.html',
})
export class ForgotPasswordPageComponent implements OnInit, OnDestroy {
  dir: 'rtl' | 'ltr' = 'ltr';

  step = signal<Step>('email');
  submitting = signal(false);
  verifying = signal(false);
  errorMsg = signal<string | null>(null);
  successMsg = signal<string | null>(null);
  showPassword = signal(false);
  showConfirm = signal(false);

  /** Secure reset authorization (backend-issued after correct OTP). */
  private resetToken: string | null = null;

  /** Resend countdown (seconds), driven by the backend's resend policy. */
  resendIn = signal(0);
  private resendTimer: ReturnType<typeof setInterval> | null = null;

  pwRules = PW_RULES;
  otpLength = OTP_LENGTH;
  otpDigits: string[] = Array(OTP_LENGTH).fill('');
  otpInvalid = signal(false);

  emailForm: FormGroup<{ email: FormControl<string> }>;
  resetForm: FormGroup<{
    password: FormControl<string>;
    confirm: FormControl<string>;
  }>;

  @ViewChild('otpInputs') otpInputs?: ElementRef<HTMLDivElement>;

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private i18n: TranslateService,
    private langStore: I18nService,
    private cdr: ChangeDetectorRef,
    private http: HttpClient,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.emailForm = this.fb.nonNullable.group({
      email: ['', [Validators.required, Validators.email]],
    });
    this.resetForm = this.fb.nonNullable.group(
      {
        password: ['', [Validators.required, Validators.minLength(8)]],
        confirm: ['', [Validators.required]],
      },
      { validators: (g) => (g.value.password === g.value.confirm ? null : { mismatch: true }) }
    );
  }

  ngOnInit(): void {
    const lang = this.langStore.lang();
    void this.applyLanguage(lang);
  }

  ngOnDestroy(): void {
    if (this.resendTimer) clearInterval(this.resendTimer);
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

  toggleLanguage() {
    const current = this.langStore.lang();
    void this.applyLanguage(current === 'ar' ? 'en' : 'ar');
  }

  get email(): string {
    return this.emailForm.controls.email.value.trim().toLowerCase();
  }

  get resetPwCtrl() {
    return this.resetForm.controls.password;
  }
  get resetConfirmCtrl() {
    return this.resetForm.controls.confirm;
  }

  private apiUrl(path: string): string {
    const base = String(environment.apiUrl || '').replace(/\/+$/, '');
    return `${base}/dashboard/auth/${path}`;
  }

  togglePassword() {
    this.showPassword.set(!this.showPassword());
  }
  toggleConfirm() {
    this.showConfirm.set(!this.showConfirm());
  }

  /** Live checklist state for the password rules. */
  ruleState(): { key: string; ok: boolean }[] {
    const pw = this.resetForm.controls.password.value;
    return PW_RULES.map((r) => ({ key: r.key, ok: r.test(pw) }));
  }

  /** All visible rules satisfied. Backend still enforces the 72-byte cap. */
  policySatisfied(): boolean {
    const pw = this.resetForm.controls.password.value;
    return pw.length > 0 && PW_RULES.every((r) => r.test(pw));
  }

  passwordsMatch(): boolean {
    return (
      this.resetForm.controls.confirm.value === this.resetForm.controls.password.value
    );
  }

  private handleErr(err: any, fallbackKey: string): void {
    if (err?.status === 0) {
      this.errorMsg.set(this.i18n.instant('common.forgot.errors.unreachable'));
    } else {
      // Known backend messages map to translated keys; unknown ones get the
      // translated fallback — the raw server message is never shown.
      this.errorMsg.set(translatedServerError(err, this.i18n, fallbackKey));
    }
  }

  private startResendCountdown(seconds: number) {
    if (this.resendTimer) clearInterval(this.resendTimer);
    this.resendIn.set(Math.max(0, Math.floor(seconds)));
    this.resendTimer = setInterval(() => {
      const next = this.resendIn() - 1;
      this.resendIn.set(Math.max(0, next));
      if (next <= 0 && this.resendTimer) {
        clearInterval(this.resendTimer);
        this.resendTimer = null;
      }
    }, 1000);
  }

  // =========================
  // STEP 1 — email
  // =========================
  async submitEmail() {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    const email = this.email;
    if (!isValidEmail(email)) {
      this.emailForm.controls.email.setErrors({ email: true });
      this.emailForm.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    try {
      const res: any = await firstValueFrom(
        this.http.post(this.apiUrl('forgot'), { email })
      );
      // Resend policy comes from the backend (60s); dev OTP hint only in dev.
      this.devOtp.set(res?.devOtp ? String(res.devOtp) : null);
      this.startResendCountdown(Number(res?.resendAfter ?? 60));
      this.otpDigits = Array(OTP_LENGTH).fill('');
      this.step.set('otp');
      setTimeout(() => this.focusDigit(0), 0);
    } catch (err) {
      this.handleErr(err, 'common.forgot.errors.failed');
    } finally {
      this.submitting.set(false);
    }
  }

  devOtp = signal<string | null>(null); // DEV ONLY hint (never present in production)

  // =========================
  // STEP 2 — OTP verification (server-verified)
  // =========================
  /** ngFor trackBy: items are string primitives; identity tracking would
   *  recreate input nodes on every keystroke and corrupt auto-advance. */
  otpTrack(index: number): number {
    return index;
  }

  focusDigit(i: number) {
    const inputs = this.otpInputs?.nativeElement?.querySelectorAll('input');
    inputs?.[Math.max(0, Math.min(OTP_LENGTH - 1, i))]?.focus();
  }

  otpValue(): string {
    return this.otpDigits.join('');
  }

  onDigitInput(i: number, raw: string) {
    this.otpInvalid.set(false);
    const digits = String(raw || '').replace(/\D/g, '');

    if (digits.length > 1) {
      // multi-char input (e.g. autofill): distribute from position i
      this.distributeDigits(digits, i);
      return;
    }

    this.otpDigits[i] = digits;
    if (digits && i < OTP_LENGTH - 1) this.focusDigit(i + 1);
  }

  distributeDigits(digits: string, start = 0) {
    let d = 0;
    for (let i = start; i < OTP_LENGTH && d < digits.length; i++, d++) {
      this.otpDigits[i] = digits[d];
    }
    const filled = Math.min(start + digits.length, OTP_LENGTH);
    this.focusDigit(filled === OTP_LENGTH ? OTP_LENGTH - 1 : filled);
  }

  onDigitKeydown(i: number, event: KeyboardEvent) {
    const key = event.key;

    if (key === 'Backspace') {
      event.preventDefault();
      if (this.otpDigits[i]) {
        this.otpDigits[i] = '';
      } else if (i > 0) {
        this.otpDigits[i - 1] = '';
        this.focusDigit(i - 1);
      }
      return;
    }

    if (key === 'ArrowLeft') {
      event.preventDefault();
      this.focusDigit(i - 1);
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      this.focusDigit(i + 1);
    }
  }

  onOtpPaste(event: ClipboardEvent) {
    event.preventDefault();
    const digits = String(event.clipboardData?.getData('text') || '').replace(/\D/g, '');
    if (!digits) return;
    this.otpInvalid.set(false);
    this.distributeDigits(digits.slice(0, OTP_LENGTH));
  }

  async verifyCode() {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    const code = this.otpValue();

    if (code.length !== OTP_LENGTH) {
      this.otpInvalid.set(true);
      this.errorMsg.set(this.i18n.instant('common.forgot.codeInvalid'));
      return;
    }

    // Server-side verification: an arbitrary code NEVER advances the flow.
    this.verifying.set(true);
    try {
      const res: any = await firstValueFrom(
        this.http.post(this.apiUrl('verify-reset'), { email: this.email, code })
      );
      this.resetToken = String(res?.resetToken || '');
      if (!this.resetToken) {
        this.errorMsg.set(this.i18n.instant('common.forgot.errors.failed'));
        return;
      }
      this.step.set('newPassword');
      setTimeout(() => document.getElementById('fp-newpw')?.focus(), 0);
    } catch (err: any) {
      this.otpInvalid.set(true);
      if (err?.status === 429) {
        const retry = Number(err?.error?.retryAfter || 60);
        this.startResendCountdown(retry);
        this.handleErr(err, 'common.forgot.errors.failed');
      } else {
        this.handleErr(err, 'common.forgot.errors.invalidCode');
        this.otpDigits = Array(OTP_LENGTH).fill('');
        this.focusDigit(0);
      }
    } finally {
      this.verifying.set(false);
    }
  }

  async resendCode() {
    if (this.resendIn() > 0 || this.submitting()) return;
    this.errorMsg.set(null);
    this.submitting.set(true);
    try {
      const res: any = await firstValueFrom(
        this.http.post(this.apiUrl('forgot'), { email: this.email })
      );
      this.devOtp.set(res?.devOtp ? String(res.devOtp) : null);
      this.startResendCountdown(Number(res?.resendAfter ?? 60));
      this.otpDigits = Array(OTP_LENGTH).fill('');
      this.otpInvalid.set(false);
      this.successMsg.set(this.i18n.instant('common.forgot.codeResent'));
      this.focusDigit(0);
    } catch (err: any) {
      if (err?.status === 429) {
        this.startResendCountdown(Number(err?.error?.retryAfter || 60));
      }
      this.handleErr(err, 'common.forgot.errors.failed');
    } finally {
      this.submitting.set(false);
    }
  }

  // =========================
  // STEP 3 — new password
  // =========================
  async submitReset() {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    if (this.resetForm.invalid || !this.passwordsMatch() || !this.policySatisfied()) {
      this.resetForm.markAllAsTouched();
      if (!this.passwordsMatch()) {
        this.errorMsg.set(this.i18n.instant('common.forgot.errors.mismatch'));
      }
      return;
    }
    if (!this.resetToken) {
      // Defensive: no server-issued authorization — go back to verification.
      this.step.set('otp');
      this.errorMsg.set(this.i18n.instant('common.forgot.errors.notVerified'));
      return;
    }
    this.submitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(this.apiUrl('reset'), {
          email: this.email,
          resetToken: this.resetToken,
          password: this.resetForm.controls.password.value,
        })
      );
      this.resetToken = null; // single-use — never reuse
      this.step.set('done');
      this.successMsg.set(this.i18n.instant('common.forgot.success'));
    } catch (err: any) {
      if (err?.status === 400 && /authorization|resetToken/i.test(err?.error?.message || '')) {
        // Authorization expired/invalid → restart from the code step.
        this.resetToken = null;
        this.step.set('otp');
        this.errorMsg.set(this.i18n.instant('common.forgot.errors.invalidCode'));
      } else {
        this.handleErr(err, 'common.forgot.errors.failed');
      }
    } finally {
      this.submitting.set(false);
    }
  }

  goBackToLogin() {
    this.router.navigateByUrl('/login');
  }
}
