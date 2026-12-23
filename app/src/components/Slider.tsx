/**
 * Small slider (RN core has none). Drag anywhere along it or tap to jump.
 *
 * Uses react-native-gesture-handler like the before/after slider: React
 * Native's PanResponder lost the drag to gesture-handler (the screen's
 * ScrollView and canvases), so only taps got through. The finger position is
 * read relative to the whole slider; the track and thumb take no touches, so
 * starting a drag on the thumb no longer reads as the far left.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';

import { colors } from '@/lib/theme';

export default function Slider({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  const [width, setWidth] = useState(0);
  // Gesture callbacks read the latest props through a ref, whenever they were made.
  const latest = useRef({ onChange, min, max, width });
  useEffect(() => {
    latest.current = { onChange, min, max, width };
  });
  const set = (x: number) => {
    const { onChange: change, min: lo, max: hi, width: w } = latest.current;
    if (!w) return;
    const t = Math.max(0, Math.min(1, x / w));
    change(Math.round(lo + t * (hi - lo)));
  };

  const pan = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    // Take sideways drags straight away; let vertical swipes scroll the screen.
    activeOffsetX: [-3, 3],
    failOffsetY: [-14, 14],
    onActivate: (e) => set(e.x),
    onUpdate: (e) => set(e.x),
  });
  const tap = useTapGesture({
    runOnJS: true,
    maxDuration: 400,
    onActivate: (e) => set(e.x),
  });
  const gesture = useCompetingGestures(pan, tap);

  const t = max > min ? (value - min) / (max - min) : 0;
  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.hit}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? 2 : -2))))}
      >
        <View style={styles.track} pointerEvents="none">
          <View style={[styles.fill, { width: t * width }]} />
        </View>
        <View style={[styles.thumb, { left: t * width - 12 }]} pointerEvents="none" />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // Taller than it looks so it is easy to grab.
  hit: { height: 40, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  thumb: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: colors.white },
});
