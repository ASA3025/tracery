import { BlendColor, BlendMode, Canvas, Group, Image as SkImageView, ImageFormat, Morphology, Path, Skia, useImage, type SkImage, type SkPath } from '@shopify/react-native-skia';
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

type Tool = 'erase' | 'pen';
/** Line weight change without making a new stencil: −1 thinner … +2 bolder. */
type Weight = '-1' | '0' | '1' | '2';
const WEIGHT_LABELS: Record<Weight, string> = { '-1': 'Thinner', '0': 'As drawn', '1': 'Thicker', '2': 'Bolder' };
/** Pixels of growth per step, scaled so a step looks the same at any file size (about 0.1 mm at 15 cm wide). */
const weightPx = (w: Weight, image: SkImage) => Number(w) * Math.max(1, image.width() / 1600);
type Stroke = { tool: Tool; width: number; points: { x: number; y: number }[] };

const toPath = (pts: Stroke['points']): SkPath => {
  const p = Skia.PathBuilder.Make();
  if (!pts.length) return p.build();
  p.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) p.lineTo(pts[0].x + 0.1, pts[0].y);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i].x, pts[i].y);
  return p.build();
};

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
  const [, force] = useState(0);

  // Fit the line art inside the canvas, then apply the pinch zoom around the centre.
  const fit = useMemo(() => {
    if (!image || !box.w) return null;
    const scale = Math.min(box.w / image.width(), box.h / image.height()) * zoom;
    const w = image.width() * scale;
    const h = image.height() * scale;
    return { scale, x: (box.w - w) / 2, y: (box.h - h) / 2 };
  }, [image, box, zoom]);

  const toImage = (x: number, y: number) => (fit ? { x: (x - fit.x) / fit.scale, y: (y - fit.y) / fit.scale } : { x, y });

  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: 0,
    runOnJS: true,
    onBegin: (e) => {
      if (!fit) return;
      current.current = { tool, width: size / fit.scale, points: [toImage(e.x, e.y)] };
      force((n) => n + 1);
    },
    onUpdate: (e) => {
      if (!current.current) return;
      current.current.points.push(toImage(e.x, e.y));
      force((n) => n + 1);
    },
    onFinalize: () => {
      const stroke = current.current;
      current.current = null;
      if (stroke) setStrokes((all) => [...all, stroke]);
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => {
      zoomStart.current = zoom;
      current.current = null;
    },
    onUpdate: (e) => setZoom(Math.max(1, Math.min(5, zoomStart.current * e.scale))),
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  if (!s) return <Redirect href="/(tabs)" />;

  const all = current.current ? [...strokes, current.current] : strokes;

  const save = async () => {
    if (!image) return;
    if (!strokes.length && weight === '0') return router.back();
    setSaving(true);
    try {
      const png = render(image, strokes, weightPx(weight, image));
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
          {image && fit ? (
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={[{ translateX: fit.x }, { translateY: fit.y }, { scale: fit.scale }]} layer>
                <SkImageView image={image} x={0} y={0} width={image.width()} height={image.height()}>
                  <BlendColor color={colors.line} mode="srcIn" />
                  {weight !== '0' ? <Morphology operator={Number(weight) > 0 ? 'dilate' : 'erode'} radius={Math.abs(weightPx(weight, image))} /> : null}
                </SkImageView>
                {all.map((st, i) => (
                  <Path
                    key={i}
                    path={toPath(st.points)}
                    style="stroke"
                    strokeWidth={st.width}
                    strokeCap="round"
                    strokeJoin="round"
                    color={colors.line}
                    blendMode={st.tool === 'erase' ? 'clear' : 'srcOver'}
                  />
                ))}
              </Group>
            </Canvas>
          ) : null}
          <Text style={styles.zoom}>Pinch to zoom · {Math.round(zoom * 100)}%</Text>
        </View>
      </GestureDetector>
      <View style={styles.panel}>
        <Segmented<Weight> options={['-1', '0', '1', '2']} labels={WEIGHT_LABELS} value={weight} onChange={setWeight} />
        <View style={styles.sizeRow}>
          <Text style={styles.sizeLabel}>{tool === 'erase' ? 'Eraser' : 'Pen'} size</Text>
          <Text style={styles.sizeValue}>{size} px</Text>
        </View>
        <Slider value={size} min={4} max={48} onChange={setSize} label={`${tool === 'erase' ? 'Eraser' : 'Pen'} size`} />
        <View style={styles.tools}>
          {(['erase', 'pen'] as Tool[]).map((t) => {
            const on = tool === t;
            return (
              <Pressable
                key={t}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setTool(t)}
                style={[styles.tool, on && { backgroundColor: colors.accent }]}
              >
                <Icon name={t === 'erase' ? 'erase' : 'pen'} color={on ? colors.accentInk : colors.bone} />
                <Text style={[styles.toolText, { color: on ? colors.accentInk : colors.bone }]}>{t === 'erase' ? 'Erase' : 'Draw line'}</Text>
              </Pressable>
            );
          })}
          <IconButton name="undo" label="Undo" onPress={() => setStrokes((x) => x.slice(0, -1))} />
        </View>
      </View>
    </Screen>
  );
}

/** Bakes the edits into a full-resolution black-on-transparent PNG. */
function render(image: SkImage, strokes: Stroke[], grow: number): string {
  const w = image.width();
  const h = image.height();
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create image');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  const base = Skia.Paint();
  if (grow) base.setImageFilter(grow > 0 ? Skia.ImageFilter.MakeDilate(grow, grow, null) : Skia.ImageFilter.MakeErode(-grow, -grow, null));
  canvas.drawImage(image, 0, 0, base);
  for (const st of strokes) {
    const paint = Skia.Paint();
    paint.setStyle(1);
    paint.setStrokeWidth(st.width);
    paint.setStrokeCap(1);
    paint.setStrokeJoin(1);
    paint.setColor(Skia.Color('black'));
    if (st.tool === 'erase') paint.setBlendMode(BlendMode.Clear);
    canvas.drawPath(toPath(st.points), paint);
  }
  return surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100);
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
});
