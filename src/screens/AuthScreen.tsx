import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocation, useNavigate } from 'react-router';
import { useTheme, createBaseStyles } from '../theme';
import { useAuth } from '../auth';
import { usePageMeta } from '../lib/page-meta';
import PillButton from '../components/PillButton';
import {
  hasErrors,
  parseAuthRedirectError,
  validateEmail,
  validateOtp,
  validateSignIn,
  validateSignUp,
  type AuthFieldErrors,
} from '../lib/auth';
import { CURRENT_TERMS_VERSION } from '../lib/terms';

// The account screen (FR-20, SR-23, AC-12, F-21). A centered glass card
// carries the Sign In / Create Account mode switch, controlled inputs with
// inline validation, and the mandatory Terms & Data Privacy consent checkbox
// on sign-up. The checkbox is the AC-12 gate: the submit path runs
// validateSignUp, which sets a terms error when it is unchecked, so no account
// is created without consent recorded (terms_accepted_at + terms_version) in
// public.profiles.
//
// The chrome is the shared glass system (07 section 2): the card is the
// raised glass panel over the canvas's glow fields, the inputs and the
// checkbox paint with the translucent token colors but skip the blur, and the
// submit action is the one PillButton the kit keeps. Four states are designed
// (06 state matrix): the unavailable state when Supabase is not configured,
// the submitting state, the per-field validation errors, and the
// "check your email" success state when the project requires confirmation.

type Mode = 'sign-in' | 'sign-up';

