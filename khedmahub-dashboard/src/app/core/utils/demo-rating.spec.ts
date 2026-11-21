import { adminRatingValue, resolveProviderRating } from './demo-rating';

describe('resolveProviderRating', () => {
  it('keeps the genuine aggregate authoritative when an admin override exists', () => {
    const result = resolveProviderRating(
      { id: 1, ratingAvg: 4.3, ratingCount: 9, adminRatingOverride: 4.7 },
      true
    );

    expect(result).toEqual({ ratingAvg: 4.3, ratingCount: 9, source: 'review', isDemo: false });
  });

  it('exposes the admin override separately without changing review data', () => {
    expect(
      adminRatingValue({ id: 1, ratingAvg: 4.3, ratingCount: 9, adminRatingOverride: 4.7 })
    ).toBe(4.7);
    expect(adminRatingValue({ id: 1, ratingAvg: 4.3, ratingCount: 9 })).toBeNull();
  });

  it('uses the admin override as a fallback only when no genuine reviews exist', () => {
    const result = resolveProviderRating(
      { id: 2, ratingAvg: 0, ratingCount: 0, adminRatingOverride: 4.5 },
      true
    );

    expect(result).toEqual({ ratingAvg: 4.5, ratingCount: 0, source: 'admin', isDemo: false });
  });

  it('preserves an explicit zero override as data, not as no-override', () => {
    const result = resolveProviderRating({ id: 2, adminRatingOverride: 0 }, false);

    expect(result).toEqual({ ratingAvg: 0, ratingCount: 0, source: 'admin', isDemo: false });
    expect(adminRatingValue({ id: 2, adminRatingOverride: 0 })).toBe(0);
  });

  it('uses the genuine aggregate when no override exists', () => {
    const result = resolveProviderRating({ id: 1, ratingAvg: 4.3, ratingCount: 9 }, true);

    expect(result).toEqual({ ratingAvg: 4.3, ratingCount: 9, source: 'review', isDemo: false });
  });

  it('never fabricates a demo rating', () => {
    const result = resolveProviderRating({ id: 3, ratingAvg: 0, ratingCount: 0 }, true);

    expect(result).toEqual({ ratingAvg: 0, ratingCount: 0, source: 'none', isDemo: false });
  });

  it('ignores incomplete genuine aggregates', () => {
    const countOnly = resolveProviderRating({ id: 2, ratingAvg: 0, ratingCount: 12 }, false);
    const avgOnly = resolveProviderRating({ id: 2, ratingAvg: 4.5, ratingCount: 0 }, false);

    expect(countOnly.source).toBe('none');
    expect(avgOnly.source).toBe('none');
  });

  it('rejects out-of-range overrides', () => {
    const withoutReviews = resolveProviderRating({ id: 5, adminRatingOverride: 9 }, false);
    const withReviews = resolveProviderRating(
      { id: 5, ratingAvg: 4.1, ratingCount: 2, adminRatingOverride: 9 },
      false
    );

    expect(withoutReviews.source).toBe('none');
    expect(adminRatingValue({ id: 5, adminRatingOverride: 9 })).toBeNull();
    expect(withReviews.source).toBe('review');
  });
});
