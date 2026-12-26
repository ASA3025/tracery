import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { Field, MatchNote, StrengthBar } from '@/components/FormField';
import { Button, ErrorText, goBackOrHome, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { changePassword } from '@/lib/auth';
import { emailFormError, type FormError } from '@/lib/errors';
import { PASSWORD_MIN } from '@/lib/password';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

export default function ChangePassword() {
  const email = useStore((s) => s.account.email) ?? '';
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState<FormError | null>(null);

  /** Any edit clears the last error. */
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };
  const errorAt = (at: FormError['at']) => (error?.at === at ? error.message : undefined);
  const ready = current.length > 0 && password.length >= PASSWORD_MIN && confirm === password;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, password);
      setChanged(true);
    } catch (e) {
      setError(emailFormError('change', e instanceof ApiError ? e : null));
    } finally {
      setBusy(false);
    }
  };

  if (changed) {
    return (
      <Screen style={{ paddingTop: 8 }} header={<TopBar title="Change password" />} footer={<Button title="Done" onPress={goBackOrHome} />}>
        <T.Title accessibilityLiveRegion="polite">Password changed</T.Title>
        <T.Body>Use your new password next time you sign in{email ? ` with ${email}` : ''}.</T.Body>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.ink }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        scroll
        style={{ paddingTop: 8 }}
        header={<TopBar title="Change password" />}
        footer={
          <>
            {error?.at === 'form' ? <ErrorText style={{ textAlign: 'center' }}>{error.message}</ErrorText> : null}
            <Button title="Save new password" loading={busy} disabled={!ready} onPress={submit} />
          </>
        }
      >
        <Field
          label="Current password"
          value={current}
          onChange={edit(setCurrent)}
          error={errorAt('current')}
          secure
          visible={showCurrent}
          onToggleVisible={() => setShowCurrent((v) => !v)}
          textContentType="password"
          autoComplete="current-password"
        >
          {email ? (
            <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/email-sign-in', params: { forgot: email } })} hitSlop={8}>
              <Text style={styles.link}>Forgot your password?</Text>
            </Pressable>
          ) : null}
        </Field>
        <Field
          label="New password"
          value={password}
          onChange={edit(setPassword)}
          error={errorAt('password')}
          secure
          visible={showPassword}
          onToggleVisible={() => setShowPassword((v) => !v)}
          textContentType="newPassword"
          autoComplete="new-password"
        >
          <StrengthBar password={password} email={email} />
        </Field>
        <Field
          label="Retype new password"
          value={confirm}
          onChange={edit(setConfirm)}
          secure
          visible={showPassword}
          onToggleVisible={() => setShowPassword((v) => !v)}
          textContentType="newPassword"
          autoComplete="new-password"
          note={<MatchNote password={password} confirm={confirm} />}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  link: { fontFamily: fonts.body, fontSize: 15, color: colors.accentText },
});
