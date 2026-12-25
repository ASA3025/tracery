import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/lib/theme';
import type { Collection, Stencil } from '@/lib/types';

/** A collection in a two-column grid: up to four of its stencils, its name and how many it holds. */
export function CollectionTile({ c, stencils, onLongPress }: { c: Collection; stencils: Stencil[]; onLongPress: () => void }) {
  const count = stencils.length === 1 ? '1 stencil' : `${stencils.length} stencils`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${c.name}, ${count}`} onPress={() => router.push(`/collections/${c.id}`)} onLongPress={onLongPress} style={styles.tile}>
      <View style={styles.cover}>
        {[0, 1, 2, 3].map((i) => {
          const s = stencils[i];
          return (
            <View key={i} style={[styles.cell, s && { backgroundColor: colors.paper }]}>
              {s ? <Image source={{ uri: s.cleanUri ?? s.previewUri }} tintColor={colors.line} contentFit="contain" style={StyleSheet.absoluteFill} /> : null}
            </View>
          );
        })}
      </View>
      <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
      <Text style={styles.meta}>{count}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Just under half, so an odd one out is as wide as the rest (there is a gap between columns).
  tile: { flex: 1, maxWidth: '48.2%', gap: 4 },
  cover: { aspectRatio: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4, borderRadius: 14, overflow: 'hidden', marginBottom: 4 },
  cell: { flexGrow: 1, flexBasis: '45%', height: '48.5%', backgroundColor: colors.surface, overflow: 'hidden' },
  name: { fontFamily: fonts.semibold, fontSize: 14, color: colors.bone },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.subtle },
});
