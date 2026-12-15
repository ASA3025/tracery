import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { NameModal } from '@/components/NameModal';
import { Button, T } from '@/components/ui';
import { useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

/** Tick the collections a stencil belongs to, or make a new one. */
export function CollectionPicker({ stencilId, visible, onClose }: { stencilId: string; visible: boolean; onClose: () => void }) {
  const collections = useStore((s) => s.collections);
  const stencil = useStore((s) => s.stencils.find((x) => x.id === stencilId));
  const inIds = stencil?.collections ?? [];
  const toggle = useStore((s) => s.toggleInCollection);
  const add = useStore((s) => s.addCollection);
  const [naming, setNaming] = useState(false);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={styles.sheet}>
        <T.Label>Add to collection</T.Label>
        <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
          {collections.length === 0 ? <T.Small>No collections yet. Make one below.</T.Small> : null}
          {collections.map((c) => {
            const on = inIds.includes(c.id);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => toggle(stencilId, c.id)}
                style={[styles.row, on && { borderColor: colors.accent }]}
              >
                <Text style={styles.rowText} numberOfLines={1}>{c.name}</Text>
                {on ? <Icon name="check" size={20} color={colors.accent} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        <Button variant="secondary" title="+ New collection" onPress={() => setNaming(true)} />
        <Button title="Done" onPress={onClose} />
      </View>
      <NameModal
        visible={naming}
        title="New collection"
        initial=""
        placeholder="e.g. Flash sheet, Client: Sam, Roses"
        onCancel={() => setNaming(false)}
        onSave={(name) => {
          toggle(stencilId, add(name));
          setNaming(false);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 24, paddingBottom: 40, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 50 },
  rowText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.bone },
});
