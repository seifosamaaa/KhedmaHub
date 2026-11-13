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
