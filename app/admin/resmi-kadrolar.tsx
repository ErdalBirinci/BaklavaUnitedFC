import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Notice,
  OfflineNotice,
  PillTabs,
  PlayerAvatar,
  Screen,
  StackHeader,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTR, matchStatusLabel, matchStatusTone, positionLabel, POSITION_ORDER } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, Player, PlayerMatchStat } from '@/lib/types';

const EDITABLE_STATUSES = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'];

interface LineupsData {
  matches: Match[];
  players: Player[];
  stats: PlayerMatchStat[];
}

async function loadLineupsData(): Promise<LineupsData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, playersRes, statsRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('players').select('*').order('jersey_number', { ascending: true, nullsFirst: false }),
    supabase.from('player_match_stats').select('*'),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  if (playersRes.error) throw playersRes.error;
  if (statsRes.error) throw statsRes.error;
  return {
    matches: (matchesRes.data ?? []) as Match[],
    players: (playersRes.data ?? []) as Player[],
    stats: (statsRes.data ?? []) as PlayerMatchStat[],
  };
}

type Side = 'A' | 'B';
type FilterKey = 'unassigned' | 'A' | 'B';

export default function AdminOfficialLineupsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<LineupsData>('admin-official-lineups', loadLineupsData);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('unassigned');
  const [sideByPlayer, setSideByPlayer] = useState<Record<string, Side | null>>({});
  const [scoreA, setScoreA] = useState('');
  const [scoreB, setScoreB] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const applyMatch = (matchId: string, source: LineupsData) => {
    const match = source.matches.find((item) => item.id === matchId);
    if (!match) return;
    const existing = source.stats.filter((stat) => stat.match_id === matchId && stat.participated);
    const byPlayer: Record<string, PlayerMatchStat> = {};
    for (const stat of existing) byPlayer[stat.player_id] = stat;
    const sides: Record<string, Side | null> = {};
    for (const player of source.players) {
      const stat = byPlayer[player.id];
      sides[player.id] = stat && EDITABLE_STATUSES.includes(match.status) ? stat.team_side : stat?.team_side ?? null;
    }
    const teams = match.match_teams ?? [];
    const aScore = teams.find((team) => team.side === 'A')?.score;
    const bScore = teams.find((team) => team.side === 'B')?.score;
    setSideByPlayer(sides);
    setScoreA(aScore != null ? String(aScore) : '');
    setScoreB(bScore != null ? String(bScore) : '');
    setFormError(null);
    if (existing.length === 0) setFilter('unassigned');
    else if (existing.some((stat) => stat.team_side === 'A')) setFilter('A');
    else setFilter('B');
  };

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    const targetId =
      selectedId && data.matches.some((match) => match.id === selectedId)
        ? selectedId
        : paramId && data.matches.some((match) => match.id === paramId)
          ? paramId
          : (data.matches.find((match) => EDITABLE_STATUSES.includes(match.status)) ?? data.matches[0]).id;
    if (initializedFor === targetId) return;
    setSelectedId(targetId);
    applyMatch(targetId, data);
    setInitializedFor(targetId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, params.matchId, selectedId, initializedFor]);

  const selectedMatch = useMemo(() => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null, [data?.matches, selectedId]);
  const players = data?.players ?? [];
  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position] || (a.jersey_number ?? 99) - (b.jersey_number ?? 99) || a.full_name.localeCompare(b.full_name, 'tr')),
    [players],
  );
  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of players) map[player.id] = player;
    return map;
  }, [players]);

  const selectMatch = (matchId: string) => {
    if (!data || matchId === selectedId) return;
    if (formError) setFormError(null);
    setSelectedId(matchId);
    applyMatch(matchId, data);
    setInitializedFor(matchId);
  };

  const unassignedCount = sortedPlayers.filter((player) => !sideByPlayer[player.id]).length;
  const countA = sortedPlayers.filter((player) => sideByPlayer[player.id] === 'A').length;
  const countB = sortedPlayers.filter((player) => sideByPlayer[player.id] === 'B').length;
  const visiblePlayers = sortedPlayers.filter((player) => {
    const side = sideByPlayer[player.id] ?? null;
    if (filter === 'unassigned') return side === null;
    return side === filter;
  });

  const toggleSide = (player: Player, targetSide: Side) => {
    Haptics.selectionAsync().catch(() => undefined);
    setSideByPlayer((prev) => ({ ...prev, [player.id]: prev[player.id] === targetSide ? null : targetSide }));
  };

  const editable = selectedMatch ? EDITABLE_STATUSES.includes(selectedMatch.status) : false;
  const aScoreValid = /^\d{1,2}$/.test(scoreA.trim());
  const bScoreValid = /^\d{1,2}$/.test(scoreB.trim());

  const existingLineups = useMemo(() => {
    if (!selectedMatch || !data) return { A: [] as PlayerMatchStat[], B: [] as PlayerMatchStat[] };
    const rows = data.stats.filter((stat) => stat.match_id === selectedMatch.id && stat.participated);
    return {
      A: rows.filter((stat) => stat.team_side === 'A').sort((x, y) => (playersById[x.player_id]?.jersey_number ?? 99) - (playersById[y.player_id]?.jersey_number ?? 99)),
      B: rows.filter((stat) => stat.team_side === 'B').sort((x, y) => (playersById[x.player_id]?.jersey_number ?? 99) - (playersById[y.player_id]?.jersey_number ?? 99)),
    };
  }, [data, selectedMatch, playersById]);

  const preservedGoals = useMemo(() => {
    if (!selectedMatch || !data) return { A: 0, B: 0 };
    const rows = data.stats.filter((stat) => stat.match_id === selectedMatch.id && stat.participated);
    let goalsA = 0;
    let goalsB = 0;
    for (const player of sortedPlayers) {
      const side = sideByPlayer[player.id];
      if (!side) continue;
      const existing = rows.find((stat) => stat.player_id === player.id && stat.team_side === side);
      if (!existing) continue;
      const sideScore = side === 'A' ? Number(scoreA || 0) : Number(scoreB || 0);
      if (existing.goals <= sideScore && existing.assists <= sideScore) {
        if (side === 'A') goalsA += existing.goals;
        else goalsB += existing.goals;
      }
    }
    return { A: goalsA, B: goalsB };
  }, [data, selectedMatch, sortedPlayers, sideByPlayer, scoreA, scoreB]);

  const goalsMatch = aScoreValid && bScoreValid && preservedGoals.A === Number(scoreA) && preservedGoals.B === Number(scoreB);

  const saveLineup = async () => {
    if (!selectedMatch || !editable) return;
    setFormError(null);
    if (!aScoreValid || !bScoreValid) {
      setFormError('Takım skorlarını 0 ile 99 arasında tam sayı olarak girin.');
      return;
    }
    const a = Number(scoreA.trim());
    const b = Number(scoreB.trim());
    if (a < 0 || a > 99 || b < 0 || b > 99) {
      setFormError('Takım skorları 0 ile 99 arasında olmalıdır.');
      return;
    }
    if (countA === 0 || countB === 0) {
      setFormError('Her iki takım için de en az bir futbolcu seçin.');
      return;
    }
    const lineup = sortedPlayers
      .filter((player) => sideByPlayer[player.id] != null)
      .map((player) => ({ player_id: player.id, team_side: sideByPlayer[player.id] as Side }));
    setSaving(true);
    try {
      const { data: result, error: rpcError } = await supabase.rpc('admin_save_official_lineup', {
        p_match_id: selectedMatch.id,
        p_team_a_score: a,
        p_team_b_score: b,
        p_players: lineup,
      });
      if (rpcError) throw rpcError;
      const saved = result as { team_a_count?: number; team_b_count?: number; goals_match?: boolean } | null;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
      const teamsOk = saved?.goals_match !== false;
      Alert.alert(
        'Resmi Kadro Kaydedildi',
        `${selectedMatch.week_number}. hafta resmi kadrosu ve skoru kaydedildi (${saved?.team_a_count ?? countA} - ${saved?.team_b_count ?? countB} oyuncu, ${a} - ${b}). Üyeler bu kaydı “Resmi Kadrolar” bölümünde görebilir.` +
          (teamsOk ? '' : ' Gol ve asist toplamları skorla uyuşmuyor; fantasy puanı için İstatistik Girişi ekranından gol/asist girip onaya gönderin.'),
        teamsOk
          ? [{ text: 'Tamam' }]
          : [
              { text: 'Tamam' },
              { text: 'İstatistik Girişine Git', onPress: () => router.push({ pathname: '/admin/istatistik', params: { matchId: selectedMatch.id } }) },
            ],
      );
    } catch (err) {
      setFormError(getErrorMessage(err, 'Resmi kadro kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setSaving(false);
    }
  };

  const header = <StackHeader title="Resmi Kadrolar" subtitle="Haftalık A/B kadrosu ve maç skoru" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Haftalık maçlar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Resmi kadro ekranı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }
  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="clipboard-outline"
          title="Haftalık Maç Yok"
          message="Resmi kadro ve skor girmek için önce Haftalık Maçlar bölümünden bir maç oluşturun."
          actionLabel="Haftalık Maçlara Git"
          onAction={() => router.push('/admin/maclar')}
        />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const filterOptions: Array<{ label: string; value: FilterKey; count: number }> = [
    { label: 'Atanmamış', value: 'unassigned', count: unassignedCount },
    { label: 'Takım A', value: 'A', count: countA },
    { label: 'Takım B', value: 'B', count: countB },
  ];
  const readOnlyReason =
    selectedMatch.status === 'completed'
      ? 'Tamamlanan maçın resmi kadrosu ve skoru kilitlidir. Değişiklik gerekiyorsa puanlama onay akışını kullanın.'
      : selectedMatch.status === 'scheduled'
        ? 'Maçın kadro kilidi uygulanmadan resmi kadro girilemez. Perşembe 15.00 sonrasında veya maç başlatıldığında buradan kaydedebilirsin.'
        : 'Bu maç için resmi kadro veya skor değiştirilemez.';

  return (
    <Screen>
      {header}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.matchChips}>
          {data.matches.map((match) => {
            const matchTeams = match.match_teams ?? [];
            const a = matchTeams.find((team) => team.side === 'A');
            const b = matchTeams.find((team) => team.side === 'B');
            return (
              <Chip
                key={match.id}
                label={`${match.week_number}. Hafta · ${a?.score ?? '—'}-${b?.score ?? '—'}`}
                selected={match.id === selectedMatch.id}
                onPress={() => selectMatch(match.id)}
              />
            );
          })}
        </ScrollView>

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[type.h3, { flex: 1 }]} numberOfLines={1}>{selectedMatch.week_number}. Hafta</Text>
            <Badge label={matchStatusLabel(selectedMatch.status)} tone={matchStatusTone(selectedMatch.status)} />
          </View>
          <Text style={[type.small, { marginTop: 3 }]}>{formatDateTR(selectedMatch.match_date)} · {teamA?.name ?? 'Takım A'} - {teamB?.name ?? 'Takım B'}</Text>
        </Card>

        {editable ? (
          <Notice
            tone="info"
            icon="information-circle-outline"
            message="Her futbolcuyu resmi olarak oynadığı takıma (A veya B) atayın ve maç skorunu girin. Kaydettiğinde kadro ve skor tüm üyelere açılır. Gol/asist ve onay işlemleri İstatistik Girişi ekranında devam eder."
          />
        ) : (
          <Notice tone={selectedMatch.status === 'scheduled' ? 'warning' : 'muted'} icon="lock-closed-outline" title="Salt okunur" message={readOnlyReason} />
        )}

        {editable ? (
          <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
            <Text style={type.label}>RESMİ MAÇ SKORU</Text>
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs }}>
              <View style={{ flex: 1 }}>
                <Input
                  label={`Takım A${teamA?.name ? ` · ${teamA.name}` : ''}`}
                  value={scoreA}
                  onChangeText={(value) => setScoreA(value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  keyboardType="number-pad"
                  maxLength={2}
                  containerStyle={{ marginBottom: 0 }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label={`Takım B${teamB?.name ? ` · ${teamB.name}` : ''}`}
                  value={scoreB}
                  onChangeText={(value) => setScoreB(value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  keyboardType="number-pad"
                  maxLength={2}
                  containerStyle={{ marginBottom: 0 }}
                />
              </View>
            </View>
            <View style={styles.countRow}>
              <Text style={styles.countText}>Takım A: {countA} oyuncu</Text>
              <Text style={styles.countText}>Takım B: {countB} oyuncu</Text>
            </View>
            {aScoreValid && bScoreValid && !goalsMatch ? (
              <Text style={styles.warningText}>
                Mevcut gol toplamı skorla uyuşmuyor ({preservedGoals.A} - {preservedGoals.B}). Kayıt yine de yapılabilir; fantasy puanı için İstatistik Girişi’nden gol/asist girip onaya gönderin.
              </Text>
            ) : null}
          </Card>
        ) : (
          <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
            <Text style={type.label}>RESMİ MAÇ SKORU</Text>
            <Text style={styles.readonlyScore}>{teamA?.name ?? 'Takım A'} {teamA?.score ?? '—'} - {teamB?.score ?? '—'} {teamB?.name ?? 'Takım B'}</Text>
          </Card>
        )}

        {editable ? (
          <>
            <PillTabs options={filterOptions} value={filter} onChange={setFilter} />
            {visiblePlayers.length === 0 ? (
              <Card style={{ marginTop: spacing.xs }}>
                <Text style={[type.bodyMuted, { textAlign: 'center' }]}>
                  {filter === 'unassigned'
                    ? 'Tüm futbolcular bir takıma atandı. Kaydetmeye hazırsın.'
                    : `${filter === 'A' ? 'Takım A' : 'Takım B'} için henüz futbolcu seçilmedi. “Atanmamış” sekmesinden ekleyin.`}
                </Text>
              </Card>
            ) : (
              <View style={{ marginTop: spacing.xs }}>
                {visiblePlayers.map((player) => {
                  const side = sideByPlayer[player.id] ?? null;
                  const teamName = side === 'A' ? teamA?.name ?? 'Takım A' : teamB?.name ?? 'Takım B';
                  return (
                    <Card key={player.id} style={{ marginBottom: spacing.xs, borderColor: side ? (side === 'A' ? 'rgba(57,216,120,0.35)' : 'rgba(216,180,90,0.4)') : colors.border }} padding={spacing.sm}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={40} />
                        <View style={{ flex: 1, marginLeft: spacing.sm }}>
                          <Text style={[type.h3, { fontSize: 14.5 }]} numberOfLines={1}>{player.full_name}</Text>
                          <Text style={type.small} numberOfLines={1}>
                            {player.jersey_number ? `#${player.jersey_number} · ` : ''}{positionLabel(player.position)}{!player.is_active ? ' · Pasif' : ''}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 5 }}>
                          {(['A', 'B'] as Side[]).map((option) => {
                            const active = side === option;
                            return (
                              <Pressable
                                key={option}
                                onPress={() => toggleSide(player, option)}
                                accessibilityRole="button"
                                accessibilityLabel={`${player.full_name} oyuncusunu Takım ${option}${active ? ' kadrosundan çıkar' : ' kadrosuna ekle'}`}
                                style={[styles.sideBtn, active && { backgroundColor: option === 'A' ? colors.greenBg : colors.goldBg, borderColor: option === 'A' ? colors.green : colors.gold }]}
                              >
                                <Text style={[styles.sideBtnText, active && { color: option === 'A' ? colors.green : colors.gold }]}>{option}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                      {side ? (
                        <View style={styles.assignedLine}>
                          <Ionicons name={side === 'A' ? 'shield-outline' : 'shield-half-outline'} size={13} color={side === 'A' ? colors.green : colors.gold} />
                          <Text style={[type.small, { marginLeft: 4, color: side === 'A' ? colors.green : colors.gold }]}>{teamName} resmi kadrosunda</Text>
                        </View>
                      ) : null}
                    </Card>
                  );
                })}
              </View>
            )}

            {formError ? (
              <View style={{ marginTop: spacing.sm }}>
                <Notice tone="danger" icon="alert-circle-outline" title="Kaydedilemedi" message={formError} />
              </View>
            ) : null}

            <Button
              title="Resmi Kadroyu Kaydet"
              icon="save-outline"
              onPress={saveLineup}
              loading={saving}
              disabled={saving || countA === 0 || countB === 0}
              style={{ marginTop: spacing.md }}
            />
            <Text style={[type.small, { marginTop: spacing.xs, color: colors.dim, lineHeight: 18 }]}>
              Kayıtlı gol ve asistler aynı takımda kalan oyuncular için korunur. Kaydedilen her resmi kadro işlem geçmişine yazılır.
            </Text>
          </>
        ) : (
          <>
            {[
              { side: 'A' as Side, team: teamA, rows: existingLineups.A },
              { side: 'B' as Side, team: teamB, rows: existingLineups.B },
            ].map(({ side, team, rows }) => (
              <Card key={side} style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
                <View style={styles.readonlyTeamHead}>
                  <View style={[styles.sideBadge, { backgroundColor: side === 'A' ? colors.greenBg : colors.goldBg, borderColor: side === 'A' ? 'rgba(57,216,120,0.4)' : colors.border }]}>
                    <Text style={[styles.sideBadgeText, { color: side === 'A' ? colors.green : colors.gold }]}>TAKIM {side}</Text>
                  </View>
                  <Text style={[type.h3, { flex: 1, marginLeft: spacing.xs }]} numberOfLines={1}>{team?.name ?? `Takım ${side}`}</Text>
                  <Text style={[type.h3, { color: colors.gold }]}>{team?.score ?? '—'}</Text>
                </View>
                {rows.length === 0 ? (
                  <Text style={[type.bodyMuted, { marginTop: spacing.xs }]}>Bu takım için resmi kadro kaydı yok.</Text>
                ) : (
                  rows.map((stat) => {
                    const player = playersById[stat.player_id];
                    return (
                      <View key={stat.player_id} style={styles.readonlyPlayerRow}>
                        <PlayerAvatar name={player?.full_name ?? 'Oyuncu'} photoUrl={player?.photo_url} jersey={player?.jersey_number} size={32} />
                        <View style={{ flex: 1, marginLeft: spacing.xs }}>
                          <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{player?.full_name ?? 'Oyuncu'}</Text>
                          <Text style={type.small} numberOfLines={1}>{player?.jersey_number ? `#${player.jersey_number}` : 'Oyuncu'}{player ? ` · ${positionLabel(player.position)}` : ''}</Text>
                        </View>
                      </View>
                    );
                  })
                )}
              </Card>
            ))}
            <Button
              title="Haftalık Maçlara Git"
              icon="calendar-outline"
              variant="secondary"
              onPress={() => router.push('/admin/maclar')}
              style={{ marginTop: spacing.xs }}
            />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  countRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
  countText: { ...type.small, color: colors.goldSoft, fontFamily: font.bodyMedium, fontWeight: '700' },
  warningText: { ...type.small, color: colors.warning, marginTop: spacing.xs, lineHeight: 17 },
  sideBtn: {
    width: 36,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(7,16,11,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideBtnText: { fontFamily: font.displayBold, fontSize: 14, color: colors.muted },
  assignedLine: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs },
  readonlyScore: { ...type.h3, marginTop: spacing.xs, fontSize: 17 },
  readonlyTeamHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
  sideBadge: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
  sideBadgeText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 9, letterSpacing: 0.4 },
  readonlyPlayerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.borderSoft },
});
