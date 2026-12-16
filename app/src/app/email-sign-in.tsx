import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { resetPassword, sendResetCode, signInWithEmail, signUpWithEmail } from '@/lib/auth';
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
        setMode('reset');
      } else {
        await resetPassword(email, code, password);
        done();
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'exists') {
        setMode('signin');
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
  const ready = validEmail && (!needsPassword || password.length >= 8) && (mode !== 'reset' || code.trim().length === 6);
  const t = TITLES[mode];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.ink }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        scroll
        footer={
          <>
            <Button title={t.action} loading={busy} disabled={!ready} onPress={submit} />
            {mode === 'signin' ? (
              <Button variant="ghost" title="New to Tracery? Create an account" onPress={() => setMode('signup')} />
            ) : mode === 'signup' ? (
              <Button variant="ghost" title="Already have an account? Sign in" onPress={() => setMode('signin')} />
            ) : (
              <Button variant="ghost" title="Back to sign in" onPress={() => setMode('signin')} />
            )}
          </>
        }
      >
        <TopBar />
        <View style={{ gap: 8 }}>
          <T.Display accessibilityRole="header">{t.title}</T.Display>
          <T.Body>{t.body}</T.Body>
        </View>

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
            textContentType={mode === 'signin' ? 'password' : 'newPassword'}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            hint={mode === 'signin' ? undefined : 'At least 8 characters'}
          />
        ) : null}
        {mode === 'signin' ? (
          <Pressable accessibilityRole="button" onPress={() => setMode('forgot')} hitSlop={8}>
            <Text style={styles.link}>Forgot your password?</Text>
          </Pressable>
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  onChange,
  secure,
  hint,
  editable = true,
  keyboardType,
  textContentType,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  secure?: boolean;
  hint?: string;
  editable?: boolean;
  keyboardType?: 'email-address' | 'number-pad';
  textContentType?: 'name' | 'username' | 'emailAddress' | 'password' | 'newPassword' | 'oneTimeCode';
  autoComplete?: 'name' | 'email' | 'current-password' | 'new-password' | 'one-time-code';
}) {
  return (
    <View style={{ gap: 6 }}>
      <T.Label>{label}</T.Label>
      <TextInput
        value={value}
        onChangeText={onChange}
        secureTextEntry={secure}
        editable={editable}
        autoCapitalize={textContentType === 'name' ? 'words' : 'none'}
        autoCorrect={false}
        keyboardType={keyboardType}
        textContentType={textContentType}
        autoComplete={autoComplete}
        accessibilityLabel={label}
        placeholderTextColor={colors.faint}
        style={[styles.input, !editable && { opacity: 0.6 }]}
      />
      {hint ? <T.Small>{hint}</T.Small> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { fontFamily: fonts.body, fontSize: 16, color: colors.bone, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 52 },
  link: { fontFamily: fonts.body, fontSize: 15, color: colors.accentText },
});
