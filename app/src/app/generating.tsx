import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, Card, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { prepareStencil } from '@/lib/decoded';
import { useDraft } from '@/lib/draft';
import { errorText } from '@/lib/errors';
import { cancelStencil, makeStencil, newRequestId, StillWorking } from '@/lib/stencils';
import { isSubscribed, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import { useConnectionNote } from '@/lib/useConnectionNote';

const STEPS = ['Found the subject', 'Mapped the edges', 'Cleaning up lines', 'Sizing for print'];

export default function Generating() {
  const draft = useDraft();
  const [step, setStep] = useState(0);
  const cancelled = useRef(false);
  /** Why it stopped. `late`: the server is still at it, so the stencil will turn up in the Library. */
  const [stopped, setStopped] = useState<{ message: string; late: boolean } | null>(null);
  const [requestId] = useState(newRequestId);
  const slow = useConnectionNote(requestId);
  const scan = useRef(new Animated.Value(0)).current;
  const setOnboarded = useStore((s) => s.setOnboarded);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scan, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(scan, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    const timer = setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 2200);
    return () => {
      loop.stop();
      clearInterval(timer);
    };
  }, [scan]);

  useEffect(() => {
    if (!draft.photoUri) return;
    let alive = true;
    makeStencil({
      photoUri: draft.photoUri,
      style: draft.style,
      weight: draft.weight,
      portrait: draft.portrait,
      detail: draft.detail,
      subject: draft.subject,
      category: draft.category,
    }, requestId)
      .then(async (s) => {
        // Decode it first, so the next screen opens with the stencil already drawn.
        await prepareStencil(s);
        if (!alive || cancelled.current) return;
        setOnboarded(true);
        router.replace(`/stencil/${s.id}`);
      })
      .catch((e: Error) => {
        if (!alive || cancelled.current) return;
        if (e instanceof ApiError && e.code === 'no_credits') {
          const subscribed = isSubscribed(useStore.getState().account);
          Alert.alert('Out of AI stencils', e.message, [
            { text: 'Not now', style: 'cancel', onPress: () => router.back() },
            subscribed
              ? { text: 'Top up', onPress: () => router.replace('/(tabs)/account') }
              : { text: 'See plans', onPress: () => router.replace('/paywall') },
          ]);
          return;
        }
        setStopped({ message: errorText(e), late: e instanceof StillWorking });
      });
    return () => {
      alive = false;
    };
    // Run once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!draft.photoUri) return <Redirect href="/new" />;

  const cancel = () => {
    cancelled.current = true;
    // Costs nothing. With no connection it's remembered and sent later.
    cancelStencil(requestId).catch(() => undefined);
    router.back();
  };

  const title = `${draft.subject ?? 'Your photo'} · ${draft.style === 'outline' ? 'Outline' : 'Shaded'}`;
  const translateY = scan.interpolate({ inputRange: [0, 1], outputRange: [0, 246] });

  if (stopped) {
    return (
      <Screen
        footer={
          stopped.late
            ? <Button title="Go to Library" onPress={() => router.replace('/(tabs)')} />
            : <Button title="Go back" onPress={() => router.back()} />
        }
      >
        <TopBar left={<View />} title={title} />
        <View style={styles.frame}>
          <Image source={{ uri: draft.photoUri }} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} />
        </View>
        <View style={{ gap: 6 }}>
          <T.Title accessibilityRole="header">{stopped.late ? 'Not finished yet' : 'That one didn’t work'}</T.Title>
          {stopped.late ? <T.Body>{stopped.message}</T.Body> : <ErrorText style={{ fontSize: 15, lineHeight: 22 }}>{stopped.message}</ErrorText>}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={<T.Small style={{ textAlign: 'center' }}>Every photo works, portraits too. You can leave the app: your stencil keeps going and lands in your Library. If something goes wrong, you aren&apos;t charged.</T.Small>}
    >
      <TopBar
        left={<View />}
        title={title}
        right={<Button variant="ghost" title="Cancel" onPress={cancel} style={{ paddingHorizontal: 0 }} />}
      />
      <View style={styles.frame}>
        <Image source={{ uri: draft.photoUri }} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} />
        <Animated.View style={[styles.scan, { transform: [{ translateY }] }]} />
      </View>
      <View style={{ gap: 4 }}>
        <T.Title accessibilityLiveRegion="polite">Tracing your stencil…</T.Title>
        <T.Small>Usually about 20 seconds</T.Small>
      </View>
      {slow ? (
        <Card style={{ gap: 4, borderColor: colors.accent }}>
          <T.Label accessibilityLiveRegion="polite">{slow.title}</T.Label>
          <T.Small>{slow.body}</T.Small>
        </Card>
      ) : null}
      <Card style={{ gap: 12 }}>
        {STEPS.map((label, i) => (
          <View key={label} style={styles.step}>
            <View style={[styles.dot, i < step ? styles.dotDone : i === step ? styles.dotNow : null]}>
              {i < step ? <Icon name="check" size={14} color={colors.accentInk} strokeWidth={2.6} /> : null}
            </View>
            <Text style={[styles.stepText, { color: i <= step ? colors.bone : colors.faint }]}>{label}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  frame: { height: 280, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.paper },
  scan: { position: 'absolute', left: 0, right: 0, top: 16, height: 3, backgroundColor: colors.accent, shadowColor: colors.accent, shadowOpacity: 0.9, shadowRadius: 10, elevation: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  dotDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  dotNow: { borderColor: colors.accent },
  stepText: { fontFamily: fonts.medium, fontSize: 15 },
});
