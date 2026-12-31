import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { LogoMark } from '@/components/Art';
import { Button, Card, Pill, Screen, T } from '@/components/ui';
import { PLANS } from '@/lib/plans';
import { usePrices } from '@/lib/purchases';
import { colors, fonts } from '@/lib/theme';

export default function Welcome() {
  const price = usePrices();
  return (
    <Screen footer={<Button title="Make my first stencil" onPress={() => router.push('/new')} />}>
      <View style={styles.brandRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <LogoMark />
          <Text style={styles.wordmark}>Tracery</Text>
        </View>
        <Link href="/sign-in" style={styles.signIn} accessibilityRole="link">Sign in</Link>
      </View>

      <View style={styles.hero} accessible accessibilityLabel="Real Tracery stencils: a lion, a woman's portrait and a bearded man">
        <Text style={styles.heroTop}>REAL TRACERY STENCILS</Text>
        <View style={[styles.sheet, { left: 10, top: 50, transform: [{ rotate: '-7deg' }] }]}>
          <Image source={require('../../assets/images/welcome/woman.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <View style={[styles.sheet, { right: 10, top: 50, transform: [{ rotate: '7deg' }] }]}>
          <Image source={require('../../assets/images/welcome/oldman.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <View style={[styles.sheet, styles.sheetMain]}>
          <Image source={require('../../assets/images/welcome/lion.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <View style={styles.heroCats}>
          {['Realism', 'Portraits', 'Animals', 'Flash', 'Lettering'].map((c) => (
            <Text key={c} style={styles.heroCat}>{c}</Text>
          ))}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <T.Eyebrow>For tattoo artists</T.Eyebrow>
        <T.Display accessibilityRole="header">Any photo to a print-ready stencil.</T.Display>
        <T.Body>Realism, portraits, animals, flash and lettering. Outline or shaded in seconds, sized to print.</T.Body>
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <T.Label>Plans from</T.Label>
          <Text>
            <Text style={styles.price}>{price(PLANS[0])}</Text>
            <Text style={styles.per}> / month</Text>
          </Text>
        </View>
        <T.Small>20, 100 or 240 AI stencils a month on Starter, Pro or Studio. Cancel anytime.</T.Small>
        <Pill>Try 3 AI stencils free, no card</Pill>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.3, color: colors.bone },
  signIn: { fontFamily: fonts.medium, fontSize: 15, color: colors.accentText, padding: 12, marginRight: -12 },
  hero: { height: 290, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  heroTop: { position: 'absolute', top: 10, left: 0, right: 0, textAlign: 'center', fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.6, color: colors.subtle },
  sheet: { position: 'absolute', width: 132, height: 176, overflow: 'hidden', backgroundColor: colors.paper, borderRadius: 6, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  sheetMain: { width: 162, height: 216, top: 34, alignSelf: 'center', elevation: 12 },
  heroCats: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  heroCat: { fontFamily: fonts.semibold, fontSize: 12, color: colors.subtle },
  price: { fontFamily: fonts.display, fontSize: 26, color: colors.bone },
  per: { fontFamily: fonts.body, fontSize: 14, color: colors.subtle },
});
