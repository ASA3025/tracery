import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { RoseArt } from '@/components/Art';
import { Icon } from '@/components/Icon';
import { Button, Card, Screen, Segmented, T, Toggle, TopBar } from '@/components/ui';
import { portraitWeight, useDraft } from '@/lib/draft';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import type { Detail, LineWeight, StencilStyle } from '@/lib/types';

const STYLES: { id: StencilStyle; name: string; desc: string }[] = [
  { id: 'outline', name: 'Outline', desc: 'Clean single lines' },
  { id: 'shaded', name: 'Shaded', desc: 'Lines plus hatching' },
];

export default function ChooseStyle() {
  const draft = useDraft();
  const account = useStore((s) => s.account);
  const defaultWeight = useStore((s) => s.settings.defaultWeight);
  if (!draft.photoUri) return <Redirect href="/new" />;

  const subscribed = isSubscribed(account);
  const left = aiStencilsLeft(account);
  const cta = subscribed ? 'Generate stencil' : left > 0 ? 'Generate free preview' : 'Generate preview';
  const note = subscribed
    ? left > 0
      ? `Uses 1 of your ${left} AI stencils left`
      : 'Out of AI stencils this month. Top up in Account.'
    : left > 0
      ? `Uses 1 of your ${left} free AI stencil${left === 1 ? '' : 's'}`
      : 'Free watermarked preview';

  return (
    <Screen
      scroll
      footer={
        <>
          <Button title={cta} onPress={() => router.push('/generating')} />
          <T.Small style={{ textAlign: 'center' }}>{note}</T.Small>
        </>
      }
    >
      <TopBar title="Choose a style" />

      <View style={styles.photo}>
        <Image source={{ uri: draft.photoUri }} contentFit="cover" style={StyleSheet.absoluteFill} accessibilityLabel="Your photo" />
        <View style={styles.found}>
          {draft.analyzed ? <Icon name="sparkle" size={14} color={colors.accentSoft} /> : <ActivityIndicator size="small" color={colors.accentSoft} />}
          <Text style={styles.foundText}>{draft.analyzed ? (draft.subject ? `${draft.subject} found` : 'Photo ready') : 'Checking photo…'}</Text>
        </View>
      </View>

      <Card style={styles.portrait}>
        <View style={styles.portraitIcon}><Icon name="face" color={colors.accentSoft} /></View>
        <View style={{ flex: 1 }}>
          <T.Label>Portrait mode</T.Label>
          <T.Small>For faces and pets. Turns on by itself when it finds one.</T.Small>
        </View>
        <Toggle label="Portrait mode" value={draft.portrait} onChange={(portrait) => draft.set(portrait ? { portrait, weight: portraitWeight(draft.weight, defaultWeight) } : { portrait })} />
      </Card>

      <View style={{ flexDirection: 'row', gap: 12 }} accessibilityRole="radiogroup">
        {STYLES.map((st) => {
          const on = draft.style === st.id;
          return (
            <Pressable
              key={st.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${st.name}: ${st.desc}`}
              onPress={() => draft.set({ style: st.id })}
              style={[styles.styleCard, { borderColor: on ? colors.accent : colors.border }]}
            >
              <View style={styles.styleArt}>
                <View>
                <RoseArt size={86} />
                {st.id === 'shaded' ? (
                  <Svg width={86} height={95} viewBox="0 0 200 220" style={StyleSheet.absoluteFill}>
                    <Path d="M80 100 l 14 -14 M 84 106 l 20 -20 M 90 110 l 22 -22 M 98 112 l 18 -18 M 70 168 l 10 -10 M 76 170 l 12 -12 M 112 188 l 12 -10 M 120 190 l 12 -10" stroke={colors.line} strokeWidth={2} strokeLinecap="round" />
                  </Svg>
                ) : null}
                </View>
              </View>
              <Text style={styles.styleName}>{st.name}</Text>
              <Text style={styles.styleDesc}>{st.desc}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <T.Label>Detail</T.Label>
          <T.Small>{draft.detail === 'simple' ? 'Main lines only, quick to line' : 'Full shading guides'}</T.Small>
        </View>
        <Segmented<Detail> options={['simple', 'detailed']} labels={{ simple: 'Simple', detailed: 'Detailed' }} value={draft.detail} onChange={(detail) => draft.set({ detail })} />
      </View>

      <View style={{ gap: 10 }}>
        <T.Label>Line weight</T.Label>
        <Segmented<LineWeight> options={['Fine', 'Medium', 'Bold']} value={draft.weight} onChange={(weight) => draft.set({ weight })} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { height: 220, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface },
  found: { position: 'absolute', left: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(36,31,61,0.92)', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  foundText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.accentSoft },
  portrait: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  portraitIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentWash, alignItems: 'center', justifyContent: 'center' },
  styleCard: { flex: 1, borderRadius: 18, borderWidth: 2, backgroundColor: colors.surface, padding: 12, gap: 2 },
  styleArt: { height: 110, borderRadius: 10, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  styleName: { fontFamily: fonts.semibold, fontSize: 16, color: colors.bone },
  styleDesc: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle },
});
