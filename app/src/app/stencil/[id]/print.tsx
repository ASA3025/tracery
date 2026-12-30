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
import { alignmentMarks, seamLines } from '@/lib/sheets';

const STAGE_W = 300;
/** Typical widths for common placements, as a starting point. */
const PLACEMENTS: [string, number][] = [['Wrist', 5], ['Forearm', 9], ['Calf', 12], ['Thigh', 16], ['Chest', 22], ['Back', 32]];
const SHEET_W = 150;
type Way = 'plain' | 'mirrored';
const MIN_WIDTH_CM = 2;

export default function PrintScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStencil(id);
  const settings = useStore((st) => st.settings);
  const updateSettings = useStore((st) => st.updateSettings);
  const updateStencil = useStore((st) => st.updateStencil);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useScreenError();
  // A back-to-front tattoo can't be undone, so there's no default: they pick a way round before each print.
  const [way, setWay] = useState<Way | null>(null);
  const mirror = way === 'mirrored';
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
  // Join guides in the preview, at the same places as on the printed sheets.
  const { seamsX, seamsY } = seamLines(layout, width, height);
  const marks = sheets > 1 ? alignmentMarks(layout, width, height) : [];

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
          <View style={{ gap: 6 }}>
            <T.Label>Which way round?</T.Label>
            <Segmented<Way> options={['plain', 'mirrored']} labels={{ plain: 'Not mirrored', mirrored: '⇋ Mirrored' }} value={way} onChange={setWay} />
          </View>
          <Button
            title={!way ? 'Choose which way round to print' : sheets > 1 ? `Print ${sheets} sheets at 100%` : 'Print at 100%'}
            disabled={!way}
            loading={busy === 'print'}
            onPress={() => run('print', async () => {
              // Closing the print window isn't an error; keep their choice so they can try again.
              if (await printStencil(s, opts)) setWay(null);
            })}
          />
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Segmented<ExportFormat> options={['pdf', 'png', 'jpg']} labels={{ pdf: 'PDF', png: 'PNG', jpg: 'JPG' }} value={format} onChange={setFormat} style={{ flex: 1 }} />
            <Button variant="secondary" title="Save" loading={busy === 'save'} onPress={() => run('save', () => exportStencil(s, format, opts))} disabled={format === 'pdf' && !way} style={{ paddingHorizontal: 22 }} />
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
                    {sheets > 1 ? (
                      <JoinGuides
                        perCm={perCm}
                        left={left}
                        w={t.w}
                        h={t.h}
                        cutX={c < layout.cols - 1 ? seamsX[c] - t.x : null}
                        tickX={c > 0 ? seamsX[c - 1] - t.x : null}
                        cutY={r < layout.rows - 1 ? seamsY[r] - t.y : null}
                        tickY={r > 0 ? seamsY[r - 1] - t.y : null}
                        marks={marks.filter((m) => m.x >= t.x + 0.45 && m.x <= t.x + t.w - 0.45 && m.y >= t.y + 0.45 && m.y <= t.y + t.h - 0.45).map((m) => ({ x: m.x - t.x, y: m.y - t.y }))}
                      />
                    ) : null}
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
        {mirror ? (
          <View style={styles.mirrorTag}>
            <Text style={styles.mirrorText}>⇋ Mirrored</Text>
          </View>
        ) : null}
        <T.Small style={{ textAlign: 'center' }}>
          {mirror ? 'Prints and saved files come out back to front.' : 'Inkjet stencil ink usually needs mirroring, so it reads right on skin. Thermal printers differ, so do a small test print first.'}
        </T.Small>
        {printer === 'thermal' ? <T.Small style={{ textAlign: 'center' }}>Black here because thermal printers use heat, not ink. It comes out purple on stencil paper.</T.Small> : null}
      </View>

      {sheets > 1 ? (
        <Card style={{ gap: 10 }}>
          <T.Label>Joining the {sheets} sheets</T.Label>
          <T.Small>Each sheet repeats a strip of the design from the sheet next to it, so you can line them up exactly.</T.Small>
          {[
            ['✂', 'Cut each sheet along its dashed line (shown above). Leave the edges with short marks uncut.'],
            ['⊕', 'Lay the cut edge over the next sheet. Slide it until the circle-and-cross marks sit exactly on top of each other and the edge lines up with the short marks.'],
            ['▭', 'Tape on the back. Join each row first (A1 to A2), then tape the rows together.'],
          ].map(([icon, text], i) => (
            <View key={i} style={styles.step}>
              <Text style={styles.stepIcon}>{icon}</Text>
              <T.Small style={{ flex: 1, color: colors.boneDim }}>{text}</T.Small>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <T.Label>Width on skin</T.Label>
            <T.Small>{sheets > 1 ? `Too big for one sheet, so it prints on ${sheets} ${paper} sheets that you tape together` : 'Keeps proportions'}</T.Small>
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
            setWay(null);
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
            <T.Label>4K image</T.Label>
            <T.Small>{format === 'pdf' ? 'For PNG and JPG. PDFs are always print sharp (300 dpi).' : `Saves ${px.w} × ${px.h} px with smooth, crisp lines`}</T.Small>
          </View>
          <Toggle label="4K image" value={fourK} onChange={setFourK} />
        </View>
      </Card>

      <T.Small style={{ textAlign: 'center' }}>Print with scaling off (100% / Actual size), then check the 5 cm line with a ruler.</T.Small>
    </Screen>
  );
}

const GUIDE = '#222';
/** Dashed line drawn as segments: RN can't dash a single border side on iOS. */
function Dashes({ x, y, length, vertical }: { x: number; y: number; length: number; vertical: boolean }) {
  const n = Math.max(1, Math.floor(length / 5));
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <View
          key={i}
          style={vertical
            ? { position: 'absolute', left: x - 0.5, top: y + i * 5, width: 1, height: 3, backgroundColor: GUIDE }
            : { position: 'absolute', left: x + i * 5, top: y - 0.5, width: 3, height: 1, backgroundColor: GUIDE }}
        />
      ))}
    </>
  );
}

