import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CollectionPicker } from '@/components/CollectionPicker';
import { BeforeAfter, StencilView } from '@/components/StencilView';
import { Button, Chip, IconButton, Pill, Screen, T, TopBar, useScreenError } from '@/components/ui';
import { useDraft } from '@/lib/draft';
import { errorText } from '@/lib/errors';
import { unlockStencil } from '@/lib/stencils';
import { aiStencilsLeft, isSubscribed, useStencil, useStore } from '@/lib/store';
import { backupAvailable } from '@/lib/sync';
import type { Detail, StencilStyle } from '@/lib/types';

export default function Preview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  // The compare slider grows on tall phones instead of leaving a gap above the buttons.
  const compareHeight = Math.round(Math.min(620, Math.max(360, useWindowDimensions().height - 420)));
  const account = useStore((st) => st.account);
  const removeStencil = useStore((st) => st.removeStencil);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useScreenError();
  const [picking, setPicking] = useState(false);
  const allCollections = useStore((st) => st.collections);
  const collectionNames = allCollections.filter((c) => s?.collections?.includes(c.id)).map((c) => c.name);
  if (!s) return <Redirect href="/(tabs)" />;

  const subscribed = isSubscribed(account);

  const detail: Detail = s.detail ?? 'detailed';
  const tryStyle = (style: StencilStyle, nextDetail: Detail = detail) => {
    if (style === s.style && nextDetail === detail) return;
    useDraft.getState().set({
      photoUri: s.sourceUri,
      style,
      weight: s.weight,
      portrait: s.portrait,
      detail: nextDetail,
      subject: /^(Untitled|New )/.test(s.name) ? null : (s.name.split(',')[0] ?? null),
      category: s.category,
      analyzed: true,
    });
    router.push('/generating');
  };

  const unlock = async () => {
    if (!subscribed) return router.push({ pathname: '/paywall', params: { unlock: s.id } });
    setError(null);
    setBusy(true);
    try {
      await unlockStencil(s.id);
    } catch (e) {
      setError(`Could not unlock. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () =>
    Alert.alert('Delete this stencil?', backupAvailable() ? 'It will be removed from your account, on every phone you use.' : 'It will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { removeStencil(s.id); router.replace('/(tabs)'); } },
    ]);

  return (
    <Screen
      scroll
      error={error}
      footer={
        s.unlocked ? (
          <>
          <Button variant="secondary" title="Try on skin" onPress={() => router.push(`/stencil/${s.id}/skin`)} />
          <View style={styles.actions}>
            <Button variant="secondary" title="Touch up" onPress={() => router.push(`/stencil/${s.id}/touch-up`)} style={{ flex: 1 }} />
            <Button title="Print & export" onPress={() => router.push(`/stencil/${s.id}/print`)} style={{ flex: 1.3 }} />
          </View>
          </>
        ) : (
          <>
          <Button variant="secondary" title="Try on skin" onPress={() => router.push(`/stencil/${s.id}/skin`)} />
          <View style={styles.actions}>
            <Button variant="secondary" title="Touch up" onPress={() => router.push({ pathname: '/paywall', params: { unlock: s.id } })} style={{ flex: 1 }} />
            <Button title="Unlock clean file" loading={busy} onPress={unlock} style={{ flex: 1.3 }} />
          </View>
          </>
        )
      }
    >
      <TopBar
        title={s.unlocked ? s.name : 'Your preview'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        right={<IconButton name="trash" label="Delete stencil" onPress={confirmDelete} />}
      />
      {s.lettering ? (
        <StencilView uri={s.cleanUri ?? s.previewUri} style={{ height: 260 }} />
      ) : (
        <BeforeAfter photoUri={s.sourceUri} stencilUri={s.cleanUri ?? s.previewUri} height={compareHeight} />
      )}
      {s.lettering ? (
        <View style={styles.row}>
          <Chip label="Edit lettering" on={false} onPress={() => router.push({ pathname: '/lettering', params: { from: s.id } })} />
          <Pill tone="muted">No AI credit used</Pill>
        </View>
      ) : (
      <View style={styles.row}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 1 }}>
          {(['outline', 'shaded'] as const).map((st) => (
            <Chip key={st} label={st === 'outline' ? 'Outline' : 'Shaded'} on={s.style === st} onPress={() => tryStyle(st)} />
          ))}
          <Chip label={detail === 'simple' ? 'Try Detailed' : 'Try Simple'} on={false} onPress={() => tryStyle(s.style, detail === 'simple' ? 'detailed' : 'simple')} />
        </View>
        {!subscribed ? <Pill tone="muted">{aiStencilsLeft(account)} free left</Pill> : null}
      </View>
      )}
      {!s.unlocked ? (
        <T.Body>Happy with the lines? Unlock the clean, full-resolution file to print at true size.</T.Body>
      ) : (
        <T.Body>{s.lettering ? 'Touch up anything you like, then print at true size.' : 'Drag across the image to compare. Touch up any stray lines, then print at true size.'}</T.Body>
      )}
      <Button
        variant="secondary"
        title={collectionNames.length ? `In: ${collectionNames.join(', ')}` : 'Add to collection'}
        onPress={() => setPicking(true)}
      />
      <CollectionPicker stencilId={s.id} visible={picking} onClose={() => setPicking(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actions: { flexDirection: 'row', gap: 10 },
});
