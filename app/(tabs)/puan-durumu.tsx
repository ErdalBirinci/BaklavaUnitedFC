import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Badge, BrandHeader, Card, Chip, EmptyState, ErrorState, LoadingState, OfflineNotice, Screen, SectionTitle, SegmentedControl } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, Season, SeasonLeaderboardRow, WeeklyLeaderboardRow } from '@/lib/types';
import { formatDateTR, formatDateTimeTR, formatPoints } from '@/lib/format';

interface LeaderboardData {
  season: Season | null;
  matches: Match[];
  weekly: WeeklyLeaderboardRow[];
  seasonRows: SeasonLeaderboardRow[];
}

async function loadLeaderboards(): Promise<LeaderboardData> {
  const seasonResult = await supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle();
  if (seasonResult.error) throw seasonResult.error;
  const season = (seasonResult.data as Season | null) ?? null;
  if (!season) return { season: null, matches: [], weekly: [], seasonRows: [] };

  const [matchesResult, weeklyResult, seasonRowsResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').eq('season_id', season.id).eq('status', 'completed').order('match_date', { ascending: false }),
    supabase.from('v_weekly_leaderboard').select('*').eq('season_id', season.id),
    supabase.from('v_season_leaderboard').select('*').eq('season_id', season.id),
  ]);
  if (matchesResult.error) throw matchesResult.error;
  if (weeklyResult.error) throw weeklyResult.error;
  if (seasonRowsResult.error) throw seasonRowsResult.error;

  return {
    season,
    matches: (matchesResult.data ?? []) as Match[],
    weekly: (weeklyResult.data ?? []) as WeeklyLeaderboardRow[],
    seasonRows: ((seasonRowsResult.data ?? []) as SeasonLeaderboardRow[]).sort((a, b) => a.rank - b.rank || a.manager_name.localeCompare(b.manager_name, 'tr')),
  };
}

function RankBadge({ rank }: { rank: number }) {
  const isFirst = rank === 1;
  const isPodium = rank <= 3;
  return (
    <View style={[styles.rankBadge, isPodium && styles.rankBadgePodium, isFirst && styles.rankBadgeFirst]}>
      <Text style={[styles.rankText, isFirst && { color: colors.bgDeep }, isPodium && !isFirst && { color: colors.gold }]}>{rank}</Text>
    </View>
  );
}

