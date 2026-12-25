/**
 * − 12.0 cm +
 * Tap for one small step, hold to run through sizes (faster after a moment),
 * or tap the number to type it.
 */
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, T } from '@/components/ui';
import { lengthInput, parseLength, stepLength, type Range } from '@/lib/length';
import { formatLength } from '@/lib/print';
import { colors, fonts } from '@/lib/theme';
import type { Units } from '@/lib/types';

const HOLD_AFTER_MS = 350;
const TICK_MS = 80;
/** Small steps at the start of a hold, before it speeds up. */
const SLOW_TICKS = 8;

type Props = Range & {
  value: number; // cm
  units: Units;
  /** What is being set, such as "Width on skin". */
  label: string;
  smallerLabel?: string;
  biggerLabel?: string;
  /** Every change, including each step while a button is held. */
  onChange: (cm: number) => void;
  /** The value settled on: after a tap, when a hold ends, or when a typed number is set. */
  onCommit?: (cm: number) => void;
};

export function LengthStepper({ value, units, min, max, label, smallerLabel = 'Smaller', biggerLabel = 'Bigger', onChange, onCommit }: Props) {
  const [typing, setTyping] = useState(false);
  const latest = useRef({ onChange, onCommit });
  useEffect(() => {
    latest.current = { onChange, onCommit };
  });
  const hold = useRef<{ timer: ReturnType<typeof setInterval>; from: number; cm: number } | null>(null);
  const wasHeld = useRef(false);

  const settle = (cm: number) => {
    latest.current.onChange(cm);
    latest.current.onCommit?.(cm);
  };
  const endHold = () => {
    if (!hold.current) return;
    const { timer, from, cm } = hold.current;
    clearInterval(timer);
    hold.current = null;
    if (cm !== from) latest.current.onCommit?.(cm);
  };
  const startHold = (dir: 1 | -1) => {
    endHold();
    wasHeld.current = true;
    let ticks = 0;
    const tick = () => {
      const h = hold.current;
      if (!h) return;
      const next = stepLength(h.cm, dir, units, { min, max }, ticks++ >= SLOW_TICKS);
      if (next === h.cm) return; // at the limit
      h.cm = next;
      latest.current.onChange(next);
    };
    hold.current = { from: value, cm: value, timer: setInterval(tick, TICK_MS) };
    tick();
  };
  // Leaving the screen mid-hold must stop the timer.
  useEffect(() => () => {
    if (hold.current) clearInterval(hold.current.timer);
  }, []);

  const button = (dir: 1 | -1) => {
    const atLimit = dir > 0 ? value >= max : value <= min;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir > 0 ? biggerLabel : smallerLabel}
        accessibilityHint="Hold to change it faster"
        accessibilityState={{ disabled: atLimit }}
        hitSlop={{ top: 8, bottom: 8 }}
        delayLongPress={HOLD_AFTER_MS}
        onPressIn={() => { wasHeld.current = false; }}
        onPress={() => { if (!wasHeld.current && !atLimit) settle(stepLength(value, dir, units, { min, max })); }}
        onLongPress={() => startHold(dir)}
        onPressOut={endHold}
        style={({ pressed }) => [styles.btn, pressed && styles.btnPressed, atLimit && { opacity: 0.4 }]}
      >
        <Text style={styles.btnText}>{dir > 0 ? '+' : '−'}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.row}>
      {button(-1)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${formatLength(value, units)}`}
        accessibilityHint="Type an exact size"
        hitSlop={{ top: 8, bottom: 8 }}
        onPress={() => setTyping(true)}
        style={({ pressed }) => [styles.valueBox, pressed && { opacity: 0.6 }]}
      >
        <Text style={styles.value}>{formatLength(value, units)}</Text>
      </Pressable>
      {button(1)}
      {typing ? (
        <TypeLength
          label={label}
          value={value}
          units={units}
          min={min}
          max={max}
          onCancel={() => setTyping(false)}
          onSet={(cm) => {
            setTyping(false);
            settle(cm);
          }}
        />
      ) : null}
    </View>
  );
}

function TypeLength({ label, value, units, min, max, onSet, onCancel }: Range & { label: string; value: number; units: Units; onSet: (cm: number) => void; onCancel: () => void }) {
  const [text, setText] = useState(lengthInput(value, units));
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const r = parseLength(text, units, { min, max });
    if ('error' in r) setError(r.error);
    else onSet(r.cm);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.card}>
          <T.Label>{label}</T.Label>
          <View style={[styles.field, error ? { borderColor: colors.danger } : null]}>
            <TextInput
              autoFocus
              selectTextOnFocus
              accessibilityLabel={`${label} in ${units === 'cm' ? 'centimetres' : 'inches'}`}
              value={text}
              onChangeText={(t) => {
                setText(t);
                setError(null);
              }}
              keyboardType="decimal-pad"
              maxLength={6}
              returnKeyType="done"
              // Stay open when the number is refused, so it can be corrected.
              submitBehavior="submit"
              onSubmitEditing={submit}
              style={styles.input}
            />
            <Text style={styles.unit}>{units}</Text>
          </View>
          {error ? (
            <T.Small accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</T.Small>
          ) : (
            <T.Small>{`Between ${lengthInput(min, units)} and ${lengthInput(max, units)} ${units}`}</T.Small>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button variant="secondary" title="Cancel" onPress={onCancel} style={{ flex: 1 }} />
            <Button title="Set" onPress={submit} style={{ flex: 1 }} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  btn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  btnPressed: { backgroundColor: colors.borderStrong },
  btnText: { fontFamily: fonts.semibold, fontSize: 20, color: colors.bone },
  valueBox: { minWidth: 68, height: 40, alignItems: 'center', justifyContent: 'center' },
  // The underline shows the number can be tapped.
  value: { fontFamily: fonts.semibold, fontSize: 15, color: colors.bone, textAlign: 'center', textDecorationLine: 'underline', textDecorationColor: colors.faint },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: colors.surface, borderRadius: 18, padding: 20, gap: 14, borderWidth: 1, borderColor: colors.border },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, paddingHorizontal: 14, height: 56 },
  input: { flex: 1, minWidth: 0, height: 54, fontFamily: fonts.semibold, fontSize: 22, color: colors.bone },
  unit: { fontFamily: fonts.medium, fontSize: 16, color: colors.subtle },
});
