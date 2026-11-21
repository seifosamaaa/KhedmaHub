/**
 * Provider rating resolution.
 *
 * Ratings are never fabricated in the Dashboard. The display precedence is:
 *   1. the genuine review aggregate stored on the provider;
 *   2. an explicit admin-managed override (`adminRatingOverride`) only as a
 *      fallback when no genuine reviews exist;
 *   3. unrated.
 *
 * An override is always independent data. When genuine reviews exist it is
 * shown separately in the Providers management UI and never replaces the
 * customer rating. `provider_reviews` are never created, edited, or derived
 * from these values. The deprecated `demoEnabled` argument is kept only so
 * existing callers do not break; it no longer changes the result.
 */
export type ResolvedRatingSource = 'review' | 'admin' | 'none';

export type ProviderRatingInput = {
  id?: number | string;
  ratingAvg?: number | null;
  ratingCount?: number | null;
  adminRatingOverride?: number | string | null;
};

export type ResolvedRating = {
  ratingAvg: number;
  ratingCount: number;
  source: ResolvedRatingSource;
  /** Kept as a constant false for template compatibility with older code. */
  isDemo: false;
};

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function validRating(value: unknown): number | null {
  const n = finiteNumber(value);
  if (n === null || n < 0 || n > 5) return null;
  return n;
}

/** Returns a valid admin override independently of review data. Null means none. */
export function adminRatingValue(provider: ProviderRatingInput): number | null {
  return validRating(provider?.adminRatingOverride);
}

/** Returns a complete genuine aggregate, or null when no genuine reviews exist. */
export function genuineReviewAggregate(
  provider: ProviderRatingInput
): { ratingAvg: number; ratingCount: number } | null {
  const avg = finiteNumber(provider?.ratingAvg);
  const count = finiteNumber(provider?.ratingCount);

  if (avg !== null && avg > 0 && count !== null && count > 0) {
    return { ratingAvg: avg, ratingCount: count };
  }
  return null;
}

export function resolveProviderRating(
  provider: ProviderRatingInput,
  _demoEnabled = false
): ResolvedRating {
  const reviews = genuineReviewAggregate(provider);
  if (reviews) {
    return { ...reviews, source: 'review', isDemo: false };
  }

  const override = adminRatingValue(provider);
  if (override !== null) {
    return { ratingAvg: override, ratingCount: 0, source: 'admin', isDemo: false };
  }

  return { ratingAvg: 0, ratingCount: 0, source: 'none', isDemo: false };
}
