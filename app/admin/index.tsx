import React, { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Card, ErrorState, LoadingState, Notice, OfflineNotice, Screen, SectionTitle, StackHeader, StatTile, type IconName } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { AuditLogRow, Invitation, League, LeagueSettings, Match, Player, Profile, Season } from '@/lib/types';
import { formatShortDateTimeTR, invitationStatus, matchStatusLabel, matchStatusTone, roleLabel } from '@/lib/format';

interface AdminOverviewData {
  league: League | null;
  settings: LeagueSettings | null;
  season: Season | null;
  profiles: Profile[];
  members: Array<{ user_id: string; is_active: boolean }>;
  players: Player[];
  invitations: Invitation[];
  matches: Match[];
  logs: AuditLogRow[];
}

async function loadOverview(): Promise<AdminOverviewData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [leagueRes, settingsRes, seasonRes, profilesRes, membersRes, playersRes, invitationsRes, matchesRes, logsRes] = await Promise.all([
    supabase.from('leagues').select('*').limit(1).maybeSingle(),
    supabase.from('league_settings').select('*').limit(1).maybeSingle(),
    supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle(),
    supabase.from('profiles').select('*').not('league_id', 'is', null),
    supabase.from('league_members').select('user_id, is_active'),
    supabase.from('players').select('*'),
    supabase.from('invitations').select('*').order('created_at', { ascending: false }),
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(6),
  ]);
  const results = [leagueRes, settingsRes, seasonRes, profilesRes, membersRes, playersRes, invitationsRes, matchesRes, logsRes];
  for (const result of results) {
    if (result.error) throw result.error;
  }
  return {
    league: (leagueRes.data as League | null) ?? null,
    settings: (settingsRes.data as LeagueSettings | null) ?? null,
    season: (seasonRes.data as Season | null) ?? null,
    profiles: (profilesRes.data ?? []) as Profile[],
    members: (membersRes.data ?? []) as Array<{ user_id: string; is_active: boolean }>,
    players: (playersRes.data ?? []) as Player[],
    invitations: (invitationsRes.data ?? []) as Invitation[],
    matches: (matchesRes.data ?? []) as Match[],
    logs: (logsRes.data ?? []) as AuditLogRow[],
  };
}

interface ModuleDef {
  key: string;
  title: string;
  subtitle: string;
  icon: IconName;
  route: string;
  badge?: number;
  badgeTone?: 'gold' | 'green' | 'warning' | 'danger' | 'info' | 'muted';
}

