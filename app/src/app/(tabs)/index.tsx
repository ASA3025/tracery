import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RoseArt } from '@/components/Art';
import { Button, Card, Chip, IconButton, Screen, T, UsageMeter } from '@/components/ui';
import { useDraft } from '@/lib/draft';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { config } from '@/lib/config';
import { colors, fonts } from '@/lib/theme';
import type { Category, Stencil } from '@/lib/types';

const FILTERS: ('All' | Category)[] = ['All', 'Flowers', 'Portraits', 'Lettering', 'Geometric', 'Other'];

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
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const items = useMemo(() => stencils.filter((s) => filter === 'All' || s.category === filter), [stencils, filter]);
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
        {FILTERS.map((f) => <Chip key={f} label={f} on={f === filter} onPress={() => setFilter(f)} />)}
      </ScrollView>

      {stencils.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyArt}><RoseArt size={110} /></View>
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
          ListEmptyComponent={<T.Small style={{ textAlign: 'center', marginTop: 24 }}>Nothing in {filter} yet.</T.Small>}
        />
      )}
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
  emptyArt: { width: 130, height: 150, borderRadius: 10, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
});
