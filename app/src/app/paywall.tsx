import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, IconButton, Screen, T, useScreenError } from '@/components/ui';
import { config } from '@/lib/config';
import { errorText } from '@/lib/errors';
import { PLANS, TOP_UP, type PlanId } from '@/lib/plans';
import { isDowngrade, PurchaseCancelled, PurchasePending, purchasesEnabled, restore, subscribe, usePrices } from '@/lib/purchases';
import { unlockStencil } from '@/lib/stencils';
import { isSubscribed, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

const PERKS = ['Portrait mode for faces and pets', 'No watermark, print at true size', 'PDF and PNG for thermal printers', 'Outline or Shaded, ready in seconds'];

export default function Paywall() {
  const { unlock } = useLocalSearchParams<{ unlock?: string }>();
  const [plan, setPlan] = useState<PlanId>('pro');
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);

  const [error, setError] = useScreenError();

  const price = usePrices();
  const chosen = PLANS.find((p) => p.id === plan)!;

  const finish = async () => {
    if (unlock) {
      try {
        await unlockStencil(unlock);
      } catch {
        // The stencil stays a preview; the user can tap Unlock again.
      }
    }
    router.back();
  };

  const buy = async () => {
    const { signedInWith, plan: current } = useStore.getState().account;
    if (!signedInWith || signedInWith === 'guest') {
      Alert.alert('Sign in first', 'Make an account so your plan and stencils are safe if you change phones.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: () => router.push('/sign-in') },
      ]);
      return;
    }
    setError(null);
    setBusy('buy');
    try {
      await subscribe(plan);
      if (purchasesEnabled && isDowngrade(current, plan)) Alert.alert('Plan change booked', `You keep your current plan until the month you’ve paid for ends, then move to ${chosen.name}.`);
      await finish();
    } catch (e) {
      if (e instanceof PurchaseCancelled) {
        // Apple's "You are currently subscribed" box looks the same to us as a plain cancel.
        if (!isSubscribed(useStore.getState().account)) setError('Nothing was charged. If Apple says you already have a plan, tap Restore purchase.');
      } else setError(e instanceof PurchasePending ? e.message : `Purchase failed. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setError(null);
    setBusy('restore');
    try {
      await restore();
      if (isSubscribed(useStore.getState().account)) await finish();
      else setError('Nothing to restore. We could not find an active Tracery plan on this account.');
    } catch (e) {
      setError(e instanceof PurchasePending ? e.message : `Restore failed. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      scroll
      error={error}
      footer={
        <>
          <Button title={`Start ${chosen.name} · ${price(chosen)}/mo`} loading={busy === 'buy'} onPress={buy} />
          <View style={styles.links}>
            <Text style={styles.link} onPress={busy ? undefined : doRestore} accessibilityRole="button">{busy === 'restore' ? 'Restoring…' : 'Restore purchase'}</Text>
            <Text style={styles.link} onPress={() => Linking.openURL(config.legal.terms)} accessibilityRole="link">Terms</Text>
            <Text style={styles.link} onPress={() => Linking.openURL(config.legal.privacy)} accessibilityRole="link">Privacy</Text>
          </View>
        </>
      }
    >
      <View style={{ alignItems: 'flex-end' }}>
        <IconButton name="close" label="Close" onPress={() => router.back()} />
      </View>
      <T.Display accessibilityRole="header">Unlock clean, print-ready stencils</T.Display>
      <View style={{ gap: 8 }}>
        {PERKS.map((p) => (
          <View key={p} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Icon name="check" size={18} color={colors.accent} strokeWidth={2.2} />
            <T.Body style={{ color: colors.boneDim }}>{p}</T.Body>
          </View>
        ))}
      </View>

      <View style={{ gap: 10 }} accessibilityRole="radiogroup">
        {PLANS.map((p) => {
          const on = p.id === plan;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => setPlan(p.id)}
              style={[styles.plan, { borderColor: on ? colors.accent : colors.borderStrong, backgroundColor: on ? colors.accentSelected : colors.surfaceAlt }]}
            >
              <View style={[styles.radio, { borderColor: on ? colors.accent : colors.borderStrong }]}>
                {on ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.planName}>{p.name}{p.id === 'pro' ? ' · most popular' : ''}</Text>
                <Text style={styles.planDesc}>{p.tagline}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.planPrice}>{price(p)}</Text>
                <Text style={styles.planDesc}>per month</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <T.Small style={{ textAlign: 'center' }}>
        Run out before the month ends? Top up {TOP_UP.stencils} AI stencils for {price(TOP_UP)}.
      </T.Small>
      <T.Small style={{ textAlign: 'center', color: colors.subtle }}>
        Monthly subscription. Payment is charged to your Apple ID when you confirm. It renews automatically each month at the same price unless
        auto-renew is turned off at least 24 hours before the period ends. Manage or cancel any time in your App Store account settings.
      </T.Small>
    </Screen>
  );
}

const styles = StyleSheet.create({
  plan: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1.5, padding: 16 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  planName: { fontFamily: fonts.semibold, fontSize: 16, color: colors.bone },
  planDesc: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle, marginTop: 2 },
  planPrice: { fontFamily: fonts.display, fontSize: 20, color: colors.bone },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  link: { fontFamily: fonts.body, fontSize: 13, color: colors.boneDim, paddingVertical: 6 },
});