export default function AdminOverviewScreen() {
  const router = useRouter();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<AdminOverviewData>('admin-overview', loadOverview);

  const modules = useMemo<ModuleDef[]>(() => {
    if (!data) return [];
    const pendingApproval = data.matches.filter((match) => match.status === 'pending_approval').length;
    const pendingInvites = data.invitations.filter((inv) => invitationStatus(inv).key === 'pending').length;
    const statsWaiting = data.matches.filter((match) => ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'].includes(match.status)).length;
    return [
      { key: 'users', title: 'Kullanıcı Yönetimi', subtitle: 'Üyeler, roller ve davetler', icon: 'people-outline', route: '/admin/kullanicilar', badge: pendingInvites, badgeTone: 'warning' },
      { key: 'players', title: 'Oyuncu Yönetimi', subtitle: '25 kişilik futbolcu havuzu', icon: 'shirt-outline', route: '/admin/oyuncular' },
      { key: 'matches', title: 'Haftalık Maçlar', subtitle: 'Maç oluştur, durum yönet', icon: 'calendar-outline', route: '/admin/maclar' },
      { key: 'official', title: 'Resmi Kadrolar', subtitle: 'Haftalık A/B kadrosu ve skor girişi', icon: 'clipboard-outline', route: '/admin/resmi-kadrolar' },
      { key: 'stats', title: 'İstatistik Girişi', subtitle: 'Katılım, gol, asist, skor', icon: 'create-outline', route: '/admin/istatistik', badge: statsWaiting, badgeTone: 'info' },
      { key: 'approval', title: 'Maç Onayı', subtitle: 'Onayla, puanları yayınla', icon: 'checkmark-done-outline', route: '/admin/onay', badge: pendingApproval, badgeTone: 'warning' },
      { key: 'fantasy', title: 'Fantasy Kadroları', subtitle: 'Tüm yöneticilerin kadroları', icon: 'git-branch-outline', route: '/admin/kadrolar' },
      { key: 'scoring', title: 'Puan Hesaplama', subtitle: 'Kural, geçmiş ve yeniden hesaplama', icon: 'calculator-outline', route: '/admin/puanlama' },
      { key: 'weekly', title: 'Haftalık Sıralama', subtitle: 'Haftanın resmi sıralaması', icon: 'podium-outline', route: '/admin/haftalik-siralama' },
      { key: 'seasons', title: 'Sezon Yönetimi', subtitle: 'Sezonlar ve aktif sezon', icon: 'flag-outline', route: '/admin/sezon' },
      { key: 'notifications', title: 'Bildirim Yönetimi', subtitle: 'Duyuru gönder, geçmişi gör', icon: 'notifications-outline', route: '/admin/bildirimler' },
      { key: 'audit', title: 'İşlem Geçmişi', subtitle: 'Tüm yönetici işlemleri', icon: 'receipt-outline', route: '/admin/islem-gecmisi' },
      { key: 'settings', title: 'Uygulama Ayarları', subtitle: 'Lig, bildirim ve sabit kurallar', icon: 'settings-outline', route: '/admin/ayarlar' },
    ];
  }, [data]);

  const header = <StackHeader title="Yönetim Paneli" subtitle={data?.league?.name ?? 'Baklava United FC'} fallback="/(tabs)/daha-fazla" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Yönetim paneli yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Yönetim paneli yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const activeMembers = data.members.filter((member) => member.is_active).length;
  const activePlayers = data.players.filter((player) => player.is_active).length;
  const pendingInvites = data.invitations.filter((inv) => invitationStatus(inv).key === 'pending').length;
  const completedMatches = data.matches.filter((match) => match.status === 'completed').length;
  const pendingApproval = data.matches.filter((match) => match.status === 'pending_approval').length;
  const upcoming = data.matches
    .filter((match) => ['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'].includes(match.status))
    .sort((a, b) => new Date(a.match_date).getTime() - new Date(b.match_date).getTime())[0];

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        {pendingApproval > 0 ? (
          <Notice
            tone="warning"
            icon="time-outline"
            title="Onay bekleyen maç var"
            message={`${pendingApproval} maçın istatistikleri onay bekliyor. Onayladığında puanlar hesaplanır, sıralamalar güncellenir ve bildirimler gönderilir.`}
            actionLabel="Maç Onayına Git"
            onAction={() => router.push('/admin/onay')}
          />
        ) : null}
        {data.settings && !data.settings.notifications_enabled ? (
          <Notice tone="info" icon="notifications-off-outline" title="Bildirimler kapalı" message="Uygulama ayarlarında bildirimler kapalı olduğu için otomatik ve yönetici bildirimleri gönderilmez." actionLabel="Ayarlara Git" onAction={() => router.push('/admin/ayarlar')} />
        ) : null}

        <View style={styles.statGrid}>
          <StatTile label="Aktif Üye" value={`${activeMembers}/25`} hint={`${data.profiles.length} kayıtlı hesap`} tone="gold" icon="people-outline" style={styles.statItem} />
          <StatTile label="Aktif Futbolcu" value={`${activePlayers}/25`} hint={`${data.players.length} toplam kayıt`} tone="green" icon="shirt-outline" style={styles.statItem} />
          <StatTile label="Bekleyen Davet" value={String(pendingInvites)} hint="Kullanılmayı bekliyor" tone="warning" icon="ticket-outline" style={styles.statItem} />
          <StatTile label="Tamamlanan Maç" value={String(completedMatches)} hint={`${data.matches.length} toplam maç`} tone="info" icon="trophy-outline" style={styles.statItem} />
        </View>

        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={type.label}>AKTİF SEZON</Text>
            <View style={{ flex: 1 }} />
            {data.season ? <Badge label="Aktif" tone="green" size="sm" /> : <Badge label="Sezon Yok" tone="danger" size="sm" />}
          </View>
          <Text style={[type.h3, { marginTop: 3 }]}>{data.season?.name ?? 'Aktif sezon seçilmedi'}</Text>
          {upcoming ? (
            <Text style={[type.small, { marginTop: 4 }]}>
              Güncel maç: {upcoming.week_number}. Hafta · {matchStatusLabel(upcoming.status)}
            </Text>
          ) : (
            <Text style={[type.small, { marginTop: 4 }]}>Aktif sezonda açık maç yok. Haftalık Maçlar bölümünden yeni maç oluşturabilirsin.</Text>
          )}
        </Card>

        <SectionTitle title="Yönetim Modülleri" subtitle="Tüm lig işlemleri tek panelden yönetilir" />
        <View style={styles.moduleGrid}>
          {modules.map((mod) => (
            <Pressable
              key={mod.key}
              onPress={() => router.push(mod.route as never)}
              accessibilityRole="button"
              accessibilityLabel={mod.title}
              style={({ pressed }) => [styles.moduleCard, pressed && { opacity: 0.82 }]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <View style={styles.moduleIcon}>
                  <Ionicons name={mod.icon} size={21} color={colors.gold} />
                </View>
                <View style={{ flex: 1 }} />
                {mod.badge && mod.badge > 0 ? <Badge label={String(mod.badge)} tone={mod.badgeTone ?? 'warning'} size="sm" /> : null}
              </View>
              <Text style={[type.h3, { marginTop: spacing.xs, fontSize: 14.5, lineHeight: 19 }]}>{mod.title}</Text>
              <Text style={[type.small, { marginTop: 3 }]}>{mod.subtitle}</Text>
            </Pressable>
          ))}
        </View>

        <SectionTitle title="Son İşlemler" subtitle="Yönetici işlemlerinin son kayıtları" actionLabel="Tüm Geçmiş" onAction={() => router.push('/admin/islem-gecmisi')} style={{ marginTop: spacing.sm }} />
        <Card padding={0} style={{ overflow: 'hidden' }}>
          {data.logs.length === 0 ? (
            <Text style={[type.bodyMuted, { padding: spacing.md }]}>Henüz işlem kaydı yok.</Text>
          ) : (
            data.logs.map((log, index) => {
              const actor = data.profiles.find((profile) => profile.id === log.actor_user_id);
              return (
                <View key={log.id} style={[styles.logRow, index < data.logs.length - 1 && styles.logBorder]}>
                  <View style={styles.logDot} />
                  <View style={{ flex: 1, marginLeft: spacing.xs }}>
                    <Text style={[type.body, { fontSize: 13.5, lineHeight: 19 }]}>{log.summary}</Text>
                    <Text style={type.small}>{actor?.full_name ?? 'Sistem'} · {formatShortDateTimeTR(log.created_at)}</Text>
                  </View>
                </View>
              );
            })
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md },
  statItem: { flexBasis: '47%', flexGrow: 1 },
  moduleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  moduleCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 128,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  moduleIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logRow: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.sm },
  logBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  logDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.gold, marginTop: 6 },
});
