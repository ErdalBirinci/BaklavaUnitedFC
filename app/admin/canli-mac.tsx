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
  PlayerAvatar,
  Screen,
  SectionTitle,
  StackHeader,
  type IconName,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTR, matchStatusLabel, matchStatusTone, positionLabel, POSITION_ORDER } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Match, Player, PlayerMatchStat } from '@/lib/types';

const EDITABLE_STATUSES = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'];
type Side = 'A' | 'B';

interface LiveData {
  matches: Match[];
  players: Player[];
  stats: PlayerMatchStat[];
}

async function loadLiveData(): Promise<LiveData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, playersRes, statsRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').in('status', EDITABLE_STATUSES).order('match_date', { ascending: true }),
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

interface StatEventResult {
  player_id: string;
  team_side: Side;
  goals: number;
  assists: number;
  applied: number;
  score_a: number;
  score_b: number;
}

interface StatControlProps {
  label: string;
  icon: IconName;
  tone: 'goal' | 'assist';
  count: number;
  busy: boolean;
  onAdd: () => void;
  onRemove: () => void;
}

function StatControl({ label, icon, tone, count, busy, onAdd, onRemove }: StatControlProps) {
  const fg = tone === 'goal' ? colors.gold : colors.green;
  return (
    <View style={styles.statWrap}>
      <Pressable
        onPress={onAdd}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`${label} ekle`}
        style={({ pressed }) => [
          styles.statBtn,
          tone === 'goal' ? styles.statBtnGoal : styles.statBtnAssist,
          busy && { opacity: 0.5 },
          pressed && { opacity: 0.78 },
        ]}
      >
        <Ionicons name={icon} size={18} color={fg} />
        <Text style={[styles.statLabel, { color: fg }]} numberOfLines={1}>{label}</Text>
        <Text style={[styles.statCount, { color: fg }]}>{count}</Text>
      </Pressable>
      {count > 0 ? (
        <Pressable
          onPress={onRemove}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`${label} azalt`}
          style={({ pressed }) => [styles.minusBtn, busy && { opacity: 0.5 }, pressed && { opacity: 0.75 }]}
        >
          <Ionicons name="remove" size={17} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function AdminLiveMatchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<LiveData>('admin-live-match', loadLiveData);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, { goals: number; assists: number }>>({});
  const [scoreOverrides, setScoreOverrides] = useState<Record<string, { A: number; B: number }>>({});
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});
  const [scoreA, setScoreA] = useState('');
  const [scoreB, setScoreB] = useState('');
  const [scoreDirty, setScoreDirty] = useState(false);
  const [scoreBusy, setScoreBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    const live = data.matches.find((match) => match.status === 'in_progress') ?? data.matches[0];
    setSelectedId(live.id);
  }, [data, params.matchId, selectedId]);

  const selectedMatch = useMemo(
    () => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null,
    [data?.matches, selectedId],
  );

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const baseScoreA = selectedMatch?.match_teams?.find((team) => team.side === 'A')?.score ?? null;
  const baseScoreB = selectedMatch?.match_teams?.find((team) => team.side === 'B')?.score ?? null;

  useEffect(() => {
    if (!selectedMatch || scoreDirty) return;
    const override = scoreOverrides[selectedMatch.id];
    const a = override ? override.A : baseScoreA;
    const b = override ? override.B : baseScoreB;
    setScoreA(a != null ? String(a) : '');
    setScoreB(b != null ? String(b) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMatch?.id, baseScoreA, baseScoreB, scoreOverrides, scoreDirty]);

  const selectMatch = (matchId: string) => {
    if (matchId === selectedId) return;
    setSelectedId(matchId);
    setScoreDirty(false);
    setFormError(null);
  };

  const hardRefresh = async () => {
    setOverrides({});
    setScoreOverrides({});
    setScoreDirty(false);
    await refresh().catch(() => undefined);
  };

  const lineup = useMemo(() => {
    if (!data || !selectedMatch) return [];
    const override = overrides;
    return data.stats
      .filter((stat) => stat.match_id === selectedMatch.id && stat.participated)
      .map((stat) => {
        const player = playersById[stat.player_id];
        const local = override[`${selectedMatch.id}:${stat.player_id}`];
        return {
          stat,
          player,
          side: stat.team_side,
          goals: local ? local.goals : stat.goals,
          assists: local ? local.assists : stat.assists,
        };
      })
      .filter((row): row is { stat: PlayerMatchStat; player: Player; side: Side; goals: number; assists: number } => Boolean(row.player))
      .sort(
        (a, b) =>
          POSITION_ORDER[a.player.position] - POSITION_ORDER[b.player.position] ||
          (a.player.jersey_number ?? 99) - (b.player.jersey_number ?? 99) ||
          a.player.full_name.localeCompare(b.player.full_name, 'tr'),
      );
  }, [data, selectedMatch, playersById, overrides]);

  const sendEvent = async (playerId: string, field: 'goals' | 'assists', delta: 1 | -1) => {
    if (!selectedMatch) return;
    const matchId = selectedMatch.id;
    const key = `${playerId}:${field}:${delta}`;
    if (busyKeys[key]) return;
    setFormError(null);
    setBusyKeys((prev) => ({ ...prev, [key]: true }));
    try {
      const { data: result, error: rpcError } = await supabase.rpc('admin_live_match_event', {
        p_match_id: matchId,
        p_player_id: playerId,
        p_field: field,
        p_delta: delta,
      });
      if (rpcError) throw rpcError;
      const res = result as StatEventResult;
      setOverrides((prev) => ({ ...prev, [`${matchId}:${playerId}`]: { goals: res.goals, assists: res.assists } }));
      setScoreOverrides((prev) => ({ ...prev, [matchId]: { A: res.score_a, B: res.score_b } }));
      setScoreA(String(res.score_a));
      setScoreB(String(res.score_b));
      setScoreDirty(false);
      if (delta > 0) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
    } catch (err) {
      Alert.alert('Kaydedilemedi', getErrorMessage(err, 'İşlem kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setBusyKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const saveScore = async () => {
    if (!selectedMatch) return;
    setFormError(null);
    if (!/^\d{1,2}$/.test(scoreA.trim()) || !/^\d{1,2}$/.test(scoreB.trim())) {
      setFormError('Takım skorlarını 0 ile 99 arasında tam sayı olarak girin.');
      return;
    }
    const a = Number(scoreA.trim());
    const b = Number(scoreB.trim());
    if (a < 0 || a > 99 || b < 0 || b > 99) {
      setFormError('Takım skorları 0 ile 99 arasında olmalıdır.');
      return;
    }
    setScoreBusy(true);
    try {
      const { data: result, error: rpcError } = await supabase.rpc('admin_set_live_score', {
        p_match_id: selectedMatch.id,
        p_team_a_score: a,
        p_team_b_score: b,
      });
      if (rpcError) throw rpcError;
      const res = result as { score_a: number; score_b: number };
      setScoreOverrides((prev) => ({ ...prev, [selectedMatch.id]: { A: res.score_a, B: res.score_b } }));
      setScoreA(String(res.score_a));
      setScoreB(String(res.score_b));
      setScoreDirty(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      Alert.alert('Skor Kaydedildi', `${selectedMatch.week_number}. hafta skoru ${res.score_a} - ${res.score_b} olarak kaydedildi.`);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Skor kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setScoreBusy(false);
    }
  };

  const startMatch = async () => {
    if (!selectedMatch) return;
    setStatusBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_set_match_status', {
        p_match_id: selectedMatch.id,
        p_status: 'in_progress',
        p_reason: null,
      });
      if (rpcError) throw rpcError;
      await refresh();
    } catch (err) {
      Alert.alert('Maç Başlatılamadı', getErrorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  };

  const header = <StackHeader title="Canlı Maç Takibi" subtitle="Gol, asist ve skor takibi" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Canlı maç verileri yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Canlı maç ekranı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }
  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="pulse-outline"
          title="Canlı Takip Edilecek Maç Yok"
          message="Canlı gol ve asist takibi için maçın kadro kilidi uygulanmış veya maç başlamış olmalıdır. Haftalık Maçlar bölümünden bir maç oluşturup kadroyu kilitleyin."
          actionLabel="Haftalık Maçlara Git"
          onAction={() => router.push('/admin/maclar')}
        />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const scoreOverride = scoreOverrides[selectedMatch.id];
  const liveScoreA = scoreOverride ? scoreOverride.A : teamA?.score ?? null;
  const liveScoreB = scoreOverride ? scoreOverride.B : teamB?.score ?? null;
  const rowsA = lineup.filter((row) => row.side === 'A');
  const rowsB = lineup.filter((row) => row.side === 'B');
  const goalsA = rowsA.reduce((sum, row) => sum + row.goals, 0);
  const goalsB = rowsB.reduce((sum, row) => sum + row.goals, 0);
  const assistsA = rowsA.reduce((sum, row) => sum + row.assists, 0);
  const assistsB = rowsB.reduce((sum, row) => sum + row.assists, 0);
  const goalsMismatch =
    lineup.length > 0 &&
    ((liveScoreA != null && goalsA !== liveScoreA) || (liveScoreB != null && goalsB !== liveScoreB));

  const renderTeam = (side: Side, team: { name: string; score: number | null } | undefined, rows: typeof lineup, goals: number, assists: number) => (
    <View>
      <SectionTitle
        title={team?.name ?? `Takım ${side}`}
        subtitle={`${rows.length} oyuncu · ${goals} gol · ${assists} asist`}
        style={{ marginTop: spacing.sm }}
      />
      {rows.length === 0 ? (
        <Card style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
          <Text style={type.bodyMuted}>Bu takım için resmi kadro girilmemiş. Resmi Kadrolar bölümünden oyuncuları bu takıma atayın.</Text>
        </Card>
      ) : (
        rows.map((row) => {
          const player = row.player;
          const busyGoal = Boolean(busyKeys[`${player.id}:goals:1`] || busyKeys[`${player.id}:goals:-1`]);
          const busyAssist = Boolean(busyKeys[`${player.id}:assists:1`] || busyKeys[`${player.id}:assists:-1`]);
          return (
            <Card
              key={player.id}
              style={[
                styles.playerCard,
                { borderColor: side === 'A' ? 'rgba(57,216,120,0.3)' : 'rgba(216,180,90,0.35)' },
              ]}
              padding={spacing.sm}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={40} />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={[type.h3, { fontSize: 14.5 }]} numberOfLines={1}>{player.full_name}</Text>
                  <Text style={type.small} numberOfLines={1}>
                    {player.jersey_number ? `#${player.jersey_number} · ` : ''}{positionLabel(player.position)}
                  </Text>
                </View>
                <Badge label={side === 'A' ? 'Takım A' : 'Takım B'} tone={side === 'A' ? 'green' : 'gold'} size="sm" />
              </View>
              <View style={styles.statRow}>
                <StatControl
                  label="Gol"
                  icon="football-outline"
                  tone="goal"
                  count={row.goals}
                  busy={busyGoal}
                  onAdd={() => sendEvent(player.id, 'goals', 1)}
                  onRemove={() => sendEvent(player.id, 'goals', -1)}
                />
                <StatControl
                  label="Asist"
                  icon="hand-left-outline"
                  tone="assist"
                  count={row.assists}
                  busy={busyAssist}
                  onAdd={() => sendEvent(player.id, 'assists', 1)}
                  onRemove={() => sendEvent(player.id, 'assists', -1)}
                />
              </View>
            </Card>
          );
        })
      )}
    </View>
  );

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => hardRefresh()}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.surface}
          />
        }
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
                label={`${match.week_number}. Hafta · ${a?.name ?? 'A'} - ${b?.name ?? 'B'}`}
                selected={match.id === selectedMatch.id}
                onPress={() => selectMatch(match.id)}
              />
            );
          })}
        </ScrollView>

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" />
            <View style={{ flex: 1 }} />
            {selectedMatch.status === 'in_progress' ? <Badge label="Canlı" tone="green" size="sm" /> : null}
            <View style={{ width: 6 }} />
            <Badge label={matchStatusLabel(selectedMatch.status)} tone={matchStatusTone(selectedMatch.status)} size="sm" />
          </View>
          <Text style={[type.small, { marginTop: 4 }]}>{formatDateTR(selectedMatch.match_date)} · {teamA?.name ?? 'Takım A'} - {teamB?.name ?? 'Takım B'}</Text>

          <View style={styles.scoreRow}>
            <Text style={styles.scoreTeam} numberOfLines={1}>{teamA?.name ?? 'Takım A'}</Text>
            <Text style={styles.scoreValue}>{liveScoreA ?? '—'} - {liveScoreB ?? '—'}</Text>
            <Text style={[styles.scoreTeam, { textAlign: 'right' }]} numberOfLines={1}>{teamB?.name ?? 'Takım B'}</Text>
          </View>

          <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="Takım A Skoru"
                value={scoreA}
                onChangeText={(value) => {
                  setScoreA(value.replace(/[^0-9]/g, ''));
                  setScoreDirty(true);
                }}
                placeholder="0"
                keyboardType="number-pad"
                maxLength={2}
                containerStyle={{ marginBottom: 0 }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="Takım B Skoru"
                value={scoreB}
                onChangeText={(value) => {
                  setScoreB(value.replace(/[^0-9]/g, ''));
                  setScoreDirty(true);
                }}
                placeholder="0"
                keyboardType="number-pad"
                maxLength={2}
                containerStyle={{ marginBottom: 0 }}
              />
            </View>
          </View>
          <Button
            title="Skoru Kaydet"
            icon="save-outline"
            size="sm"
            onPress={saveScore}
            loading={scoreBusy}
            disabled={scoreBusy}
            style={{ marginTop: spacing.xs }}
          />
          {selectedMatch.status === 'rosters_locked' ? (
            <Button
              title="Maçı Başlat"
              icon="play-outline"
              variant="goldOutline"
              size="sm"
              onPress={startMatch}
              loading={statusBusy}
              disabled={statusBusy}
              style={{ marginTop: spacing.xs }}
            />
          ) : null}
          <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 17 }]}>
            Skoru buradan yazabilirsin. Gol butonuna her basış takım skorunu da 1 artırır; yanlış dokunuşu − ile geri alabilirsin.
          </Text>
          {goalsMismatch ? (
            <Text style={styles.warningText}>
              Gol toplamı skorla uyuşmuyor (Takım A: {goalsA} gol / {liveScoreA ?? '—'} skor, Takım B: {goalsB} gol / {liveScoreB ?? '—'} skor). Onaya göndermeden önce gol sayılarını veya skoru eşitleyin.
            </Text>
          ) : null}
        </Card>

        {formError ? <Notice tone="danger" icon="alert-circle-outline" title="Kaydedilemedi" message={formError} /> : null}

        {selectedMatch.status === 'pending_approval' ? (
          <Notice tone="warning" icon="hourglass-outline" message="Maç onay bekliyor. Buradaki canlı düzeltmeler onay ekranındaki istatistikleri de günceller." />
        ) : selectedMatch.status === 'stats_pending' ? (
          <Notice tone="info" icon="information-circle-outline" message="İstatistikler kaydedildi. Maç devam ediyorsa canlı takibe devam edebilirsin." />
        ) : null}

        {lineup.length === 0 ? (
          <Notice
            tone="warning"
            icon="clipboard-outline"
            title="Resmi kadro yok"
            message="Gol ve asist butonlarını göstermek için önce bu maçın resmi A/B kadrosunu girin."
            actionLabel="Resmi Kadrolara Git"
            onAction={() => router.push({ pathname: '/admin/resmi-kadrolar', params: { matchId: selectedMatch.id } })}
          />
        ) : null}

        {renderTeam('A', teamA, rowsA, goalsA, assistsA)}
        {renderTeam('B', teamB, rowsB, goalsB, assistsB)}

        <Text style={[type.small, { marginTop: spacing.md, color: colors.dim, lineHeight: 18 }]}>
          Her gol ve asist dokunuşu anında veritabanına kaydedilir. Maç onaylandıktan sonra istatistikler kilitlenir; puanlar onay ekranından hesaplanır.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  scoreRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, gap: spacing.xs },
  scoreTeam: { flex: 1, ...type.body, fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 13.5 },
  scoreValue: { fontFamily: font.displayBold, fontSize: 30, lineHeight: 36, color: colors.gold },
  warningText: { ...type.small, color: colors.warning, marginTop: spacing.xs, lineHeight: 17 },
  playerCard: { marginBottom: spacing.xs },
  statRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  statWrap: { flex: 1, flexDirection: 'row', alignItems: 'stretch', gap: 4 },
  statBtn: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.xs,
  },
  statBtnGoal: { backgroundColor: colors.goldBg, borderColor: 'rgba(216,180,90,0.5)' },
  statBtnAssist: { backgroundColor: colors.greenBg, borderColor: 'rgba(57,216,120,0.5)' },
  statLabel: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12.5, marginLeft: 5 },
  statCount: { marginLeft: 'auto', fontFamily: font.displayBold, fontSize: 20, lineHeight: 24 },
  minusBtn: {
    width: 36,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: 'rgba(7,16,11,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
