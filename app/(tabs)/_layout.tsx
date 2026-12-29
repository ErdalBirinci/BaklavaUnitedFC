import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '@/lib/theme';
import type { IconName } from '@/components/ui';

const TAB_META: Record<string, { label: string; icon: IconName; activeIcon: IconName }> = {
  index: { label: 'Ana Sayfa', icon: 'home-outline', activeIcon: 'home' },
  takimim: { label: 'Takımım', icon: 'shirt-outline', activeIcon: 'shirt' },
  'puan-durumu': { label: 'Puan Durumu', icon: 'podium-outline', activeIcon: 'podium' },
  'mac-merkezi': { label: 'Maç Merkezi', icon: 'football-outline', activeIcon: 'football' },
  'daha-fazla': { label: 'Dahası', icon: 'grid-outline', activeIcon: 'grid' },
};

type BrandTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

function BrandTabBar({ state, navigateToTab }: BrandTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const meta = TAB_META[route.name] ?? { label: String(route.name), icon: 'ellipse-outline' as IconName, activeIcon: 'ellipse' as IconName };
        const onPress = () => {
          if (!focused) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={meta.label}
            style={styles.tab}
          >
            <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
              <Ionicons name={focused ? meta.activeIcon : meta.icon} size={20} color={focused ? colors.bgDeep : colors.muted} />
            </View>
            <Text style={[styles.label, focused && { color: colors.gold }]} numberOfLines={1}>
              {meta.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <BrandTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Ana Sayfa' }} />
      <Tabs.Screen name="takimim" options={{ title: 'Takımım' }} />
      <Tabs.Screen name="puan-durumu" options={{ title: 'Puan Durumu' }} />
      <Tabs.Screen name="mac-merkezi" options={{ title: 'Maç Merkezi' }} />
      <Tabs.Screen name="daha-fazla" options={{ title: 'Dahası' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#0D1611',
    borderTopWidth: 1,
    borderTopColor: 'rgba(216,180,90,0.24)',
    paddingTop: 8,
    paddingHorizontal: 4,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.25, shadowRadius: 10 },
      android: { elevation: 14 },
      default: {},
    }),
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', minHeight: 52, paddingHorizontal: 2 },
  iconWrap: { width: 40, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconWrapActive: { backgroundColor: colors.gold },
  label: { marginTop: 3, color: colors.muted, fontSize: 10.5, lineHeight: 13, fontFamily: font.bodyMedium, fontWeight: '600', textAlign: 'center' },
});
