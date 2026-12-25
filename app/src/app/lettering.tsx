import { Canvas, Picture, type SkTypeface } from '@shopify/react-native-skia';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import Slider from '@/components/Slider';
import { Button, Card, Chip, Pill, Screen, T, Toggle, TopBar, goBackOrHome, useScreenError } from '@/components/ui';
import { errorText } from '@/lib/errors';
import { DEFAULT_LETTERING, LETTERING_FONTS, MAX_LETTERING_CHARS, type LetteringFontId, type LetteringSpec } from '@/lib/lettering';
import { buildLettering, letteringPicture, loadLetteringFont } from '@/lib/letteringDraw';
import { makeLetteringStencil } from '@/lib/stencils';
import { isSubscribed, useStencil, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

const SAMPLE = 'Your lettering';

function useTypeface(id: LetteringFontId) {
  const [tf, setTf] = useState<SkTypeface | null>(null);
  useEffect(() => {
    let live = true;
    void loadLetteringFont(id).then((t) => live && setTf(t));
    return () => {
      live = false;
    };
  }, [id]);
  return tf;
}

/** Lettering drawn into a box with Skia, in stencil purple on paper. */
function LetteringView({ spec, width, height }: { spec: LetteringSpec; width: number; height: number }) {
  const tf = useTypeface(spec.font);
  const built = useMemo(() => (tf ? buildLettering(tf, spec) : null), [tf, spec]);
  const picture = useMemo(() => (built && width > 0 ? letteringPicture(built, width, height, colors.line) : null), [built, width, height]);
  return (
    <Canvas style={{ width, height }} accessibilityLabel={spec.text}>
      {picture ? <Picture picture={picture} /> : null}
    </Canvas>
  );
}

export default function Lettering() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const original = useStencil(from ?? '');
  const account = useStore((s) => s.account);
  const [spec, setSpec] = useState<LetteringSpec>(() => original?.lettering ?? { text: '', ...DEFAULT_LETTERING });
  const [boxW, setBoxW] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useScreenError();
  const set = (patch: Partial<LetteringSpec>) => {
    setError(null);
    setSpec((s) => ({ ...s, ...patch }));
  };
  const shown = spec.text.trim() ? spec : { ...spec, text: SAMPLE };
  const info = LETTERING_FONTS.find((f) => f.id === spec.font)!;
  const lines = spec.text.split('\n').length;
  // Characters the font can't draw (emoji, other scripts) are left out: say so.
  const tf = useTypeface(spec.font);
  const check = useMemo(() => (tf && spec.text.trim() ? buildLettering(tf, { ...spec, text: spec.text.trim() }) : null), [tf, spec]);
  const nothingDrawable = !!tf && !!spec.text.trim() && !check;

  const save = async () => {
    if (!spec.text.trim()) return setError('Type your lettering first: a name, a date, a word or a short quote.');
    setError(null);
    setBusy(true);
    try {
      const s = await makeLetteringStencil({ ...spec, text: spec.text.trim() });
      router.replace(`/stencil/${s.id}`);
    } catch (e) {
      setError(`Could not make that stencil. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll
      error={error}
      footer={<Button title="Make lettering stencil" loading={busy} disabled={!spec.text.trim() || nothingDrawable} onPress={save} />}
    >
      <TopBar title="Lettering" onBack={goBackOrHome} right={<Pill tone="muted">No AI credit used</Pill>} />

      <View style={styles.paper} onLayout={(e) => setBoxW(e.nativeEvent.layout.width - 24)}>
        {boxW > 0 ? <LetteringView spec={shown} width={boxW} height={170} /> : <View style={{ height: 170 }} />}
      </View>

      <TextInput
        value={spec.text}
        onChangeText={(text) => set({ text: text.split('\n').slice(0, 4).join('\n') })}
        placeholder="Type a name, date or short quote"
        placeholderTextColor={colors.faint}
        multiline
        maxLength={MAX_LETTERING_CHARS}
        autoCapitalize="words"
        autoCorrect={false}
        style={styles.input}
        accessibilityLabel="Lettering text"
      />
      <T.Small>{lines > 1 ? `${lines} lines.` : 'Press return for a second line (up to 4).'} Set the size on skin when you print.</T.Small>
      {nothingDrawable ? (
        <T.Small style={{ color: colors.danger }}>This font can&apos;t draw those characters. Try another font.</T.Small>
      ) : check?.missing ? (
        <T.Small style={{ color: colors.danger }}>This font can&apos;t draw some of those characters, so they&apos;re left out.</T.Small>
      ) : null}

      <Card style={{ gap: 12 }}>
        <View style={styles.rowBetween}>
          <T.Label>Letter spacing</T.Label>
          <Text style={styles.value}>{spec.spacing === 0 ? 'Normal' : `${spec.spacing > 0 ? '+' : ''}${Math.round(spec.spacing * 100)}`}</Text>
        </View>
        <Slider label="Letter spacing" min={-10} max={40} value={Math.round(spec.spacing * 100)} onChange={(v) => set({ spacing: v / 100 })} />
        <View style={styles.rowBetween}>
          <T.Label>Arch</T.Label>
          <Text style={styles.value}>{spec.arc === 0 ? 'Straight' : spec.arc > 0 ? `Arch up ${spec.arc}°` : `Dip ${-spec.arc}°`}</Text>
        </View>
        <Slider label="Arch" min={-150} max={150} value={spec.arc} onChange={(v) => set({ arc: Math.abs(v) < 6 ? 0 : v })} />
        <View style={styles.chips}>
          {([['Straight', 0], ['Gentle arch', 40], ['Banner', 90], ['Dip', -50]] as const).map(([label, arc]) => (
            <Chip key={label} label={label} on={spec.arc === arc} onPress={() => set({ arc })} />
          ))}
        </View>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <T.Label>Outline letters</T.Label>
            <T.Small>Edges only, for bold letters you’ll line and fill</T.Small>
          </View>
          <Toggle label="Outline letters" value={spec.outline} onChange={(outline) => set({ outline })} />
        </View>
      </Card>

      <View style={{ gap: 4 }}>
        <T.Label>Font</T.Label>
        <T.Small>{info.name}: {info.note}</T.Small>
      </View>
      <View style={styles.grid}>
        {LETTERING_FONTS.map((f) => {
          const on = f.id === spec.font;
          return (
            <Pressable
              key={f.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${f.name} font`}
              onPress={() => set({ font: f.id })}
              style={[styles.fontCard, on && styles.fontOn]}
            >
              <View style={styles.fontSample}>
                {boxW > 0 ? <LetteringView spec={{ ...shown, font: f.id, arc: 0, spacing: 0 }} width={(boxW - 2) / 2} height={52} /> : null}
              </View>
              <Text style={[styles.fontName, on && { color: colors.bone }]}>{f.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {!isSubscribed(account) ? (
        <T.Small style={{ textAlign: 'center' }}>Free to design. Printing the clean file needs a plan, but lettering never uses your AI stencils.</T.Small>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  paper: { backgroundColor: colors.paper, borderRadius: 20, padding: 12, alignItems: 'center' },
  input: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    color: colors.bone,
    fontFamily: fonts.medium,
    fontSize: 17,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  value: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accentSoft },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fontCard: { width: '48%', flexGrow: 1, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong, overflow: 'hidden' },
  fontOn: { borderColor: colors.accent, borderWidth: 2 },
  fontSample: { backgroundColor: colors.paper, height: 60, alignItems: 'center', justifyContent: 'center' },
  fontName: { fontFamily: fonts.medium, fontSize: 12, color: colors.boneDim, paddingVertical: 8, textAlign: 'center' },
});
