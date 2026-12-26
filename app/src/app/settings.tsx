import { router } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Linking, Platform, View } from 'react-native';

import { Button, Group, Row, Screen, Segmented, T, Toggle, TopBar, useScreenError } from '@/components/ui';
import { api } from '@/lib/api';
import { config, isDemoMode } from '@/lib/config';
import { errorText } from '@/lib/errors';
import { useStore } from '@/lib/store';
import { backupAvailable, pendingBackup, syncLibrary } from '@/lib/sync';
import type { LineWeight, Paper, StencilStyle, Units } from '@/lib/types';

/** Cross-platform "pick one" sheet. */
function pick<V extends string>(title: string, options: readonly V[], onPick: (v: V) => void) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions({ title, options: [...options, 'Cancel'], cancelButtonIndex: options.length }, (i) => {
      if (i < options.length) onPick(options[i]);
    });
  } else {
    Alert.alert(title, undefined, [...options.map((o) => ({ text: o, onPress: () => onPick(o) })), { text: 'Cancel', style: 'cancel' as const }]);
  }
}

export default function Settings() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const [error, setError] = useScreenError();
  const signOut = useStore((s) => s.signOut);
  const clearLibrary = useStore((s) => s.clearLibrary);
  const [leaving, setLeaving] = useState(false);

  const leave = () => {
    signOut();
    router.replace('/welcome');
  };

  /**
   * Signed-in artists: back the library up, then take it off this phone (it comes back when they
   * sign in again). Guests keep their library on the phone, since it isn't backed up anywhere.
   */
  const signOutPressed = async () => {
    if (!backupAvailable()) return leave();
    setLeaving(true);
    let failed = false;
    try {
      await syncLibrary();
    } catch {
      failed = true;
    }
    setLeaving(false);
    const pending = pendingBackup();
    if (!failed && pending === 0) {
      clearLibrary();
      return leave();
    }
    Alert.alert(
      'Not backed up yet',
      'Some of your stencils haven’t reached your account yet, so signing out now would remove them from this phone for good. Check your connection and try again.',
      [
        { text: 'Stay signed in', style: 'cancel' },
        {
          text: 'Sign out anyway',
          style: 'destructive',
          onPress: () => {
            clearLibrary();
            leave();
          },
        },
      ],
    );
  };

  const deleteAccount = () =>
    Alert.alert('Delete your account?', `This deletes your stencils, their backup and your account. Cancel any active subscription in your ${Platform.OS === 'ios' ? 'App Store' : 'Google Play'} settings too.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setError(null);
          try {
            if (!isDemoMode) await api.deleteAccount();
          } catch (e) {
            return setError(`Could not delete your account. ${errorText(e)}`);
          }
          clearLibrary();
          leave();
        },
      },
    ]);

  return (
    <Screen scroll error={error}>
      <TopBar title="Settings" />
      <AccountGroup />

      <Group title="Stencil defaults">
        <Row label="Default style" value={settings.defaultStyle === 'outline' ? 'Outline' : 'Shaded'} onPress={() => pick('Default style', ['Outline', 'Shaded'] as const, (v) => update({ defaultStyle: v.toLowerCase() as StencilStyle }))} />
        <Row label="Line weight" value={settings.defaultWeight} onPress={() => pick<LineWeight>('Line weight', ['Fine', 'Medium', 'Bold'], (v) => update({ defaultWeight: v }))} />
        <Row label="Portrait mode" value={settings.portraitAuto ? 'Auto' : 'Off'} onPress={() => pick('Portrait mode', ['Auto', 'Off'] as const, (v) => update({ portraitAuto: v === 'Auto' }))} />
      </Group>

      <Group title="Printing">
        <Row label="Units" right={<View style={{ width: 120 }}><Segmented<Units> options={['cm', 'in']} value={settings.units} onChange={(u) => update({ units: u })} /></View>} />
        <Row label="Default paper" value={settings.paper} onPress={() => pick<Paper>('Default paper', ['A4', 'Letter', 'Thermal'], (v) => update({ paper: v }))} />
        <Row label="Mirror inkjet prints" right={<Toggle label="Mirror inkjet prints" value={settings.mirror} onChange={(mirror) => update({ mirror })} />} />
      </Group>

      <Group title="App">
        <Row label="Help & feedback" onPress={() => Linking.openURL(`mailto:${config.legal.support}`)} />
        <Row label="Privacy" onPress={() => Linking.openURL(config.legal.privacy)} />
        <Row label="Terms" onPress={() => Linking.openURL(config.legal.terms)} />
      </Group>

      <Button variant="secondary" title="Sign out" loading={leaving} onPress={() => void signOutPressed()} />
      <Button variant="danger" title="Delete account" onPress={deleteAccount} />
    </Screen>
  );
}

/** Who is signed in, and their password if they have one (most Apple and Google accounts don't). */
function AccountGroup() {
  const { signedInWith: via, email, hasPassword = via === 'email' } = useStore((s) => s.account);
  if (!via || via === 'guest') {
    return (
      <Group title="Account">
        <Row label="Not signed in" />
        <Row label="Sign in or create an account" onPress={() => router.push('/sign-in')} />
      </Group>
    );
  }
  const provider = via === 'apple' ? 'Apple' : via === 'google' ? 'Google' : null;
  return (
    <View style={{ gap: 8 }}>
      <Group title="Account">
        {email ? <Row label="Email" value={email} /> : null}
        {provider ? <Row label="Signed in with" value={provider} /> : null}
        {hasPassword ? <Row label="Password" right={<T.Body accessibilityLabel="Hidden">••••••••</T.Body>} /> : null}
        {hasPassword ? <Row label="Change password" onPress={() => router.push('/change-password')} /> : null}
      </Group>
      {provider && !hasPassword ? <T.Small>{provider} signs you in, so there’s no Tracery password to remember or change.</T.Small> : null}
    </View>
  );
}
