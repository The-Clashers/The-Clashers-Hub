import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS_VERSION } from './terms';
import {
  buildEmailRedirectUrl,
  buildProfileInsert,
  clearPendingSignup,
  friendlyAuthMessage,
  hasErrors,
  parseAuthRedirectError,
  pendingSignupKey,
  readPendingSignup,
  stashPendingSignup,
  validateDisplayName,
  validateEmail,
  validateOtp,
  validatePassword,
  validateSignIn,
  validateSignUp,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  PASSWORD_MIN_LENGTH,
  type PendingSignup,
} from './auth';

// Table-driven unit tests for the auth helpers (NFR-07). Pure functions, no
// Supabase, no DOM: the consent gate, the profile row shape, and the
// pending-signup stash all verify here so the AuthProvider only has to wire
// them to the SDK.

describe('validateEmail', () => {
  const cases: Array<[string, string | null]> = [
    ['', 'Email is required.'],
    ['notanemail', 'Enter a valid email address.'],
    ['a@b', 'Enter a valid email address.'],
    ['  a@b.com  ', null],
    ['player@clan.example.com', null],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
      expect(validateEmail(input)).toBe(expected);
    });
  }
});

describe('validatePassword', () => {
  it('rejects an empty password', () => {
    expect(validatePassword('')).toBe('Password is required.');
  });
  it(`rejects a password shorter than ${PASSWORD_MIN_LENGTH}`, () => {
    expect(validatePassword('short1')).toBe(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    );
  });
  it('accepts a password at the minimum length', () => {
    expect(validatePassword('12345678')).toBeNull();
  });
});

describe('validateDisplayName', () => {
  it(`rejects a name shorter than ${DISPLAY_NAME_MIN}`, () => {
    expect(validateDisplayName('a')).toBe(
      'Display name must be at least 2 characters.',
    );
  });
  it(`rejects a name longer than ${DISPLAY_NAME_MAX}`, () => {
    expect(validateDisplayName('x'.repeat(DISPLAY_NAME_MAX + 1))).toBe(
      'Display name must be 32 characters or fewer.',
    );
  });
  it('accepts a name in range and trims for the check', () => {
    expect(validateDisplayName('  Kent  ')).toBeNull();
  });
});

describe('validateSignUp (consent gate, AC-12)', () => {
  const base = {
    email: 'kent@example.com',
    password: 'securepass',
    displayName: 'Kent',
  };

  it('blocks sign-up when the terms checkbox is unchecked', () => {
    const errors = validateSignUp({ ...base, termsAccepted: false });
    expect(errors.terms).toBeDefined();
    expect(hasErrors(errors)).toBe(true);
  });

  it('passes with no errors when everything is valid and terms are accepted', () => {
    const errors = validateSignUp({ ...base, termsAccepted: true });
    expect(errors.terms).toBeUndefined();
    expect(hasErrors(errors)).toBe(false);
  });

  it('collects every field error at once', () => {
    const errors = validateSignUp({
      email: 'bad',
      password: '1',
      displayName: 'x',
      termsAccepted: false,
    });
    expect(Object.keys(errors).sort()).toEqual(
      ['displayName', 'email', 'password', 'terms'],
    );
  });
});

describe('validateSignIn', () => {
  it('does not require the terms field', () => {
    const errors = validateSignIn({ email: 'kent@example.com', password: 'securepass' });
    expect(errors.terms).toBeUndefined();
    expect(hasErrors(errors)).toBe(false);
  });
  it('still validates email and password', () => {
    const errors = validateSignIn({ email: '', password: '' });
    expect(errors.email).toBeDefined();
    expect(errors.password).toBeDefined();
  });
});

