import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { Card, Pill, Screen, T, TopBar, useScreenError } from '@/components/ui';
import { portraitWeight, useDraft } from '@/lib/draft';
import { ensureSession } from '@/lib/auth';
import { errorText } from '@/lib/errors';
import { analyzePhoto, preparePhoto } from '@/lib/stencils';
import { aiStencilsLeft, isSubscribed, useStore } from '@/lib/store';
import { colors, fonts } from '@/lib/theme';

export default function AddPhoto() {
  const account = useStore((s) => s.account);
  const settings = useStore((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useScreenError();
  const left = aiStencilsLeft(account);

  // Straight from Welcome after signing out there's no session yet: get one now, so the count is right.
  useEffect(() => {
    ensureSession().catch(() => undefined);
  }, []);

  const usePhoto = async (uri: string) => {
    setError(null);
    setBusy(true);
    try {
      const photo = await preparePhoto(uri);
      const draft = useDraft.getState();
      draft.set({
        photoUri: photo.uri,
        photoSize: { width: photo.width, height: photo.height },
        subject: null,
        category: 'Other',
        portrait: false,
        analyzed: false,
        style: settings.defaultStyle,
        weight: settings.defaultWeight,
      });
      router.push('/style');
      // Detect faces/pets in the background; Style turns Portrait mode on when it finds one.
      void analyzePhoto(photo.uri).then((a) => {
        const current = useDraft.getState();
        if (current.photoUri !== photo.uri) return;
        const autoPortrait = settings.portraitAuto && a.portrait;
        current.set({
          subject: a.subject,
          category: a.category,
          analyzed: true,
          ...(autoPortrait ? { portrait: true, weight: portraitWeight(current.weight, settings.defaultWeight) } : {}),
        });
      });
    } catch (e) {
      setError(`Could not open that photo. ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const askPermission = (what: string) =>
    Alert.alert(`Allow ${what}`, `Tracery needs ${what} access to turn your photo into a stencil.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => Linking.openSettings() },
    ]);

  const snap = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return askPermission('camera');
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!res.canceled && res.assets[0]) await usePhoto(res.assets[0].uri);
  };

  const library = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!res.canceled && res.assets[0]) await usePhoto(res.assets[0].uri);
  };

  const files = async () => {
    try {
      const res = await File.pickFileAsync({ mimeTypes: ['image/*'] });
      if (!res.canceled) await usePhoto(res.result.uri);
    } catch (e) {
      setError(`Could not open that file. ${errorText(e)}`);
    }
  };

  return (
    <Screen scroll error={error}>
      <TopBar
        title="New stencil"
        right={!isSubscribed(account) ? <Pill tone="muted">{left} free left</Pill> : <Pill tone="muted">{left} left</Pill>}
      />
      <View style={{ gap: 6 }}>
        <T.Display accessibilityRole="header" style={{ fontSize: 28, lineHeight: 31 }}>Add a photo</T.Display>
        <T.Body>Found a design online? Save it, then upload it here. Photos, sketches, flash or lettering all work.</T.Body>
      </View>

      {busy ? (
        <View style={styles.busy}><ActivityIndicator color={colors.accent} /><T.Small>Opening photo…</T.Small></View>
      ) : (
        <>
          <Source icon="photos" title="Upload a photo" subtitle="Saved images, screenshots, Pinterest finds" onPress={library} big />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Source icon="file" title="Files" onPress={files} />
            <Source icon="camera" title="Camera" onPress={snap} />
          </View>
          <Source icon="pen" title="Lettering" subtitle="Type a name, date or quote and pick a tattoo font" onPress={() => router.push('/lettering')} />
        </>
      )}

      <Card>
        <T.Label>For the cleanest lines</T.Label>
        {['Subject sharp and in focus', 'Subject fills most of the frame', 'Soft, even light'].map((t) => (
          <View key={t} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Icon name="check" size={18} color={colors.accent} />
            <T.Small style={{ color: colors.boneDim }}>{t}</T.Small>
          </View>
        ))}
      </Card>

      <View style={styles.note}>
        <Icon name="face" size={20} color={colors.accentSoft} />
        <Text style={styles.noteText}>Faces or pets? Portrait mode keeps eyes, skin and fur crisp, and never refuses a portrait.</Text>
      </View>
    </Screen>
  );
}

function Source({ icon, title, subtitle, onPress, big }: { icon: IconName; title: string; subtitle?: string; onPress: () => void; big?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.source, big ? styles.sourceBig : { flex: 1 }, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.sourceIcon, big && { backgroundColor: colors.accent }]}>
        <Icon name={icon} color={big ? colors.accentInk : colors.bone} />
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text style={styles.sourceTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sourceSub}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  busy: { height: 200, alignItems: 'center', justifyContent: 'center', gap: 10 },
  source: { borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  sourceBig: { flexDirection: 'row', alignItems: 'center', paddingVertical: 22, borderColor: colors.accent },
  sourceIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  sourceTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.bone },
  sourceSub: { fontFamily: fonts.body, fontSize: 13, color: colors.subtle, marginTop: 2 },
  note: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: colors.accentWash, borderRadius: 14, padding: 14 },
  noteText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.accentSoft },
});
