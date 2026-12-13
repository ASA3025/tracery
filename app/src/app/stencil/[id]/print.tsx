import { Image } from 'expo-image';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Pill, Screen, Segmented, T, Toggle, TopBar } from '@/components/ui';
import { exportPdf, exportPng, formatLength, heightFor, MARGIN_CM, maxWidthCm, PAPER_CM, printStencil } from '@/lib/print';
import { useStencil, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import type { Paper, Units } from '@/lib/types';

const SHEET_W = 196;

export default function PrintScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const settings = useStore((st) => st.settings);
  const updateSettings = useStore((st) => st.updateSettings);
  const updateStencil = useStore((st) => st.updateStencil);
  const [busy, setBusy] = useState<string | null>(null);
  const [mirror, setMirror] = useState(settings.mirror);
  if (!s) return <Redirect href="/(tabs)" />;

  const { units, paper } = settings;
  const limit = maxWidthCm(s, paper);
  const width = Math.min(s.widthCm, limit);
  const setWidth = (cm: number) => updateStencil(s.id, { widthCm: Math.round(Math.max(2, Math.min(limit, cm)) * 10) / 10 });
  const step = units === 'cm' ? 0.5 : 0.635; // ¼ inch

  const [pw, ph] = PAPER_CM[paper];
  const px = SHEET_W / pw; // preview px per cm

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Could not finish that', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      scroll
      footer={
        <>
          <Button title="Print at 100%" loading={busy === 'print'} onPress={() => run('print', () => printStencil(s, width, paper, mirror))} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button variant="secondary" title="Save PDF" loading={busy === 'pdf'} onPress={() => run('pdf', () => exportPdf(s, width, paper, mirror))} style={{ flex: 1 }} />
            <Button variant="secondary" title="Save PNG" loading={busy === 'png'} onPress={() => run('png', () => exportPng(s, width, mirror))} style={{ flex: 1 }} />
          </View>
        </>
      }
    >
      <TopBar title="Print & export" right={<Pill tone="muted">Unlocked</Pill>} />

      <View style={styles.stage}>
        <View style={[styles.sheet, { width: SHEET_W, height: ph * px }]} accessible accessibilityLabel={`${paper} sheet preview, stencil ${formatLength(width, units)} wide`}>
          <View style={{ position: 'absolute', top: MARGIN_CM * px, alignSelf: 'center', width: width * px, height: heightFor(s, width) * px }}>
            <Image source={{ uri: s.cleanUri ?? s.previewUri }} tintColor={colors.line} contentFit="contain" style={[StyleSheet.absoluteFill, mirror && { transform: [{ scaleX: -1 }] }]} />
            <View style={styles.dim} />
          </View>
          <View style={[styles.check, { left: MARGIN_CM * px, bottom: MARGIN_CM * px }]}>
            <View style={{ width: 5 * px, height: 1.5, backgroundColor: colors.ink }} />
            <Text style={styles.checkText}>5 cm check</Text>
          </View>
        </View>
        <Text style={styles.sizeTag}>{formatLength(width, units)}</Text>
      </View>

      <Card>
        <View style={styles.rowBetween}>
          <View>
            <T.Label>Width on skin</T.Label>
            <T.Small>Height {formatLength(heightFor(s, width), units)} · keeps proportions</T.Small>
          </View>
          <View style={styles.stepper}>
            <Pressable accessibilityRole="button" accessibilityLabel="Smaller" onPress={() => setWidth(width - step)} style={styles.stepBtn}><Text style={styles.stepText}>−</Text></Pressable>
            <Text style={styles.stepValue}>{formatLength(width, units)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Bigger" onPress={() => setWidth(width + step)} style={styles.stepBtn}><Text style={styles.stepText}>+</Text></Pressable>
          </View>
        </View>
        <Segmented<Units> options={['cm', 'in']} value={units} onChange={(u) => updateSettings({ units: u })} />
        <Segmented<Paper> options={['A4', 'Letter', 'Thermal']} value={paper} onChange={(p) => updateSettings({ paper: p })} />
      </Card>

      <Card style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <T.Label>Mirror for transfer</T.Label>
          <T.Small>Flip it so it reads the right way on skin</T.Small>
        </View>
        <Toggle label="Mirror for transfer" value={mirror} onChange={setMirror} />
      </Card>
      <T.Small style={{ textAlign: 'center' }}>Print with scaling off (100% / Actual size), then check the 5 cm line with a ruler.</T.Small>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', paddingVertical: 12, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, gap: 8 },
  sheet: { backgroundColor: colors.paper, borderRadius: 4 },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: colors.accent, borderStyle: 'dashed' },
  check: { position: 'absolute', gap: 2 },
  checkText: { fontFamily: fonts.medium, fontSize: 8, color: colors.ink },
  sizeTag: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accentSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: fonts.semibold, fontSize: 20, color: colors.bone },
  stepValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.bone, minWidth: 64, textAlign: 'center' },
});
