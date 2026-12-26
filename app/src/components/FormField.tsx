/** Text boxes for the sign-in and password forms. */
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErrorText, T } from '@/components/ui';
import { PASSWORD_MIN, passwordStrength } from '@/lib/password';
import { colors, fonts } from '@/lib/theme';

import { Icon } from './Icon';

const LEVEL_COLORS = [colors.danger, colors.danger, colors.warning, colors.good, colors.success] as const;

/** Four segments that fill and change colour as the password gets stronger. The word says it too, not only the colour. */
export function StrengthBar({ password, email }: { password: string; email: string }) {
  if (!password) return <T.Small>At least {PASSWORD_MIN} characters</T.Small>;
  const { level, label, tip } = passwordStrength(password, email);
  const color = LEVEL_COLORS[level];
  return (
    <View style={{ gap: 6, marginTop: 2 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Password strength: ${label}.${tip ? ` ${tip}.` : ''}`}>
      <View style={styles.strengthTrack}>
        {[1, 2, 3, 4].map((n) => (
          <View key={n} style={[styles.strengthSegment, n <= Math.max(level, 1) && { backgroundColor: color, opacity: level === 0 ? 0.5 : 1 }]} />
        ))}
      </View>
      <T.Small>
        <Text style={{ color, fontFamily: fonts.semibold }}>{label}</Text>
        {tip ? `  ${tip}` : ''}
      </T.Small>
    </View>
  );
}

export function MatchNote({ password, confirm }: { password: string; confirm: string }) {
  if (!confirm) return null;
  if (confirm === password) return <T.Small style={{ color: colors.success }}>Passwords match</T.Small>;
  // Still typing and right so far: don't call it a mistake yet.
  if (password.startsWith(confirm)) return null;
  return <T.Small accessibilityLiveRegion="polite" style={{ color: colors.danger }}>Passwords don’t match</T.Small>;
}

export function Field({
  label,
  value,
  onChange,
  onFocus,
  onBlur,
  error,
  secure,
  visible = false,
  onToggleVisible,
  note,
  children,
  editable = true,
  keyboardType,
  textContentType,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Shown in red under the box, which turns red too. */
  error?: string;
  secure?: boolean;
  /** Show a secure field's text instead of dots. */
  visible?: boolean;
  onToggleVisible?: () => void;
  /** Beside the label, so the keyboard can't cover it. */
  note?: ReactNode;
  /** Under the box. */
  children?: ReactNode;
  editable?: boolean;
  keyboardType?: 'email-address' | 'number-pad';
  textContentType?: 'name' | 'username' | 'emailAddress' | 'password' | 'newPassword' | 'oneTimeCode';
  autoComplete?: 'name' | 'email' | 'current-password' | 'new-password' | 'one-time-code';
}) {
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.labelRow}>
        <T.Label>{label}</T.Label>
        {note}
      </View>
      <View>
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={onFocus}
          onBlur={onBlur}
          secureTextEntry={secure && !visible}
          editable={editable}
          autoCapitalize={textContentType === 'name' ? 'words' : 'none'}
          autoCorrect={false}
          keyboardType={keyboardType}
          textContentType={textContentType}
          autoComplete={autoComplete}
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          style={[styles.input, onToggleVisible && { paddingRight: 52 }, !editable && { opacity: 0.6 }, error ? { borderColor: colors.danger } : null]}
        />
        {onToggleVisible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            onPress={onToggleVisible}
            style={({ pressed }) => [styles.eye, pressed && { opacity: 0.6 }]}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} color={colors.subtle} />
          </Pressable>
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { fontFamily: fonts.body, fontSize: 16, color: colors.bone, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 52 },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  eye: { position: 'absolute', right: 0, top: 0, width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  strengthTrack: { flexDirection: 'row', gap: 5 },
  strengthSegment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong },
});
