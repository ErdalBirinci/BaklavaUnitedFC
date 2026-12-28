import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  BrandHeader,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  Notice,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SectionTitle,
} from '@/components/ui';
import { Countdown } from '@/components/Countdown';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyCalculation, FantasyPlayerScoreRow, Match, OfficialLineupPlayer, OfficialWeekRow, Player, PlayerMatchFantasyRow, PlayerMatchStat } from '@/lib/types';
import { formatDateTR, formatDateTimeTR, formatDeadlineTR, formatMultiplier, formatPoints, matchStatusLabel, matchStatusTone, positionLabel } from '@/lib/format';

interface MatchCenterData {
  matches: Match[];
  players: Player[];
  stats: PlayerMatchStat[];
  fantasy: PlayerMatchFantasyRow[];
  officialWeeks: OfficialWeekRow[];
}

interface MyBreakdownData {
  calculation: FantasyCalculation | null;
  scores: FantasyPlayerScoreRow[];
}

async function loadMatchCenter(): Promise<MatchCenterData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesResult, playersResult, statsResult, fantasyResult, officialResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('players').select('*'),
    supabase.from('player_match_stats').select('*'),
    supabase.from('v_player_match_fantasy').select('*'),
    supabase.rpc('get_official_week_squads'),
  ]);
  if (matchesResult.error) throw matchesResult.error;
  if (playersResult.error) throw playersResult.error;
  if (statsResult.error) throw statsResult.error;
  if (fantasyResult.error) throw fantasyResult.error;
  if (officialResult.error) throw officialResult.error;
  const officialPayload = (officialResult.data ?? { weeks: [] }) as { weeks?: OfficialWeekRow[] };
  return {
    matches: (matchesResult.data ?? []) as Match[],
    players: (playersResult.data ?? []) as Player[],
    stats: (statsResult.data ?? []) as PlayerMatchStat[],
    fantasy: (fantasyResult.data ?? []) as PlayerMatchFantasyRow[],
    officialWeeks: officialPayload.weeks ?? [],
  };
}

async function loadMyBreakdown(matchId: string, userId: string): Promise<MyBreakdownData | null> {
  const calcResult = await supabase
    .from('fantasy_score_calculations')
    .select('*')
    .eq('match_id', matchId)
    .eq('status', 'published')
    .maybeSingle();
  if (calcResult.error) throw calcResult.error;
  const calculation = (calcResult.data as FantasyCalculation | null) ?? null;
  if (!calculation) return { calculation: null, scores: [] };

  const scoresResult = await supabase
    .from('fantasy_player_scores')
    .select('*, players(full_name, position, jersey_number, photo_url)')
    .eq('calculation_id', calculation.id)
    .eq('user_id', userId)
    .order('final_points', { ascending: false });
  if (scoresResult.error) throw scoresResult.error;
  return { calculation, scores: (scoresResult.data ?? []) as FantasyPlayerScoreRow[] };
}

const ACTIVE_STATUSES = ['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'];