/** Cut lines, edge ticks and ⊕ marks on one sheet of the preview, in sheet cm from the print window. */
function JoinGuides({ perCm, left, w, h, cutX, tickX, cutY, tickY, marks }: {
  perCm: number; left: number; w: number; h: number;
  cutX: number | null; tickX: number | null; cutY: number | null; tickY: number | null;
  marks: { x: number; y: number }[];
}) {
  const ox = left * perCm;
  const oy = MARGIN_CM * perCm;
  const tick = 0.6 * perCm;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {cutX !== null ? <Dashes vertical x={ox + cutX * perCm} y={oy - tick} length={h * perCm + 2 * tick} /> : null}
      {cutY !== null ? <Dashes vertical={false} x={ox - tick} y={oy + cutY * perCm} length={w * perCm + 2 * tick} /> : null}
      {tickX !== null ? (
        <>
          <View style={[styles.tickV, { left: ox + tickX * perCm - 0.75, top: oy - tick - 1, height: tick }]} />
          <View style={[styles.tickV, { left: ox + tickX * perCm - 0.75, top: oy + h * perCm + 1, height: tick }]} />
        </>
      ) : null}
      {tickY !== null ? (
        <>
          <View style={[styles.tickH, { top: oy + tickY * perCm - 0.75, left: ox - tick - 1, width: tick }]} />
          <View style={[styles.tickH, { top: oy + tickY * perCm - 0.75, left: ox + w * perCm + 1, width: tick }]} />
        </>
      ) : null}
      {marks.map((m, i) => (
        <View key={i} style={[styles.mark, { left: ox + m.x * perCm - 3.5, top: oy + m.y * perCm - 3.5 }]}>
          <View style={styles.markH} />
          <View style={styles.markV} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tickV: { position: 'absolute', width: 1.5, backgroundColor: GUIDE },
  tickH: { position: 'absolute', height: 1.5, backgroundColor: GUIDE },
  mark: { position: 'absolute', width: 7, height: 7, borderRadius: 3.5, borderWidth: 0.75, borderColor: GUIDE, backgroundColor: 'rgba(255,255,255,0.7)' },
  markH: { position: 'absolute', left: -2, top: 2.75, width: 9.5, height: 0.75, backgroundColor: GUIDE },
  markV: { position: 'absolute', top: -2, left: 2.75, width: 0.75, height: 9.5, backgroundColor: GUIDE },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepIcon: { width: 20, textAlign: 'center', fontFamily: fonts.semibold, fontSize: 15, color: colors.accentSoft },
  stage: { alignItems: 'center', paddingVertical: 14, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, gap: 10 },
  sheet: { backgroundColor: colors.white, borderRadius: 3, overflow: 'hidden' },
  sheetLabel: { position: 'absolute', right: 4, bottom: 3, fontFamily: fonts.semibold, fontSize: 9, color: colors.faint },
  mirrorTag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: colors.accent },
  mirrorText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.accentInk },
  sizeTag: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accentSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  inks: { flexDirection: 'row', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ink: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong },
  inkOn: { borderColor: colors.bone, backgroundColor: colors.surfaceAlt },
  swatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.bone },
  inkText: { fontFamily: fonts.medium, fontSize: 12, color: colors.boneDim },
});
