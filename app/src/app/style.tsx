import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, Card, Screen, Segmented, T, Toggle, TopBar } from '@/components/ui';
import { api } from '@/lib/api';
import { isDemoMode } from '@/lib/config';
import { portraitWeight, useDraft } from '@/lib/draft';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';
import type { Detail, LineWeight, StencilStyle } from '@/lib/types';

const roseOutline = require('../../assets/images/stencils/rose-outline.jpg');
const roseShaded = require('../../assets/images/stencils/rose-shaded.jpg');

const STYLES: { id: StencilStyle; name: string; desc: string }[] = [
  { id: 'outline', name: 'Outline', desc: 'Clean single lines' },
  { id: 'shaded', name: 'Shaded', desc: 'Lines plus hatching' },
];

export default function ChooseStyle() {
  const draft = useDraft();
  const account = useStore((s) => s.account);
  const defaultWeight = useStore((s) => s.settings.defaultWeight);
  const subscribed = isSubscribed(account);
  const left = aiStencilsLeft(account);
  const out = left <= 0;

  // Looks like they've run out: check with the server first, in case the month has just renewed.
  useEffect(() => {
    if (!out || isDemoMode) return;
    api.me().then(({ account: fresh }) => useStore.getState().refreshAccount(fresh)).catch(() => undefined);
  }, [out]);

  if (!draft.photoUri) return <Redirect href="/new" />;

  const cta = out ? (subscribed ? 'Top up' : 'See plans') : subscribed ? 'Generate stencil' : 'Generate free preview';
  const note = subscribed
    ? left > 0
      ? `Uses 1 of your ${left} AI stencils left`
      : 'You’ve used this month’s AI stencils.'
    : left > 0
      ? `Uses 1 of your ${left} free AI stencil${left === 1 ? '' : 's'}`
      : 'You’ve used your free AI stencils. Pick a plan to keep going.';

  return (
    <Screen
      scroll
      footer={
        <>
          <Button title={cta} onPress={() => router.push(!out ? '/generating' : subscribed ? '/(tabs)/account' : '/paywall')} />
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
                <Image source={st.id === 'shaded' ? roseShaded : roseOutline} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" accessible={false} />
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
  styleArt: { height: 130, borderRadius: 10, backgroundColor: colors.paper, overflow: 'hidden', marginBottom: 8 },
  styleName: { fontFamily: fonts.semibold, fontSize: 16, color: colors.bone },
  styleDesc: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle },
});
