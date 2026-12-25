import { StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { IconButton } from '@/components/ui';
import { colors, fonts } from '@/lib/theme';

export function SearchField({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <View style={styles.box}>
      <Icon name="search" size={20} color={colors.subtle} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        accessibilityLabel={placeholder}
        autoFocus={autoFocus}
        autoCorrect={false}
        returnKeyType="search"
        style={styles.input}
      />
      {value ? <IconButton name="close" label="Clear search" color={colors.subtle} onPress={() => onChange('')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, paddingLeft: 14, paddingRight: 4 },
  input: { flex: 1, height: 46, fontFamily: fonts.body, fontSize: 16, color: colors.bone },
});
