import React, { useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SectionTitle,
  StackHeader,
  StatTile,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, Player, PlayerMatchFantasyRow, PlayerSeasonStat, PlayerSelectionStat, Season } from '@/lib/types';
import { formatDateTR, formatPoints, positionLabel } from '@/lib/format';

interface PlayerProfileData {
  player: Player;
  season: Season | null;
  stats: PlayerSeasonStat | null;
  history: PlayerMatchFantasyRow[];
  selections: PlayerSelectionStat | null;
  matches: Match[];
}

async function loadPlayerProfile(playerId: string): Promise<PlayerProfileData> {
  const seasonResult = await supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle();
  if (seasonResult.error) throw seasonResult.error;
  const season = (seasonResult.data as Season | null) ?? null;

  const playerResult = await supabase.from('players').select('*').eq('id', playerId).maybeSingle();
  if (playerResult.error) throw playerResult.error;
  if (!playerResult.data) throw new Error('Futbolcu bulunamadı.');
  const player = playerResult.data as Player;

  if (!season) {
    return { player, season: null, stats: null, history: [], selections: null, matches: [] };
  }

  const [statsResult, historyResult, selectionsResult, matchesResult] = await Promise.all([
    supabase.from('v_player_season_stats').select('*').eq('player_id', playerId).eq('season_id', season.id).maybeSingle(),
    supabase.from('v_player_match_fantasy').select('*').eq('player_id', playerId).eq('season_id', season.id).order('match_date', { ascending: false }),
    supabase.from('v_player_selection_stats').select('*').eq('player_id', playerId).eq('season_id', season.id).maybeSingle(),
    supabase.from('matches').select('*, match_teams(*)').eq('season_id', season.id).eq('status', 'completed').order('match_date', { ascending: false }),
  ]);
  if (statsResult.error) throw statsResult.error;
  if (historyResult.error) throw historyResult.error;
  if (selectionsResult.error) throw selectionsResult.error;
  if (matchesResult.error) throw matchesResult.error;

  return {
    player,
    season,
    stats: (statsResult.data as PlayerSeasonStat | null) ?? null,
    history: (historyResult.data ?? []) as PlayerMatchFantasyRow[],
    selections: (selectionsResult.data as PlayerSelectionStat | null) ?? null,
    matches: (matchesResult.data ?? []) as Match[],
  };
}

