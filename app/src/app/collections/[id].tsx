import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { SearchField } from '@/components/SearchField';
import { StencilTile } from '@/components/StencilTile';
import { goBackOrHome, IconButton, Screen, T, TopBar } from '@/components/ui';
import { useCollectionEditor } from '@/components/useCollectionEditor';
import { searchStencils } from '@/lib/search';
import { useStore } from '@/lib/store';

/** The stencils in one collection. */
export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const collection = useStore((s) => s.collections.find((c) => c.id === id));
  const stencils = useStore((s) => s.stencils);
  const [query, setQuery] = useState('');
  const { edit, modal } = useCollectionEditor({ onDeleted: goBackOrHome });
  const all = useMemo(() => stencils.filter((s) => s.collections?.includes(id)), [stencils, id]);
  const items = useMemo(() => searchStencils(all, query.trim()), [all, query]);

  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <TopBar
          title={collection?.name}
          right={collection ? <IconButton name="more" label="Rename or delete collection" onPress={() => edit(collection)} /> : null}
        />
        {all.length > 0 ? <SearchField value={query} onChange={setQuery} placeholder="Search this collection" /> : null}
      </View>
      <FlatList
        data={items}
        keyExtractor={(s) => s.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <StencilTile s={item} />}
        ListEmptyComponent={
          <T.Small style={styles.empty}>
            {all.length > 0
              ? `Nothing called "${query.trim()}" in here.`
              : collection
                ? 'Nothing in here yet. Open a stencil and tap Add to collection.'
                : 'This collection has been deleted.'}
          </T.Small>
        }
      />
      {modal}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 24, gap: 8 },
  list: { paddingHorizontal: 24, paddingBottom: 40, gap: 12 },
  empty: { textAlign: 'center', marginTop: 24 },
});
