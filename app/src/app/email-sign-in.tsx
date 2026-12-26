import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Field, MatchNote, StrengthBar } from '@/components/FormField';
import { Button, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { resetPassword, sendResetCode, sendSignUpCode, signInWithEmail, signUpWithEmail } from '@/lib/auth';
import { PASSWORD_MIN } from '@/lib/password';
import { emailFormError, type EmailMode as Mode, type FormError } from '@/lib/errors';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

const TITLES: Record<Exclude<Mode, 'change'>, { title: string; body: string; action: string }> = {
  signin: { title: 'Sign in with email', body: 'Welcome back. Your library and plan follow you to any phone.', action: 'Sign in' },
  signup: { title: 'Create your account', body: 'Use any email. You’ll sign in with it on any phone.', action: 'Continue' },
  verify: { title: 'Confirm your email', body: '', action: 'Create account' },
  forgot: { title: 'Reset your password', body: 'We’ll email you a 6-digit code.', action: 'Send code' },
  reset: { title: 'Enter your code', body: 'Check your email for the 6-digit code, then pick a new password. It may be in your junk folder.', action: 'Save new password' },
};

export default function EmailSignIn() {
  /** Set when a signed-in artist forgot their password while changing it: the address to reset. */
  const { forgot } = useLocalSearchParams<{ forgot?: string }>();
  const [mode, setMode] = useState<Exclude<Mode, 'change'>>(forgot ? 'forgot' : 'signin');
  const [email, setEmail] = useState(forgot ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  /** When the last code went out, and whether it was a resend. */
  const [sent, setSent] = useState({ at: 0, again: false });
  const [emailLeft, setEmailLeft] = useState(false);
  const setOnboarded = useStore((s) => s.setOnboarded);

  const done = () => {
    const wasOnboarded = useStore.getState().onboarded;
    setOnboarded(true);
    // Leave both the email screen and the screen behind it (sign-in, or change password).
    if (wasOnboarded && router.canDismiss()) router.dismiss(2);
    else router.replace('/(tabs)');
  };

  const switchMode = (next: typeof mode) => {
    setMode(next);
    // Each screen starts with an empty password: a new one is no use for signing in, or the other way round.
    setPassword('');
    setConfirm('');
    setShowPassword(false);
    setCode('');
    setError(null);
  };

  /** Any edit clears the last error. */
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };

  const fail = (err: FormError) => {
    // The code screen has no email or password box, so go back to the one that does.
    if (mode === 'verify' && (err.at === 'email' || err.at === 'password')) setMode('signup');
    setError(err);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
        done();
      } else if (mode === 'signup') {
        await sendSignUpCode(email, password);
        // Not switchMode: the password is still needed to make the account.
        setCode('');
        setSent({ at: Date.now(), again: false });
        setMode('verify');
      } else if (mode === 'verify') {
        await signUpWithEmail(email, password, name.trim() || null, code);
        done();
      } else if (mode === 'forgot') {
        await sendResetCode(email);
        setSent({ at: Date.now(), again: false });
        switchMode('reset');
      } else {
        await resetPassword(email, code, password);
        done();
      }
    } catch (e) {
      fail(emailFormError(mode, e instanceof ApiError ? e : null));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError(null);
    setSent((was) => ({ ...was, again: false }));
    try {
      await (mode === 'verify' ? sendSignUpCode(email, password) : sendResetCode(email));
      setCode('');
      setSent({ at: Date.now(), again: true });
    } catch (e) {
      fail(emailFormError(mode, e instanceof ApiError ? e : null));
    } finally {
      setBusy(false);
    }
  };

  /** Keeps what they typed, so a mistyped address is quick to fix. */
  const backToSignUp = () => {
    setMode('signup');
    setError(null);
  };

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const errorAt = (at: FormError['at']) => (error?.at === at ? error.message : undefined);
  const emailError = errorAt('email') ?? (emailLeft && email.trim() && !validEmail ? 'Enter a valid email address' : undefined);
  const needsPassword = mode !== 'forgot' && mode !== 'verify';
  const needsCode = mode === 'reset' || mode === 'verify';
  const newPassword = mode === 'signup' || mode === 'reset';
  const ready = validEmail && (!needsPassword || password.length >= PASSWORD_MIN) && (!newPassword || confirm === password) && (!needsCode || code.length === 6);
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
        <T.Body>{mode === 'verify' ? `We sent a 6-digit code to ${email.trim()}. It can take a minute, and may be in your junk folder.` : t.body}</T.Body>

        {mode === 'signup' ? (
          <Field label="Your name or studio (optional)" value={name} onChange={edit(setName)} textContentType="name" autoComplete="name" />
        ) : null}
        {mode !== 'verify' ? (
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
            editable={mode !== 'reset' && !forgot}
          >
            {error?.offerSignIn ? (
              <Pressable accessibilityRole="button" onPress={() => switchMode('signin')} hitSlop={8}>
                <Text style={styles.link}>Sign in instead</Text>
              </Pressable>
            ) : null}
          </Field>
        ) : null}
        {needsCode ? (
          <Field
            label="6-digit code"
            value={code}
            onChange={edit((v) => setCode(v.replace(/\D/g, '').slice(0, 6)))}
            error={errorAt('code')}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
          >
            <Resend key={sent.at} sent={sent} busy={busy} onPress={resend} />
          </Field>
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
        ) : mode === 'verify' ? (
          <Button variant="ghost" title="Use a different email" disabled={busy} onPress={backToSignUp} />
        ) : forgot ? null : (
          <Button variant="ghost" title="Back to sign in" onPress={() => switchMode('signin')} />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const RESEND_WAIT = 30;

/**
 * "Didn't get an email? Resend email", with a short wait after each send: emails take a moment, and the
 * server only sends 3 codes to an address every 15 minutes. Give it a new `key` for each send.
 */
function Resend({ sent, busy, onPress }: { sent: { at: number; again: boolean }; busy: boolean; onPress: () => void }) {
  const secondsLeft = () => Math.max(0, Math.ceil(RESEND_WAIT - (Date.now() - sent.at) / 1000));
  const [left, setLeft] = useState(secondsLeft);
  useEffect(() => {
    const timer = setInterval(() => setLeft(secondsLeft()), 1000);
    return () => clearInterval(timer);
  });
  const off = busy || left > 0;
  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      {sent.again ? <T.Small accessibilityLiveRegion="polite" style={{ color: colors.success }}>New email sent. Use the newest code.</T.Small> : null}
      <View style={styles.resend}>
        <Text style={[styles.link, { color: colors.muted }]}>Didn’t get an email?</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} onPress={onPress} disabled={off} hitSlop={12}>
          <Text style={[styles.link, off && { color: colors.faint }]}>{left > 0 ? `Resend in ${left}s` : 'Resend email'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  resend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
  link: { fontFamily: fonts.body, fontSize: 15, color: colors.accentText },
});
