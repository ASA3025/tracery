import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { NameModal } from '@/components/NameModal';
import { useStore } from '@/lib/store';
import type { Collection } from '@/lib/types';

/** Making, renaming and deleting collections. Render `modal` somewhere on the screen. */
export function useCollectionEditor({ onCreated, onDeleted }: { onCreated?: (id: string) => void; onDeleted?: (id: string) => void } = {}) {
  const addCollection = useStore((s) => s.addCollection);
  const renameCollection = useStore((s) => s.renameCollection);
  const deleteCollection = useStore((s) => s.deleteCollection);
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);

  const edit = ({ id, name }: Collection) => {
    const del = () =>
      Alert.alert(`Delete "${name}"?`, 'The stencils stay in your library.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { deleteCollection(id); onDeleted?.(id); } },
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

  const modal = (
    <NameModal
      visible={naming !== null}
      title={naming?.id ? 'Rename collection' : 'New collection'}
      initial={naming?.name ?? ''}
      placeholder="e.g. Flash sheet, Client: Sam, Roses"
      onCancel={() => setNaming(null)}
      onSave={(name) => {
        if (naming?.id) renameCollection(naming.id, name);
        else onCreated?.(addCollection(name));
        setNaming(null);
      }}
    />
  );

  return { edit, create: () => setNaming({ id: null, name: '' }), modal };
}