export default function StandingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { profile } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<LeaderboardData>('leaderboards', loadLeaderboards);
  const [tab, setTab] = useState<'weekly' | 'season'>(params.tab === 'season' ? 'season' : 'weekly');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);

  useEffect(() => {
    if (params.tab === 'season') setTab('season');
    else if (params.tab === 'weekly') setTab('weekly');
  }, [params.tab]);

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    if (!selectedMatchId || !data.matches.some((match) => match.id === selectedMatchId)) {
      setSelectedMatchId(data.matches[0].id);
    }
  }, [data, selectedMatchId]);

  const seasonPointsByUser = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of data?.seasonRows ?? []) map[row.user_id] = row.total_points;
    return map;
  }, [data?.seasonRows]);

  const latestWeeklyByUser = useMemo(() => {
    const map: Record<string, number> = {};
    const latestMatchId = data?.matches[0]?.id;
    if (!latestMatchId) return map;
    for (const row of data?.weekly ?? []) {
      if (row.match_id === latestMatchId) map[row.user_id] = row.fantasy_points;
    }
    return map;
  }, [data?.weekly, data?.matches]);

  const header = <BrandHeader title="Puan Durumu" subtitle={data?.season?.name ?? 'Haftalık ve sezon sıralaması'} />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Sıralamalar yükleniyor..." />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Sıralamalar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (!data.season || data.matches.length === 0) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="podium-outline"
          title="Henüz Açıklanmış Sonuç Yok"
          message="İlk maç onaylandığında haftalık ve sezon sıralamaları burada oluşacak. Eşit puanlar aynı sırayı paylaşır."
          actionLabel="Maç Merkezine Git"
          onAction={() => router.push('/(tabs)/mac-merkezi')}
        />
      </Screen>
    );
  }

  const selectedMatch = data.matches.find((match) => match.id === selectedMatchId) ?? data.matches[0];
  const weeklyRows = data.weekly
    .filter((row) => row.match_id === selectedMatch.id)
    .sort((a, b) => a.rank - b.rank || a.manager_name.localeCompare(b.manager_name, 'tr'));
  const selectedTeams = selectedMatch.match_teams ?? [];
  const teamA = selectedTeams.find((team) => team.side === 'A');
  const teamB = selectedTeams.find((team) => team.side === 'B');
  const ownId = profile?.id;

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son sıralamalar gösteriliyor.`} /> : null}

        <SegmentedControl
          options={[
            { label: 'Haftalık Sıralama', value: 'weekly' },
            { label: 'Sezon Sıralaması', value: 'season' },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'weekly' ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips} style={{ marginTop: spacing.md }}>
              {data.matches.map((match) => (
                <Chip
                  key={match.id}
                  label={`${match.week_number}. Hafta`}
                  selected={match.id === selectedMatch.id}
                  onPress={() => setSelectedMatchId(match.id)}
                />
              ))}
            </ScrollView>

            <Card style={{ marginBottom: spacing.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" icon="calendar-outline" />
                <View style={{ flex: 1 }} />
                <Text style={type.small}>{formatDateTR(selectedMatch.match_date)}</Text>
              </View>
              <Text style={styles.matchScore}>
                {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
              </Text>
              <Text style={[type.small, { marginTop: 3 }]}>{formatDateTimeTR(selectedMatch.match_date)}</Text>
            </Card>

            <SectionTitle title="Haftalık Sıralama" subtitle="Her yöneticinin onaylanmış haftalık fantasy puanı" />
            <Card padding={0} style={{ overflow: 'hidden' }}>
              {weeklyRows.map((row, index) => {
                const isMe = row.user_id === ownId;
                return (
                  <View key={row.user_id} style={[styles.row, index < weeklyRows.length - 1 && styles.rowBorder, isMe && styles.rowMe]}>
                    <RankBadge rank={row.rank} />
                    <Avatar name={row.manager_name} uri={row.avatar_url} size={38} highlight={isMe} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.rowName} numberOfLines={1}>{row.manager_name}{isMe ? ' (Sen)' : ''}</Text>
                      <Text style={type.small}>
                        {row.scored_players === 0 ? 'Kadro tamamlanmadı' : `${row.scored_players} oyuncu puanlandı`}
                      </Text>
                      <Text style={type.small}>Sezon: {formatPoints(seasonPointsByUser[row.user_id] ?? 0)} puan</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                      <Text style={[styles.points, row.fantasy_points > 0 && { color: colors.green }]}>{formatPoints(row.fantasy_points)}</Text>
                      <Text style={type.small}>haftalık puan</Text>
                    </View>
                  </View>
                );
              })}
            </Card>
            <Text style={styles.tieNote}>Eşit puana sahip yöneticiler aynı sırayı paylaşır. Sıralama yalnızca fantasy puanına göre belirlenir.</Text>
          </>
        ) : (
          <>
            <SectionTitle
              title="Sezon Sıralaması"
              subtitle={`${data.season.name} · Onaylanmış tüm haftaların toplamı`}
              style={{ marginTop: spacing.md }}
            />
            <Card padding={0} style={{ overflow: 'hidden' }}>
              {data.seasonRows.map((row, index) => {
                const isMe = row.user_id === ownId;
                return (
                  <View key={row.user_id} style={[styles.row, index < data.seasonRows.length - 1 && styles.rowBorder, isMe && styles.rowMe]}>
                    <RankBadge rank={row.rank} />
                    <Avatar name={row.manager_name} uri={row.avatar_url} size={38} highlight={isMe} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.rowName} numberOfLines={1}>{row.manager_name}{isMe ? ' (Sen)' : ''}</Text>
                      <Text style={type.small}>{row.matches_scored} maçta puan</Text>
                      <Text style={type.small}>Son hafta: {formatPoints(latestWeeklyByUser[row.user_id] ?? 0)} puan</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                      <Text style={[styles.points, { color: colors.gold }]}>{formatPoints(row.total_points)}</Text>
                      <Text style={type.small}>sezon toplamı</Text>
                    </View>
                  </View>
                );
              })}
            </Card>
            <View style={styles.ruleNote}>
              <Ionicons name="information-circle-outline" size={16} color={colors.gold} />
              <Text style={[type.small, { flex: 1, marginLeft: 6 }]}>
                Sezon toplamı, onaylanmış maçlardaki haftalık fantasy puanlarının toplamıdır. Eşit puana sahip yöneticiler aynı sırayı paylaşır; ek sıralama kriteri kullanılmaz.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md },
  matchScore: { ...type.h3, marginTop: spacing.sm, lineHeight: 22 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  rowMe: { backgroundColor: 'rgba(216,180,90,0.08)' },
  rowName: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 14.5, color: colors.text },
  rankBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  rankBadgePodium: { borderColor: 'rgba(216,180,90,0.5)' },
  rankBadgeFirst: { backgroundColor: colors.gold, borderColor: colors.gold },
  rankText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 13, color: colors.muted },
  points: { fontFamily: font.displayBold, fontSize: 22, lineHeight: 26, color: colors.text },
  tieNote: { ...type.small, textAlign: 'center', marginTop: spacing.sm, lineHeight: 18 },
  ruleNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.28)',
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
});
