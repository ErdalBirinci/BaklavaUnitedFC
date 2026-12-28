import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  StackHeader,
  StatTile,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { formatDateTR, formatDateTimeTR, formatPoints } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, WeeklyLeaderboardRow } from '@/lib/types';

interface WeeklyAdminData {
  matches: Match[];
  rows: WeeklyLeaderboardRow[];
}

async function loadWeeklyAdmin(): Promise<WeeklyAdminData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, rowsRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').eq('status', 'completed').order('match_date', { ascending: false }),
    supabase.from('v_weekly_leaderboard').select('*'),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  if (rowsRes.error) throw rowsRes.error;
  return { matches: (matchesRes.data ?? []) as Match[], rows: (rowsRes.data ?? []) as WeeklyLeaderboardRow[] };
}

export default function AdminWeeklyLeaderboardScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<WeeklyAdminData>('admin-weekly', loadWeeklyAdmin);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    setSelectedId(data.matches[0].id);
  }, [data, params.matchId, selectedId]);

  const selectedMatch = useMemo(() => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null, [data?.matches, selectedId]);
  const rows = useMemo(
    () =>
      (data?.rows ?? [])
        .filter((row) => row.match_id === selectedId)
        .sort((a, b) => a.rank - b.rank || Number(b.fantasy_points) - Number(a.fantasy_points) || a.manager_name.localeCompare(b.manager_name, 'tr')),
    [data?.rows, selectedId],
  );

  const rankCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const row of rows) counts[row.rank] = (counts[row.rank] ?? 0) + 1;
    return counts;
  }, [rows]);

  const header = (
    <StackHeader
      title="Haftalık Sıralama"
      subtitle={selectedMatch ? `${selectedMatch.week_number}. Hafta · ${formatDateTR(selectedMatch.match_date)}` : 'Resmi haftalık sonuçlar'}
      fallback="/admin"
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Haftalık sıralama yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Haftalık sıralama yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }
  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="podium-outline"
          title="Yayınlanmış Haftalık Sonuç Yok"
          message="Bir maç onaylandığında haftalık fantasy sıralaması burada yayınlanır."
          actionLabel="Maç Onayına Git"
          onAction={() => router.push('/admin/onay')}
        />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const topPoints = rows.length > 0 ? Math.max(...rows.map((row) => Number(row.fantasy_points))) : 0;
  const highestCount = rows.filter((row) => Number(row.fantasy_points) === topPoints).length;

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips}>
          {data.matches.map((match) => (
            <Chip key={match.id} label={`${match.week_number}. Hafta`} selected={match.id === selectedMatch.id} onPress={() => setSelectedId(match.id)} />
          ))}
        </ScrollView>

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" />
            <View style={{ flex: 1 }} />
            <Badge label="Tamamlandı" tone="green" />
          </View>
          <Text style={styles.matchTitle} numberOfLines={2}>
            {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
          </Text>
          <Text style={[type.small, { marginTop: 3 }]}>{formatDateTimeTR(selectedMatch.match_date)} · Onay: {selectedMatch.approved_at ? formatDateTimeTR(selectedMatch.approved_at) : '—'}</Text>
        </Card>

        <View style={styles.statRow}>
          <StatTile label="Puanlanan Kadro" value={String(rows.length)} hint="Tam 7 oyuncu + kaptan" tone="green" icon="people-outline" style={{ flex: 1 }} />
          <StatTile label="Haftanın En Yüksek Puanı" value={formatPoints(topPoints)} hint={highestCount > 1 ? `${highestCount} yönetici paylaşıyor` : rows.length > 0 ? rows[0]?.manager_name ?? '—' : '—'} tone="gold" icon="trophy-outline" style={{ flex: 1 }} />
        </View>

        <Notice
          tone="info"
          icon="podium-outline"
          message="Sıralama yalnızca onaylanmış haftalık fantasy puanına göre yapılır. Eşit puanlar aynı sırayı paylaşır; gol sayısı gibi ek kriterler uygulanmaz. Eksik kadrolar puanlanmaz."
        />

        {rows.length === 0 ? (
          <EmptyState icon="people-outline" title="Bu Hafta Puanlanan Kadro Yok" message="Maçta tam 7 futbolcu ve 1 kaptanla tamamlanan kadro bulunmuyor. Bu hafta için yönetici sıralaması oluşmadı." />
        ) : (
          rows.map((row) => {
            const rank = row.rank;
            const tied = (rankCounts[rank] ?? 0) > 1;
            const isTop = rank === 1;
            const medal = rank === 1 ? colors.gold : rank === 2 ? '#CBD5D0' : rank === 3 ? '#D89B6A' : colors.muted;
            return (
              <Card key={row.user_id} style={[styles.rowCard, isTop && { borderColor: 'rgba(216,180,90,0.55)' }]} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={[styles.rankBadge, { borderColor: isTop ? colors.gold : colors.border, backgroundColor: isTop ? colors.goldBg : 'rgba(7,16,11,0.35)' }]}>
                    <Text style={[styles.rankText, { color: medal }]}>{rank}.</Text>
                  </View>
                  <Avatar name={row.manager_name} uri={row.avatar_url} size={38} highlight={isTop} />
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={[type.h3, { fontSize: 15 }]} numberOfLines={1}>{row.manager_name}</Text>
                    <Text style={type.small}>{row.scored_players} katkı veren futbolcu{row.rank === 1 ? ' · Haftanın en iyisi' : ''}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                    <Text style={[styles.points, { color: isTop ? colors.gold : colors.text }]}>{formatPoints(row.fantasy_points)}</Text>
                    <Text style={type.small}>puan</Text>
                  </View>
                </View>
                {tied ? (
                  <View style={{ marginTop: spacing.xs, flexDirection: 'row', alignItems: 'center' }}>
                    <Ionicons name="git-merge-outline" size={13} color={colors.info} />
                    <Text style={[type.small, { marginLeft: 4, color: colors.info }]}>Paylaşılan sıra: {rank}. sırayı {rankCounts[rank]} yönetici paylaşıyor.</Text>
                  </View>
                ) : null}
              </Card>
            );
          })
        )}

        <Button title="Ana Puan Durumunu Aç" icon="podium-outline" variant="secondary" onPress={() => router.push('/(tabs)/puan-durumu')} style={{ marginTop: spacing.sm }} />
        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.sm, color: colors.dim, lineHeight: 18 }]}>
          Sezon sıralaması, onaylanmış tüm haftaların haftalık fantasy puanlarının toplamıdır ve Puan Durumu ekranında yayınlanır.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  matchTitle: { ...type.h3, fontSize: 19, lineHeight: 25, marginTop: spacing.sm },
  statRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  rowCard: { marginBottom: spacing.xs },
  rankBadge: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  rankText: { fontFamily: font.displayBold, fontSize: 14 },
  points: { fontFamily: font.displayBold, fontSize: 25, lineHeight: 28 },
});