export default function AuthScreen() {
  const { theme } = useTheme();
  const base = useMemo(() => createBaseStyles(theme), [theme]);
  const styles = useMemo(() => createScreenStyles(theme), [theme]);
  const navigate = useNavigate();
  const location = useLocation();
  const { status, signUp, signIn, resendConfirmation, verifyEmailOtp } = useAuth();

  usePageMeta({
    title: 'Sign in or create an account',
    description:
      'The Clashers Hub account sign-in and creation, backed by Supabase Auth.',
  });

  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [errors, setErrors] = useState<AuthFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationNote, setConfirmationNote] = useState<string | null>(null);
  const [showVerificationTools, setShowVerificationTools] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resending, setResending] = useState(false);

  // Surface any error Supabase placed in the redirect URL (e.g. otp_expired).
  useEffect(() => {
    const redirectError = parseAuthRedirectError(location.hash, location.search);
    if (redirectError) {
      setSubmitError(redirectError);
      setShowVerificationTools(true);
      navigate('/auth', { replace: true });
    }
  }, [location.hash, location.search, navigate]);

  // An authenticated visitor has no business on /auth; bounce to home, where
  // the NavBar's AccountControl reflects the signed-in state. replace so the
  // back button does not return to the auth screen.
  useEffect(() => {
    if (status === 'authenticated') {
      navigate('/', { replace: true });
    }
  }, [status, navigate]);

  const switchMode = useCallback((next: Mode) => {
    setMode(next);
    setErrors({});
    setSubmitError(null);
    setConfirmationNote(null);
    setShowVerificationTools(false);
    setOtpError(null);
  }, []);

  const onSubmit = useCallback(async () => {
    setSubmitError(null);
    setConfirmationNote(null);
    const fieldErrors =
      mode === 'sign-up'
        ? validateSignUp({ email, password, displayName, termsAccepted })
        : validateSignIn({ email, password });
    setErrors(fieldErrors);
    if (hasErrors(fieldErrors)) return;

    setSubmitting(true);
    try {
      if (mode === 'sign-up') {
        const result = await signUp({ email, password, displayName });
        if (!result.ok) {
          setSubmitError(result.error);
          return;
        }
        if (result.needsConfirmation) {
          setConfirmationNote(
            'We sent a confirmation link to your email. Open it or enter the 6-digit code below to finish creating your account.',
          );
          setShowVerificationTools(true);
        }
        // No confirmation needed: the session is established and the redirect
        // effect above sends the user home.
      } else {
        const result = await signIn({ email, password });
        if (!result.ok) {
          setSubmitError(result.error);
          if (result.error?.toLowerCase().includes('confirm your email')) {
            setShowVerificationTools(true);
          }
        }
      }
    } finally {
      setSubmitting(false);
    }
  }, [mode, email, password, displayName, termsAccepted, signUp, signIn]);

  const onVerifyOtp = useCallback(async () => {
    setOtpError(null);
    const emailErr = validateEmail(email);
    if (emailErr) {
      setErrors((prev) => ({ ...prev, email: emailErr }));
      return;
    }
    const codeErr = validateOtp(otpCode);
    if (codeErr) {
      setOtpError(codeErr);
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await verifyEmailOtp({ email, token: otpCode });
      if (!res.ok) {
        setOtpError(res.error);
      }
    } finally {
      setVerifyingOtp(false);
    }
  }, [email, otpCode, verifyEmailOtp]);

  const onResendConfirmation = useCallback(async () => {
    setSubmitError(null);
    setOtpError(null);
    const emailErr = validateEmail(email);
    if (emailErr) {
      setErrors((prev) => ({ ...prev, email: emailErr }));
      return;
    }
    setResending(true);
    try {
      const res = await resendConfirmation(email);
      if (!res.ok) {
        setSubmitError(res.error);
        return;
      }
      setConfirmationNote(
        'A new confirmation email has been sent. Open the link or enter the 6-digit code below.',
      );
    } finally {
      setResending(false);
    }
  }, [email, resendConfirmation]);

  if (status === 'unavailable') {
    return (
      <View style={base.screen}>
        <View style={base.contentColumn}>
          <View style={[base.panelRaised, styles.card, styles.noticeCard]}>
            <Text style={base.title}>Login is not configured</Text>
            <Text style={[base.body, styles.noticeBody]}>
              This build does not have a Supabase project linked, so account
              sign-in is unavailable. Set VITE_SUPABASE_URL and
              VITE_SUPABASE_ANON_KEY to enable it. The rest of the site works
              without an account.
            </Text>
            <PillButton
              label="Back to home"
              variant="secondary"
              role="link"
              onPress={() => navigate('/')}
            />
          </View>
        </View>
      </View>
    );
  }

  const isSignUp = mode === 'sign-up';

  return (
    <View style={base.screen}>
      <View style={base.contentColumn}>
        <View style={styles.centerWrap}>
          <View style={[base.panelRaised, styles.card]}>
            <View style={styles.header}>
              <Text style={base.micro}>Account</Text>
              <Text style={base.heading}>
                {isSignUp ? 'Create your account' : 'Sign in'}
              </Text>
              <Text style={[base.caption, styles.subtitle]}>
                {isSignUp
                  ? 'Save your watchlist and bind your Clash of Clans account.'
                  : 'Welcome back. Sign in to pick up where you left off.'}
              </Text>
            </View>

            <View style={styles.modeRow}>
              <ModeTab
                label="Sign in"
                active={!isSignUp}
                onPress={() => switchMode('sign-in')}
                styles={styles}
              />
              <ModeTab
                label="Create account"
                active={isSignUp}
                onPress={() => switchMode('sign-up')}
                styles={styles}
              />
            </View>

            <View style={styles.form}>
              <Field label="Email" error={errors.email} styles={styles}>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  placeholderTextColor={theme.colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="emailAddress"
                  accessibilityLabel="Email"
                  style={styles.input}
                  editable={!submitting}
                />
              </Field>

              <Field label="Password" error={errors.password} styles={styles}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="At least 8 characters"
                  placeholderTextColor={theme.colors.textMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType={isSignUp ? 'newPassword' : 'password'}
                  accessibilityLabel="Password"
                  style={styles.input}
                  editable={!submitting}
                />
              </Field>

              {isSignUp ? (
                <Field
                  label="Display name"
                  error={errors.displayName}
                  hint="Shown on your profile. 2 to 32 characters."
                  styles={styles}
                >
                  <TextInput
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="For example, Kent"
                    placeholderTextColor={theme.colors.textMuted}
                    autoCapitalize="words"
                    autoCorrect={false}
                    maxLength={32}
                    accessibilityLabel="Display name"
                    style={styles.input}
                    editable={!submitting}
                  />
                </Field>
              ) : null}

              {isSignUp ? (
                <View style={styles.consentRow}>
                  <ConsentCheckbox
                    checked={termsAccepted}
                    onToggle={() => setTermsAccepted((v) => !v)}
                    disabled={submitting}
                    styles={styles}
                  />
                  <Text style={[base.body, styles.consentLabel]}>
                    {'I agree to the '}
                    <Text
                      accessibilityRole="link"
                      accessibilityLabel="Terms & Data Privacy notice"
                      onPress={() => navigate('/terms')}
                      style={styles.consentLink}
                    >
                      Terms &amp; Data Privacy notice
                    </Text>
                    {'. '}
                    <Text style={styles.consentVersion}>
                      (v{CURRENT_TERMS_VERSION})
                    </Text>
                  </Text>
                </View>
              ) : null}
              {isSignUp && errors.terms ? (
                <Text style={styles.fieldError} accessibilityRole="text">
                  {errors.terms}
                </Text>
              ) : null}

              {submitError ? (
                <View style={styles.submitErrorWrap}>
                  <Text style={styles.submitError} accessibilityRole="alert">
                    {submitError}
                  </Text>
                </View>
              ) : null}
              {confirmationNote ? (
                <View style={styles.successWrap}>
                  <Text style={styles.successText} accessibilityRole="text">
                    {confirmationNote}
                  </Text>
                </View>
              ) : null}

              <PillButton
                label={isSignUp ? 'Create account' : 'Sign in'}
                onPress={onSubmit}
                disabled={submitting || verifyingOtp || resending}
                stretch
              />

              {showVerificationTools ? (
                <View style={styles.verifyBox}>
                  <Field
                    label="6-digit verification code"
                    error={otpError ?? undefined}
                    hint="Enter your email above and paste the code from your confirmation email, or resend it."
                    styles={styles}
                  >
                    <TextInput
                      value={otpCode}
                      onChangeText={setOtpCode}
                      placeholder="123456"
                      placeholderTextColor={theme.colors.textMuted}
                      keyboardType="number-pad"
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={6}
                      accessibilityLabel="6-digit verification code"
                      style={styles.input}
                      editable={!verifyingOtp && !resending}
                    />
                  </Field>
                  <View style={styles.verifyActions}>
                    <PillButton
                      label={verifyingOtp ? 'Verifying…' : 'Verify code'}
                      variant="secondary"
                      onPress={onVerifyOtp}
                      disabled={verifyingOtp || resending}
                    />
                    <PillButton
                      label={resending ? 'Sending…' : 'Resend email'}
                      variant="secondary"
                      onPress={onResendConfirmation}
                      disabled={verifyingOtp || resending}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  styles: ReturnType<typeof createScreenStyles>;
  children: ReactNode;
}

function Field({ label, error, hint, styles, children }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
      {error ? (
        <Text style={styles.fieldError} accessibilityRole="text">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.fieldHint}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface ModeTabProps {
  label: string;
  active: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createScreenStyles>;
}

function ModeTab({ label, active, onPress, styles }: ModeTabProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.modeTab,
        active && styles.modeTabActive,
        pressed && styles.modeTabPressed,
      ]}
    >
      <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

interface ConsentCheckboxProps {
  checked: boolean;
  onToggle: () => void;
  disabled: boolean;
  styles: ReturnType<typeof createScreenStyles>;
}

function ConsentCheckbox({ checked, onToggle, disabled, styles }: ConsentCheckboxProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel="I agree to the Terms & Data Privacy notice"
      onPress={onToggle}
      disabled={disabled}
      style={[
        styles.checkbox,
        checked && styles.checkboxChecked,
        disabled && styles.checkboxDisabled,
      ]}
    >
      {checked ? <View style={styles.checkboxMark} /> : null}
    </Pressable>
  );
}

// ---------- styles ----------

function createScreenStyles(t: ReturnType<typeof useTheme>['theme']) {
  const c = t.colors;
  return StyleSheet.create({
    centerWrap: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: t.spacing[6],
    },
    card: {
      width: '100%',
      maxWidth: 420,
      gap: t.spacing[4],
    },
    noticeCard: {
      maxWidth: 520,
      gap: t.spacing[3],
    },
    noticeBody: {
      color: c.textSecondary,
    },
    header: {
      gap: t.spacing[1],
    },
    subtitle: {
      color: c.textSecondary,
    },

    modeRow: {
      flexDirection: 'row',
      gap: t.spacing[1],
      backgroundColor: c.fillQuiet,
      borderRadius: t.radius[1],
      padding: t.spacing[1],
    },
    modeTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: t.layout.controlHeight,
      borderRadius: t.radius[1],
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    modeTabActive: {
      backgroundColor: c.panelRaised,
      borderWidth: 1,
      borderColor: c.panelBorder,
    },
    modeTabPressed: {
      opacity: 0.7,
    },
    modeTabText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      fontWeight: t.fontWeight.medium,
      color: c.textMuted,
    },
    modeTabTextActive: {
      color: c.textPrimary,
      fontWeight: t.fontWeight.semibold,
    },

    form: {
      gap: t.spacing[4],
    },
    field: {
      gap: t.spacing[1],
    },
    fieldLabel: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      fontWeight: t.fontWeight.medium,
      letterSpacing: t.letterSpacing.micro,
      color: c.textMuted,
      textTransform: 'uppercase',
    },
    fieldHint: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.xs,
      color: c.textMuted,
    },
    input: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.body,
      color: c.textPrimary,
      backgroundColor: c.fillQuiet,
      borderWidth: 1,
      borderColor: c.panelBorder,
      borderRadius: t.radius[2],
      paddingHorizontal: t.spacing[3],
      minHeight: t.layout.controlHeight,
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },

    consentRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.spacing[2],
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: t.radius[1],
      borderWidth: 1.5,
      borderColor: c.panelBorderStrong,
      marginTop: t.spacing[1],
      alignItems: 'center',
      justifyContent: 'center',
      outlineColor: c.focusRing,
      outlineOffset: t.layout.focusRingOffset,
    },
    checkboxChecked: {
      borderColor: c.accent,
      backgroundColor: c.accent,
    },
    checkboxDisabled: {
      opacity: 0.5,
    },
    checkboxMark: {
      width: 8,
      height: 8,
      borderRadius: 1,
      backgroundColor: c.textOnAccent,
    },
    consentLabel: {
      flex: 1,
      color: c.textSecondary,
      flexShrink: 1,
    },
    consentLink: {
      // accentInk, not accent: the raw gold the accent token carries reads
      // 2.1:1 against the light panel, under the 4.5:1 AA floor; accentInk
      // is the token the system keeps for legible gold text (07 section
      // 2.1, verified during the T-M5-8 contrast sweep).
      color: c.accentInk,
      textDecorationLine: 'underline',
    },
    consentVersion: {
      color: c.textMuted,
      fontFamily: t.fontFamily.mono,
      fontSize: t.fontSize.xs,
    },

    fieldError: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.danger,
    },
    submitErrorWrap: {
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      backgroundColor: c.dangerSoft,
    },
    submitError: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.danger,
    },
    successWrap: {
      padding: t.spacing[3],
      borderRadius: t.radius[2],
      backgroundColor: c.successSoft,
    },
    successText: {
      fontFamily: t.fontFamily.sans,
      fontSize: t.fontSize.sm,
      color: c.success,
    },
    verifyBox: {
      gap: t.spacing[3],
      paddingTop: t.spacing[3],
      borderTopWidth: 1,
      borderTopColor: c.panelBorder,
    },
    verifyActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.spacing[2],
    },
  });
}
