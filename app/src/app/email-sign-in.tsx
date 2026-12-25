import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { resetPassword, sendResetCode, signInWithEmail, signUpWithEmail } from '@/lib/auth';
import { PASSWORD_MIN, passwordStrength } from '@/lib/password';
import { emailFormError, type EmailMode as Mode, type FormError } from '@/lib/signInErrors';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

const TITLES: Record<Mode, { title: string; body: string; action: string }> = {
  signin: { title: 'Sign in with email', body: 'Welcome back. Your library and plan follow you to any phone.', action: 'Sign in' },
  signup: { title: 'Create your account', body: 'Use any email. You’ll sign in with it on any phone.', action: 'Create account' },
  forgot: { title: 'Reset your password', body: 'We’ll email you a 6-digit code.', action: 'Send code' },
  reset: { title: 'Enter your code', body: 'Check your email for the 6-digit code, then pick a new password.', action: 'Save new password' },
};

export default function EmailSignIn() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const [emailLeft, setEmailLeft] = useState(false);
  const setOnboarded = useStore((s) => s.setOnboarded);

  const done = () => {
    const wasOnboarded = useStore.getState().onboarded;
    setOnboarded(true);
    // Leave both the email screen and the sign-in screen behind it.
    if (wasOnboarded && router.canDismiss()) router.dismiss(2);
    else router.replace('/(tabs)');
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    // Each screen starts with an empty password: a new one is no use for signing in, or the other way round.
    setPassword('');
    setConfirm('');
    setShowPassword(false);
    setError(null);
  };

  /** Any edit clears the last error. */
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
        done();
      } else if (mode === 'signup') {
        await signUpWithEmail(email, password, name.trim() || null);
        done();
      } else if (mode === 'forgot') {
        await sendResetCode(email);
        switchMode('reset');
      } else {
        await resetPassword(email, code, password);
        done();
      }
    } catch (e) {
      setError(emailFormError(mode, e instanceof ApiError ? e : null));
    } finally {
      setBusy(false);
    }
  };

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const errorAt = (at: FormError['at']) => (error?.at === at ? error.message : undefined);
  const emailError = errorAt('email') ?? (emailLeft && email.trim() && !validEmail ? 'Enter a valid email address' : undefined);
  const needsPassword = mode !== 'forgot';
  const newPassword = mode === 'signup' || mode === 'reset';
  const ready = validEmail && (!needsPassword || password.length >= PASSWORD_MIN) && (!newPassword || confirm === password) && (mode !== 'reset' || code.trim().length === 6);
  const t = TITLES[mode];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.ink }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        scroll
        header={<TopBar title={t.title} />}
        footer={
          <>
            {error?.at === 'form' ? <ErrorText style={{ textAlign: 'center' }}>{error.message}</ErrorText> : null}
            <Button title={t.action} loading={busy} disabled={!ready} onPress={submit} />
          </>
        }
      >
        <T.Body>{t.body}</T.Body>

        {mode === 'signup' ? (
          <Field label="Your name or studio (optional)" value={name} onChange={edit(setName)} textContentType="name" autoComplete="name" />
        ) : null}
        <Field
          label="Email"
          value={email}
          onChange={edit(setEmail)}
          onFocus={() => setEmailLeft(false)}
          onBlur={() => setEmailLeft(true)}
          error={emailError}
          keyboardType="email-address"
          textContentType={mode === 'signup' ? 'username' : 'emailAddress'}
          autoComplete="email"
          editable={mode !== 'reset'}
        >
          {error?.offerSignIn ? (
            <Pressable accessibilityRole="button" onPress={() => switchMode('signin')} hitSlop={8}>
              <Text style={styles.link}>Sign in instead</Text>
            </Pressable>
          ) : null}
        </Field>
        {mode === 'reset' ? (
          <Field label="6-digit code" value={code} onChange={edit((v) => setCode(v.replace(/\D/g, '').slice(0, 6)))} error={errorAt('code')} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" />
        ) : null}
        {needsPassword ? (
          <Field
            label={mode === 'reset' ? 'New password' : 'Password'}
            value={password}
            onChange={edit(setPassword)}
            error={errorAt('password')}
            secure
            visible={showPassword}
            onToggleVisible={() => setShowPassword((v) => !v)}
            textContentType={mode === 'signin' ? 'password' : 'newPassword'}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          >
            {newPassword ? <StrengthBar password={password} email={email} /> : null}
          </Field>
        ) : null}
        {newPassword ? (
          <Field
            label="Retype password"
            value={confirm}
            onChange={edit(setConfirm)}
            secure
            visible={showPassword}
            onToggleVisible={() => setShowPassword((v) => !v)}
            textContentType="newPassword"
            autoComplete="new-password"
            note={<MatchNote password={password} confirm={confirm} />}
          />
        ) : null}
        {mode === 'signin' ? (
          <Pressable accessibilityRole="button" onPress={() => switchMode('forgot')} hitSlop={8}>
            <Text style={styles.link}>Forgot your password?</Text>
          </Pressable>
        ) : null}
        {mode === 'signin' ? (
          <Button variant="ghost" title="New to Tracery? Create an account" onPress={() => switchMode('signup')} />
        ) : mode === 'signup' ? (
          <Button variant="ghost" title="Already have an account? Sign in" onPress={() => switchMode('signin')} />
        ) : (
          <Button variant="ghost" title="Back to sign in" onPress={() => switchMode('signin')} />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const LEVEL_COLORS = [colors.danger, colors.danger, colors.warning, colors.good, colors.success] as const;

/** Four segments that fill and change colour as the password gets stronger. The word says it too, not only the colour. */
function StrengthBar({ password, email }: { password: string; email: string }) {
  if (!password) return <T.Small>At least {PASSWORD_MIN} characters</T.Small>;
  const { level, label, tip } = passwordStrength(password, email);
  const color = LEVEL_COLORS[level];
  return (
    <View style={{ gap: 6, marginTop: 2 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Password strength: ${label}.${tip ? ` ${tip}.` : ''}`}>
      <View style={styles.strengthTrack}>
        {[1, 2, 3, 4].map((n) => (
          <View key={n} style={[styles.strengthSegment, n <= Math.max(level, 1) && { backgroundColor: color, opacity: level === 0 ? 0.5 : 1 }]} />
        ))}
      </View>
      <T.Small>
        <Text style={{ color, fontFamily: fonts.semibold }}>{label}</Text>
        {tip ? `  ${tip}` : ''}
      </T.Small>
    </View>
  );
}

function MatchNote({ password, confirm }: { password: string; confirm: string }) {
  if (!confirm) return null;
  if (confirm === password) return <T.Small style={{ color: colors.success }}>Passwords match</T.Small>;
  // Still typing and right so far: don't call it a mistake yet.
  if (password.startsWith(confirm)) return null;
  return <T.Small accessibilityLiveRegion="polite" style={{ color: colors.danger }}>Passwords don’t match</T.Small>;
}

function Field({
  label,
  value,
  onChange,
  onFocus,
  onBlur,
  error,
  secure,
  visible = false,
  onToggleVisible,
  note,
  children,
  editable = true,
  keyboardType,
  textContentType,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Shown in red under the box, which turns red too. */
  error?: string;
  secure?: boolean;
  /** Show a secure field's text instead of dots. */
  visible?: boolean;
  onToggleVisible?: () => void;
  /** Beside the label, so the keyboard can't cover it. */
  note?: ReactNode;
  /** Under the box. */
  children?: ReactNode;
  editable?: boolean;
  keyboardType?: 'email-address' | 'number-pad';
  textContentType?: 'name' | 'username' | 'emailAddress' | 'password' | 'newPassword' | 'oneTimeCode';
  autoComplete?: 'name' | 'email' | 'current-password' | 'new-password' | 'one-time-code';
}) {
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.labelRow}>
        <T.Label>{label}</T.Label>
        {note}
      </View>
      <View>
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={onFocus}
          onBlur={onBlur}
          secureTextEntry={secure && !visible}
          editable={editable}
          autoCapitalize={textContentType === 'name' ? 'words' : 'none'}
          autoCorrect={false}
          keyboardType={keyboardType}
          textContentType={textContentType}
          autoComplete={autoComplete}
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          style={[styles.input, onToggleVisible && { paddingRight: 52 }, !editable && { opacity: 0.6 }, error ? { borderColor: colors.danger } : null]}
        />
        {onToggleVisible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            onPress={onToggleVisible}
            style={({ pressed }) => [styles.eye, pressed && { opacity: 0.6 }]}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { fontFamily: fonts.body, fontSize: 16, color: colors.bone, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 52 },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  eye: { position: 'absolute', right: 0, top: 0, width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  strengthTrack: { flexDirection: 'row', gap: 5 },
  strengthSegment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong },
  link: { fontFamily: fonts.body, fontSize: 15, color: colors.accentText },
});
