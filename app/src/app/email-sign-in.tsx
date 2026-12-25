import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { resetPassword, sendResetCode, signInWithEmail, signUpWithEmail } from '@/lib/auth';
import { PASSWORD_MIN, passwordStrength } from '@/lib/password';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

type Mode = 'signin' | 'signup' | 'forgot' | 'reset';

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
    setConfirm('');
    setShowPassword(false);
  };

  const submit = async () => {
    setBusy(true);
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
      if (e instanceof ApiError && e.code === 'exists') {
        switchMode('signin');
        Alert.alert('You already have an account', 'Sign in with your password instead.');
      } else {
        Alert.alert('That didn’t work', e instanceof ApiError ? e.message : 'We couldn’t reach Tracery. Check your connection and try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const needsPassword = mode !== 'forgot';
  const newPassword = mode === 'signup' || mode === 'reset';
  const ready = validEmail && (!needsPassword || password.length >= PASSWORD_MIN) && (!newPassword || confirm === password) && (mode !== 'reset' || code.trim().length === 6);
  const t = TITLES[mode];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.ink }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        scroll
        header={<TopBar title={t.title} />}
        footer={<Button title={t.action} loading={busy} disabled={!ready} onPress={submit} />}
      >
        <T.Body>{t.body}</T.Body>

        {mode === 'signup' ? (
          <Field label="Your name or studio (optional)" value={name} onChange={setName} textContentType="name" autoComplete="name" />
        ) : null}
        <Field
          label="Email"
          value={email}
          onChange={setEmail}
          keyboardType="email-address"
          textContentType={mode === 'signup' ? 'username' : 'emailAddress'}
          autoComplete="email"
          editable={mode !== 'reset'}
        />
        {mode === 'reset' ? (
          <Field label="6-digit code" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" />
        ) : null}
        {needsPassword ? (
          <Field
            label={mode === 'reset' ? 'New password' : 'Password'}
            value={password}
            onChange={setPassword}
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
            onChange={setConfirm}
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
          secureTextEntry={secure && !visible}
          editable={editable}
          autoCapitalize={textContentType === 'name' ? 'words' : 'none'}
          autoCorrect={false}
          keyboardType={keyboardType}
          textContentType={textContentType}
          autoComplete={autoComplete}
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          style={[styles.input, onToggleVisible && { paddingRight: 52 }, !editable && { opacity: 0.6 }]}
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
