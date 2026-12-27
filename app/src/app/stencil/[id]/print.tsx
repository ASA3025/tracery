import { Image } from 'expo-image';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Chip, Pill, Screen, Segmented, T, Toggle, TopBar, useScreenError } from '@/components/ui';
import {
  exportPixels, exportStencil, formatLength, heightFor, MARGIN_CM, MAX_WIDTH_CM, oneSheetWidthCm, PAPER_CM, PRINTERS, printInk,
  printStencil, sheetsFor, type ExportOptions,
} from '@/lib/print';
import { errorText } from '@/lib/errors';
import { INKS } from '@/lib/render';
import { useStencil, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import type { ExportFormat, Ink, Paper, Printer, Units } from '@/lib/types';
import { LengthStepper } from '@/components/LengthStepper';

const STAGE_W = 300;
/** Typical widths for common placements, as a starting point. */
const PLACEMENTS: [string, number][] = [['Wrist', 5], ['Forearm', 9], ['Calf', 12], ['Thigh', 16], ['Chest', 22], ['Back', 32]];
const SHEET_W = 150;
const MIN_WIDTH_CM = 2;

export default function PrintScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const settings = useStore((st) => st.settings);
  const updateSettings = useStore((st) => st.updateSettings);
  const updateStencil = useStore((st) => st.updateStencil);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useScreenError();
  // Inkjet stencil ink needs flipping. Thermal printers differ, so they start unflipped and the artist can switch it.
  const mirrorFor = (p: Printer) => p === 'inkjet' && settings.mirror;
  // What they set the switch to. Until they touch it, prints follow the printer and saved pictures aren't flipped.
  const [mirrorChoice, setMirror] = useState<boolean | null>(null);
  const mirror = mirrorChoice ?? mirrorFor(settings.printer);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [fourK, setFourK] = useState(false);
  // While − or + is held: shown straight away, saved (and backed up) once on release.
  const [liveCm, setLiveCm] = useState<number | null>(null);
  if (!s) return <Redirect href="/(tabs)" />;

  const { units, paper, printer, ink } = settings;
  const width = Math.min(Math.max(MIN_WIDTH_CM, liveCm ?? s.widthCm), MAX_WIDTH_CM);
  const height = heightFor(s, width);
  const oneSheet = oneSheetWidthCm(s, paper);
  const layout = sheetsFor(s, width, paper);
  const sheets = layout.tiles.length;
  const setWidth = (cm: number) => {
    setLiveCm(null);
    updateStencil(s.id, { widthCm: Math.max(MIN_WIDTH_CM, Math.min(MAX_WIDTH_CM, cm)) });
  };
  const shownInk = printInk(ink, printer);

  const opts: ExportOptions = { widthCm: width, paper, mirror, ink, printer, resolution: fourK && format !== 'pdf' ? '4k' : 'standard' };
  const px = exportPixels(s, opts);

  // Sheet preview: every sheet at the same scale, the artwork laid across them.
  const [pw, ph] = PAPER_CM[paper];
  const gap = 6;
  const perCm = Math.min(SHEET_W / pw, (STAGE_W - 24 - gap * (layout.cols - 1)) / (layout.cols * pw), 260 / (layout.rows * ph));
  const sheetW = pw * perCm;
  const sheetH = ph * perCm;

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

  return (
    <Screen
      scroll
      error={error}
      footer={
        <>
          <Button title={`${sheets > 1 ? `Print ${sheets} sheets at 100%` : 'Print at 100%'}${mirror ? ' · ⇋ Flipped' : ''}`} loading={busy === 'print'} onPress={() => run('print', () => printStencil(s, opts))} />
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Segmented<ExportFormat> options={['pdf', 'png', 'jpg']} labels={{ pdf: 'PDF', png: 'PNG', jpg: 'JPG' }} value={format} onChange={setFormat} style={{ flex: 1 }} />
            <Button variant="secondary" title="Save" loading={busy === 'save'} onPress={() => run('save', () => exportStencil(s, format, format === 'pdf' ? opts : { ...opts, mirror: mirrorChoice ?? false }))} style={{ paddingHorizontal: 22 }} />
          </View>
        </>
      }
    >
      <TopBar title="Print & export" right={<Pill tone="muted">{sheets > 1 ? `${sheets} sheets` : '1 sheet'}</Pill>} />

      <View style={styles.stage}>
        <View style={{ gap }} accessible accessibilityLabel={`${sheets} ${paper} ${sheets > 1 ? 'sheets' : 'sheet'}, stencil ${formatLength(width, units)} wide`}>
          {Array.from({ length: layout.rows }, (_, r) => (
            <View key={r} style={{ flexDirection: 'row', gap }}>
              {Array.from({ length: layout.cols }, (_, c) => {
                const t = layout.tiles[r * layout.cols + c];
                const left = sheets > 1 ? MARGIN_CM : (pw - t.w) / 2;
                return (
                  <View key={c} style={[styles.sheet, { width: sheetW, height: sheetH }]}>
                    <View style={{ position: 'absolute', left: left * perCm, top: MARGIN_CM * perCm, width: t.w * perCm, height: t.h * perCm, overflow: 'hidden' }}>
                      <Image
                        source={{ uri: s.cleanUri ?? s.previewUri }}
                        tintColor={INKS[shownInk].hex}
                        contentFit="fill"
                        style={{ position: 'absolute', left: -t.x * perCm, top: -t.y * perCm, width: width * perCm, height: height * perCm, transform: mirror ? [{ scaleX: -1 }] : [] }}
                      />
                    </View>
                    {sheets > 1 ? <Text style={styles.sheetLabel}>{t.label}</Text> : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
        <Text style={styles.sizeTag}>
          {formatLength(width, units)} × {formatLength(height, units)}
        </Text>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Mirror for transfer"
          accessibilityState={{ checked: mirror }}
          onPress={() => setMirror(!mirror)}
          style={[styles.mirrorTag, mirror && styles.mirrorTagOn]}
        >
          <Text style={[styles.mirrorText, mirror && styles.mirrorTextOn]}>
            {mirror ? '⇋ Flipped for printing · Tap to undo' : 'Not flipped · Tap to mirror'}
          </Text>
        </Pressable>
        {mirror ? (
          <T.Small style={{ textAlign: 'center' }}>
            {mirrorChoice ? 'Prints and saved files come out back to front.' : 'Prints and PDFs come out back to front, so they read right on skin. Saved PNG and JPG pictures aren’t flipped.'}
          </T.Small>
        ) : null}
        {printer === 'thermal' ? <T.Small style={{ textAlign: 'center' }}>Black here because thermal printers use heat, not ink. It comes out purple on stencil paper.</T.Small> : null}
      </View>

      <Card>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <T.Label>Width on skin</T.Label>
            <T.Small>{sheets > 1 ? `Splits across ${layout.cols} × ${layout.rows} ${paper} sheets with alignment marks` : 'Keeps proportions'}</T.Small>
          </View>
          <LengthStepper label="Width on skin" value={width} units={units} min={MIN_WIDTH_CM} max={MAX_WIDTH_CM} onChange={setLiveCm} onCommit={setWidth} />
        </View>
        <View style={styles.chips}>
          {PLACEMENTS.map(([label, cm]) => (
            <Chip key={label} label={`${label} ${units === 'cm' ? cm : Math.round((cm / 2.54) * 4) / 4}${units === 'cm' ? ' cm' : '"'}`} on={Math.abs(width - cm) < 0.05} onPress={() => setWidth(cm)} />
          ))}
        </View>
        {sheets > 1 ? (
          <Button variant="ghost" title={`Fit on one sheet (${formatLength(oneSheet, units)})`} onPress={() => setWidth(Math.floor(oneSheet * 10) / 10)} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} />
        ) : null}
        <Segmented<Units> options={['cm', 'in']} value={units} onChange={(u) => updateSettings({ units: u })} />
        <Segmented<Paper> options={['A4', 'Letter', 'Thermal']} value={paper} onChange={(p) => updateSettings({ paper: p })} />
      </Card>

      <Card>
        <T.Label>Printer</T.Label>
        <Segmented<Printer> options={['thermal', 'inkjet', 'tablet']} labels={{ thermal: 'Thermal', inkjet: 'Inkjet', tablet: 'Tablet' }} value={printer} onChange={(p) => {
            updateSettings({ printer: p });
            setMirror(null);
          }} />
        <T.Small>{PRINTERS[printer].note}</T.Small>
        <T.Label>Line colour</T.Label>
        <View style={styles.inks} accessibilityRole="radiogroup">
          {(Object.keys(INKS) as Ink[]).map((k) => {
            const on = ink === k;
            const off = printer === 'thermal' && k !== 'black';
            return (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityLabel={`${INKS[k].name} lines`}
                accessibilityState={{ selected: on, disabled: off }}
                onPress={() => updateSettings({ ink: k })}
                style={[styles.ink, on && styles.inkOn, off && { opacity: 0.35 }]}
              >
                <View style={[styles.swatch, { backgroundColor: INKS[k].hex }]} />
                <Text style={styles.inkText}>{INKS[k].name}</Text>
              </Pressable>
            );
          })}
        </View>
        {printer === 'thermal' && ink !== 'black' ? <T.Small>Thermal prints black. {INKS[ink].name} is used for inkjet and tablet files.</T.Small> : null}
      </Card>

      <Card style={{ gap: 14 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <T.Label>Mirror for transfer</T.Label>
            <T.Small>Flips the print so words and faces read the right way once it&apos;s on skin. It starts on for inkjet only. Thermal printers differ, so do a small test print first.</T.Small>
          </View>
          <Toggle label="Mirror for transfer" value={mirror} onChange={setMirror} />
        </View>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <T.Label>4K image</T.Label>
            <T.Small>{format === 'pdf' ? 'For PNG and JPG. PDFs are always print sharp (300 dpi).' : `Saves ${px.w} × ${px.h} px with smooth, crisp lines`}</T.Small>
          </View>
          <Toggle label="4K image" value={fourK} onChange={setFourK} />
        </View>
      </Card>
      {sheets > 1 ? (
        <T.Small style={{ textAlign: 'center' }}>
          To join: cut each sheet on its dashed line, lay the cut edge on the ticks of the next sheet so the ⊕ marks match, then tape. Start from A1.
        </T.Small>
      ) : null}
      <T.Small style={{ textAlign: 'center' }}>Print with scaling off (100% / Actual size), then check the 5 cm line with a ruler.</T.Small>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', paddingVertical: 14, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, gap: 10 },
  sheet: { backgroundColor: colors.white, borderRadius: 3, overflow: 'hidden' },
  sheetLabel: { position: 'absolute', right: 4, bottom: 3, fontFamily: fonts.semibold, fontSize: 9, color: colors.faint },
  mirrorTag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1, borderColor: colors.borderStrong },
  mirrorTagOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  mirrorText: { fontFamily: fonts.medium, fontSize: 12, color: colors.boneDim },
  mirrorTextOn: { color: colors.accentInk, fontFamily: fonts.semibold },
  sizeTag: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accentSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  inks: { flexDirection: 'row', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ink: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong },
  inkOn: { borderColor: colors.bone, backgroundColor: colors.surfaceAlt },
  swatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.bone },
  inkText: { fontFamily: fonts.medium, fontSize: 12, color: colors.boneDim },
});