export default function PlayerProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const playerId = typeof params.id === 'string' ? params.id : null;
  const { data, loading, error, refreshing, refresh, stale } = useQuery<PlayerProfileData>(
    playerId ? `player:${playerId}` : null,
    async () => {
      if (!playerId) throw new Error('Futbolcu bulunamadı.');
      return loadPlayerProfile(playerId);
    },
    { enabled: Boolean(playerId) },
  );

  const matchesById = useMemo(() => {
    const map: Record<string, Match> = {};
    for (const match of data?.matches ?? []) map[match.id] = match;
    return map;
  }, [data?.matches]);

  if (!data && loading) {
    return (
      <Screen>
        <StackHeader title="Oyuncu Profili" fallback="/oyuncular" />
        <LoadingState message="Oyuncu profili yükleniyor..." />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <StackHeader title="Oyuncu Profili" fallback="/oyuncular" />
        <ErrorState message={error ?? 'Oyuncu profili yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const { player, season, stats, history, selections } = data;
  const goals = stats?.goals ?? 0;
  const assists = stats?.assists ?? 0;
  const matchesPlayed = stats?.matches_played ?? 0;
  const matchesWon = stats?.matches_won ?? 0;
  const fantasyPoints = stats?.fantasy_points ?? 0;
  const recentMatches = history.filter((row) => row.participated).slice(0, 3);
  const recentAvg = recentMatches.length > 0 ? recentMatches.reduce((sum, row) => sum + Number(row.base_points ?? 0), 0) / recentMatches.length : null;

  return (
    <Screen>
      <StackHeader title={player.full_name} subtitle={`${positionLabel(player.position)}${player.jersey_number ? ` · #${player.jersey_number}` : ''}`} fallback="/oyuncular" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ alignItems: 'center' }}>
            <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={92} />
            <Text style={[type.h1, { textAlign: 'center', marginTop: spacing.sm }]}>{player.full_name}</Text>
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Badge label={positionLabel(player.position)} tone="gold" icon="football-outline" />
              {player.jersey_number ? <Badge label={`Forma #${player.jersey_number}`} tone="muted" /> : null}
              <Badge label={player.is_active ? 'Aktif Oyuncu' : 'Pasif Oyuncu'} tone={player.is_active ? 'green' : 'danger'} />
            </View>
            <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.sm }]}>
              {player.bio || 'Bu futbolcu için henüz biyografi eklenmedi.'}
            </Text>
            {season ? <Text style={[type.small, { marginTop: spacing.xs }]}>{season.name} istatistikleri</Text> : null}
          </View>
        </Card>

        <SectionTitle title="Sezon Performansı" subtitle="Onaylanmış resmi maç kayıtları" />
        <View style={styles.statGrid}>
          <StatTile label="Gol" value={String(goals)} hint="Sezon toplamı" tone="green" icon="football-outline" style={styles.statItem} />
          <StatTile label="Asist" value={String(assists)} hint="Sezon toplamı" tone="info" icon="git-network-outline" style={styles.statItem} />
          <StatTile label="Oynadığı Maç" value={String(matchesPlayed)} hint="Katıldığı maçlar" tone="muted" icon="calendar-outline" style={styles.statItem} />
          <StatTile label="Kazandığı Maç" value={String(matchesWon)} hint={matchesPlayed > 0 ? `${matchesPlayed} maçta` : 'Henüz maç yok'} tone="green" icon="trophy-outline" style={styles.statItem} />
          <StatTile label="Fantasy Puanı" value={formatPoints(fantasyPoints)} hint="Temel puan toplamı" tone="gold" icon="flash-outline" style={styles.statItem} />
          <StatTile label="Ortalama Puan" value={formatPoints(stats?.avg_fantasy_points ?? 0)} hint={matchesPlayed > 0 ? 'Maç başına' : 'Henüz maç yok'} tone="gold" icon="trending-up-outline" style={styles.statItem} />
          <StatTile label="Son 3 Maç" value={recentAvg === null ? '—' : formatPoints(recentAvg)} hint={recentMatches.length > 0 ? `${recentMatches.length} maç ortalaması` : 'Henüz maç yok'} tone="info" icon="pulse-outline" style={styles.statItem} />
        </View>
        <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 18 }]}>
          Oyuncu fantasy puanı, kaptan çarpanı uygulanmadan hesaplanır: galibiyet bonusu +4, gol +3, asist +2. Yalnızca maçta fiilen oynayan oyuncular galibiyet bonusu alır.
        </Text>

        <Card style={{ marginTop: spacing.sm, marginBottom: spacing.md }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="people-outline" size={18} color={colors.gold} />
            <Text style={[type.bodyMuted, { flex: 1, marginLeft: spacing.xs }]}>Kadrolarda seçilme</Text>
            <Text style={[type.h3, { color: colors.gold }]}>
              {selections?.selections ?? 0} kez seçildi · {selections?.captain_selections ?? 0} kez kaptan
            </Text>
          </View>
        </Card>

        <SectionTitle title="Haftalık Performans Geçmişi" subtitle={history.length > 0 ? `${history.length} maç kaydı` : 'Bu sezon için maç kaydı yok'} />
        {history.length === 0 ? (
          <EmptyState icon="calendar-outline" title="Henüz maç performansı yok" message="Bu oyuncu için ilk resmi maç onaylandığında haftalık performansı burada listelenecek." />
        ) : (
          history.map((row) => {
            const match = matchesById[row.match_id];
            const teams = match?.match_teams ?? [];
            const teamA = teams.find((team) => team.side === 'A');
            const teamB = teams.find((team) => team.side === 'B');
            return (
              <Card key={`${row.match_id}-${row.player_id}`} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={styles.weekBadge}>
                    <Text style={styles.weekNumber}>{row.week_number}</Text>
                    <Text style={styles.weekLabel}>HAFTA</Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing.sm, marginRight: spacing.xs }}>
                    <Text style={[type.small, { color: colors.text }]} numberOfLines={1}>
                      {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
                    </Text>
                    <Text style={type.small}>{formatDateTR(row.match_date)}</Text>
                    <Text style={[type.small, { marginTop: 2 }]}>
                      {row.participated ? `${row.goals} gol · ${row.assists} asist · ${row.won ? 'Kazanan takımda oynadı' : 'Oynadı'}` : 'Oynamadı'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.points, { color: Number(row.base_points) > 0 ? colors.gold : colors.muted }]}>{formatPoints(row.base_points)}</Text>
                    <Text style={type.small}>temel puan</Text>
                  </View>
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  statItem: { flexBasis: '47%', flexGrow: 1 },
  weekBadge: {
    width: 42,
    height: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekNumber: { fontFamily: font.displayBold, fontSize: 17, lineHeight: 19, color: colors.gold },
  weekLabel: { fontFamily: font.bodyMedium, fontSize: 9.5, letterSpacing: 0.7, color: colors.muted },
  points: { fontFamily: font.displayBold, fontSize: 24, lineHeight: 28 },
});
