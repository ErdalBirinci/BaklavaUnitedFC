import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Notice,
  OfflineNotice,
  Screen,
  SectionTitle,
  SegmentedControl,
  SelectField,
  SkeletonCards,
  StackHeader,
} from '@/components/ui';
import { Pitch } from '@/components/Pitch';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, RevealedTeam, WeeklyLeaderboardRow } from '@/lib/types';
import { formatDateTR, formatDateTimeTR, formatPoints, matchStatusLabel, matchStatusTone, positionLabel } from '@/lib/format';

interface TeamsData {
  matches: Match[];
  teams: RevealedTeam[];
  weekly: WeeklyLeaderboardRow[];
}

async function loadTeamsData(): Promise<TeamsData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesResult, teamsResult, weeklyResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('v_revealed_fantasy_teams').select('*'),
    supabase.from('v_weekly_leaderboard').select('*'),
  ]);
  if (matchesResult.error) throw matchesResult.error;
  if (teamsResult.error) throw teamsResult.error;
  if (weeklyResult.error) throw weeklyResult.error;
  return {
    matches: (matchesResult.data ?? []) as Match[],
    teams: (teamsResult.data ?? []) as RevealedTeam[],
    weekly: (weeklyResult.data ?? []) as WeeklyLeaderboardRow[],
  };
}

const REVEALED_STATUSES = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed'];

function revealedToPitchPlayers(team: RevealedTeam) {
  return (team.picks_detail ?? []).map((pick) => ({
    id: pick.player_id,
    full_name: pick.full_name,
    jersey_number: pick.jersey_number,
    position: pick.position,
    photo_url: pick.photo_url,
  }));
}

