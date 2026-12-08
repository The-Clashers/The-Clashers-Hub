import { CURRENT_TERMS_VERSION } from './terms';

// Auth form validation and the profile-row builder for Supabase Auth sign-up
// (FR-20, SR-23, AC-12). Pure functions so the consent gate and the profile
// shape are unit-testable without a Supabase project, the SDK, or a DOM. The
// AuthProvider composes these with the Supabase client; nothing here imports
// React or the network.

export const PASSWORD_MIN_LENGTH = 8;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 32; // matches the profiles check constraint

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  termsAccepted: boolean;
}

export interface SignInInput {
  email: string;
  password: string;
}

export type AuthFieldErrors = Partial<
  Record<'email' | 'password' | 'displayName' | 'terms', string>
>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | null {
  const value = email.trim();
  if (!value) return 'Email is required.';
  if (!EMAIL_RE.test(value)) return 'Enter a valid email address.';
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  return null;
}

export function validateDisplayName(name: string): string | null {
  const value = name.trim();
  if (value.length < DISPLAY_NAME_MIN) {
    return 'Display name must be at least 2 characters.';
  }
  if (value.length > DISPLAY_NAME_MAX) {
    return 'Display name must be 32 characters or fewer.';
  }
  return null;
}

/** Sign-up validation, including the mandatory Terms & Data Privacy consent
 *  gate (AC-12): the terms error is set when the checkbox is unchecked, so the
 *  submit path cannot run without consent recorded. */
export function validateSignUp(input: SignUpInput): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const email = validateEmail(input.email);
  if (email) errors.email = email;
  const password = validatePassword(input.password);
  if (password) errors.password = password;
  const displayName = validateDisplayName(input.displayName);
  if (displayName) errors.displayName = displayName;
  if (!input.termsAccepted) {
    errors.terms = 'You must accept the Terms & Data Privacy notice to create an account.';
  }
  return errors;
}

export function validateSignIn(input: SignInInput): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const email = validateEmail(input.email);
  if (email) errors.email = email;
  const password = validatePassword(input.password);
  if (password) errors.password = password;
  return errors;
}

export function hasErrors(errors: AuthFieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** Maps the raw Supabase Auth error message to a friendlier line for the
 *  form. Unknown messages pass through unchanged so no information is lost;
 *  only the common, recognizable ones are reworded. Pure so it is testable. */
export function friendlyAuthMessage(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('already registered')) {
    return 'An account with that email already exists. Try signing in instead.';
  }
  if (m.includes('invalid login credentials')) {
    return 'That email or password is incorrect.';
  }
  if (m.includes('email not confirmed')) {
    return 'Please confirm your email before signing in.';
  }
  if (
    m.includes('otp_expired') ||
    m.includes('invalid or has expired') ||
    m.includes('token has expired')
  ) {
    return 'That confirmation link or code is invalid or has expired. Request a new email or enter your 6-digit code.';
  }
  if (m.includes('rate limit') || m.includes('for security purposes')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (m.includes('unable to validate email')) {
    return 'Enter a valid email address.';
  }
  return message;
}

export function validateOtp(code: string): string | null {
  const value = code.trim();
  if (!value) return 'Verification code is required.';
  if (!/^\d{6}$/.test(value)) return 'Enter the 6-digit code from your email.';
  return null;
}

export function buildEmailRedirectUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/auth`;
}

/** Extracts a user-facing error from a Supabase Auth redirect URL (hash or query). */
export function parseAuthRedirectError(hash: string, search = ''): string | null {
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(search.replace(/^\?/, ''));
  const code = hashParams.get('error_code') ?? searchParams.get('error_code') ?? '';
  const desc =
    hashParams.get('error_description') ?? searchParams.get('error_description') ?? '';
  const err = hashParams.get('error') ?? searchParams.get('error') ?? '';
  if (!code && !desc && !err) return null;
  if (code) {
    const mapped = friendlyAuthMessage(code);
    if (mapped !== code) return mapped;
  }
  if (desc) return friendlyAuthMessage(desc);
  return friendlyAuthMessage(err);
}

// The profile row inserted into public.profiles on sign-up (AC-12). The RLS
// policy "Users manage own profile" lets the freshly signed-in user insert
// their own row; display_name honors the 2..32 check constraint,
// terms_accepted_at is the consent timestamp, and terms_version is this
// build's current notice version (src/lib/terms.ts).
export interface ProfileInsert {
  user_id: string;
  display_name: string;
  terms_accepted_at: string;
  terms_version: string;
}

export function buildProfileInsert(params: {
  userId: string;
  displayName: string;
  termsVersion?: string;
  now?: Date;
}): ProfileInsert {
  return {
    user_id: params.userId,
    display_name: params.displayName.trim(),
    terms_accepted_at: (params.now ?? new Date()).toISOString(),
    terms_version: params.termsVersion ?? CURRENT_TERMS_VERSION,
  };
}

// Pending sign-up stash for Supabase projects with email confirmation on.
// When signUp does not return a session (the user must confirm their email
// first), the consent and display name are stashed in localStorage keyed by
// email so the profile row can be created on the first real sign-in. Mirrors
// the ThemeProvider's guarded localStorage pattern: every call guards for the
// absence of window.localStorage (SSR / private mode) and swallows the throw
// the quota or privacy mode raises, so a stashed signup is a best-effort
// convenience, never a crash.

export interface PendingSignup {
  email: string;
  displayName: string;
  termsAcceptedAt: string;
  termsVersion: string;
}

const PENDING_KEY_PREFIX = 'tch.pendingSignup.';

export function pendingSignupKey(email: string): string {
  return PENDING_KEY_PREFIX + email.trim().toLowerCase();
}

function resolveStorage(override?: Storage): Storage | null {
  if (override) return override;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function stashPendingSignup(record: PendingSignup, storage?: Storage): void {
  const s = resolveStorage(storage);
  if (!s) return;
  try {
    s.setItem(pendingSignupKey(record.email), JSON.stringify(record));
  } catch {
    // quota or private mode; the profile can be completed by hand later.
  }
}

export function readPendingSignup(email: string, storage?: Storage): PendingSignup | null {
  const s = resolveStorage(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(pendingSignupKey(email));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingSignup>;
    if (
      typeof parsed.email === 'string' &&
      typeof parsed.displayName === 'string' &&
      typeof parsed.termsAcceptedAt === 'string' &&
      typeof parsed.termsVersion === 'string'
    ) {
      return {
        email: parsed.email,
        displayName: parsed.displayName,
        termsAcceptedAt: parsed.termsAcceptedAt,
        termsVersion: parsed.termsVersion,
      };
    }
  } catch {
    // ignore a malformed or truncated entry.
  }
  return null;
}

export function clearPendingSignup(email: string, storage?: Storage): void {
  const s = resolveStorage(storage);
  if (!s) return;
  try {
    s.removeItem(pendingSignupKey(email));
  } catch {
    // ignore.
  }
}
