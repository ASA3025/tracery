/** Small dependency-free slider (RN core has none). */
import { useEffect, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { colors } from '@/lib/theme';

export default function Slider({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  const [width, setWidth] = useState(0);
  const w = useRef(0);
  // The pan handlers are made once, so they read the latest props through a ref
  // (otherwise they keep calling the first render's onChange, min and max).
  const latest = useRef({ onChange, min, max });
  useEffect(() => {
    latest.current = { onChange, min, max };
  });
  const set = (x: number) => {
    if (!w.current) return;
    const { onChange: change, min: lo, max: hi } = latest.current;
    const t = Math.max(0, Math.min(1, x / w.current));
    change(Math.round(lo + t * (hi - lo)));
  };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => set(e.nativeEvent.locationX),
      onPanResponderMove: (e) => set(e.nativeEvent.locationX),
    }),
  ).current;
  const t = (value - min) / (max - min);
  return (
    <View
      style={styles.hit}
      onLayout={(e) => {
        w.current = e.nativeEvent.layout.width;
        setWidth(e.nativeEvent.layout.width);
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? 2 : -2))))}
      {...responder.panHandlers}
    >
      <View style={styles.track}>
        <View style={[styles.fill, { width: t * width }]} />
      </View>
      <View style={[styles.thumb, { left: t * width - 12 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { height: 32, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  thumb: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: colors.white },
});
