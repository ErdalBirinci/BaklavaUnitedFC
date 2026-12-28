import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNotifications } from '@/context/NotificationContext';
import { colors, font, radius, shadow, spacing, type } from '@/lib/theme';

export function InAppBanner() {
  const { banner, dismissBanner, markRead } = useNotifications();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  if (!banner) return null;

  const openTarget = () => {
    markRead(banner.id).catch(() => undefined);
    const { screen, match_id } = banner;
    dismissBanner();
    if (screen === 'team') router.push('/(tabs)/takimim');
    else if (screen === 'teams' && match_id) router.push({ pathname: '/kadrolar', params: { matchId: match_id } });
    else if (screen === 'notifications') router.push('/bildirimler');
    else router.push('/(tabs)/mac-merkezi');
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrapper, { top: insets.top + 6 }]}>
      <View style={styles.banner}>
        <Pressable onPress={openTarget} style={styles.content} accessibilityRole="button" accessibilityLabel={`${banner.title}. ${banner.body}`}>
          <View style={styles.iconWrap}>
            <Ionicons name="notifications" size={18} color={colors.gold} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>{banner.title}</Text>
            <Text style={styles.body} numberOfLines={2}>{banner.body}</Text>
          </View>
        </Pressable>
        <Pressable onPress={dismissBanner} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Bildirimi kapat">
          <Ionicons name="close" size={18} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'absolute', left: spacing.sm, right: spacing.sm, zIndex: 1000, elevation: 20 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1B2A21',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.sm,
    ...shadow,
  },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.goldBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  title: { ...type.h3, fontSize: 14, color: colors.goldSoft },
  body: { ...type.small, color: colors.text, marginTop: 1 },
  close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.xs },
});
