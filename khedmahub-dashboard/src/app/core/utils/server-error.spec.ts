import { translatedServerError, serverErrorMessage } from './server-error';

/** Minimal TranslateService stub backed by a fixed dictionary. */
function fakeTranslate(dict: Record<string, string>) {
  return {
    instant: (key: string): string => (key in dict ? dict[key] : key),
  } as any;
}

const EN: Record<string, string> = {
  'common.errors.requestFailed': 'Request failed.',
  'common.errors.tooManyRequests': 'Too many attempts. Please wait a moment and try again.',
  'common.login.errors.invalidCredentials': 'Invalid credentials.',
  'common.login.errors.required': 'Please enter your email and password.',
  'common.login.errors.failed': 'Login failed.',
  'common.forgot.errors.invalidCode': 'The code is invalid or expired.',
  'common.forgot.errors.failed': 'Operation failed. Try again.',
};

describe('translatedServerError', () => {
  it('maps known backend messages to translated keys', () => {
    const t = fakeTranslate(EN);

    expect(
      translatedServerError({ status: 401, error: { message: 'Invalid credentials' } }, t, 'common.login.errors.failed')
    ).toBe('Invalid credentials.');
    expect(
      translatedServerError({ status: 400, error: { message: 'email and password are required' } }, t, 'common.login.errors.failed')
    ).toBe('Please enter your email and password.');
    expect(
      translatedServerError({ status: 400, error: { message: 'Invalid or expired verification code' } }, t, 'common.forgot.errors.failed')
    ).toBe('The code is invalid or expired.');
  });

  it('maps HTTP 429 to the translated too-many-attempts key', () => {
    const t = fakeTranslate(EN);
    expect(translatedServerError({ status: 429, error: { message: 'Too many attempts, please try again later.' } }, t)).toBe(
      'Too many attempts. Please wait a moment and try again.'
    );
  });

  it('never surfaces unknown raw server messages — falls back to the translated generic key', () => {
    const t = fakeTranslate(EN);
    const raw = { status: 500, error: { message: 'SequelizeConnectionError: ECONNREFUSED 127.0.0.1:3306' } };
    expect(translatedServerError(raw, t)).toBe('Request failed.');
    expect(translatedServerError(raw, t, 'common.login.errors.failed')).toBe('Login failed.');
  });

  it('handles errors without any server message', () => {
    const t = fakeTranslate(EN);
    expect(translatedServerError(new Error('boom'), t)).toBe('Request failed.');
    expect(translatedServerError(null, t)).toBe('Request failed.');
  });

  it('falls back to English text if the translation key itself is missing', () => {
    const t = fakeTranslate({});
    expect(translatedServerError({ status: 500 }, t, 'common.errors.requestFailed')).toBe('Request failed.');
  });
});

describe('serverErrorMessage (existing behavior)', () => {
  it('returns the raw server message when present (non-auth paths)', () => {
    const t = fakeTranslate(EN);
    expect(serverErrorMessage({ status: 409, error: { message: 'Phone already exists' } }, t)).toBe('Phone already exists');
  });

  it('falls back to the translated key when there is no server message', () => {
    const t = fakeTranslate(EN);
    expect(serverErrorMessage({ status: 0 }, t)).toBe('Request failed.');
  });
});
