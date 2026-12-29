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

interface StatsData {
  matches: Match[];
  players: Player[];
  stats: PlayerMatchStat[];
}

async function loadStatsData(): Promise<StatsData> {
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

type Side = 'A' | 'B';
type FilterKey = 'unassigned' | 'A' | 'B';

function MiniStepper({ label, value, onChange, disabled }: { label: string; value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return (
    <View style={[styles.stepperWrap, disabled && { opacity: 0.4 }]}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <Pressable
        onPress={() => onChange(Math.max(0, value - 1))}
        disabled={disabled || value <= 0}
        style={styles.stepperBtn}
        accessibilityRole="button"
        accessibilityLabel={`${label} azalt`}
      >
        <Ionicons name="remove" size={16} color={colors.text} />
      </Pressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <Pressable
        onPress={() => onChange(Math.min(20, value + 1))}
        disabled={disabled || value >= 20}
        style={styles.stepperBtn}
        accessibilityRole="button"
        accessibilityLabel={`${label} artır`}
      >
        <Ionicons name="add" size={16} color={colors.text} />
      </Pressable>
    </View>
  );
}

export default function AdminStatsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<StatsData>('admin-stats', loadStatsData);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('unassigned');
  const [sideByPlayer, setSideByPlayer] = useState<Record<string, Side | null>>({});
  const [playedByPlayer, setPlayedByPlayer] = useState<Record<string, boolean>>({});
  const [goalsByPlayer, setGoalsByPlayer] = useState<Record<string, number>>({});
  const [assistsByPlayer, setAssistsByPlayer] = useState<Record<string, number>>({});
  const [scoreA, setScoreA] = useState('');
  const [scoreB, setScoreB] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);

  const applyMatch = (matchId: string, source: StatsData) => {
    const match = source.matches.find((item) => item.id === matchId);
    if (!match) return;
    const existing = source.stats.filter((stat) => stat.match_id === matchId);
    const byPlayer: Record<string, PlayerMatchStat> = {};
    for (const stat of existing) byPlayer[stat.player_id] = stat;
    const sides: Record<string, Side | null> = {};
    const played: Record<string, boolean> = {};
    const goals: Record<string, number> = {};
    const assists: Record<string, number> = {};
    for (const player of source.players) {
      const stat = byPlayer[player.id];
      sides[player.id] = stat ? stat.team_side : null;
      played[player.id] = stat ? stat.participated : false;
      goals[player.id] = stat ? stat.goals : 0;
      assists[player.id] = stat ? stat.assists : 0;
    }
    const teams = match.match_teams ?? [];
    setSideByPlayer(sides);
    setPlayedByPlayer(played);
    setGoalsByPlayer(goals);
    setAssistsByPlayer(assists);
    setScoreA(teams.find((team) => team.side === 'A')?.score != null ? String(teams.find((team) => team.side === 'A')?.score) : '');
    setScoreB(teams.find((team) => team.side === 'B')?.score != null ? String(teams.find((team) => team.side === 'B')?.score) : '');
    setFormError(null);
    if (existing.length === 0) {
      setFilter('unassigned');
    } else if (existing.some((stat) => stat.team_side === 'A')) {
      setFilter('A');
    } else {
      setFilter('B');
    }
  };

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    const targetId =
      selectedId && data.matches.some((match) => match.id === selectedId)
        ? selectedId
        : paramId && data.matches.some((match) => match.id === paramId)
          ? paramId
          : data.matches[0].id;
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

  const assignSide = (player: Player, targetSide: Side) => {
    const current = sideByPlayer[player.id] ?? null;
    if (current === targetSide) {
      const dirty = playedByPlayer[player.id] || (goalsByPlayer[player.id] ?? 0) > 0 || (assistsByPlayer[player.id] ?? 0) > 0;
      const remove = () => {
        setSideByPlayer((prev) => ({ ...prev, [player.id]: null }));
        setPlayedByPlayer((prev) => ({ ...prev, [player.id]: false }));
        setGoalsByPlayer((prev) => ({ ...prev, [player.id]: 0 }));
        setAssistsByPlayer((prev) => ({ ...prev, [player.id]: 0 }));
      };
      if (dirty) {
        Alert.alert('Oyuncuyu Kadrodan Çıkar', `${player.full_name} maç kaydından çıkarılsın mı? Girilen katılım, gol ve asist bilgileri sıfırlanır.`, [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Çıkar', style: 'destructive', onPress: remove },
        ]);
      } else {
        remove();
      }
      return;
    }
    Haptics.selectionAsync().catch(() => undefined);
    setSideByPlayer((prev) => ({ ...prev, [player.id]: targetSide }));
    setPlayedByPlayer((prev) => ({ ...prev, [player.id]: true }));
    setGoalsByPlayer((prev) => ({ ...prev, [player.id]: current ? prev[player.id] ?? 0 : 0 }));
    setAssistsByPlayer((prev) => ({ ...prev, [player.id]: current ? prev[player.id] ?? 0 : 0 }));
  };

  const togglePlayed = (player: Player) => {
    const next = !playedByPlayer[player.id];
    setPlayedByPlayer((prev) => ({ ...prev, [player.id]: next }));
    if (!next) {
      setGoalsByPlayer((prev) => ({ ...prev, [player.id]: 0 }));
      setAssistsByPlayer((prev) => ({ ...prev, [player.id]: 0 }));
    }
  };

  const live = useMemo(() => {
    let goalsA = 0;
    let goalsB = 0;
    let assistsA = 0;
    let assistsB = 0;
    let playedA = 0;
    let playedB = 0;
    for (const player of sortedPlayers) {
      const side = sideByPlayer[player.id];
      const played = playedByPlayer[player.id];
      if (!side || !played) continue;
      if (side === 'A') {
        playedA += 1;
        goalsA += goalsByPlayer[player.id] ?? 0;
        assistsA += assistsByPlayer[player.id] ?? 0;
      } else {
        playedB += 1;
        goalsB += goalsByPlayer[player.id] ?? 0;
        assistsB += assistsByPlayer[player.id] ?? 0;
      }
    }
    return { goalsA, goalsB, assistsA, assistsB, playedA, playedB };
  }, [sortedPlayers, sideByPlayer, playedByPlayer, goalsByPlayer, assistsByPlayer]);

  const buildPayload = (): { stats: Array<{ player_id: string; team_side: Side; played: boolean; goals: number; assists: number }>; scoreAValue: number; scoreBValue: number } | null => {
    setFormError(null);
    if (!selectedMatch) return null;
    if (!/^\d{1,2}$/.test(scoreA.trim()) || !/^\d{1,2}$/.test(scoreB.trim())) {
      setFormError('Takım skorlarını 0 ile 99 arasında tam sayı olarak girin.');
      return null;
    }
    const scoreAValue = Number(scoreA.trim());
    const scoreBValue = Number(scoreB.trim());
    if (scoreAValue < 0 || scoreAValue > 99 || scoreBValue < 0 || scoreBValue > 99) {
      setFormError('Takım skorları 0 ile 99 arasında olmalıdır.');
      return null;
    }
    const stats = sortedPlayers
      .filter((player) => sideByPlayer[player.id] != null)
      .map((player) => ({
        player_id: player.id,
        team_side: sideByPlayer[player.id] as Side,
        played: Boolean(playedByPlayer[player.id]),
        goals: playedByPlayer[player.id] ? goalsByPlayer[player.id] ?? 0 : 0,
        assists: playedByPlayer[player.id] ? assistsByPlayer[player.id] ?? 0 : 0,
      }));
    const gA = stats.filter((s) => s.team_side === 'A').reduce((sum, s) => sum + s.goals, 0);
    const gB = stats.filter((s) => s.team_side === 'B').reduce((sum, s) => sum + s.goals, 0);
    const aA = stats.filter((s) => s.team_side === 'A').reduce((sum, s) => sum + s.assists, 0);
    const aB = stats.filter((s) => s.team_side === 'B').reduce((sum, s) => sum + s.assists, 0);
    if (gA !== scoreAValue) {
      setFormError(`Takım A için girilen gollerin toplamı (${gA}) takım skoru (${scoreAValue}) ile uyuşmuyor. Gol sayılarını veya skoru düzeltin.`);
      return null;
    }
    if (gB !== scoreBValue) {
      setFormError(`Takım B için girilen gollerin toplamı (${gB}) takım skoru (${scoreBValue}) ile uyuşmuyor. Gol sayılarını veya skoru düzeltin.`);
      return null;
    }
    if (aA > scoreAValue) {
      setFormError(`Takım A için asist toplamı (${aA}) gol sayısından (${scoreAValue}) fazla olamaz.`);
      return null;
    }
    if (aB > scoreBValue) {
      setFormError(`Takım B için asist toplamı (${aB}) gol sayısından (${scoreBValue}) fazla olamaz.`);
      return null;
    }
    return { stats, scoreAValue, scoreBValue };
  };

  const saveStats = async (submit: boolean) => {
    if (!selectedMatch) return;
    const payload = buildPayload();
    if (!payload) return;
    if (submit) {
      Alert.alert(
        'İstatistikleri Onaya Gönder',
        `${selectedMatch.week_number}. hafta maç istatistikleri onaya gönderilecek. Onaylandıktan sonra fantasy puanları hesaplanır ve sonuçlar yayınlanır. Devam edilsin mi?`,
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Onaya Gönder', onPress: () => persistStats(payload, true) },
        ],
      );
      return;
    }
    persistStats(payload, false);
  };

  const persistStats = async (
    payload: { stats: Array<{ player_id: string; team_side: Side; played: boolean; goals: number; assists: number }>; scoreAValue: number; scoreBValue: number },
    submit: boolean,
  ) => {
    if (!selectedMatch) return;
    setSaving(submit ? 'submit' : 'draft');
    try {
      const { error: rpcError } = await supabase.rpc('admin_save_match_stats', {
        p_match_id: selectedMatch.id,
        p_team_a_score: payload.scoreAValue,
        p_team_b_score: payload.scoreBValue,
        p_stats: payload.stats,
        p_submit: submit,
      });
      if (rpcError) throw rpcError;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
      if (submit) {
        Alert.alert('Onaya Gönderildi', 'İstatistikler kaydedildi ve maç onay listesine taşındı. Onay ekranından kontrol edip maçı onaylayabilirsin.', [
          { text: 'Tamam' },
          { text: 'Maç Onayına Git', onPress: () => router.push({ pathname: '/admin/onay', params: { matchId: selectedMatch.id } }) },
        ]);
      } else {
        Alert.alert('Taslak Kaydedildi', 'İstatistikler taslak olarak kaydedildi. Maç “İstatistik Bekleniyor” durumunda kalır; hazır olduğunda onaya gönderebilirsin.');
      }
    } catch (err) {
      setFormError(getErrorMessage(err, 'İstatistikler kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setSaving(null);
    }
  };

  const header = <StackHeader title="İstatistik Girişi" subtitle="Katılım, gol, asist ve skor" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Maç istatistikleri yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'İstatistik ekranı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="create-outline"
          title="İstatistik Girilebilecek Maç Yok"
          message="İstatistik girişi için önce maç oluşturulmalı ve kadro kilidi uygulanmalı. Kadrolar Perşembe 15:00’te otomatik kilitlenir veya kilitli maçta “Maçı Başlat” seçilebilir."
          actionLabel="Haftalık Maçlara Git"
          onAction={() => router.push('/admin/maclar')}
        />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const aScoreValid = /^\d{1,2}$/.test(scoreA.trim());
  const bScoreValid = /^\d{1,2}$/.test(scoreB.trim());
  const goalsMatch = aScoreValid && bScoreValid && live.goalsA === Number(scoreA) && live.goalsB === Number(scoreB);
  const assistsOk = aScoreValid && bScoreValid && live.assistsA <= Number(scoreA) && live.assistsB <= Number(scoreB);
  const filterOptions: Array<{ label: string; value: FilterKey; count: number }> = [
    { label: 'Atanmamış', value: 'unassigned', count: unassignedCount },
    { label: 'Takım A', value: 'A', count: countA },
    { label: 'Takım B', value: 'B', count: countB },
  ];
  const busy = saving !== null;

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
            return (
              <Chip
                key={match.id}
                label={`${match.week_number}. Hafta · ${matchTeams.find((team) => team.side === 'A')?.name ?? 'A'} - ${matchTeams.find((team) => team.side === 'B')?.name ?? 'B'}`}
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

        {selectedMatch.status === 'pending_approval' ? (
          <Notice tone="warning" icon="hourglass-outline" title="Maç onay bekliyor" message="İstatistikleri düzenleyip yeniden kaydedebilir veya onaya gönderebilirsin. Onaylanmadan önce puanlar hesaplanmaz ve sonuçlar yayınlanmaz." />
        ) : (
          <Notice tone="info" icon="information-circle-outline" message="Önce “Atanmamış” sekmesinden maça katılan futbolcuları Takım A veya Takım B’ye atayın. Sonra ilgili takım sekmesinde oynama durumunu, golleri ve asisleri girin. Gol toplamları takım skoruyla birebir uyuşmalıdır." />
        )}

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <Text style={type.label}>MAÇ SKORU</Text>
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
          <View style={styles.liveRow}>
            <View style={styles.liveCol}>
              <Text style={styles.liveTitle}>Takım A</Text>
              <Text style={[styles.liveText, { color: aScoreValid && live.goalsA === Number(scoreA) ? colors.green : colors.warning }]}>
                {live.goalsA} gol / {aScoreValid ? scoreA : '?'} skor
              </Text>
              <Text style={type.small}>{live.assistsA} asist · {live.playedA} oynayan</Text>
            </View>
            <View style={styles.liveDivider} />
            <View style={styles.liveCol}>
              <Text style={styles.liveTitle}>Takım B</Text>
              <Text style={[styles.liveText, { color: bScoreValid && live.goalsB === Number(scoreB) ? colors.green : colors.warning }]}>
                {live.goalsB} gol / {bScoreValid ? scoreB : '?'} skor
              </Text>
              <Text style={type.small}>{live.assistsB} asist · {live.playedB} oynayan</Text>
            </View>
          </View>
          {aScoreValid && bScoreValid && (!goalsMatch || !assistsOk) ? (
            <Text style={styles.liveWarning}>
              {!goalsMatch
                ? 'Gol toplamları skorla uyuşmuyor. Kaydetmeden önce gol sayılarını veya skoru düzeltin.'
                : 'Asist toplamı gol sayısından fazla olamaz.'}
            </Text>
          ) : null}
        </Card>

        <PillTabs options={filterOptions} value={filter} onChange={setFilter} />

        {visiblePlayers.length === 0 ? (
          <Card style={{ marginTop: spacing.xs }}>
            <Text style={[type.bodyMuted, { textAlign: 'center' }]}>
              {filter === 'unassigned'
                ? 'Tüm futbolcular bir takıma atandı. Şimdi “Takım A” veya “Takım B” sekmesine geçerek katılım ve istatistikleri girin.'
                : `${filter === 'A' ? 'Takım A' : 'Takım B'} için henüz futbolcu atanmadı. “Atanmamış” sekmesinden futbolcu ekleyin.`}
            </Text>
          </Card>
        ) : (
          <View style={{ marginTop: spacing.xs }}>
            {visiblePlayers.map((player) => {
              const side = sideByPlayer[player.id] ?? null;
              const played = Boolean(playedByPlayer[player.id]);
              const inMatch = side != null;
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
                            onPress={() => assignSide(player, option)}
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

                  {inMatch ? (
                    <>
                      <View style={styles.assignedLine}>
                        <Ionicons name={side === 'A' ? 'shield-outline' : 'shield-half-outline'} size={13} color={side === 'A' ? colors.green : colors.gold} />
                        <Text style={[type.small, { marginLeft: 4, color: side === 'A' ? colors.green : colors.gold }]}>{teamName}</Text>
                        <View style={{ flex: 1 }} />
                        <Pressable
                          onPress={() => togglePlayed(player)}
                          accessibilityRole="switch"
                          accessibilityState={{ checked: played }}
                          accessibilityLabel={`${player.full_name} ${played ? 'oynadı' : 'oynamadı'}`}
                          style={[styles.playedChip, played && { backgroundColor: colors.greenBg, borderColor: 'rgba(57,216,120,0.5)' }]}
                        >
                          <Ionicons name={played ? 'checkmark-circle' : 'ellipse-outline'} size={14} color={played ? colors.green : colors.muted} />
                          <Text style={[styles.playedText, { color: played ? colors.green : colors.muted }]}>{played ? 'Oynadı' : 'Oynamadı'}</Text>
                        </Pressable>
                      </View>
                      <View style={styles.statControls}>
                        <MiniStepper label="Gol" value={goalsByPlayer[player.id] ?? 0} onChange={(value) => setGoalsByPlayer((prev) => ({ ...prev, [player.id]: value }))} disabled={!played} />
                        <MiniStepper label="Asist" value={assistsByPlayer[player.id] ?? 0} onChange={(value) => setAssistsByPlayer((prev) => ({ ...prev, [player.id]: value }))} disabled={!played} />
                      </View>
                    </>
                  ) : (
                    <Text style={[type.small, { marginTop: 5 }]}>Maça dahil değil. Katılım için A veya B takımını seçin.</Text>
                  )}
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

        <Text style={[type.small, { marginTop: spacing.xs, color: colors.dim, lineHeight: 18 }]}>
          Kaydedilen her taslak ve onaya gönderim işlem geçmişine eski ve yeni değerlerle birlikte yazılır. Onaylanan maçta istatistik değiştirilemez; gerekirse puanlama ekranından yeniden hesaplama yapılabilir.
        </Text>
      </ScrollView>

      <View style={styles.footer}>
        <Button
          title="Taslağı Kaydet"
          icon="save-outline"
          variant="secondary"
          size="sm"
          onPress={() => saveStats(false)}
          loading={saving === 'draft'}
          disabled={busy}
          style={{ flex: 1 }}
        />
        <Button
          title="Onaya Gönder"
          icon="checkmark-done-outline"
          size="sm"
          onPress={() => saveStats(true)}
          loading={saving === 'submit'}
          disabled={busy}
          style={{ flex: 1 }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  liveRow: { flexDirection: 'row', alignItems: 'stretch', marginTop: spacing.sm, backgroundColor: 'rgba(7,16,11,0.4)', borderRadius: radius.md, padding: spacing.xs },
  liveCol: { flex: 1, paddingHorizontal: spacing.xs },
  liveDivider: { width: 1, backgroundColor: colors.borderSoft },
  liveTitle: { ...type.label, color: colors.goldSoft, marginBottom: 2 },
  liveText: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 13.5, marginBottom: 1 },
  liveWarning: { ...type.small, color: colors.warning, marginTop: spacing.xs },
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
  playedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(7,16,11,0.35)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  playedText: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 11.5, marginLeft: 4 },
  statControls: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' },
  stepperWrap: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexBasis: 130, backgroundColor: 'rgba(7,16,11,0.35)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, paddingHorizontal: spacing.xs, paddingVertical: 5 },
  stepperLabel: { flex: 1, fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12, color: colors.muted },
  stepperBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { fontFamily: font.displayBold, fontSize: 17, color: colors.text, minWidth: 28, textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
});
