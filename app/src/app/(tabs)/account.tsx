import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Group, IconButton, Row, Screen, T, UsageMeter, useScreenError } from '@/components/ui';
import { errorText } from '@/lib/errors';
import { planById, PLANS, TOP_UP } from '@/lib/plans';
import { buyTopUp, manageSubscription, PurchaseCancelled, PurchasePending, purchasesEnabled, restore, usePrices } from '@/lib/purchases';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { config } from '@/lib/config';
import { colors, fonts } from '@/lib/theme';

const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;

const via = { apple: 'Signed in with Apple', google: 'Signed in with Google', email: 'Signed in with email', guest: 'Guest on this phone' } as const;

export default function Account() {
  const account = useStore((s) => s.account);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useScreenError();
  const price = usePrices();
  const plan = planById(account.plan);
  const subscribed = isSubscribed(account);

  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setError(null);
    setBusy(key);
    try {
      await fn();
      if (ok) Alert.alert(ok);
    } catch (e) {
      if (!(e instanceof PurchaseCancelled)) setError(e instanceof PurchasePending ? e.message : `Something went wrong. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const restorePressed = () =>
    run('restore', async () => {
      await restore();
      if (isSubscribed(useStore.getState().account)) Alert.alert('Purchases restored');
      else setError('Nothing to restore. We could not find an active Tracery plan on this account.');
    });

  const initial = (account.artistName ?? 'A').trim().charAt(0).toUpperCase();

  return (
    <Screen scroll error={error}>
      <View style={styles.header}>
        <T.Title accessibilityRole="header" style={{ fontSize: 28 }}>Account</T.Title>
        <IconButton name="gear" label="Settings" onPress={() => router.push('/settings')} />
      </View>

      <View style={styles.profile}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initial}</Text></View>
        <View style={{ flex: 1 }}>
          <T.Label>{account.artistName ?? 'Your name'}</T.Label>
          <T.Small>{[account.studio, account.signedInWith ? via[account.signedInWith] : null].filter(Boolean).join(' · ') || 'Not signed in'}</T.Small>
        </View>
        {account.signedInWith === 'guest' || !account.signedInWith ? (
          <Button variant="secondary" title="Sign in" onPress={() => router.push('/sign-in')} style={{ height: 40 }} />
        ) : null}
      </View>

      <Card>
        {subscribed ? (
          <UsageMeter left={account.creditsLeft} total={account.creditsTotal} note={account.resetsAt ? `Resets ${date(account.resetsAt)}` : undefined} />
        ) : (
          <UsageMeter left={aiStencilsLeft(account)} total={config.freeAiStencils} label="Free AI stencils" />
        )}
      </Card>

      {subscribed ? (
        <Card style={styles.topUp}>
          <View style={{ flex: 1 }}>
            <T.Label>Need more this month?</T.Label>
            <T.Small>{TOP_UP.stencils} AI stencils · {price(TOP_UP)} one-off</T.Small>
          </View>
          <Button title="Top up" onPress={() => run('topup', buyTopUp, `${TOP_UP.stencils} AI stencils added`)} loading={busy === 'topup'} style={{ height: 44 }} />
        </Card>
      ) : (
        <Card>
          <T.Label>Unlock clean, print-ready stencils</T.Label>
          <T.Small>Plans from {price(PLANS[0])} a month. Cancel anytime.</T.Small>
          <Button title="See plans" onPress={() => router.push('/paywall')} style={{ marginTop: 4 }} />
        </Card>
      )}

      <Group title="Subscription">
        <Row label="Plan" value={plan ? `${plan.name} ${price(plan)}/mo${account.renewsAt ? ` · renews ${date(account.renewsAt)}` : ''}` : 'Free'} />
        <Row label={subscribed ? 'Change plan' : 'See plans'} onPress={() => router.push('/paywall')} />
        {subscribed ? (
          <Row
            label="Cancel subscription"
            onPress={() =>
              purchasesEnabled
                ? run('manage', manageSubscription)
                : Alert.alert('Cancel subscription', 'Subscriptions are managed in your Apple ID settings: Settings > your name > Subscriptions.')
            }
          />
        ) : null}
      </Group>

      <Group>
        <Row label="Settings" onPress={() => router.push('/settings')} />
      </Group>

      <Pressable accessibilityRole="button" onPress={restorePressed} hitSlop={8} style={{ alignSelf: 'center' }}>
        <Text style={styles.restore}>Restore purchases</Text>
      </Pressable>
      <T.Small style={{ textAlign: 'center', marginTop: -8 }}>Reinstalled or on a new phone? This brings back a plan you already pay for.</T.Small>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentWash, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display, fontSize: 22, color: colors.accentSoft },
  topUp: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  restore: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle, textDecorationLine: 'underline' },
});
