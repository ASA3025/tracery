import { router } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { useDraft } from '@/lib/draft';
import { colors, fonts } from '@/lib/theme';

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  const keyOf = (name: string) => state.routes.find((r) => r.name === name)?.key;
  const item = (label: string, icon: 'library' | 'user', route: string) => {
    const on = current === route;
    return (
      <Pressable
        key={route}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        onPress={() => {
          const key = keyOf(route);
          if (key) navigateToTab(key);
        }}
        style={styles.item}
      >
        <Icon name={icon} color={on ? colors.bone : colors.faint} />
        <Text style={[styles.label, { color: on ? colors.bone : colors.faint }]}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]} accessibilityRole="tablist">
      {item('Library', 'library', 'index')}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New stencil"
        onPress={() => {
          useDraft.getState().reset();
          router.push('/new');
        }}
        style={styles.item}
      >
        <View style={styles.newBtn}><Icon name="plus" color={colors.accentInk} strokeWidth={2.4} /></View>
        <Text style={[styles.label, { color: colors.faint }]}>New</Text>
      </Pressable>
      {item('Account', 'user', 'account')}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.ink } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.ink, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  item: { flex: 1, alignItems: 'center', gap: 4, minHeight: 48, justifyContent: 'center' },
  label: { fontFamily: fonts.semibold, fontSize: 12 },
  newBtn: { width: 44, height: 30, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
