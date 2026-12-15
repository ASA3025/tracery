import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, TextInput, View } from 'react-native';

import { Button, T } from '@/components/ui';
import { colors, fonts } from '@/lib/theme';

/** Small "type a name" sheet (Alert.prompt is iOS-only). */
export function NameModal({ visible, title, initial, placeholder, onSave, onCancel }: {
  visible: boolean;
  title: string;
  initial: string;
  placeholder?: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (visible) setName(initial);
  }, [visible, initial]);
  const ok = name.trim().length > 0;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.card}>
          <T.Label>{title}</T.Label>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            placeholder={placeholder}
            placeholderTextColor={colors.faint}
            maxLength={40}
            returnKeyType="done"
            onSubmitEditing={() => ok && onSave(name)}
            style={styles.input}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button variant="secondary" title="Cancel" onPress={onCancel} style={{ flex: 1 }} />
            <Button title="Save" disabled={!ok} onPress={() => onSave(name)} style={{ flex: 1 }} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: colors.surface, borderRadius: 18, padding: 20, gap: 14, borderWidth: 1, borderColor: colors.border },
  input: { fontFamily: fonts.body, fontSize: 16, color: colors.bone, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 48 },
});