export default function MatchCenterScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { profile } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<MatchCenterData>('match-center', loadMatchCenter);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNonParticipants, setShowNonParticipants] = useState(false);

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    const upcoming = data.matches
      .filter((match) => ACTIVE_STATUSES.includes(match.status))
      .sort((a, b) => new Date(a.match_date).getTime() - new Date(b.match_date).getTime())[0];
    setSelectedId(upcoming?.id ?? data.matches[0].id);
  }, [data, params.matchId, selectedId]);

  const selectedMatch = useMemo(
    () => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null,
    [data?.matches, selectedId],
  );

  const breakdownKey = selectedMatch && selectedMatch.status === 'completed' && profile?.id ? `breakdown:${selectedMatch.id}:${profile.id}` : null;
  const breakdownQuery = useQuery<MyBreakdownData | null>(
    breakdownKey,
    async () => {
      if (!selectedMatch || !profile?.id) return null;
      return loadMyBreakdown(selectedMatch.id, profile.id);
    },
    { refetchOnFocus: false },
  );

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const header = (
    <BrandHeader
      title="Maç Merkezi"
      subtitle={selectedMatch ? `${selectedMatch.week_number}. Hafta · ${formatDateTR(selectedMatch.match_date)}` : 'Maçlar, sonuçlar ve istatistikler'}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <IconButton icon="clipboard-outline" label="Resmi Kadrolar" onPress={() => router.push(selectedMatch ? { pathname: '/resmi-kadrolar', params: { matchId: selectedMatch.id } } : '/resmi-kadrolar')} />
          <IconButton icon="trophy-outline" label="Ödüller" onPress={() => router.push(selectedMatch ? { pathname: '/oduller', params: { matchId: selectedMatch.id } } : '/oduller')} />
        </View>
      }
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Maçlar yükleniyor..." />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Maç bilgileri yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (data.matches.length === 0) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="football-outline"
          title="Henüz Maç Yok"
          message="Yönetici ilk haftanın maçını oluşturduğunda maç bilgileri, kadrolar ve resmi istatistikler burada görünecek."
        />
      </Screen>
    );
  }

  if (!selectedMatch) {
    return (
      <Screen>
        {header}
        <LoadingState message="Maç seçiliyor..." />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const scoreA = teamA?.score ?? null;
  const scoreB = teamB?.score ?? null;
  const hasScore = scoreA !== null && scoreB !== null;
  const completed = selectedMatch.status === 'completed';
  const winningSide: 'A' | 'B' | null = hasScore ? (scoreA! > scoreB! ? 'A' : scoreB! > scoreA! ? 'B' : null) : null;
  const revealed = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled'].includes(selectedMatch.status);

  const officialWeek = data.officialWeeks.find((week) => week.match_id === selectedMatch.id) ?? null;
  const officialLineupA = officialWeek?.lineup_a ?? [];
  const officialLineupB = officialWeek?.lineup_b ?? [];
  const hasOfficialLineup = officialLineupA.length > 0 || officialLineupB.length > 0;
  const lineupSummary = (lineup: OfficialLineupPlayer[]) =>
    lineup.length === 0
      ? 'Henüz açıklanmadı'
      : lineup.length <= 4
        ? lineup.map((player) => player.full_name).join(', ')
        : `${lineup.slice(0, 4).map((player) => player.full_name).join(', ')} +${lineup.length - 4} oyuncu`;

  const matchStats = data.stats.filter((stat) => stat.match_id === selectedMatch.id);
  const fantasyByPlayer: Record<string, PlayerMatchFantasyRow> = {};
  for (const row of data.fantasy) {
    if (row.match_id === selectedMatch.id) fantasyByPlayer[row.player_id] = row;
  }
  const sortedStats = [...matchStats].sort((a, b) => {
    if (a.participated !== b.participated) return a.participated ? -1 : 1;
    if (b.goals !== a.goals) return b.goals - a.goals;
    if (b.assists !== a.assists) return b.assists - a.assists;
    const nameA = playersById[a.player_id]?.full_name ?? '';
    const nameB = playersById[b.player_id]?.full_name ?? '';
    return nameA.localeCompare(nameB, 'tr');
  });
  const visibleStats = showNonParticipants ? sortedStats : sortedStats.filter((stat) => stat.participated);
  const nonParticipantCount = matchStats.filter((stat) => !stat.participated).length;

  const ownScores = breakdownQuery.data?.scores ?? [];
  const ownTotal = ownScores.reduce((sum, row) => sum + Number(row.final_points || 0), 0);

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son maç verileri gösteriliyor.`} /> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips}>
          {data.matches.map((match) => (
            <Chip
              key={match.id}
              label={`${match.week_number}. Hafta`}
              selected={match.id === selectedMatch.id}
              onPress={() => {
                setSelectedId(match.id);
                setShowNonParticipants(false);
              }}
            />
          ))}
        </ScrollView>

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
            <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" icon="calendar-outline" />
            <View style={{ flex: 1 }} />
            <Badge label={matchStatusLabel(selectedMatch.status)} tone={matchStatusTone(selectedMatch.status)} />
          </View>

          <Text style={styles.dateLine}>{formatDateTimeTR(selectedMatch.match_date)}</Text>

          <View style={styles.scoreRow}>
            <View style={styles.teamCol}>
              <View style={styles.crestCircle}><Ionicons name="shield-outline" size={22} color={colors.gold} /></View>
              <Text style={styles.teamName} numberOfLines={2}>{teamA?.name ?? 'Takım A'}</Text>
            </View>
            <View style={styles.scoreBox}>
              {hasScore ? (
                <Text style={styles.scoreText}>{scoreA} <Text style={{ color: colors.gold }}>-</Text> {scoreB}</Text>
              ) : (
                <Text style={styles.vsText}>VS</Text>
              )}
              <Text style={type.small}>{winningSide ? `${winningSide === 'A' ? teamA?.name : teamB?.name} kazandı` : hasScore ? 'Beraberlik' : 'Henüz oynanmadı'}</Text>
            </View>
            <View style={styles.teamCol}>
              <View style={styles.crestCircle}><Ionicons name="shield-outline" size={22} color={colors.gold} /></View>
              <Text style={styles.teamName} numberOfLines={2}>{teamB?.name ?? 'Takım B'}</Text>
            </View>
          </View>

          {selectedMatch.notes ? (
            <View style={styles.notesBox}>
              <Text style={type.label}>MAÇ NOTU</Text>
              <Text style={[type.bodyMuted, { marginTop: 3 }]}>{selectedMatch.notes}</Text>
            </View>
          ) : null}
        </Card>

        {selectedMatch.status === 'scheduled' ? (
          <Card style={{ marginBottom: spacing.md }}>
            <Text style={type.label}>KADRO KİLİDİ</Text>
            <Text style={[type.body, { marginTop: 4, marginBottom: spacing.sm }]}>Kadronu oluştur ve kaptanını seç. Kilit saatine kadar değiştirebilirsin.</Text>
            <Countdown deadline={selectedMatch.roster_deadline} onExpire={() => refresh().catch(() => undefined)} />
            <Text style={[type.small, { marginTop: spacing.xs }]}>{formatDeadlineTR(selectedMatch.roster_deadline)}</Text>
            <Button title="Kadromu Düzenle" icon="shirt-outline" onPress={() => router.push('/(tabs)/takimim')} style={{ marginTop: spacing.sm }} />
          </Card>
        ) : null}

        {selectedMatch.status === 'rosters_locked' ? (
          <Notice
            tone="info"
            icon="lock-closed-outline"
            title="Kadrolar kilitlendi"
            message="Tüm tamamlanmış kadrolar aynı anda görünür oldu. Maç başladığında ve istatistikler onaylandığında puanlar burada açıklanacak."
          />
        ) : null}
        {selectedMatch.status === 'in_progress' ? (
          <Notice tone="green" icon="football-outline" title="Maç devam ediyor" message="Resmi istatistikler maç sonunda yönetici tarafından girilecek ve onaylanacak." />
        ) : null}
        {selectedMatch.status === 'stats_pending' ? (
          <Notice tone="warning" icon="clipboard-outline" title="İstatistikler bekleniyor" message="Yönetici maç istatistiklerini hazırlıyor. Onaydan sonra fantasy puanları otomatik hesaplanacak." />
        ) : null}
        {selectedMatch.status === 'pending_approval' ? (
          <Notice tone="warning" icon="time-outline" title="Onay bekliyor" message="İstatistikler girildi. Yönetici onayından sonra puanlar, sıralamalar ve ödüller yayınlanacak." />
        ) : null}
        {selectedMatch.status === 'postponed' ? (
          <Notice tone="muted" icon="pause-circle-outline" title="Maç ertelendi" message="Bu maç ertelendi. Yeni tarih ve istatistikler yönetici tarafından açıklandığında güncellenecek." />
        ) : null}
        {selectedMatch.status === 'cancelled' ? (
          <Notice tone="danger" icon="close-circle-outline" title="Maç iptal edildi" message="İptal edilen maçlar için fantasy puanı verilmez." />
        ) : null}

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
            <View style={{ flex: 1 }}>
              <Text style={type.label}>RESMİ KADROLAR</Text>
              <Text style={[type.h3, { marginTop: 2 }]}>{selectedMatch.week_number}. Hafta Resmi Kadroları</Text>
            </View>
            <Badge
              label={hasOfficialLineup ? `${officialLineupA.length + officialLineupB.length} oyuncu` : 'Henüz yok'}
              tone={hasOfficialLineup ? 'gold' : 'muted'}
              size="sm"
            />
          </View>

          {hasOfficialLineup ? (
            <>
              <View style={styles.officialBlock}>
                <View style={styles.officialTeamHead}>
                  <View style={[styles.officialSideBadge, { backgroundColor: colors.greenBg, borderColor: 'rgba(57,216,120,0.4)' }]}>
                    <Text style={[styles.officialSideText, { color: colors.green }]}>TAKIM A</Text>
                  </View>
                  <Text style={[type.body, { flex: 1, marginLeft: 6, fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{teamA?.name ?? 'Takım A'}</Text>
                  <Text style={type.small}>{officialLineupA.length} oyuncu</Text>
                </View>
                <Text style={[type.bodyMuted, { marginTop: 3 }]} numberOfLines={2}>{lineupSummary(officialLineupA)}</Text>
              </View>
              <View style={styles.officialBlock}>
                <View style={styles.officialTeamHead}>
                  <View style={[styles.officialSideBadge, { backgroundColor: colors.goldBg, borderColor: colors.border }]}>
                    <Text style={[styles.officialSideText, { color: colors.gold }]}>TAKIM B</Text>
                  </View>
                  <Text style={[type.body, { flex: 1, marginLeft: 6, fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{teamB?.name ?? 'Takım B'}</Text>
                  <Text style={type.small}>{officialLineupB.length} oyuncu</Text>
                </View>
                <Text style={[type.bodyMuted, { marginTop: 3 }]} numberOfLines={2}>{lineupSummary(officialLineupB)}</Text>
              </View>
              {!completed ? (
                <Text style={[type.small, { marginTop: spacing.xs }]}>
                  Resmi kadro ve skor yayında. Gol, asist ve fantasy puanları maç onaylandıktan sonra bu sayfada açıklanır.
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={[type.bodyMuted, { marginTop: spacing.xs, marginBottom: spacing.xs }]}>
              {selectedMatch.status === 'scheduled'
                ? 'Bu haftanın resmi kadroları kadro kilidinden sonra yönetici tarafından açıklanacak.'
                : 'Bu haftanın resmi kadroları henüz girilmedi.'}
            </Text>
          )}

          <Button
            title="Resmi Kadrolar Ekranına Git"
            icon="clipboard-outline"
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => router.push({ pathname: '/resmi-kadrolar', params: { matchId: selectedMatch.id } })}
            style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
          />
        </Card>

        {completed ? (
          <>
            <View style={styles.actionRow}>
              <Button
                title="Tüm Kadrolar"
                icon="people-outline"
                variant="secondary"
                onPress={() => router.push({ pathname: '/kadrolar', params: { matchId: selectedMatch.id } })}
                style={{ flex: 1 }}
              />
              <Button
                title="Ödüller"
                icon="trophy-outline"
                onPress={() => router.push({ pathname: '/oduller', params: { matchId: selectedMatch.id } })}
                style={{ flex: 1 }}
              />
            </View>

            <Card style={{ marginBottom: spacing.md }}>
              <SectionTitle title="Senin Fantasy Puanın" subtitle="Kaptan çarpanı dahil toplam" />
              {breakdownQuery.loading && !breakdownQuery.data ? (
                <View style={{ paddingVertical: spacing.md, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.gold} />
                </View>
              ) : ownScores.length === 0 ? (
                <Text style={type.bodyMuted}>
                  Bu maçta tamamlanmış bir kadron olmadığı için puanın hesaplanmadı. Tam 7 futbolcu ve 1 kaptanla tamamlanan kadrolar puan kazanır.
                </Text>
              ) : (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
                    <Text style={[type.statistic, { color: colors.green, flex: 1 }]}>{formatPoints(ownTotal)}</Text>
                    <Text style={type.bodyMuted}>puan</Text>
                  </View>
                  {ownScores.map((score) => (
                    <View key={score.id} style={styles.ownScoreRow}>
                      <View style={{ flex: 1, marginRight: spacing.xs }}>
                        <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>
                          {score.players?.full_name ?? 'Oyuncu'} {score.is_captain ? <Text style={{ color: colors.gold }}>· Kaptan</Text> : null}
                        </Text>
                        <Text style={type.small}>
                          {score.participated ? `Temel ${formatPoints(score.base_points)} × ${formatMultiplier(score.captain_multiplier)}` : 'Oynamadı'}
                        </Text>
                      </View>
                      <Text style={[type.h3, { color: Number(score.final_points) > 0 ? colors.gold : colors.muted }]}>{formatPoints(score.final_points)}</Text>
                    </View>
                  ))}
                  <Button
                    title="Tam Puan Detayını Gör"
                    icon="receipt-outline"
                    variant="goldOutline"
                    onPress={() => router.push({ pathname: '/puan-detayi', params: { matchId: selectedMatch.id } })}
                    style={{ marginTop: spacing.sm }}
                  />
                </>
              )}
            </Card>
          </>
        ) : revealed && selectedMatch.status !== 'completed' ? (
          <Button
            title="Tüm Kadroları Gör"
            icon="people-outline"
            variant="secondary"
            onPress={() => router.push({ pathname: '/kadrolar', params: { matchId: selectedMatch.id } })}
            style={{ marginBottom: spacing.md }}
          />
        ) : null}

        {completed ? (
          <>
            <SectionTitle
              title="Resmi İstatistikler"
              subtitle="Temel fantasy puanı: galibiyet +4, gol +3, asist +2. Kaptan çarpanı bu listede uygulanmaz."
            />
            {matchStats.length === 0 ? (
              <Card>
                <Text style={type.bodyMuted}>Bu maç için oyuncu istatistiği kaydı bulunmuyor.</Text>
              </Card>
            ) : (
              <>
                {nonParticipantCount > 0 ? (
                  <View style={{ flexDirection: 'row', marginBottom: spacing.xs }}>
                    <Chip
                      label={`Sadece oynayanlar (${matchStats.length - nonParticipantCount})`}
                      selected={!showNonParticipants}
                      onPress={() => setShowNonParticipants(false)}
                    />
                    <View style={{ width: spacing.xs }} />
                    <Chip
                      label={`Tümü (${matchStats.length})`}
                      selected={showNonParticipants}
                      onPress={() => setShowNonParticipants(true)}
                    />
                  </View>
                ) : null}
                {visibleStats.length === 0 ? (
                  <Card>
                    <Text style={type.bodyMuted}>Bu maçta oynayan oyuncu kaydı yok. Tüm kadroyu görmek için “Tümü” seçeneğini kullan.</Text>
                  </Card>
                ) : (
                  <Card padding={0} style={{ overflow: 'hidden' }}>
                    {visibleStats.map((stat, index) => {
                      const player = playersById[stat.player_id];
                      const fantasy = fantasyByPlayer[stat.player_id];
                      const isWinner = stat.participated && winningSide !== null && stat.team_side === winningSide;
                      return (
                        <View key={stat.id ?? stat.player_id} style={[styles.statRow, index < visibleStats.length - 1 && styles.statRowBorder]}>
                          <View style={[styles.sideBadge, stat.team_side === 'A' ? { backgroundColor: colors.goldBg, borderColor: colors.border } : { backgroundColor: colors.infoBg, borderColor: 'rgba(116,201,255,0.3)' }]}>
                            <Text style={[styles.sideText, { color: stat.team_side === 'A' ? colors.gold : colors.info }]}>{stat.team_side === 'A' ? (teamA?.name ?? 'A').slice(0, 3).toUpperCase() : (teamB?.name ?? 'B').slice(0, 3).toUpperCase()}</Text>
                          </View>
                          <PlayerAvatar name={player?.full_name ?? 'Oyuncu'} photoUrl={player?.photo_url} jersey={player?.jersey_number} size={36} />
                          <View style={{ flex: 1, marginLeft: spacing.xs, marginRight: spacing.xs }}>
                            <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{player?.full_name ?? 'Oyuncu'}</Text>
                            <Text style={type.small} numberOfLines={1}>
                              {player ? positionLabel(player.position) : 'Oyuncu'} · {stat.participated ? (isWinner ? 'Kazanan takım' : 'Oynadı') : 'Oynamadı'}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            {stat.participated ? (
                              <>
                                <Text style={type.small}>{stat.goals} gol · {stat.assists} asist</Text>
                                <Text style={[type.h3, { color: (fantasy?.base_points ?? 0) > 0 ? colors.gold : colors.muted }]}>
                                  {formatPoints(fantasy?.base_points ?? 0)} <Text style={type.small}>puan</Text>
                                </Text>
                              </>
                            ) : (
                              <Badge label="Oynamadı" tone="muted" size="sm" />
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </Card>
                )}
              </>
            )}
            <Text style={[type.small, { marginTop: spacing.sm, lineHeight: 18 }]}>
              Resmi istatistikler yalnızca yönetici tarafından girilir ve onaylanır. Onaylanan kayıtlar değiştirilemez; düzeltmeler işlem geçmişine kaydedilir.
            </Text>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.sm },
  dateLine: { ...type.small, marginBottom: spacing.xs },
  scoreRow: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.xs },
  teamCol: { flex: 1, alignItems: 'center' },
  crestCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  teamName: { ...type.h3, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  scoreBox: { alignItems: 'center', minWidth: 100, paddingHorizontal: spacing.xs },
  scoreText: { fontFamily: font.displayBold, fontSize: 36, lineHeight: 42, color: colors.text },
  vsText: { fontFamily: font.displayBold, fontSize: 28, color: colors.gold },
  notesBox: { backgroundColor: 'rgba(7,16,11,0.4)', borderRadius: radius.md, padding: spacing.sm, marginTop: spacing.sm },
  actionRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  ownScoreRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  statRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  statRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  sideBadge: { width: 36, height: 28, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  sideText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 9.5, letterSpacing: 0.4 },
  officialBlock: { marginTop: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, backgroundColor: 'rgba(7,16,11,0.35)' },
  officialTeamHead: { flexDirection: 'row', alignItems: 'center' },
  officialSideBadge: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  officialSideText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 8.5, letterSpacing: 0.4 },
});
