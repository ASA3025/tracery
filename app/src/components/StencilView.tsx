import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, fonts } from '@/lib/theme';

/** Line art (black on transparent) shown as purple transfer lines on stencil paper. */
export function StencilView({ uri, style, mirror = false }: { uri: string; style?: StyleProp<ViewStyle>; mirror?: boolean }) {
  return (
    <View style={[styles.paper, style]}>
      <Image
        source={{ uri }}
        tintColor={colors.line}
        contentFit="contain"
        style={[StyleSheet.absoluteFill, { margin: 10 }, mirror && { transform: [{ scaleX: -1 }] }]}
        accessibilityLabel="Stencil"
      />
    </View>
  );
}

/**
 * Compare the original photo (left) with the stencil (right).
 * Drag sideways anywhere on the image and the divider follows your finger;
 * tap to jump it there. Runs on the UI thread (Reanimated) so it stays smooth,
 * and only grabs horizontal drags so the screen still scrolls vertically.
 */
export function BeforeAfter({ photoUri, stencilUri, height = 380 }: { photoUri: string; stencilUri: string; height?: number }) {
  const [width, setWidth] = useState(0);
  const w = useSharedValue(0);
  const pos = useSharedValue(START);
  const [a11yPos, setA11yPos] = useState(START);

  const pan = usePanGesture({
    maxPointers: 1,
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      'worklet';
      if (w.value) pos.value = clamp(e.x / w.value);
    },
    onUpdate: (e) => {
      'worklet';
      if (w.value) pos.value = clamp(e.x / w.value);
    },
  });
  const tap = useTapGesture({
    maxDuration: 400,
    onActivate: (e) => {
      'worklet';
      if (w.value) pos.value = withTiming(clamp(e.x / w.value), { duration: 220 });
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const revealStyle = useAnimatedStyle(() => ({ left: w.value * pos.value }));
  const handleStyle = useAnimatedStyle(() => ({ left: w.value * pos.value - 1 }));

  const nudge = (d: number) => {
    const next = clamp(pos.value + d);
    pos.value = withTiming(next, { duration: 180 });
    setA11yPos(next);
  };

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.compare, { height }]}
        onLayout={(e) => {
          w.value = e.nativeEvent.layout.width;
          setWidth(e.nativeEvent.layout.width);
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Compare photo and stencil"
        accessibilityHint="Drag sideways or tap to move the divider"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(a11yPos * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)}
      >
        {/* Fitted exactly like the stencil, so the two line up under the divider. */}
        <Image source={{ uri: photoUri }} contentFit="contain" style={[StyleSheet.absoluteFill, { margin: 10 }]} />
        <Animated.View pointerEvents="none" style={[styles.reveal, revealStyle]}>
          <View style={[styles.paper, { position: 'absolute', top: 0, bottom: 0, right: 0, width, borderRadius: 0 }]}>
            <Image source={{ uri: stencilUri }} tintColor={colors.line} contentFit="contain" style={[StyleSheet.absoluteFill, { margin: 10 }]} />
          </View>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.handle, handleStyle]}>
          <View style={styles.knob}><Text style={styles.knobText}>‹ ›</Text></View>
        </Animated.View>
        <View pointerEvents="none" style={styles.labels}>
          <Text style={styles.tag}>Photo</Text>
          <Text style={styles.tag}>Stencil</Text>
        </View>
      </View>
    </GestureDetector>
  );
}

const START = 0.5;
const clamp = (v: number) => {
  'worklet';
  return Math.max(0.02, Math.min(0.98, v));
};

const styles = StyleSheet.create({
  paper: { backgroundColor: colors.paper, borderRadius: 14, overflow: 'hidden' },
  compare: { borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface },
  reveal: { position: 'absolute', top: 0, bottom: 0, right: 0, overflow: 'hidden' },
  handle: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  knob: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  knobText: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 15 },
  labels: { position: 'absolute', bottom: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  tag: { fontFamily: fonts.semibold, fontSize: 12, color: colors.bone, backgroundColor: 'rgba(15,14,13,0.7)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, overflow: 'hidden' },
});
