import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
// Gesture-handler's ScrollView so in-page gestures (like the before/after slider) and scrolling cooperate.
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius } from '@/lib/theme';

import { Icon } from './Icon';

const tap = () => {
  if (Platform.OS !== 'web') void Haptics.selectionAsync();
};

type TProps = TextProps & { style?: StyleProp<TextStyle> };
export const T = {
  Display: (p: TProps) => <Text {...p} style={[s.display, p.style]} />,
  Title: (p: TProps) => <Text {...p} style={[s.title, p.style]} />,
  Body: (p: TProps) => <Text {...p} style={[s.body, p.style]} />,
  Small: (p: TProps) => <Text {...p} style={[s.small, p.style]} />,
  Label: (p: TProps) => <Text {...p} style={[s.label, p.style]} />,
  Eyebrow: (p: TProps) => <Text {...p} style={[s.eyebrow, p.style]} />,
};

export function Screen({ children, scroll = false, padded = true, header, footer, error, style }: { children: ReactNode; scroll?: boolean; padded?: boolean; /** Stays put while the page scrolls. */ header?: ReactNode; footer?: ReactNode; /** A red message above the footer, or floating over a full-bleed page so its canvas doesn't change size. */ error?: string | null; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  const pad = padded ? { paddingHorizontal: 24 } : null;
  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      {header ? <View style={pad}>{header}</View> : null}
      {scroll ? (
        // "handled": with the keyboard up, buttons in the page work on the first tap.
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[pad, { paddingBottom: 24, gap: 16 }, style]} showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1, gap: 16 }, pad, style]}>{children}</View>
      )}
      {error && padded ? (
        <View style={[pad, { paddingTop: 10, paddingBottom: footer ? 2 : 12 }]}>
          <ErrorText style={{ textAlign: 'center' }}>{error}</ErrorText>
        </View>
      ) : null}
      {footer ? <View style={[pad, { paddingBottom: Math.max(insets.bottom, 16), paddingTop: 8, gap: 10 }]}>{footer}</View> : null}
      {error && !padded ? (
        <View pointerEvents="none" style={[s.floatingError, { top: insets.top + 64 }]}>
          <ErrorText style={{ textAlign: 'center' }}>{error}</ErrorText>
        </View>
      ) : null}
    </View>
  );
}

/** The page's error message for `Screen`. Forgotten when the artist leaves the page, or after `hideAfterMs`. */
export function useScreenError(hideAfterMs?: number) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!error || !hideAfterMs) return;
    const timer = setTimeout(() => setError(null), hideAfterMs);
    return () => clearTimeout(timer);
  }, [error, hideAfterMs]);
  useFocusEffect(useCallback(() => () => setError(null), []));
  return [error, setError] as const;
}

/** Goes back, or home to the Library when there is nothing to go back to. */
export const goBackOrHome = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

export function TopBar({ title, left, right, onBack }: { title?: string; left?: ReactNode; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={s.topBar}>
      <View style={s.topSide}>
        {left ?? <IconButton name="back" label="Back" onPress={onBack ?? goBackOrHome} />}
      </View>
      {title ? <T.Title style={{ fontSize: 18, flexShrink: 1 }} numberOfLines={1}>{title}</T.Title> : <View />}
      <View style={[s.topSide, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

export function IconButton({ name, label, onPress, color }: { name: Parameters<typeof Icon>[0]['name']; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.6 }]}>
      <Icon name={name} color={color} />
    </Pressable>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'light' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
};
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style }: ButtonProps) {
  const v = buttonVariants[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [s.button, v.box, (pressed || disabled) && { opacity: disabled ? 0.45 : 0.85 }, style]}
    >
      {loading ? <ActivityIndicator color={v.text.color} /> : (<>{icon}<Text style={[s.buttonText, v.text]}>{title}</Text></>)}
    </Pressable>
  );
}
const buttonVariants = {
  primary: { box: { backgroundColor: colors.accent }, text: { color: colors.accentInk } },
  secondary: { box: { borderWidth: 1, borderColor: colors.borderStrong }, text: { color: colors.bone } },
  ghost: { box: { height: 44 }, text: { color: colors.subtle, fontFamily: fonts.medium, fontSize: 15 } },
  light: { box: { backgroundColor: colors.bone }, text: { color: colors.ink } },
  danger: { box: { borderWidth: 1, borderColor: colors.borderStrong }, text: { color: colors.danger } },
} as const;

