import React from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Card, EmptyState, ErrorState, IconButton, LoadingState, Notice, OfflineNotice, Screen, StackHeader, type IconName } from '@/components/ui';
import { useNotifications } from '@/context/NotificationContext';
import { colors, font, spacing, type } from '@/lib/theme';
import type { NotificationRow } from '@/lib/types';
import { formatShortDateTimeTR } from '@/lib/format';

function iconForNotification(type: string): IconName {
  switch (type) {
    case 'new_match':
      return 'calendar-outline';
    case 'deadline_reminder':
      return 'time-outline';
    case 'roster_locked':
      return 'lock-closed-outline';
    case 'roster_reopened':
      return 'lock-open-outline';
    case 'results':
      return 'trophy-outline';
    case 'weekly_score':
      return 'flash-outline';
    case 'score_recalculated':
      return 'refresh-outline';
    case 'match_status':
      return 'football-outline';
    case 'admin':
      return 'megaphone-outline';
    default:
      return 'notifications-outline';
  }
}

function toneForNotification(type: string): string {
  switch (type) {
    case 'results':
    case 'weekly_score':
      return colors.green;
    case 'deadline_reminder':
    case 'roster_reopened':
      return colors.warning;
    case 'roster_locked':
      return colors.info;
    default:
      return colors.gold;
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { notifications, unreadCount, loading, refreshing, error, refresh, markRead, markAllRead } = useNotifications();

  const markAll = async () => {
    const ok = await markAllRead();
    if (ok) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    else Alert.alert('İşlem Tamamlanamadı', 'Bildirimler okundu olarak işaretlenemedi. Lütfen tekrar deneyin.');
  };

  const openNotification = async (row: NotificationRow) => {
    if (!row.is_read) await markRead(row.id);
    const screen = row.data?.screen;
    if (screen === 'team') {
      router.push('/(tabs)/takimim');
    } else if (screen === 'teams' && row.match_id) {
      router.push({ pathname: '/kadrolar', params: { matchId: row.match_id } });
    } else if (screen === 'notifications' || screen === 'admin') {
      // Admin announcement: reading is enough.
    } else if (row.match_id) {
      router.push({ pathname: '/(tabs)/mac-merkezi', params: { matchId: row.match_id } });
    }
  };

  return (
    <Screen>
      <StackHeader
        title="Bildirimler"
        subtitle={unreadCount > 0 ? `${unreadCount} okunmamış bildirim` : 'Tüm bildirimler okundu'}
        fallback="/(tabs)/daha-fazla"
        right={unreadCount > 0 ? <IconButton icon="checkmark-done-outline" label="Tümünü okundu say" onPress={() => markAll().catch(() => undefined)} variant="surface" /> : undefined}
      />
      {loading && notifications.length === 0 ? (
        <LoadingState message="Bildirimler yükleniyor..." />
      ) : error && notifications.length === 0 ? (
        <ErrorState message={error} onRetry={() => refresh().catch(() => undefined)} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
        >
          {error && notifications.length > 0 ? <OfflineNotice message={`${error} Kayıtlı bildirimler gösteriliyor.`} /> : null}
          {unreadCount > 0 ? (
            <View style={{ marginBottom: spacing.sm }}>
              <Notice
                tone="gold"
                icon="mail-unread-outline"
                message={`${unreadCount} okunmamış bildirimin var. Bir bildirime dokunarak ilgili ekrana gidebilirsin.`}
                actionLabel="Tümünü Okundu Say"
                onAction={() => markAll().catch(() => undefined)}
              />
            </View>
          ) : null}

          {notifications.length === 0 ? (
            <EmptyState
              icon="notifications-off-outline"
              title="Henüz bildirimin yok"
              message="Yeni haftanın maçı oluşturulduğunda, kadro kilidine 24 saat kaldığında ve maç sonuçları açıklandığında burada bilgilendirileceksin."
            />
          ) : (
            notifications.map((row) => {
              const accent = toneForNotification(row.type);
              return (
                <Card
                  key={row.id}
                  onPress={() => openNotification(row).catch(() => undefined)}
                  accessibilityLabel={`${row.is_read ? '' : 'Okunmamış. '}${row.title}. ${row.body}`}
                  style={[styles.card, !row.is_read && { borderColor: 'rgba(216,180,90,0.5)', backgroundColor: '#19241D' }]}
                  padding={spacing.sm}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <View style={[styles.iconWrap, { backgroundColor: `${accent}1F`, borderColor: `${accent}55` }]}>
                      <Ionicons name={iconForNotification(row.type)} size={19} color={accent} />
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={[type.h3, { flex: 1, color: row.is_read ? colors.text : colors.goldSoft }]} numberOfLines={1}>{row.title}</Text>
                        {!row.is_read ? <View style={styles.unreadDot} /> : null}
                      </View>
                      <Text style={[type.bodyMuted, { marginTop: 3, color: row.is_read ? colors.muted : colors.text }]}>{row.body}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                        <Ionicons name="time-outline" size={12} color={colors.dim} />
                        <Text style={[type.small, { marginLeft: 4, color: colors.dim }]}>{formatShortDateTimeTR(row.created_at)}</Text>
                        <View style={{ flex: 1 }} />
                        {row.data?.screen && row.data.screen !== 'notifications' ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={[styles.openText, { color: accent }]}>Aç</Text>
                            <Ionicons name="chevron-forward" size={13} color={accent} />
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </Card>
              );
            })
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  card: { marginBottom: spacing.xs },
  iconWrap: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  unreadDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.gold, marginLeft: spacing.xs },
  openText: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12 },
});
