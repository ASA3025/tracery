import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleMark, GoogleMark, LogoMark } from '@/components/Art';
import { Button, ErrorText, goBackOrHome, IconButton } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { appleSignInAvailable, continueAsGuest, emailSignInAvailable, googleSignInAvailable, signInWithApple, signInWithGoogle } from '@/lib/auth';
import { config } from '@/lib/config';
import { useStore } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';

export default function SignIn() {
  const [apple, setApple] = useState(false);
  const google = googleSignInAvailable();
  const email = emailSignInAvailable();
  const canSignIn = apple || google || email;
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    setError(null);
    try {
      await fn();
      done();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'ERR_REQUEST_CANCELED') return;
      const what = key === 'guest' ? 'We couldn’t start Tracery.' : `We couldn’t sign you in with ${key === 'google' ? 'Google' : 'Apple'}.`;
      setError(`${what} ${e instanceof ApiError ? e.message : 'Check your connection and try again.'}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    // Scrolls only when it has to: small phones, or large text in the phone's settings.
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }]}
      alwaysBounceVertical={false}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.top}>
        <View style={styles.back}>
          <IconButton name="back" label="Back" onPress={goBackOrHome} />
        </View>
        <LogoMark size={26} />
        <Text style={styles.wordmark} maxFontSizeMultiplier={1.3}>Tracery</Text>
      </View>

      <View style={styles.hero}>
        <Image
          source={require('../../assets/images/sign-in/snake-rose.webp')}
          style={styles.art}
          contentFit="contain"
          accessibilityLabel="A snake wrapped round a rose, drawn by Tracery"
        />
        <Text style={styles.tagline} accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={1.4}>
          Less tracing, more tattooing
        </Text>
      </View>

      <View style={styles.actions}>
        {error ? <ErrorText style={{ textAlign: 'center' }}>{error}</ErrorText> : null}
        {google ? (
          <Button variant="light" title="Continue with Google" icon={<GoogleMark />} loading={busy === 'google'} disabled={busy !== null} onPress={() => run('google', signInWithGoogle)} style={styles.light} />
        ) : null}
        {apple ? (
          <Button variant="light" title="Continue with Apple" icon={<AppleMark />} loading={busy === 'apple'} disabled={busy !== null} onPress={() => run('apple', signInWithApple)} style={styles.light} />
        ) : null}
        {email ? (
          <Button variant="secondary" title="Continue with email" disabled={busy !== null} onPress={() => { setError(null); router.push('/email-sign-in'); }} style={styles.dark} />
        ) : null}
        <Button
          variant={canSignIn ? 'ghost' : 'light'}
          title="Continue without an account"
          loading={busy === 'guest'}
          disabled={busy !== null}
          onPress={() => run('guest', continueAsGuest)}
          style={canSignIn ? undefined : styles.light}
        />
        <Text style={styles.legal}>
          By continuing, you agree to Tracery’s{' '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL(config.legal.terms)}>Terms</Text> and{' '}
          <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL(config.legal.privacy)}>Privacy Policy</Text>.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  content: { flexGrow: 1, paddingHorizontal: 20 },
  top: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  back: { position: 'absolute', left: 0 },
  wordmark: { fontFamily: fonts.display, fontSize: 24, letterSpacing: -0.4, color: colors.bone },
  hero: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingTop: 12, paddingBottom: 28 },
  art: { flexGrow: 1, flexShrink: 1, flexBasis: 170, maxHeight: 340, width: '100%' },
  tagline: { fontFamily: fonts.serif, fontSize: 29, lineHeight: 36, letterSpacing: -0.4, color: colors.bone, textAlign: 'center' },
  actions: { gap: 10, width: '100%', maxWidth: 460, alignSelf: 'center' },
  light: { borderRadius: radius.pill, backgroundColor: colors.white },
  dark: { borderRadius: radius.pill, borderWidth: 0, backgroundColor: colors.surfaceAlt },
  legal: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.subtle, textAlign: 'center' },
  link: { color: colors.boneDim, textDecorationLine: 'underline' },
});