/** A red message on the page, read out by VoiceOver when it appears. */
export function ErrorText({ children, style }: { children: string; style?: StyleProp<TextStyle> }) {
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(children);
  }, [children]);
  return <T.Small accessibilityRole="alert" accessibilityLiveRegion="polite" style={[{ color: colors.danger }, style]}>{children}</T.Small>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      hitSlop={10}
      onPress={() => {
        tap();
        onChange(!value);
      }}
      style={[s.switch, { backgroundColor: value ? colors.accent : colors.borderStrong, justifyContent: value ? 'flex-end' : 'flex-start' }]}
    >
      <View style={s.knob} />
    </Pressable>
  );
}

export function Segmented<V extends string>({ options, value, onChange, style, labels }: { options: readonly V[]; value: V | null; onChange: (v: V) => void; style?: StyleProp<ViewStyle>; labels?: Partial<Record<V, string>> }) {
  return (
    <View style={[s.segment, style]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o);
            }}
            style={[s.segmentItem, on && { backgroundColor: colors.bone }]}
          >
            <Text style={[s.segmentText, { color: on ? colors.ink : colors.boneDim }]}>{labels?.[o] ?? o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress, onLongPress }: { label: string; on: boolean; onPress: () => void; onLongPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={[s.chip, { borderColor: on ? colors.bone : colors.borderStrong, backgroundColor: on ? colors.bone : 'transparent' }]}
    >
      <Text style={[s.chipText, { color: on ? colors.ink : colors.boneDim }]}>{label}</Text>
    </Pressable>
  );
}

export function Pill({ children, tone = 'accent' }: { children: ReactNode; tone?: 'accent' | 'muted' }) {
  return (
    <View style={[s.pill, tone === 'muted' && { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }]}>
      <Text style={[s.pillText, tone === 'muted' && { color: colors.boneDim }]}>{children}</Text>
    </View>
  );
}

export function UsageMeter({ left, total, label = 'AI stencils this month', note }: { left: number; total: number; label?: string; note?: string }) {
  total = Math.max(total, left); // bonus and bought stencils can take it past the usual total
  const used = total > 0 ? Math.min(1, (total - left) / total) : 1;
  return (
    <View style={{ gap: 10 }} accessible accessibilityLabel={`${label}: ${left} of ${total} left`}>
      <View style={s.rowBetween}>
        <T.Label>{label}</T.Label>
        {note ? <T.Small>{note}</T.Small> : null}
      </View>
      <View style={s.meterTrack}>
        <View style={[s.meterFill, { width: `${(1 - used) * 100}%` }]} />
      </View>
      <T.Small style={{ color: colors.boneDim }}>
        <Text style={{ color: colors.bone, fontFamily: fonts.semibold }}>{left}</Text> left of {total}
      </T.Small>
    </View>
  );
}

export function Row({ label, value, onPress, right, danger }: { label: string; value?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  const content = (
    <>
      <Text style={[s.rowLabel, danger && { color: colors.danger }]}>{label}</Text>
      <View style={s.rowEnd}>
        {value ? <Text style={s.rowValue}>{value}</Text> : null}
        {right}
        {onPress && !right ? <Icon name="chevron" size={16} color={colors.faint} /> : null}
      </View>
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>{content}</Pressable>
  ) : (
    <View style={s.row}>{content}</View>
  );
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      {title ? <T.Eyebrow style={{ color: colors.subtle }}>{title}</T.Eyebrow> : null}
      <View style={s.group}>{children}</View>
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  display: { fontFamily: fonts.display, fontSize: 32, lineHeight: 35, letterSpacing: -0.8, color: colors.bone },
  title: { fontFamily: fonts.display, fontSize: 24, letterSpacing: -0.4, color: colors.bone },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.muted },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.subtle },
  label: { fontFamily: fonts.semibold, fontSize: 15, color: colors.bone },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0.8, textTransform: 'uppercase', color: colors.accent },
  floatingError: { position: 'absolute', left: 24, right: 24, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.surface },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  topSide: { minWidth: 64 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 },
  button: { height: 56, borderRadius: 16, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 17 },
  card: { borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 },
  switch: { width: 50, height: 30, borderRadius: radius.pill, padding: 3, flexDirection: 'row' },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.white },
  segment: { flexDirection: 'row', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, padding: 3 },
  segmentItem: { flex: 1, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontFamily: fonts.semibold, fontSize: 14 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fonts.semibold, fontSize: 14 },
  pill: { alignSelf: 'flex-start', backgroundColor: colors.accentWash, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { fontFamily: fonts.medium, fontSize: 13, color: colors.accentSoft },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  meterTrack: { height: 8, borderRadius: 4, backgroundColor: colors.borderStrong, overflow: 'hidden' },
  meterFill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  group: { borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 8, gap: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.bone },
  // Long values (an email address) wrap instead of running off the card.
  rowEnd: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  rowValue: { fontFamily: fonts.body, fontSize: 15, color: colors.subtle, flexShrink: 1, minWidth: 0, textAlign: 'right' },
});
