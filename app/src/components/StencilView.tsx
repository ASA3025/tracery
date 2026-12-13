import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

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

/** Drag to compare the original photo (left) with the stencil (right). */
export function BeforeAfter({ photoUri, stencilUri, height = 380 }: { photoUri: string; stencilUri: string; height?: number }) {
  const [width, setWidth] = useState(0);
  const [pos, setPos] = useState(0.46);
  const widthRef = useRef(0);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => widthRef.current && setPos(clamp(e.nativeEvent.locationX / widthRef.current)),
      onPanResponderMove: (e) => widthRef.current && setPos(clamp(e.nativeEvent.locationX / widthRef.current)),
    }),
  ).current;
  const split = width * pos;
  return (
    <View
      style={[styles.compare, { height }]}
      onLayout={(e) => {
        widthRef.current = e.nativeEvent.layout.width;
        setWidth(e.nativeEvent.layout.width);
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Compare photo and stencil"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pos * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => setPos((p) => clamp(p + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))}
      {...responder.panHandlers}
    >
      <Image source={{ uri: photoUri }} contentFit="cover" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[styles.reveal, { left: split }]}>
        <View style={[styles.paper, { position: 'absolute', top: 0, bottom: 0, right: 0, width, borderRadius: 0 }]}>
          <Image source={{ uri: stencilUri }} tintColor={colors.line} contentFit="contain" style={[StyleSheet.absoluteFill, { margin: 10 }]} />
        </View>
      </View>
      <View pointerEvents="none" style={[styles.handle, { left: split - 1 }]}>
        <View style={styles.knob}><Text style={styles.knobText}>‹ ›</Text></View>
      </View>
      <View pointerEvents="none" style={styles.labels}>
        <Text style={styles.tag}>Photo</Text>
        <Text style={styles.tag}>Stencil</Text>
      </View>
    </View>
  );
}

const clamp = (v: number) => Math.max(0.02, Math.min(0.98, v));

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
