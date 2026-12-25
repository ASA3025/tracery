import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { StencilTile } from '@/components/StencilTile';
import { Button, Card, Chip, IconButton, Screen, T, UsageMeter } from '@/components/ui';
import { useCollectionEditor } from '@/components/useCollectionEditor';
import { useDraft } from '@/lib/draft';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { config } from '@/lib/config';
import { colors } from '@/lib/theme';

export default function Library() {
  const stencils = useStore((s) => s.stencils);
  const account = useStore((s) => s.account);
  const collections = useStore((s) => s.collections);
  const [filter, setFilter] = useState<string>('all');
  const { edit, create, modal } = useCollectionEditor({ onCreated: setFilter, onDeleted: () => setFilter('all') });
  const active = collections.find((c) => c.id === filter);
  const items = useMemo(
    () => (active ? stencils.filter((s) => s.collections?.includes(active.id)) : stencils),
    [stencils, active],
  );

  const subscribed = isSubscribed(account);

  const startNew = () => {
    useDraft.getState().reset();
    router.push('/new');
  };

  return (
    <Screen padded={false}>
      <View style={styles.header}>
        <T.Title accessibilityRole="header" style={{ fontSize: 28 }}>Library</T.Title>
        <View style={styles.headerIcons}>
          {stencils.length > 0 || collections.length > 0 ? (
            <IconButton name="search" label="Search" onPress={() => router.push({ pathname: '/collections', params: { focus: '1' } })} />
          ) : null}
          <IconButton name="gear" label="Settings" onPress={() => router.push('/settings')} />
        </View>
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

      {collections.length > 0 ? (
        <View style={styles.collectionsHead}>
          <T.Label accessibilityRole="header">Collections</T.Label>
          <Pressable accessibilityRole="button" accessibilityLabel="See all collections" hitSlop={12} onPress={() => router.push('/collections')}>
            <T.Small style={{ color: colors.accentText }}>See all ({collections.length})</T.Small>
          </Pressable>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={{ flexGrow: 0, flexShrink: 0 }}>
        <Chip label="All" on={!active} onPress={() => setFilter('all')} />
        {collections.map((c) => (
          <Chip key={c.id} label={c.name} on={c.id === filter} onPress={() => setFilter(c.id)} onLongPress={() => edit(c)} />
        ))}
        <Chip label="+ New collection" on={false} onPress={() => create()} />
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
          renderItem={({ item }) => <StencilTile s={item} />}
          ListEmptyComponent={
            <T.Small style={{ textAlign: 'center', marginTop: 24 }}>
              Nothing in {active?.name ?? 'this collection'} yet. Open a stencil and tap Add to collection.
            </T.Small>
          }
        />
      )}

      {modal}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  headerIcons: { flexDirection: 'row', gap: 14 },
  collectionsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, marginBottom: -6 },
  filters: { paddingHorizontal: 24, gap: 8 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 40 },
  emptyArt: { width: 130, height: 150, borderRadius: 10, backgroundColor: colors.paper, overflow: 'hidden', marginBottom: 8 },
});
