import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { CollectionTile } from '@/components/CollectionTile';
import { SearchField } from '@/components/SearchField';
import { StencilTile } from '@/components/StencilTile';
import { Button, IconButton, Screen, T, TopBar } from '@/components/ui';
import { useCollectionEditor } from '@/components/useCollectionEditor';
import { rowsOf, searchCollections, searchStencils } from '@/lib/search';
import { useStore } from '@/lib/store';
import type { Collection, Stencil } from '@/lib/types';

type Line =
  | { key: string; heading: string }
  | { key: string; collections: Collection[] }
  | { key: string; stencils: Stencil[] };

/** Every collection in one place. Searching also finds single stencils by name. */
export default function Collections() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const collections = useStore((s) => s.collections);
  const stencils = useStore((s) => s.stencils);
  const [query, setQuery] = useState('');
  const { edit, create, modal } = useCollectionEditor({ onCreated: () => setQuery('') });
  const searching = query.trim().length > 0;

  const inCollection = useMemo(() => {
    const map = new Map<string, Stencil[]>();
    for (const s of stencils) for (const id of s.collections ?? []) map.set(id, [...(map.get(id) ?? []), s]);
    return map;
  }, [stencils]);

  const lines = useMemo(() => {
    const q = query.trim();
    const foundCollections = searchCollections(collections, q);
    const foundStencils = q ? searchStencils(stencils, q) : [];
    const out: Line[] = [];
    if (q && foundCollections.length) out.push({ key: 'h-collections', heading: `Collections (${foundCollections.length})` });
    for (const row of rowsOf(foundCollections)) out.push({ key: `c-${row[0].id}`, collections: row });
    if (foundStencils.length) out.push({ key: 'h-stencils', heading: `Stencils (${foundStencils.length})` });
    for (const row of rowsOf(foundStencils)) out.push({ key: `s-${row[0].id}`, stencils: row });
    return out;
  }, [collections, stencils, query]);

  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <TopBar title="Collections" right={<IconButton name="plus" label="New collection" onPress={create} />} />
        <SearchField value={query} onChange={setQuery} placeholder="Search collections and stencils" autoFocus={focus === '1'} />
      </View>
      <FlatList
        data={lines}
        keyExtractor={(l) => l.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        renderItem={({ item }) =>
          'heading' in item ? (
            <T.Label accessibilityRole="header">{item.heading}</T.Label>
          ) : (
            <View style={styles.row}>
              {'collections' in item
                ? item.collections.map((c) => <CollectionTile key={c.id} c={c} stencils={inCollection.get(c.id) ?? []} onLongPress={() => edit(c)} />)
                : item.stencils.map((s) => <StencilTile key={s.id} s={s} />)}
            </View>
          )
        }
        ListEmptyComponent={
          searching ? (
            <T.Small style={styles.empty}>{`Nothing called "${query.trim()}".`}</T.Small>
          ) : (
            <View style={{ gap: 16 }}>
              <T.Small style={styles.empty}>No collections yet. Use them to group stencils by client, style or flash sheet.</T.Small>
              <Button title="New collection" onPress={create} />
            </View>
          )
        }
      />
      {modal}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 24, gap: 8 },
  list: { paddingHorizontal: 24, paddingBottom: 40, gap: 16 },
  row: { flexDirection: 'row', gap: 12 },
  empty: { textAlign: 'center', marginTop: 24 },
});
