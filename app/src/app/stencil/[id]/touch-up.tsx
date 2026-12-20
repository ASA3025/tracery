import { BlendColor, Canvas, Group, Image as SkImageView, ImageFormat, Morphology, Path, useImage, type SkImage } from '@shopify/react-native-skia';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Slider from '@/components/Slider';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';

import { Icon } from '@/components/Icon';
import { Button, IconButton, Screen, Segmented, TopBar } from '@/components/ui';
import { writeBase64 } from '@/lib/files';
import { useStencil, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import { applyEdits, boldPx, brushArea, toPath, type Stroke, type Tool } from '@/lib/touchup';

/** Line weight change without making a new stencil: −1 thinner … +2 bolder. */
type Weight = '-1' | '0' | '1' | '2';
const WEIGHT_LABELS: Record<Weight, string> = { '-1': 'Thinner', '0': 'As drawn', '1': 'Thicker', '2': 'Bolder' };
/** Pixels of growth per step, scaled so a step looks the same at any file size (about 0.1 mm at 15 cm wide). */
const weightPx = (w: Weight, image: SkImage) => Number(w) * Math.max(1, image.width() / 1600);
const TOOLS: { tool: Tool; label: string; size: string }[] = [
  { tool: 'erase', label: 'Erase', size: 'Eraser' },
  { tool: 'pen', label: 'Draw', size: 'Pen' },
  { tool: 'bold', label: 'Bold', size: 'Brush' },
];

export default function TouchUp() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const updateStencil = useStore((st) => st.updateStencil);
  const image = useImage(s ? (s.cleanUri ?? s.previewUri) : null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>('erase');
  const [size, setSize] = useState(18);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [weight, setWeight] = useState<Weight>('0');
  const zoomStart = useRef(1);
  const current = useRef<Stroke | null>(null);
  // The stroke being drawn, mirrored from the ref so the canvas redraws as it grows.
  const [live, setLive] = useState<Stroke | null>(null);

  // Fit the line art inside the canvas, then apply the pinch zoom around the centre.
  const fit = useMemo(() => {
    if (!image || !box.w) return null;
    const scale = Math.min(box.w / image.width(), box.h / image.height()) * zoom;
    const w = image.width() * scale;
    const h = image.height() * scale;
    return { scale, x: (box.w - w) / 2, y: (box.h - h) / 2 };
  }, [image, box, zoom]);

  // Finished edits, baked in order; only the stroke being drawn is previewed live on top.
  const baked = useMemo(() => {
    if (!image) return null;
    const grow = weightPx(weight, image);
    return strokes.length || grow ? applyEdits(image, strokes, grow) : image;
  }, [image, strokes, weight]);

  const toImage = (x: number, y: number) => (fit ? { x: (x - fit.x) / fit.scale, y: (y - fit.y) / fit.scale } : { x, y });

  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: 0,
    runOnJS: true,
    onBegin: (e) => {
      if (!fit) return;
      current.current = { tool, width: size / fit.scale, points: [toImage(e.x, e.y)] };
      setLive({ ...current.current });
    },
    onUpdate: (e) => {
      if (!current.current) return;
      current.current.points.push(toImage(e.x, e.y));
      setLive({ ...current.current });
    },
    onFinalize: () => {
      const stroke = current.current;
      current.current = null;
      setLive(null);
      if (stroke) setStrokes((all) => [...all, stroke]);
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => {
      zoomStart.current = zoom;
      current.current = null;
      setLive(null);
    },
    onUpdate: (e) => setZoom(Math.max(1, Math.min(5, zoomStart.current * e.scale))),
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  if (!s) return <Redirect href="/(tabs)" />;


  const save = async () => {
    if (!image) return;
    if (!strokes.length && weight === '0') return router.back();
    setSaving(true);
    try {
      const png = applyEdits(image, strokes, weightPx(weight, image)).encodeToBase64(ImageFormat.PNG, 100);
      updateStencil(s.id, { cleanUri: writeBase64(s.id, 'clean.png', png) });
      router.back();
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    if (!strokes.length && weight === '0') return router.back();
    Alert.alert('Discard your changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  };

  return (
    <Screen padded={false}>
      <View style={{ paddingHorizontal: 24 }}>
        <TopBar
          left={<Button variant="ghost" title="Cancel" onPress={cancel} style={{ paddingHorizontal: 0 }} />}
          title="Touch up"
          right={<Button variant="ghost" title="Done" onPress={save} loading={saving} style={{ paddingHorizontal: 0 }} />}
        />
      </View>
      <GestureDetector gesture={gesture}>
        <View style={styles.paper} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {image && baked && fit ? (
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={[{ translateX: fit.x }, { translateY: fit.y }, { scale: fit.scale }]} layer>
                <SkImageView image={baked} x={0} y={0} width={image.width()} height={image.height()}>
                  <BlendColor color={colors.line} mode="srcIn" />
                </SkImageView>
                {live && live.tool === 'bold' ? (
                  <>
                    <Group clip={brushArea(live)}>
                      <SkImageView image={baked} x={0} y={0} width={image.width()} height={image.height()}>
                        <BlendColor color={colors.line} mode="srcIn" />
                        <Morphology operator="dilate" radius={boldPx(image.width())} />
                      </SkImageView>
                    </Group>
                    <Path path={toPath(live.points)} style="stroke" strokeWidth={live.width} strokeCap="round" strokeJoin="round" color={colors.accent} opacity={0.18} />
                  </>
                ) : live ? (
                  <Path
                    path={toPath(live.points)}
                    style="stroke"
                    strokeWidth={live.width}
                    strokeCap="round"
                    strokeJoin="round"
                    color={colors.line}
                    blendMode={live.tool === 'erase' ? 'clear' : 'srcOver'}
                  />
                ) : null}
              </Group>
            </Canvas>
          ) : null}
          <Text style={styles.zoom}>Pinch to zoom · {Math.round(zoom * 100)}%</Text>
        </View>
      </GestureDetector>
      <View style={styles.panel}>
        {tool === 'bold' ? <Text style={styles.hint}>Paint over the lines you want bolder. Paint again to go bolder still.</Text> : null}
        <Segmented<Weight> options={['-1', '0', '1', '2']} labels={WEIGHT_LABELS} value={weight} onChange={setWeight} />
        <View style={styles.sizeRow}>
          <Text style={styles.sizeLabel}>{TOOLS.find((t) => t.tool === tool)!.size} size</Text>
          <Text style={styles.sizeValue}>{size} px</Text>
        </View>
        <Slider value={size} min={4} max={48} onChange={setSize} label={`${TOOLS.find((t) => t.tool === tool)!.size} size`} />
        <View style={styles.tools}>
          {TOOLS.map(({ tool: t, label }) => {
            const on = tool === t;
            return (
              <Pressable
                key={t}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setTool(t)}
                style={[styles.tool, on && { backgroundColor: colors.accent }]}
              >
                <Icon name={t} color={on ? colors.accentInk : colors.bone} />
                <Text style={[styles.toolText, { color: on ? colors.accentInk : colors.bone }]}>{label}</Text>
              </Pressable>
            );
          })}
          <IconButton name="undo" label="Undo" onPress={() => setStrokes((x) => x.slice(0, -1))} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  paper: { flex: 1, backgroundColor: colors.paper, marginHorizontal: 16, borderRadius: 20, overflow: 'hidden' },
  zoom: { position: 'absolute', top: 12, alignSelf: 'center', fontFamily: fonts.semibold, fontSize: 12, color: colors.bone, backgroundColor: 'rgba(15,14,13,0.7)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, overflow: 'hidden' },
  panel: { padding: 24, paddingBottom: 32, gap: 12 },
  sizeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sizeLabel: { fontFamily: fonts.semibold, fontSize: 15, color: colors.bone },
  sizeValue: { fontFamily: fonts.body, fontSize: 15, color: colors.subtle },
  tools: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  tool: { flex: 1, height: 52, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  toolText: { fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle },
});