export default function RevealedTeamsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { profile } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<TeamsData>('revealed-teams', loadTeamsData);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');
  const [compareSide, setCompareSide] = useState<'A' | 'B'>('A');

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    const upcoming = data.matches
      .filter((match) => ['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'].includes(match.status))
      .sort((a, b) => new Date(a.match_date).getTime() - new Date(b.match_date).getTime())[0];
    setSelectedId(upcoming?.id ?? data.matches[0].id);
  }, [data, params.matchId, selectedId]);

  const selectedMatch = useMemo(
    () => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null,
    [data?.matches, selectedId],
  );

  const scoreByUser = useMemo(() => {
    const map: Record<string, { points: number; rank: number }> = {};
    for (const row of data?.weekly ?? []) {
      if (row.match_id === selectedId) map[row.user_id] = { points: Number(row.fantasy_points), rank: row.rank };
    }
    return map;
  }, [data?.weekly, selectedId]);

  const matchTeams = useMemo(
    () =>
      (data?.teams ?? [])
        .filter((team) => team.match_id === selectedId)
        .sort((a, b) => {
          const scoreA = scoreByUser[a.user_id]?.points ?? -1;
          const scoreB = scoreByUser[b.user_id]?.points ?? -1;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return a.manager_name.localeCompare(b.manager_name, 'tr');
        }),
    [data?.teams, selectedId, scoreByUser],
  );

  useEffect(() => {
    if (matchTeams.length === 0) return;
    const ids = matchTeams.map((team) => team.user_id);
    setCompareA((prev) => (prev && ids.includes(prev) ? prev : profile?.id && ids.includes(profile.id) ? profile.id : ids[0]));
    setCompareB((prev) => {
      if (prev && ids.includes(prev)) return prev;
      const first = profile?.id && ids.includes(profile.id) ? profile.id : ids[0];
      return ids.find((id) => id !== first) ?? first;
    });
  }, [matchTeams, profile?.id]);

  const header = (
    <StackHeader
      title="Fantasy Kadroları"
      subtitle={selectedMatch ? `${selectedMatch.week_number}. Hafta · ${formatDateTR(selectedMatch.match_date)}` : 'Kilitlenen kadrolar'}
      fallback="/(tabs)"
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <SkeletonCards count={3} />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Kadrolar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState icon="people-outline" title="Henüz Maç Yok" message="Yönetici maç oluşturduğunda ve kadrolar kilitlendiğinde tüm kadrolar burada görünecek." />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const revealed = REVEALED_STATUSES.includes(selectedMatch.status) || selectedMatch.status === 'postponed' || selectedMatch.status === 'cancelled';
  const compareTeamA = matchTeams.find((team) => team.user_id === compareA) ?? matchTeams[0] ?? null;
  const compareTeamB = matchTeams.find((team) => team.user_id === compareB) ?? matchTeams[1] ?? matchTeams[0] ?? null;
  const sharedIds =
    compareTeamA && compareTeamB && compareTeamA.user_id !== compareTeamB.user_id
      ? compareTeamA.picks_detail.filter((pick) => compareTeamB.picks_detail.some((other) => other.player_id === pick.player_id)).map((pick) => pick.player_id)
      : [];
  const compareDisplayTeam = compareSide === 'A' ? compareTeamA : compareTeamB;
  const compareOptions = matchTeams.map((team) => {
    const points = scoreByUser[team.user_id];
    return {
      label: `${team.manager_name}${team.user_id === profile?.id ? ' (Sen)' : ''}${points ? ` · ${formatPoints(points.points)} puan` : ''}`,
      value: team.user_id,
      description: `${team.picks_detail.length}/7 futbolcu`,
    };
  });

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

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" />
            <View style={{ flex: 1 }} />
            <Badge label={matchStatusLabel(selectedMatch.status)} tone={matchStatusTone(selectedMatch.status)} />
          </View>
          <Text style={styles.matchTitle}>
            {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
          </Text>
          <Text style={type.small}>{formatDateTimeTR(selectedMatch.match_date)}</Text>
        </Card>

        {!revealed || selectedMatch.status === 'scheduled' ? (
          <Notice
            tone="info"
            icon="lock-closed-outline"
            title="Kadrolar henüz kilitlenmedi"
            message="Kadro kilidi Perşembe 15:00'te (Helsinki) uygulanır. O ana kadar her yönetici yalnızca kendi kadrosunu görebilir. Kilit anında tamamlanmış tüm kadrolar aynı anda burada görünür."
          />
        ) : (
          <Notice
            tone="green"
            icon="people-outline"
            title={`${matchTeams.length} tamamlanmış kadro açıklandı`}
            message="Kadrolar aynı anda görünür oldu. Eksik kalan kadrolar puan almaz ve bu listede gösterilmez."
          />
        )}

        {revealed && matchTeams.length === 0 && selectedMatch.status !== 'scheduled' ? (
          <EmptyState icon="people-outline" title="Tamamlanmış kadro yok" message="Bu maçta 7 futbolcu ve 1 kaptanla tamamlanan kadro bulunmuyor. Kadronu tamamladıysan kilit sonrası burada görünür." />
        ) : null}

        {revealed && matchTeams.length >= 2 && compareTeamA && compareTeamB ? (
          <>
            <SectionTitle title="Kadro Karşılaştırma" subtitle={sharedIds.length > 0 ? `${sharedIds.length} ortak oyuncu` : 'Ortak oyuncu yok'} />
            <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
              <SelectField label="1. Kadro" value={compareA} options={compareOptions} onChange={setCompareA} />
              <SelectField label="2. Kadro" value={compareB} options={compareOptions} onChange={setCompareB} />
              {compareTeamA.user_id === compareTeamB.user_id ? (
                <Text style={[type.small, { marginBottom: spacing.xs }]}>Farklı iki kadro seçerek ortak oyuncuları işaretli görebilirsin.</Text>
              ) : sharedIds.length > 0 ? (
                <Text style={[type.small, { marginBottom: spacing.xs }]}>Yeşil çerçeveli oyuncular iki kadroda da var.</Text>
              ) : (
                <Text style={[type.small, { marginBottom: spacing.xs }]}>Bu iki kadroda ortak oyuncu bulunmuyor.</Text>
              )}
              {compareDisplayTeam ? (
                <>
                  <SegmentedControl
                    options={[
                      { label: compareTeamA.manager_name, value: 'A' },
                      { label: compareTeamB.manager_name, value: 'B' },
                    ]}
                    value={compareSide}
                    onChange={setCompareSide}
                  />
                  <View style={{ marginTop: spacing.sm }}>
                    <Pitch
                      players={revealedToPitchPlayers(compareDisplayTeam)}
                      captainId={compareDisplayTeam.captain_player_id}
                      editable={false}
                      onRemove={() => undefined}
                      onCaptain={() => undefined}
                      onOpen={(playerId) => router.push({ pathname: '/oyuncular/[id]', params: { id: playerId } })}
                      highlightIds={sharedIds}
                      highlightLabel="Ortak"
                      emptyMessage="Bu kadroda oyuncu bilgisi yok."
                    />
                  </View>
                </>
              ) : null}
            </Card>
          </>
        ) : null}

        {revealed
          ? matchTeams.map((team) => {
              const isMe = team.user_id === profile?.id;
              const points = scoreByUser[team.user_id];
              const picks = [...(team.picks_detail ?? [])].sort((a, b) => a.pick_order - b.pick_order);
              return (
                <Card key={team.snapshot_id} style={[styles.teamCard, isMe && { borderColor: colors.gold }]} padding={spacing.sm}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Avatar name={team.manager_name} uri={team.avatar_url} size={42} highlight={isMe} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={type.h3} numberOfLines={1}>{team.manager_name}{isMe ? ' (Sen)' : ''}</Text>
                      <Text style={type.small}>Kadro sürümü {team.version} · {picks.length}/7 futbolcu</Text>
                    </View>
                    {points ? (
                      <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                        <Text style={[styles.teamPoints, { color: points.points > 0 ? colors.gold : colors.muted }]}>{formatPoints(points.points)}</Text>
                        <Text style={type.small}>{points.rank}. sıra · puan</Text>
                      </View>
                    ) : (
                      <Badge label="Puan bekleniyor" tone="muted" size="sm" />
                    )}
                  </View>

                  <View style={styles.picksGrid}>
                    {picks.map((pick) => (
                      <View key={pick.player_id} style={[styles.pickTile, pick.is_captain && styles.pickTileCaptain]}>
                        <View style={styles.pickTop}>
                          <Text style={styles.pickJersey}>#{pick.jersey_number ?? '—'}</Text>
                          {pick.is_captain ? (
                            <View style={styles.captainTag}>
                              <Ionicons name="star" size={9} color={colors.bgDeep} />
                              <Text style={styles.captainTagText}>KAPTAN</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.pickName} numberOfLines={1}>{pick.full_name}</Text>
                        <Text style={styles.pickPos} numberOfLines={1}>{positionLabel(pick.position)}</Text>
                      </View>
                    ))}
                  </View>
                </Card>
              );
            })
          : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.sm },
  matchTitle: { ...type.h3, marginTop: spacing.sm, lineHeight: 22 },
  teamCard: { marginBottom: spacing.sm },
  teamPoints: { fontFamily: font.displayBold, fontSize: 25, lineHeight: 29 },
  picksGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  pickTile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: 'rgba(7,16,11,0.45)',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: spacing.xs,
    paddingVertical: 6,
  },
  pickTileCaptain: { borderColor: colors.gold, backgroundColor: colors.goldBg },
  pickTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 16 },
  pickJersey: { fontFamily: font.displayBold, fontSize: 11, color: colors.goldSoft },
  pickName: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12.5, lineHeight: 17, color: colors.text, marginTop: 2 },
  pickPos: { fontFamily: font.body, fontSize: 11.5, lineHeight: 15, color: colors.muted },
  captainTag: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.gold, borderRadius: radius.pill, paddingHorizontal: 5, paddingVertical: 1 },
  captainTagText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 8.5, letterSpacing: 0.4, color: colors.bgDeep, marginLeft: 2 },
});