describe('friendlyAuthMessage', () => {
  const cases: Array<[string, string]> = [
    ['User already registered', 'An account with that email already exists. Try signing in instead.'],
    ['Invalid login credentials', 'That email or password is incorrect.'],
    ['Email not confirmed', 'Please confirm your email before signing in.'],
    ['For security purposes, you can only request this after 30 seconds', 'Too many attempts. Please wait a moment and try again.'],
    ['Unable to validate email address: invalid format', 'Enter a valid email address.'],
    ['Some unmapped upstream error', 'Some unmapped upstream error'],
  ];
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
      expect(friendlyAuthMessage(input)).toBe(expected);
    });
  }
});

describe('buildProfileInsert (AC-12)', () => {
  it('builds the profile row with the current terms version and a consent timestamp', () => {
    const now = new Date('2026-12-08T09:00:00.000Z');
    const row = buildProfileInsert({
      userId: '00000000-0000-0000-0000-000000000001',
      displayName: '  Kent  ',
      now,
    });
    expect(row).toEqual({
      user_id: '00000000-0000-0000-0000-000000000001',
      display_name: 'Kent',
      terms_accepted_at: '2026-12-08T09:00:00.000Z',
      terms_version: CURRENT_TERMS_VERSION,
    });
  });

  it('honors an explicit terms version and defaults the timestamp to now', () => {
    const row = buildProfileInsert({
      userId: '00000000-0000-0000-0000-000000000002',
      displayName: 'Player',
      termsVersion: '2027-01-v2',
    });
    expect(row.terms_version).toBe('2027-01-v2');
    expect(row.terms_accepted_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

// A tiny in-memory Storage double for the pending-signup round-trip. The real
// path guards for the absence of window.localStorage; here we pass the double
// explicitly so the test runs in the node vitest environment.
function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

describe('pending sign-up stash', () => {
  it('keys by lowercased trimmed email', () => {
    expect(pendingSignupKey('  Kent@Example.COM  ')).toBe('tch.pendingSignup.kent@example.com');
  });

  it('round-trips a pending record and clears it', () => {
    const storage = memoryStorage();
    const record: PendingSignup = {
      email: 'kent@example.com',
      displayName: 'Kent',
      termsAcceptedAt: '2026-12-08T09:00:00.000Z',
      termsVersion: CURRENT_TERMS_VERSION,
    };
    stashPendingSignup(record, storage);
    expect(readPendingSignup('KENT@example.com', storage)).toEqual(record);
    clearPendingSignup('kent@example.com', storage);
    expect(readPendingSignup('kent@example.com', storage)).toBeNull();
  });

  it('returns null for a missing or malformed entry', () => {
    const storage = memoryStorage();
    expect(readPendingSignup('nobody@example.com', storage)).toBeNull();
    storage.setItem(pendingSignupKey('bad@example.com'), '{not json');
    expect(readPendingSignup('bad@example.com', storage)).toBeNull();
  });
});

describe('email redirect and OTP helpers', () => {
  it('builds the /auth redirect URL from origin', () => {
    expect(buildEmailRedirectUrl('http://localhost:5173/')).toBe('http://localhost:5173/auth');
    expect(buildEmailRedirectUrl('https://clashers.example.com')).toBe('https://clashers.example.com/auth');
  });

  it('validates 6-digit OTP codes', () => {
    expect(validateOtp('')).toBe('Verification code is required.');
    expect(validateOtp('12345')).toBe('Enter the 6-digit code from your email.');
    expect(validateOtp('12ab56')).toBe('Enter the 6-digit code from your email.');
    expect(validateOtp(' 123456 ')).toBeNull();
  });

  it('parses Supabase redirect errors from hash or query', () => {
    expect(parseAuthRedirectError('')).toBeNull();
    expect(
      parseAuthRedirectError(
        '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=',
      ),
    ).toBe(
      'That confirmation link or code is invalid or has expired. Request a new email or enter your 6-digit code.',
    );
    expect(parseAuthRedirectError('', '?error_description=Something+went+wrong')).toBe(
      'Something went wrong',
    );
  });
});
