import { BlendColor, Canvas, Group, Image as SkImageView, ImageFormat, Morphology, Path, Rect, type SkImage } from '@shopify/react-native-skia';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Slider from '@/components/Slider';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';

import { Icon } from '@/components/Icon';
import { Button, IconButton, Screen, Segmented, TopBar, useScreenError } from '@/components/ui';
import { errorText } from '@/lib/errors';
import { writeBase64 } from '@/lib/files';
import { useStencil, useStore } from '@/lib/store';
import { useLocalImage } from '@/lib/useLocalImage';
import { colors, fonts } from '@/lib/theme';
import { applyEdits, boldGrow, brushArea, toPath, type Stroke, type Tool } from '@/lib/touchup';

/** Line weight change without making a new stencil: −1 thinner … +2 bolder. */
type Weight = '-1' | '0' | '1' | '2';
const WEIGHT_LABELS: Record<Weight, string> = { '-1': 'Thinner', '0': 'As drawn', '1': 'Thicker', '2': 'Bolder' };
/** Pixels of growth per step, scaled so a step looks the same at any file size (about 0.1 mm at 15 cm wide). */
const weightPx = (w: Weight, image: SkImage) => Number(w) * Math.max(1, image.width() / 1600);
type ViewState = { zoom: number; ox: number; oy: number };
type Box = { w: number; h: number };

/** Where the drawing sits on screen: fitted, zoomed, then moved by the pan offset. */
function placeView(iw: number, ih: number, box: Box, v: ViewState) {
  const scale = Math.min(box.w / iw, box.h / ih) * v.zoom;
  return { scale, x: (box.w - iw * scale) / 2 + v.ox, y: (box.h - ih * scale) / 2 + v.oy };
}

/** Keep the zoomed drawing covering the canvas instead of sliding off into empty space. */
function clampView(iw: number, ih: number, box: Box, v: ViewState): ViewState {
  const scale = Math.min(box.w / iw, box.h / ih) * v.zoom;
  const mx = Math.max(0, (iw * scale - box.w) / 2);
  const my = Math.max(0, (ih * scale - box.h) / 2);
  return { zoom: v.zoom, ox: Math.max(-mx, Math.min(mx, v.ox)), oy: Math.max(-my, Math.min(my, v.oy)) };
}

const TOOLS: { tool: Tool; label: string; size: string }[] = [
  { tool: 'erase', label: 'Erase', size: 'Eraser' },
  { tool: 'pen', label: 'Draw', size: 'Pen' },
  { tool: 'bold', label: 'Bold', size: 'Brush' },
];

/** What the strength number means for each tool. */
const STRENGTH_HINT: Record<Tool, (v: number) => string> = {
  erase: (v) => (v >= 100 ? '100% · removes lines' : `${v}% · fades lines`),
  pen: (v) => (v >= 100 ? '100% · solid line' : `${v}% · lighter line`),
  bold: (v) => `${v}% per pass`,
};

export default function TouchUp() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const updateStencil = useStore((st) => st.updateStencil);
  const image = useLocalImage(s ? (s.cleanUri ?? s.previewUri) : null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>('erase');
  const [size, setSize] = useState(18);
  // Strength per tool, in %. Bold starts at a gentle pass (paint again to go bolder).
  const [strengths, setStrengths] = useState<Record<Tool, number>>({ erase: 100, pen: 100, bold: 35 });
  const strength = strengths[tool];
  const setStrength = (v: number) => setStrengths((all) => ({ ...all, [tool]: v }));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  // Pinch zoom and where the zoomed picture has been moved to (screen px from centred).
  const [view, setView] = useState({ zoom: 1, ox: 0, oy: 0 });
  const zoom = view.zoom;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useScreenError(8000); // it floats over the canvas, so it can't stay
  const [weight, setWeight] = useState<Weight>('0');
  const pinchStart = useRef<{ zoom: number; at: { x: number; y: number } } | null>(null);
  const current = useRef<Stroke | null>(null);
  // The stroke being drawn, mirrored from the ref so the canvas redraws as it grows.
  const [live, setLive] = useState<Stroke | null>(null);

  // Fit the line art inside the canvas, then apply the pinch zoom and pan.
  const fit = useMemo(
    () => (image && box.w ? placeView(image.width(), image.height(), box, view) : null),
    [image, box, view],
  );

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
      current.current = { tool, width: size / fit.scale, points: [toImage(e.x, e.y)], strength: strength / 100 };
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
      current.current = null;
      setLive(null);
    },
    onActivate: (e) => {
      // Remember which point of the drawing is under the fingers, so it stays there.
      pinchStart.current = fit ? { zoom, at: toImage(e.focalX, e.focalY) } : null;
    },
    onUpdate: (e) => {
      const start = pinchStart.current;
      if (!start || !image || !box.w) return;
      const next = Math.max(1, Math.min(5, start.zoom * e.scale));
      // Zoom about the pinch point; moving both fingers drags the picture around.
      const base = placeView(image.width(), image.height(), box, { zoom: next, ox: 0, oy: 0 });
      setView(clampView(image.width(), image.height(), box, {
        zoom: next,
        ox: e.focalX - (base.x + start.at.x * base.scale),
        oy: e.focalY - (base.y + start.at.y * base.scale),
      }));
    },
    onFinalize: () => {
      pinchStart.current = null;
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  if (!s) return <Redirect href="/(tabs)" />;


  const save = async () => {
    if (!image) return;
    if (!strokes.length && weight === '0') return router.back();
    setError(null);
    setSaving(true);
    try {
      const png = applyEdits(image, strokes, weightPx(weight, image)).encodeToBase64(ImageFormat.PNG, 100);
      updateStencil(s.id, { cleanUri: writeBase64(s.id, 'clean.png', png) });
      router.back();
    } catch (e) {
      setError(`Could not save. ${errorText(e)}`);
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
    <Screen padded={false} error={error}>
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
              {/* The paper is exactly the picture, so everywhere that looks drawable is kept when you save. */}
              <Rect x={fit.x} y={fit.y} width={image.width() * fit.scale} height={image.height() * fit.scale} color={colors.paper} />
              <Group transform={[{ translateX: fit.x }, { translateY: fit.y }, { scale: fit.scale }]} layer>
                <SkImageView image={baked} x={0} y={0} width={image.width()} height={image.height()}>
                  <BlendColor color={colors.line} mode="srcIn" />
                </SkImageView>
                {live && live.tool === 'bold' ? (
                  <>
                    <Group clip={brushArea(live)}>
                      <SkImageView image={baked} x={0} y={0} width={image.width()} height={image.height()}>
                        <BlendColor color={colors.line} mode="srcIn" />
                        <Morphology operator="dilate" radius={boldGrow(image.width(), live.strength)} />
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
                    opacity={live.strength ?? 1}
                    blendMode={live.tool === 'erase' ? 'dstOut' : 'srcOver'}
                  />
                ) : null}
              </Group>
            </Canvas>
          ) : null}
          <Text style={styles.zoom}>{zoom > 1.01 ? `${Math.round(zoom * 100)}% · two fingers to move` : 'Pinch to zoom'}</Text>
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
        <View style={styles.sizeRow}>
          <Text style={styles.sizeLabel}>Strength</Text>
          <Text style={styles.sizeValue}>{STRENGTH_HINT[tool](strength)}</Text>
        </View>
        <Slider value={strength} min={10} max={100} onChange={setStrength} label={`${TOOLS.find((t) => t.tool === tool)!.size} strength`} />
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
  paper: { flex: 1, backgroundColor: colors.surface, marginHorizontal: 16, borderRadius: 20, overflow: 'hidden' },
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
