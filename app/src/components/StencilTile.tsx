import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { prepareStencil } from '@/lib/decoded';
import { useStore } from '@/lib/store';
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

/** A stencil in a two-column grid. Opens it when tapped. */
export function StencilTile({ s }: { s: Stencil }) {
  const units = useStore((st) => st.settings.units);
  const size = units === 'cm' ? `${s.widthCm.toFixed(0)} cm` : `${(s.widthCm / 2.54).toFixed(1)} in`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={s.name} onPressIn={() => void prepareStencil(s)} onPress={() => router.push(`/stencil/${s.id}`)} style={styles.tile}>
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
  // Just under half, so an odd one out is as wide as the rest (there is a gap between columns).
  tile: { flex: 1, maxWidth: '48.2%', gap: 4 },
  thumb: { aspectRatio: 0.85, borderRadius: 14, backgroundColor: colors.paper, overflow: 'hidden', marginBottom: 4 },
  badge: { position: 'absolute', top: 8, left: 8, fontFamily: fonts.semibold, fontSize: 11, color: colors.bone, backgroundColor: 'rgba(15,14,13,0.75)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  name: { fontFamily: fonts.semibold, fontSize: 14, color: colors.bone },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.subtle },
});
