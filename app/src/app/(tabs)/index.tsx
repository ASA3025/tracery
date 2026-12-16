import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NameModal } from '@/components/NameModal';

import { Button, Card, Chip, IconButton, Screen, T, UsageMeter } from '@/components/ui';
import { useDraft } from '@/lib/draft';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { config } from '@/lib/config';
import { colors, fonts } from '@/lib/theme';
import type { Stencil } from '@/lib/types';

const when = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const days = Math.floor((today.setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export default function Library() {
  const stencils = useStore((s) => s.stencils);
  const account = useStore((s) => s.account);
  const units = useStore((s) => s.settings.units);
  const collections = useStore((s) => s.collections);
  const addCollection = useStore((s) => s.addCollection);
  const renameCollection = useStore((s) => s.renameCollection);
  const deleteCollection = useStore((s) => s.deleteCollection);
  const [filter, setFilter] = useState<string>('all');
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);
  const active = collections.find((c) => c.id === filter);
  const items = useMemo(
    () => (active ? stencils.filter((s) => s.collections?.includes(active.id)) : stencils),
    [stencils, active],
  );

  const editCollection = (id: string, name: string) => {
    const del = () =>
      Alert.alert(`Delete "${name}"?`, 'The stencils stay in your library.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { deleteCollection(id); setFilter('all'); } },
      ]);
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: name, options: ['Rename', 'Delete collection', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
        (i) => (i === 0 ? setNaming({ id, name }) : i === 1 ? del() : undefined),
      );
    } else {
      Alert.alert(name, undefined, [
        { text: 'Rename', onPress: () => setNaming({ id, name }) },
        { text: 'Delete', style: 'destructive', onPress: del },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };
  const subscribed = isSubscribed(account);

  const startNew = () => {
    useDraft.getState().reset();
    router.push('/new');
  };

  return (
    <Screen padded={false}>
      <View style={styles.header}>
        <T.Title accessibilityRole="header" style={{ fontSize: 28 }}>Library</T.Title>
        <IconButton name="gear" label="Settings" onPress={() => router.push('/settings')} />
      </View>

      <View style={{ paddingHorizontal: 24 }}>
        <Pressable onPress={() => router.push(subscribed ? '/(tabs)/account' : '/paywall')} accessibilityRole="button">
          <Card style={{ paddingVertical: 14 }}>
            {subscribed ? (
              <UsageMeter left={account.creditsLeft} total={account.creditsTotal} />
            ) : (
              <UsageMeter left={aiStencilsLeft(account)} total={config.freeAiStencils} label="Free AI stencils" note="See plans" />
            )}
          </Card>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={{ flexGrow: 0 }}>
        <Chip label="All" on={!active} onPress={() => setFilter('all')} />
        {collections.map((c) => (
          <Chip key={c.id} label={c.name} on={c.id === filter} onPress={() => setFilter(c.id)} onLongPress={() => editCollection(c.id, c.name)} />
        ))}
        <Chip label="+ New collection" on={false} onPress={() => setNaming({ id: null, name: '' })} />
      </ScrollView>

      {stencils.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyArt}><Image source={require('../../../assets/images/stencils/rose-outline.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /></View>
          <T.Label>No stencils yet</T.Label>
          <T.Small style={{ textAlign: 'center' }}>Add a photo, sketch or flash and get a clean, print-ready stencil.</T.Small>
          <Button title="New stencil" onPress={startNew} style={{ alignSelf: 'stretch', marginTop: 8 }} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(s) => s.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12 }}
          contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24, gap: 12 }}
          renderItem={({ item }) => <Tile s={item} units={units} />}
          ListEmptyComponent={
            <T.Small style={{ textAlign: 'center', marginTop: 24 }}>
              Nothing in {active?.name ?? 'this collection'} yet. Open a stencil and tap Add to collection.
            </T.Small>
          }
        />
      )}

      <NameModal
        visible={naming !== null}
        title={naming?.id ? 'Rename collection' : 'New collection'}
        initial={naming?.name ?? ''}
        placeholder="e.g. Flash sheet, Client: Sam, Roses"
        onCancel={() => setNaming(null)}
        onSave={(name) => {
          if (naming?.id) renameCollection(naming.id, name);
          else setFilter(addCollection(name));
          setNaming(null);
        }}
      />
    </Screen>
  );
}

function Tile({ s, units }: { s: Stencil; units: 'cm' | 'in' }) {
  const size = units === 'cm' ? `${s.widthCm.toFixed(0)} cm` : `${(s.widthCm / 2.54).toFixed(1)} in`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={s.name} onPress={() => router.push(`/stencil/${s.id}`)} style={styles.tile}>
      <View style={styles.thumb}>
        <Image source={{ uri: s.cleanUri ?? s.previewUri }} tintColor={colors.line} contentFit="contain" style={StyleSheet.absoluteFill} />
        {!s.unlocked ? <Text style={styles.badge}>Preview</Text> : null}
      </View>
      <Text style={styles.name} numberOfLines={1}>{s.name}</Text>
      <Text style={styles.meta}>{size} · {when(s.createdAt)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  filters: { paddingHorizontal: 24, gap: 8 },
  tile: { flex: 1, maxWidth: '50%', gap: 4 },
  thumb: { aspectRatio: 0.85, borderRadius: 14, backgroundColor: colors.paper, overflow: 'hidden', marginBottom: 4 },
  badge: { position: 'absolute', top: 8, left: 8, fontFamily: fonts.semibold, fontSize: 11, color: colors.bone, backgroundColor: 'rgba(15,14,13,0.75)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  name: { fontFamily: fonts.semibold, fontSize: 14, color: colors.bone },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.subtle },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 40 },
  emptyArt: { width: 130, height: 150, borderRadius: 10, backgroundColor: colors.paper, overflow: 'hidden', marginBottom: 8 },
});
