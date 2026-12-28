/**
 * Skin preview: the stencil on a photo of the client's body part.
 * Place it (drag, pinch, twist), wrap it round a limb, bend it to fit,
 * and measure the skin so the preview shows the real printed size.
 */
import { BlendMode, Canvas, Circle, Group, Image as SkImageView, Line, Picture, Skia, type SkImage, type SkPicture } from '@shopify/react-native-skia';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useMemo, useRef, useState } from 'react';
import { Modal, PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { LengthStepper } from '@/components/LengthStepper';
import Slider from '@/components/Slider';
import { Button, Screen, Segmented, T, TopBar, useScreenError } from '@/components/ui';
import { errorText } from '@/lib/errors';
import { copyInto, writeBase64 } from '@/lib/files';
import { newId } from '@/lib/id';
import { formatLength } from '@/lib/print';
import { bakeBend, drawBent, drawnPart, encode, INKS, loadImage } from '@/lib/render';
import { preparePhoto } from '@/lib/stencils';
import { useStencil, useStore } from '@/lib/store';
import { useLocalImage } from '@/lib/useLocalImage';
import { colors, fonts } from '@/lib/theme';
import type { Ink } from '@/lib/types';
import { bendPoint, coverChange, flatBend, GRID, isFlat, radiusAlong, wrapPoint, type Bend, type Pt, type Wrap } from '@/lib/warp';

type Mode = 'place' | 'bend' | 'measure';
type Place = { x: number; y: number; scale: number; rot: number };

const HIT = 36;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export default function SkinPreview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const settings = useStore((st) => st.settings);
  const updateStencil = useStore((st) => st.updateStencil);
  const addStencil = useStore((st) => st.addStencil);
  const art = useLocalImage(s ? (s.cleanUri ?? s.previewUri) : null);
  const photo = useLocalImage(s?.skinPhotoUri ?? null);
  const drawnW = useMemo(() => (art ? drawnPart(art).w : 1), [art]);

  const [box, setBox] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<Mode>('place');
  const [place, setPlace] = useState<Place | null>(null);
  const [body, setBody] = useState<'flat' | 'round'>('flat'); // flat: back, chest; round: arm, leg (wraps)
  const [arm, setArm] = useState(30); // limb width on screen, 0–100 = 10–100% of the photo's width
  const [limbTool, setLimbTool] = useState<'width' | 'direction' | 'shape'>('width'); // one slider at a time, so the photo stays big
  const [armTaper, setArmTaper] = useState(0); // −60–60: + = limb gets wider down the screen
  const [limb, setLimb] = useState(0); // which way the limb runs on screen, degrees clockwise from straight up
  const [taper, setTaper] = useState(0); // −100–100
  const [handles, setHandles] = useState<Pt[]>(flatBend().handles);
  const [ink, setInk] = useState<Ink>('purple'); // thermal stencils transfer purple
  const [ruler, setRuler] = useState<[Pt, Pt] | null>(null);
  const [rulerCm, setRulerCm] = useState(8);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useScreenError(8000); // it floats over the canvas, so it can't stay

  const drag = useRef<{ kind: 'handle' | 'ruler'; index: number } | null>(null);
  const start = useRef<Place | null>(null);

  const bend: Bend = useMemo(() => ({ handles, taper: taper / 100 }), [handles, taper]);
  const baseW = box.w * 0.6;
  const baseH = art ? (baseW * art.height()) / art.width() : 0;
  const p: Place = place ?? { x: box.w / 2, y: box.h / 2, scale: 1, rot: 0 };

  /** Stencil units (0–1) to screen, through bend, wrap and placement. */
  const toScreen = (q: Pt): Pt => {
    const lx = (q.x - 0.5) * baseW * p.scale;
    const ly = (q.y - 0.5) * baseH * p.scale;
    const c = Math.cos(p.rot), sn = Math.sin(p.rot);
    return { x: p.x + lx * c - ly * sn, y: p.y + lx * sn + ly * c };
  };
  /** A finger movement on screen, in stencil units. */
  const toUnits = (dx: number, dy: number): Pt => {
    const c = Math.cos(-p.rot), sn = Math.sin(-p.rot);
    return { x: (dx * c - dy * sn) / (baseW * p.scale), y: (dx * sn + dy * c) / (baseH * p.scale) };
  };
  // The wrap squeezes across the limb, which runs at `limb` on screen whatever way the stencil is turned.
  // The limb's size is set on screen (match the yellow lines to it), so resizing the stencil doesn't resize the limb.
  const armW = body === 'round' ? box.w * (0.1 + (0.9 * arm) / 100) : 0;
  const unitW = baseW * p.scale;
  const wrap: Wrap = {
    radius: armW && unitW ? armW / 2 / unitW : 0,
    taper: armTaper / 100,
    angle: (limb * Math.PI) / 180 - p.rot,
    aspect: baseW ? baseH / baseW : 1,
  };
  const handleAt = (i: number, j: number) => toScreen(wrapPoint(bendPoint(bend, i / (GRID - 1), j / (GRID - 1)), wrap));
  /** Guide lines while wrapping: the middle of the limb and its two sides (match those to the limb's edges). */
  const limbLines = (() => {
    const len = Math.max(box.w, box.h);
    const a = (limb * Math.PI) / 180;
    const d = { x: Math.sin(a) * len, y: -Math.cos(a) * len };
    const side = { x: Math.cos(a), y: Math.sin(a) };
    // Each edge follows the limb's taper: its distance from the middle at the two far ends.
    const edge = (sign: number, k: number) => {
      const r = unitW ? radiusAlong(wrap, (-k * len) / unitW) * unitW : 0;
      return { x: p.x + k * d.x + side.x * r * sign, y: p.y + k * d.y + side.y * r * sign };
    };
    const mid = [{ x: p.x - d.x, y: p.y - d.y }, { x: p.x + d.x, y: p.y + d.y }] as const;
    if (!armW) return [mid];
    return [mid, [edge(-1, -1), edge(-1, 1)] as const, [edge(1, -1), edge(1, 1)] as const];
  })();

  const picture = useMemo(() => {
    if (!art || !baseW) return null;
    const rec = Skia.PictureRecorder();
    const canvas = rec.beginRecording(Skia.XYWHRect(-baseW * 2, -baseH * 2, baseW * 4, baseH * 4));
    const paint = Skia.Paint();
    paint.setColorFilter(Skia.ColorFilter.MakeBlend(Skia.Color(INKS[ink].hex), BlendMode.SrcIn));
    paint.setAlphaf(0.88);
    paint.setBlendMode(BlendMode.Multiply);
    drawBent(canvas, art, bend, -baseW / 2, -baseH / 2, baseW, baseH, paint, wrap);
    return rec.finishRecordingAsPicture();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [art, bend, baseW, baseH, ink, wrap.radius, wrap.taper, wrap.angle]);

  // ---------- gestures ----------
  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: 0,
    runOnJS: true,
    onBegin: (e) => {
      const at = { x: e.x, y: e.y };
      drag.current = null;
      if (mode === 'bend') {
        let best = HIT, index = -1;
        for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
          const d = dist(handleAt(i, j), at);
          if (d < best) [best, index] = [d, j * GRID + i];
        }
        if (index >= 0) drag.current = { kind: 'handle', index };
      } else if (mode === 'measure' && ruler) {
        const d0 = dist(ruler[0], at), d1 = dist(ruler[1], at);
        if (Math.min(d0, d1) < HIT * 1.5) drag.current = { kind: 'ruler', index: d0 <= d1 ? 0 : 1 };
      }
    },
    onUpdate: (e) => {
      const d = drag.current;
      if (mode === 'place') return setPlace({ ...p, x: p.x + e.changeX, y: p.y + e.changeY });
      if (d?.kind === 'handle') {
        const u = toUnits(e.changeX, e.changeY);
        setHandles((hs) => hs.map((h, k) => (k === d.index ? { x: h.x + u.x, y: h.y + u.y } : h)));
      } else if (d?.kind === 'ruler' && ruler) {
        const next: [Pt, Pt] = [ruler[0], ruler[1]];
        next[d.index] = { x: next[d.index].x + e.changeX, y: next[d.index].y + e.changeY };
        setRuler(next);
      }
    },
    onFinalize: () => {
      drag.current = null;
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => {
      start.current = p;
    },
    onUpdate: (e) => {
      if (mode !== 'place' || !start.current) return;
      setPlace((cur) => ({ ...(cur ?? p), scale: Math.max(0.15, Math.min(6, start.current!.scale * e.scale)) }));
    },
  });
  const rotate = useRotationGesture({
    runOnJS: true,
    onBegin: () => {
      start.current = p;
    },
    onUpdate: (e) => {
      if (mode !== 'place' || !start.current) return;
      setPlace((cur) => ({ ...(cur ?? p), rot: start.current!.rot + e.rotation }));
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch, rotate);

  /**
   * The panel below grows and shrinks with its controls, so the photo's box changes size and crops the photo
   * differently. Everything placed on the photo moves with it and stays on the same bit of skin.
   */
  const resize = (next: { w: number; h: number }) => {
    if (next.w === box.w && next.h === box.h) return;
    if (box.w && box.h && photo) {
      const { k, move } = coverChange(photoSize(photo), box, next);
      if (place) setPlace({ ...place, ...move(place), scale: (place.scale * k * box.w) / next.w });
      if (ruler) setRuler([move(ruler[0]), move(ruler[1])]);
      const armShare = ((0.1 + (0.9 * arm) / 100) * k * box.w) / next.w;
      setArm(Math.max(0, Math.min(100, ((armShare - 0.1) / 0.9) * 100)));
    }
    setBox(next);
  };

  if (!s) return <Redirect href="/(tabs)" />;

  // ---------- size from the ruler ----------
  const pxPerCm = ruler ? dist(ruler[0], ruler[1]) / rulerCm : 0;
  // The design's own width, as on the print screen: the clear border round it doesn't count.
  const realWidthCm = pxPerCm > 0 ? (baseW * p.scale * drawnW) / pxPerCm : null;

  const pickPhoto = async (camera: boolean) => {
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError('Camera access is off. Turn it on for Tracery in your phone’s Settings to photograph the client’s skin.');
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const ready = await preparePhoto(res.assets[0].uri);
    const uri = await copyInto(s.id, `skin-${Date.now()}.jpg`, ready.uri);
    updateStencil(s.id, { skinPhotoUri: uri });
    setRuler(null);
  };

  const startMeasure = () => {
    setMode('measure');
    if (!ruler && box.w) setRuler([{ x: box.w * 0.3, y: box.h * 0.7 }, { x: box.w * 0.7, y: box.h * 0.7 }]);
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      setError(`Could not finish that. ${errorText(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const shareMockup = () =>
    run('share', async () => {
      if (!photo || !picture) throw new Error('Nothing to share yet');
      const snap = drawMockup(photo, picture, box, p);
      const file = new File(Paths.cache, `tracery-mockup-${Date.now()}.jpg`);
      file.create();
      file.write(encode(snap, 'jpg'), { encoding: 'base64' });
      await Sharing.shareAsync(file.uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share mockup with your client' });
    });

  const saveBent = () =>
    run('bend', async () => {
      const src = await loadImage(s.cleanUri ?? s.previewUri);
      const out = bakeBend(src, bend);
      const nid = newId();
      const uri = writeBase64(nid, 'clean.png', out.png);
      // Same scale on skin as before the bend, measured across the bent design.
      const cmPerPx = (realWidthCm ?? s.widthCm) / (drawnPart(src).w * src.width());
      const bentPx = drawnPart(await loadImage(uri)).w * out.width;
      addStencil({
        ...s,
        id: nid,
        name: `${s.name} (fitted)`,
        createdAt: Date.now(),
        sourceUri: await copyInto(nid, 'source.jpg', s.sourceUri),
        previewUri: uri,
        cleanUri: uri,
        pixelWidth: out.width,
        pixelHeight: out.height,
        widthCm: Math.round(cmPerPx * bentPx * 10) / 10,
        bentFrom: s.id,
        skinPhotoUri: undefined,
      });
      router.replace(`/stencil/${nid}/print`);
    });

  const bent = !isFlat(bend);
  const rulerMid = ruler ? { x: (ruler[0].x + ruler[1].x) / 2, y: (ruler[0].y + ruler[1].y) / 2 } : null;

  return (
    <Screen padded={false} error={error}>
      <View style={{ paddingHorizontal: 24 }}>
        <TopBar title="Skin preview" onBack={() => router.back()} right={s.skinPhotoUri ? <Button variant="ghost" title="New photo" onPress={() => pickPhoto(true)} style={{ paddingHorizontal: 0 }} /> : undefined} />
      </View>

      {!s.skinPhotoUri ? (
        <View style={[styles.stage, styles.empty]}>
          <T.Label style={{ textAlign: 'center' }}>Photograph the spot</T.Label>
          <T.Small style={{ textAlign: 'center' }}>Take a photo of the client’s arm, leg or back, then place, wrap and bend the stencil on it before you print.</T.Small>
          <Button title="Take photo" onPress={() => pickPhoto(true)} style={{ alignSelf: 'stretch' }} />
          <Button variant="secondary" title="Choose from library" onPress={() => pickPhoto(false)} style={{ alignSelf: 'stretch' }} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <GestureDetector gesture={gesture}>
            <View style={styles.stage} onLayout={(e) => resize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
              {box.w ? (
                <Canvas style={StyleSheet.absoluteFill}>
                  {photo ? <SkImageView image={photo} x={0} y={0} width={box.w} height={box.h} fit="cover" /> : null}
                  {picture ? (
                    <Group transform={[{ translateX: p.x }, { translateY: p.y }, { rotate: p.rot }, { scale: p.scale }]}>
                      <Picture picture={picture} />
                    </Group>
                  ) : null}
                  {mode === 'place' && armW > 0 ? (
                    <Group>
                      {limbLines.map(([a, b], k) => (
                        <Line key={k} p1={a} p2={b} color={k ? 'rgba(255,216,77,0.8)' : 'rgba(255,255,255,0.5)'} strokeWidth={2} />
                      ))}
                    </Group>
                  ) : null}
                  {mode === 'bend'
                    ? Array.from({ length: GRID * GRID }, (_, k) => {
                        const h = handleAt(k % GRID, Math.floor(k / GRID));
                        return <Circle key={k} cx={h.x} cy={h.y} r={9} color="rgba(255,255,255,0.9)" style="fill" />;
                      })
                    : null}
                  {mode === 'measure' && ruler ? (
                    <Group>
                      <Line p1={ruler[0]} p2={ruler[1]} color="#FFD84D" strokeWidth={3} />
                      <Circle cx={ruler[0].x} cy={ruler[0].y} r={11} color="#FFD84D" />
                      <Circle cx={ruler[1].x} cy={ruler[1].y} r={11} color="#FFD84D" />
                    </Group>
                  ) : null}
                </Canvas>
              ) : null}
              {mode === 'measure' && rulerMid ? (
                <Text pointerEvents="none" style={[styles.badge, { position: 'absolute', left: rulerMid.x - 40, top: rulerMid.y - 40, width: 80, textAlign: 'center' }]}>
                  {formatLength(rulerCm, settings.units)}
                </Text>
              ) : null}
              {mode === 'measure' && !ruler ? (
                <Text pointerEvents="none" style={[styles.badge, styles.sizeBadge]}>Tap Measure again to place the ruler</Text>
              ) : null}
              {realWidthCm ? <Text pointerEvents="none" style={[styles.badge, styles.sizeBadge]}>Stencil ≈ {formatLength(realWidthCm, settings.units)} wide</Text> : null}
            </View>
          </GestureDetector>
          {photo && picture ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Preview without the guides" hitSlop={8} onPress={() => setPreviewing(true)} style={({ pressed }) => [styles.previewButton, pressed && { opacity: 0.85 }]}>
              <Icon name="eye" size={18} />
              <Text style={styles.previewText}>Preview</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {photo && picture ? <CleanPreview visible={previewing} photo={photo} picture={picture} box={box} place={p} onClose={() => setPreviewing(false)} /> : null}

      {s.skinPhotoUri ? (
        <View style={styles.panel}>
          <Segmented<Mode> options={['place', 'bend', 'measure']} labels={{ place: 'Place', bend: 'Bend', measure: 'Measure' }} value={mode} onChange={(m) => (m === 'measure' ? startMeasure() : setMode(m))} />
          {mode === 'place' ? (
            <>
              <View style={styles.rowBetween}>
                <T.Small>Drag to move, pinch to size, twist to turn</T.Small>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(Object.keys(INKS) as Ink[]).map((k) => (
                    <Pressable key={k} accessibilityRole="radio" accessibilityLabel={`${INKS[k].name} lines`} accessibilityState={{ selected: ink === k }} onPress={() => setInk(k)} style={[styles.swatch, { backgroundColor: INKS[k].hex }, ink === k && styles.swatchOn]} />
                  ))}
                </View>
              </View>
              <Segmented<'flat' | 'round'>
                options={['flat', 'round']}
                labels={{ flat: 'Flat · back, chest', round: 'Round · arm, leg' }}
                value={body}
                onChange={setBody}
              />
              {body === 'flat' ? (
                <T.Small>Lies flat, as on a back, chest or ribs. Preview only.</T.Small>
              ) : (
                <>
                  <Segmented<'width' | 'direction' | 'shape'>
                    options={['width', 'direction', 'shape']}
                    labels={{ width: 'Width', direction: 'Direction', shape: 'Shape' }}
                    value={limbTool}
                    onChange={setLimbTool}
                  />
                  {limbTool === 'width' ? (
                    <>
                      <T.Small>Match the yellow lines to the limb’s edges. For a shoulder, go wide.</T.Small>
                      <Slider value={arm} min={0} max={100} onChange={setArm} label="Limb width" />
                    </>
                  ) : limbTool === 'direction' ? (
                    <>
                      <T.Small>Turn the lines until they run along the limb.</T.Small>
                      <Slider value={limb} min={-90} max={90} onChange={setLimb} label="Limb direction" />
                    </>
                  ) : (
                    <>
                      <T.Small>{armTaper === 0 ? 'Same width all the way. Slide if one end is wider.' : armTaper > 0 ? 'Wider towards the bottom.' : 'Wider towards the top.'}</T.Small>
                      <Slider value={armTaper} min={-60} max={60} onChange={setArmTaper} label="Limb shape" />
                    </>
                  )}
                </>
              )}
            </>
          ) : null}
          {mode === 'bend' ? (
            <>
              <T.Small>Drag the white dots to bend the design to the body. Bends are printed.</T.Small>
              <View style={styles.rowBetween}>
                <T.Label>Taper</T.Label>
                <T.Small>{taper === 0 ? 'None' : taper > 0 ? 'Narrower at the bottom' : 'Narrower at the top'}</T.Small>
              </View>
              <Slider value={taper} min={-100} max={100} onChange={setTaper} label="Taper" />
              <Button variant="ghost" title="Reset bend" disabled={!bent} onPress={() => { setHandles(flatBend().handles); setTaper(0); }} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
            </>
          ) : null}
          {mode === 'measure' ? (
            <>
              <T.Small>Drag the yellow ends across something you know on the photo, like the wrist or a ruler on the skin, and set its length.</T.Small>
              <View style={styles.rowBetween}>
                <T.Label>Yellow line is</T.Label>
                <LengthStepper label="Yellow line" smallerLabel="Shorter" biggerLabel="Longer" value={rulerCm} units={settings.units} min={1} max={100} onChange={setRulerCm} />
              </View>
              {realWidthCm ? (
                <Button variant="secondary" title={`Print at this size (${formatLength(realWidthCm, settings.units)})`} onPress={() => { updateStencil(s.id, { widthCm: Math.round(realWidthCm * 10) / 10 }); router.push(`/stencil/${s.id}/print`); }} />
              ) : null}
            </>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button variant="secondary" title="Share mockup" loading={busy === 'share'} onPress={shareMockup} style={{ flex: 1 }} />
            {s.unlocked ? (
              <Button title={bent ? 'Save bent copy' : 'Print'} loading={busy === 'bend'} onPress={bent ? saveBent : () => router.push(`/stencil/${s.id}/print`)} style={{ flex: 1 }} />
            ) : (
              <Button title="Unlock to print" onPress={() => router.push({ pathname: '/paywall', params: { unlock: s.id } })} style={{ flex: 1 }} />
            )}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const photoSize = (photo: SkImage) => ({ w: photo.width(), h: photo.height() });

/** Just the design on the skin: the whole photo, with no guide lines, dots, ruler or controls on it. */
function CleanPreview({ visible, photo, picture, box, place, onClose }: { visible: boolean; photo: SkImage; picture: SkPicture; /** The box the design was placed in. */ box: { w: number; h: number }; place: Place; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState({ w: 0, h: 0 });
  const { k, move } = coverChange(photoSize(photo), box, view, 'contain');
  const at = move(place);
  const fit = Math.min(view.w / photo.width(), view.h / photo.height());
  const w = photo.width() * fit, h = photo.height() * fit;
  const rect = Skia.XYWHRect((view.w - w) / 2, (view.h - h) / 2, w, h);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.preview, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={{ flex: 1 }} onLayout={(e) => setView({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {view.w ? (
            <Canvas style={StyleSheet.absoluteFill} accessibilityLabel="The design on the skin">
              <SkImageView image={photo} rect={rect} fit="fill" />
              <Group clip={rect}>
                <Group transform={[{ translateX: at.x }, { translateY: at.y }, { rotate: place.rot }, { scale: place.scale * k }]}>
                  <Picture picture={picture} />
                </Group>
              </Group>
            </Canvas>
          ) : null}
        </View>
        <Button variant="secondary" title="Back to editing" onPress={onClose} style={{ marginHorizontal: 24 }} />
      </View>
    </Modal>
  );
}

/** The picture the client gets: the same crop as on screen, without the guides. */
function drawMockup(photo: SkImage, picture: SkPicture, box: { w: number; h: number }, place: Place) {
  const px = PixelRatio.get();
  const w = Math.round(box.w * px), h = Math.round(box.h * px);
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Could not create image');
  const canvas = surface.getCanvas();
  canvas.scale(px, px);
  const fit = Math.max(box.w / photo.width(), box.h / photo.height());
  const pw = photo.width() * fit, ph = photo.height() * fit;
  canvas.drawImageRect(photo, Skia.XYWHRect(0, 0, photo.width(), photo.height()), Skia.XYWHRect((box.w - pw) / 2, (box.h - ph) / 2, pw, ph), Skia.Paint());
  canvas.translate(place.x, place.y);
  canvas.rotate((place.rot * 180) / Math.PI, 0, 0);
  canvas.scale(place.scale, place.scale);
  canvas.drawPicture(picture);
  surface.flush();
  return surface.makeImageSnapshot();
}

const styles = StyleSheet.create({
  stage: { flex: 1, marginHorizontal: 16, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, borderWidth: 1, borderColor: colors.border },
  panel: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 28, gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  swatch: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: colors.bone },
  badge: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink, backgroundColor: '#FFD84D', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99, overflow: 'hidden' },
  previewButton: { position: 'absolute', right: 28, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 99, backgroundColor: 'rgba(15,14,13,0.78)' },
  previewText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.bone },
  preview: { flex: 1, backgroundColor: colors.ink, gap: 12 },
  sizeBadge: { position: 'absolute', top: 12, alignSelf: 'center' },
});
