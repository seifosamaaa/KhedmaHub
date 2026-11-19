import type { TranslateService } from '@ngx-translate/core';

/**
 * Shared server-error → user-message resolver.
 *
 * Replaces the previously duplicated `readErr()` implementations (7 copies
 * with 3 divergent behaviors). Behavior-preserving:
 *  - server-provided `err.error.message` / `err.message` wins verbatim;
 *  - otherwise the fallback i18n key is translated;
 *  - `translateKeys: true` additionally translates server messages that look
 *    like i18n keys (used by the Clients page, which receives keys).
 */
/**
 * Backend message → i18n key map (exact match after trimming).
 *
 * The backend sends human-readable English messages; surfacing them verbatim
 * would show English text to Arabic users. Only messages with a stable, known
 * wording are mapped here; anything unknown falls back to the caller's
 * translated fallback key (never raw server details).
 */
const KNOWN_SERVER_MESSAGES: Record<string, string> = {
  'Invalid credentials': 'common.login.errors.invalidCredentials',
  'email and password are required': 'common.login.errors.required',
  'Too many attempts, please try again later.': 'common.errors.tooManyRequests',
  'Too many requests, please try again later.': 'common.errors.tooManyRequests',
  'Invalid or expired verification code': 'common.forgot.errors.invalidCode',
};

/**
 * Strict server-error → user-message resolver for user-facing paths where the
 * raw server message must NEVER be shown (e.g. login/forgot flows).
 *
 *  - exact-known backend messages are mapped to translated keys;
 *  - HTTP 429 (rate limiting) maps to a translated "too many attempts" key;
 *  - everything else falls back to the translated fallback key.
 */
export function translatedServerError(
  err: unknown,
  translate: TranslateService,
  fallbackKey = 'common.errors.requestFailed'
): string {
  const e = err as any;
  const raw = typeof e?.error?.message === 'string' ? e.error.message.trim() : '';

  if (raw && KNOWN_SERVER_MESSAGES[raw]) {
    const key = KNOWN_SERVER_MESSAGES[raw];
    const translated = translate.instant(key);
    if (typeof translated === 'string' && translated && translated !== key) {
      return translated;
    }
  }

  if (e?.status === 429) {
    const translated = translate.instant('common.errors.tooManyRequests');
    if (typeof translated === 'string' && translated && translated !== 'common.errors.tooManyRequests') {
      return translated;
    }
  }

  const fallback = translate.instant(fallbackKey);
  return typeof fallback === 'string' && fallback && fallback !== fallbackKey
    ? fallback
    : 'Request failed.';
}

export function serverErrorMessage(
  err: unknown,
  translate: TranslateService,
  fallbackKey = 'common.errors.requestFailed',
  opts: { translateKeys?: boolean } = {}
): string {
  const e = err as any;
  const raw = e?.error?.message ?? e?.message;

  if (typeof raw === 'string' && raw.trim()) {
    if (opts.translateKeys) {
      const translated = translate.instant(raw);
      return translated !== raw ? translated : raw;
    }
    return raw;
  }

  const fallback = translate.instant(fallbackKey);
  return typeof fallback === 'string' && fallback && fallback !== fallbackKey
    ? fallback
    : 'Request failed.';
}
