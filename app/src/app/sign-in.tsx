import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { Button, Screen, T, TopBar } from '@/components/ui';
import { appleSignInAvailable, continueAsGuest, emailSignInAvailable, googleSignInAvailable, signInWithApple, signInWithGoogle } from '@/lib/auth';
import { config } from '@/lib/config';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

export default function SignIn() {
  const [apple, setApple] = useState(false);
  const google = googleSignInAvailable();
  const email = emailSignInAvailable();
  const canSignIn = apple || google || email;
  const [busy, setBusy] = useState<string | null>(null);
  const setOnboarded = useStore((s) => s.setOnboarded);

  useEffect(() => {
    void appleSignInAvailable().then(setApple);
  }, []);

  const done = () => {
    const wasOnboarded = useStore.getState().onboarded;
    setOnboarded(true);
    // Signed in from inside the app (e.g. before buying a plan): go back to where they were.
    if (wasOnboarded && router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      done();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'ERR_REQUEST_CANCELED') Alert.alert('Sign in failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      footer={
        <>
          {google ? <Button variant="light" title="Continue with Google" loading={busy === 'google'} onPress={() => run('google', signInWithGoogle)} /> : null}
          {apple ? <Button variant={google ? 'secondary' : 'light'} title="Continue with Apple" loading={busy === 'apple'} onPress={() => run('apple', signInWithApple)} /> : null}
          {email ? <Button variant="secondary" title="Continue with email" onPress={() => router.push('/email-sign-in')} /> : null}
          <Button variant="ghost" title="Continue without an account" loading={busy === 'guest'} onPress={() => run('guest', continueAsGuest)} />
          <Text style={styles.legal}>
            New here? You get 3 AI stencils free, no card needed. By continuing you agree to the{' '}
            <Text style={styles.link} onPress={() => Linking.openURL(config.legal.terms)}>Terms</Text> and{' '}
            <Text style={styles.link} onPress={() => Linking.openURL(config.legal.privacy)}>Privacy Policy</Text>.
          </Text>
        </>
      }
    >
      <TopBar />
      <View style={styles.art}>
        <View style={styles.sheet}>
          <Image source={require('../../assets/images/stencils/lion-shaded.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="A lion stencil made with Tracery" />
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <T.Display accessibilityRole="header">Your stencils, on every phone</T.Display>
        <T.Body>
          {canSignIn
            ? `Sign in to save your library and pick up on ${Platform.OS === 'android' ? 'Android or iPhone' : 'iPhone or Android'}.`
            : 'Start without an account. Your free stencils and library are kept on this phone.'}
        </T.Body>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  art: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheet: { width: 210, height: 280, backgroundColor: colors.paper, borderRadius: 8, overflow: 'hidden', transform: [{ rotate: '-4deg' }] },
  legal: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.subtle, textAlign: 'center', marginTop: 4 },
  link: { color: colors.accentText },
});
