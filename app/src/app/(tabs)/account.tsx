import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Group, IconButton, Row, Screen, T, UsageMeter } from '@/components/ui';
import { planById, TOP_UP } from '@/lib/plans';
import { buyTopUp, manageSubscription, PurchaseCancelled, purchasesEnabled, restore } from '@/lib/purchases';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { config } from '@/lib/config';
import { colors, fonts } from '@/lib/theme';

const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;

const via = { apple: 'Signed in with Apple', google: 'Signed in with Google', email: 'Signed in with email', guest: 'Guest on this phone' } as const;

export default function Account() {
  const account = useStore((s) => s.account);
  const [busy, setBusy] = useState<string | null>(null);
  const plan = planById(account.plan);
  const subscribed = isSubscribed(account);

  const run = async (key: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) Alert.alert(ok);
    } catch (e) {
      if (!(e instanceof PurchaseCancelled)) Alert.alert('Something went wrong', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const initial = (account.artistName ?? 'A').trim().charAt(0).toUpperCase();

  return (
    <Screen scroll>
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
            <T.Small>{TOP_UP.stencils} AI stencils · {TOP_UP.price} one-off</T.Small>
          </View>
          <Button title="Top up" onPress={() => run('topup', buyTopUp, `${TOP_UP.stencils} AI stencils added`)} loading={busy === 'topup'} style={{ height: 44 }} />
        </Card>
      ) : (
        <Card>
          <T.Label>Unlock clean, print-ready stencils</T.Label>
          <T.Small>Plans from £12.99 a month. Cancel anytime.</T.Small>
          <Button title="See plans" onPress={() => router.push('/paywall')} style={{ marginTop: 4 }} />
        </Card>
      )}

      <Group>
        <Row label="Plan" value={plan ? `${plan.name} ${plan.price}/mo${account.renewsAt ? ` · renews ${date(account.renewsAt)}` : ''}` : 'Free'} />
        {subscribed && purchasesEnabled ? <Row label="Manage subscription" onPress={() => run('manage', manageSubscription)} /> : null}
        <Row label="Restore purchases" onPress={() => run('restore', restore, 'Purchases restored')} />
        <Row label="Settings" onPress={() => router.push('/settings')} />
      </Group>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentWash, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display, fontSize: 22, color: colors.accentSoft },
  topUp: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
