import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  BrandHeader,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Notice,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SectionTitle,
  SkeletonCards,
} from '@/components/ui';
import { Countdown } from '@/components/Countdown';
import { Pitch } from '@/components/Pitch';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { suggestSquadPlayers, validateSquadSelection } from '@/lib/fantasy';
import {
  POSITION_LABELS,
  POSITION_ORDER,
  formatDateTimeTR,
  formatDeadlineTR,
  formatPoints,
  formatTimeTR,
  matchStatusLabel,
  matchStatusTone,
  positionLabel,
  teamStatusLabel,
  trLower,
} from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyPick, FantasyTeam, HomeDashboard, Match, Player, PlayerMatchFantasyRow, PlayerSeasonStat, Position, TeamStatus } from '@/lib/types';

interface PlayerFormSummary {
  matchesPlayed: number;
  avgPoints: number;
  recentAvg: number | null;
  goals: number;
  assists: number;
}

interface TeamData {
  match: Match | null;
  players: Player[];
  team: FantasyTeam | null;
  picks: FantasyPick[];
  serverTime: string;
  formByPlayer: Record<string, PlayerFormSummary>;
  pointsByPlayer: Record<string, number>;
}

function draftStorageKey(matchId: string, userId: string): string {
  return `baklava:squad-draft:${matchId}:${userId}`;
}

async function loadTeamData(): Promise<TeamData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const dashboardResult = await supabase.rpc('get_home_dashboard');
  if (dashboardResult.error) throw dashboardResult.error;
  const dashboard = dashboardResult.data as HomeDashboard;
  const currentId = dashboard.current_match?.id;
  if (!currentId) {
    return { match: null, players: [], team: null, picks: [], serverTime: dashboard.server_time, formByPlayer: {}, pointsByPlayer: {} };
  }

  const [matchResult, playersResult, teamResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').eq('id', currentId).single(),
    supabase.from('players').select('*').eq('is_active', true),
    supabase.from('fantasy_teams').select('*').eq('match_id', currentId).eq('user_id', dashboard.profile.id).maybeSingle(),
  ]);
  if (matchResult.error) throw matchResult.error;
  if (playersResult.error) throw playersResult.error;
  if (teamResult.error) throw teamResult.error;

  const match = matchResult.data as Match;
  match.match_teams = [...(match.match_teams ?? [])].sort((a, b) => (a.side === 'A' ? -1 : 1) - (b.side === 'A' ? -1 : 1));
  const players = ([...(playersResult.data ?? [])] as Player[]).sort(
    (a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position] || (a.jersey_number ?? 99) - (b.jersey_number ?? 99),
  );
  const team = (teamResult.data as FantasyTeam | null) ?? null;
  let picks: FantasyPick[] = [];
  if (team) {
    const picksResult = await supabase.from('fantasy_picks').select('*').eq('fantasy_team_id', team.id).order('pick_order');
    if (picksResult.error) throw picksResult.error;
    picks = (picksResult.data ?? []) as FantasyPick[];
  }

  const formByPlayer: Record<string, PlayerFormSummary> = {};
  const [statsResult, historyResult] = await Promise.all([
    supabase.from('v_player_season_stats').select('*').eq('season_id', match.season_id),
    supabase.from('v_player_match_fantasy').select('*').eq('season_id', match.season_id).order('match_date', { ascending: false }),
  ]);
  if (statsResult.error) throw statsResult.error;
  if (historyResult.error) throw historyResult.error;
  for (const stat of (statsResult.data ?? []) as PlayerSeasonStat[]) {
    formByPlayer[stat.player_id] = {
      matchesPlayed: stat.matches_played,
      avgPoints: Number(stat.avg_fantasy_points ?? 0),
      recentAvg: null,
      goals: stat.goals,
      assists: stat.assists,
    };
  }
  const recentByPlayer: Record<string, number[]> = {};
  for (const row of (historyResult.data ?? []) as PlayerMatchFantasyRow[]) {
    if (!row.participated) continue;
    const list = recentByPlayer[row.player_id] ?? [];
    if (list.length < 3) {
      list.push(Number(row.base_points ?? 0));
      recentByPlayer[row.player_id] = list;
    }
  }
  for (const [playerId, values] of Object.entries(recentByPlayer)) {
    const avg = values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    formByPlayer[playerId] = {
      ...(formByPlayer[playerId] ?? { matchesPlayed: values.length, avgPoints: avg ?? 0, goals: 0, assists: 0 }),
      recentAvg: avg,
    };
  }

  const pointsByPlayer: Record<string, number> = {};
  if (match.status === 'completed' && team && picks.length > 0) {
    const calcResult = await supabase
      .from('fantasy_score_calculations')
      .select('id')
      .eq('match_id', currentId)
      .eq('status', 'published')
      .maybeSingle();
    if (calcResult.error) throw calcResult.error;
    if (calcResult.data?.id) {
      const scoresResult = await supabase
        .from('fantasy_player_scores')
        .select('player_id, final_points')
        .eq('calculation_id', calcResult.data.id)
        .eq('user_id', dashboard.profile.id);
      if (scoresResult.error) throw scoresResult.error;
      for (const score of scoresResult.data ?? []) {
        pointsByPlayer[score.player_id as string] = Number(score.final_points ?? 0);
      }
    }
  }

  return { match, players, team, picks, serverTime: dashboard.server_time, formByPlayer, pointsByPlayer };
}

function PoolPlayerCard({
  player,
  form,
  selected,
  isCaptain,
  selectionFull,
  canEdit,
  onToggle,
  onCaptain,
  onOpen,
}: {
  player: Player;
  form?: PlayerFormSummary;
  selected: boolean;
  isCaptain: boolean;
  selectionFull: boolean;
  canEdit: boolean;
  onToggle: () => void;
  onCaptain: () => void;
  onOpen: () => void;
}) {
  return (
    <Card padding={12} style={styles.poolCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${player.full_name} profilini aç`}>
          <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={46} />
        </Pressable>
        <Pressable onPress={onOpen} style={{ flex: 1, marginLeft: spacing.sm }} accessibilityRole="button" accessibilityLabel={`${player.full_name} profilini aç`}>
          <Text style={[type.h3, { fontSize: 14.5 }]} numberOfLines={1}>{player.full_name}</Text>
          <Text style={type.small}>
            {player.jersey_number ? `#${player.jersey_number} · ` : ''}{positionLabel(player.position)}
          </Text>
        </Pressable>
        {canEdit ? (
          selected ? (
            <Button title="Çıkar" icon="close" variant="danger" size="sm" fullWidth={false} onPress={onToggle} />
          ) : (
            <Button title="Seç" icon="add" variant="goldOutline" size="sm" fullWidth={false} disabled={selectionFull} onPress={onToggle} />
          )
        ) : (
          <Badge label={selected ? 'Kadroda' : positionLabel(player.position)} tone={selected ? 'green' : 'muted'} />
        )}
      </View>
      {form ? (
        <View style={styles.formRow}>
          <Ionicons name="stats-chart-outline" size={12} color={colors.goldSoft} />
          <Text style={styles.formText}>
            Ort. {formatPoints(form.avgPoints)} puan · Son 3: {form.recentAvg === null ? '—' : formatPoints(form.recentAvg)} · {form.goals} gol · {form.assists} asist
          </Text>
        </View>
      ) : null}
      {canEdit && selected ? (
        <View style={styles.poolSelectedRow}>
          <Button
            title={isCaptain ? 'Kaptan ✓' : 'Kaptan Yap'}
            icon="star"
            variant={isCaptain ? 'primary' : 'secondary'}
            size="sm"
            fullWidth={false}
            onPress={onCaptain}
          />
          <Text style={styles.poolHint}>
            {isCaptain ? 'Kaptanın puanı 1,5 katına çıkar.' : selectionFull ? 'Kadro tamam. Kaptanını seç.' : 'İstersen kaptan yapabilirsin.'}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export default function TeamScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<TeamData>(
    profile?.id ? `team:${profile.id}` : null,
    loadTeamData,
    { enabled: Boolean(profile?.id) },
  );

  const [selected, setSelected] = useState<string[]>([]);
  const [captainId, setCaptainId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  const [autoSaving, setAutoSaving] = useState(false);
  const [autoStatus, setAutoStatus] = useState<TeamStatus | null>(null);
  const [autoSaveError, setAutoSaveError] = useState<string | null>(null);
  const [autoSavedAt, setAutoSavedAt] = useState<number | null>(null);
  const [autoSaveTick, setAutoSaveTick] = useState(0);
  const autoSavingRef = useRef(false);
  const autoSavePromiseRef = useRef<Promise<void> | null>(null);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<Position | 'ALL'>('ALL');

  const match = data?.match ?? null;
  const team = data?.team ?? null;
  const teamStatus: TeamStatus = autoStatus ?? team?.status ?? 'none';
  const canEdit = match?.status === 'scheduled';
  const formByPlayer = data?.formByPlayer ?? {};

  const matchId = match?.id ?? null;
  const picksSignature = data ? `${data.picks.map((pick) => `${pick.player_id}:${pick.is_captain ? '1' : '0'}`).join('|')}|${data.team?.status ?? 'none'}` : '';
  const selectionRef = useRef({ ids: selected, captainId });
  selectionRef.current = { ids: selected, captainId };

  useEffect(() => {
    if (!data?.match) return;
    let cancelled = false;
    const sortedPicks = [...data.picks].sort((a, b) => a.pick_order - b.pick_order);
    const serverSelected = sortedPicks.map((pick) => pick.player_id);
    const serverCaptain = sortedPicks.find((pick) => pick.is_captain)?.player_id ?? null;

    const apply = async () => {
      let nextSelected = serverSelected;
      let nextCaptain = serverCaptain;
      let nextDirty = false;
      if (canEdit && profile?.id) {
        const key = draftStorageKey(data.match!.id, profile.id);
        try {
          const raw = await AsyncStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw) as { matchId?: string; selected?: unknown; captainId?: unknown };
            const validIds = new Set((data.players ?? []).map((player) => player.id));
            if (parsed.matchId === data.match!.id && Array.isArray(parsed.selected)) {
              const restored = parsed.selected.filter((id): id is string => typeof id === 'string' && validIds.has(id)).slice(0, 7);
              const restoredCaptain = typeof parsed.captainId === 'string' && restored.includes(parsed.captainId) ? parsed.captainId : null;
              const same = restored.length === serverSelected.length && restored.every((id, index) => id === serverSelected[index]) && restoredCaptain === serverCaptain;
              if (same) {
                await AsyncStorage.removeItem(key).catch(() => undefined);
              } else {
                nextSelected = restored;
                nextCaptain = restoredCaptain;
                nextDirty = true;
              }
            }
          }
        } catch {
          // bozuk yerel taslak yok sayılır
        }
      }
      if (cancelled) return;
      setSelected(nextSelected);
      setCaptainId(nextCaptain);
      setDirty(nextDirty);
      setAutoStatus(null);
      setAutoSaveError(null);
    };
    apply();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, picksSignature, canEdit, profile?.id]);

  useEffect(() => {
    if (!dirty || !matchId || !profile?.id) return;
    AsyncStorage.setItem(
      draftStorageKey(matchId, profile.id),
      JSON.stringify({ matchId, selected, captainId, savedAt: Date.now() }),
    ).catch(() => undefined);
  }, [dirty, selected, captainId, matchId, profile?.id]);

  // Auto-save picks after a short pause; the local draft stays until the server confirms.
  useEffect(() => {
    if (!canEdit || !dirty || !match || !profile?.id || saving !== null || autoSavingRef.current) return;
    if (selected.length === 0 || selected.length > 7) return;
    const ids = selected;
    const cap = captainId;
    const matchKey = match.id;
    const userId = profile.id;
    const timer = setTimeout(() => {
      const run = async () => {
        autoSavingRef.current = true;
        setAutoSaving(true);
        try {
          const { data: autoData, error: autoError } = await supabase.rpc('autosave_fantasy_team', {
            p_match_id: matchKey,
            p_player_ids: ids,
            p_captain_id: cap,
          });
          if (autoError) {
            setAutoSaveError(
              isNetworkError(autoError)
                ? 'Çevrimdışısın. Seçimler bu cihazda saklandı; bağlantı gelince otomatik kaydedilecek.'
                : getErrorMessage(autoError, 'Otomatik kayıt yapılamadı.'),
            );
            return;
          }
          await AsyncStorage.removeItem(draftStorageKey(matchKey, userId)).catch(() => undefined);
          const savedStatus = (autoData as { status?: string } | null)?.status;
          if (savedStatus === 'submitted' || savedStatus === 'draft') setAutoStatus(savedStatus);
          const current = selectionRef.current;
          if (current.ids.join('|') === ids.join('|') && current.captainId === cap) {
            setDirty(false);
          } else {
            setAutoSaveTick((tick) => tick + 1);
          }
          setAutoSaveError(null);
          setAutoSavedAt(Date.now());
        } catch (err) {
          setAutoSaveError(getErrorMessage(err, 'Otomatik kayıt yapılamadı.'));
        } finally {
          autoSavingRef.current = false;
          setAutoSaving(false);
          autoSavePromiseRef.current = null;
        }
      };
      autoSavePromiseRef.current = run();
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, dirty, match?.id, selected, captainId, saving, profile?.id, autoSaveTick]);

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const selectedPlayers = useMemo(
    () => selected.map((id) => playersById[id]).filter((player): player is Player => Boolean(player)),
    [selected, playersById],
  );

  const captainPlayer = captainId ? playersById[captainId] : null;

  const filteredPlayers = useMemo(() => {
    const needle = trLower(search.trim());
    return (data?.players ?? []).filter((player) => {
      if (positionFilter !== 'ALL' && player.position !== positionFilter) return false;
      if (!needle) return true;
      return trLower(`${player.full_name} ${player.short_name ?? ''} ${player.jersey_number ?? ''}`).includes(needle);
    });
  }, [data?.players, search, positionFilter]);

  const validPlayerIds = useMemo(() => (data?.players ?? []).map((player) => player.id), [data?.players]);
  const suggestionScore = useMemo(() => {
    const map: Record<string, number> = {};
    for (const player of data?.players ?? []) {
      const form = formByPlayer[player.id];
      map[player.id] = form ? (form.recentAvg ?? form.avgPoints) : 0;
    }
    return map;
  }, [data?.players, formByPlayer]);
  const suggestedPlayers = useMemo(
    () => (canEdit ? suggestSquadPlayers(data?.players ?? [], selected, suggestionScore) : []),
    [canEdit, data?.players, selected, suggestionScore],
  );
  const squadComplete = selected.length === 7 && selectedPlayers.length === 7 && Boolean(captainId);
  const submitValidation = validateSquadSelection({ playerIds: selected, captainId, submit: true, validPlayerIds });
  const lookup = match?.match_teams ?? [];
  const teamA = lookup.find((item) => item.side === 'A');
  const teamB = lookup.find((item) => item.side === 'B');
  const headerTitle = 'Takımım';
  const headerSubtitle = match ? `${match.week_number}. Hafta · ${teamA?.name ?? 'Takım A'} - ${teamB?.name ?? 'Takım B'}` : 'Fantasy kadron';

  const header = (
    <BrandHeader
      title={headerTitle}
      subtitle={headerSubtitle}
      right={<IconButton icon="help-circle-outline" label="Yardım" onPress={() => router.push('/yardim')} />}
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <SkeletonCards count={4} />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Kadro bilgileri yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (!match) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="calendar-outline"
          title="Henüz maç oluşturulmadı"
          message="Yönetici yeni haftanın maçını oluşturduğunda kadronu buradan kurabilirsin."
        />
      </Screen>
    );
  }

  const removePlayer = (playerId: string) => {
    if (!canEdit) return;
    setSelected((prev) => prev.filter((id) => id !== playerId));
    if (captainId === playerId) setCaptainId(null);
    setDirty(true);
  };

  const togglePlayer = (playerId: string) => {
    if (!canEdit) return;
    if (selected.includes(playerId)) {
      removePlayer(playerId);
      return;
    }
    if (selected.length >= 7) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      Alert.alert('Kadro Dolu', 'Kadroya en fazla 7 futbolcu seçebilirsin. Yeni bir futbolcu eklemek için önce kadrodan birini çıkar.');
      return;
    }
    setSelected((prev) => [...prev, playerId]);
    setDirty(true);
  };

  const makeCaptain = (playerId: string) => {
    if (!canEdit) return;
    if (!selected.includes(playerId)) return;
    setCaptainId(playerId);
    setDirty(true);
    Haptics.selectionAsync().catch(() => undefined);
  };

  const performSave = async (submit: boolean) => {
    const validation = validateSquadSelection({ playerIds: selected, captainId, submit, validPlayerIds });
    if (!validation.valid) {
      Alert.alert('Kadro Kontrolü', validation.errors.join('\n'));
      return;
    }
    setSaving(submit ? 'submit' : 'draft');
    try {
      // Wait for an in-flight autosave so it cannot overwrite this explicit save.
      if (autoSavePromiseRef.current) {
        await autoSavePromiseRef.current.catch(() => undefined);
      }
      const { error: saveError } = await supabase.rpc('save_fantasy_team', {
        p_match_id: match.id,
        p_player_ids: selected,
        p_captain_id: captainId,
        p_submit: submit,
      });
      if (saveError) throw saveError;
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (profile?.id) await AsyncStorage.removeItem(draftStorageKey(match.id, profile.id)).catch(() => undefined);
      setDirty(false);
      setAutoStatus(null);
      setAutoSaveError(null);
      setAutoSavedAt(null);
      await refresh();
      if (submit) {
        Alert.alert('Kadron Tamamlandı', 'Kadron kaydedildi. Kadro kilidine kadar değişiklik yapabilirsin. Kilitlendiğinde rakiplerinin kadroları görünür olacak.');
      } else {
        Alert.alert('Taslak Kaydedildi', 'Kadron taslak olarak kaydedildi. Tamamlamak için 7 futbolcu ve bir kaptan seçmeyi unutma.');
      }
    } catch (saveError) {
      if (isNetworkError(saveError)) {
        Alert.alert('Çevrimdışısın', 'Kadronu kaydetmek için internet bağlantısı gerekli. Seçimlerin bu cihazda saklandı.');
        return;
      }
      const message = getErrorMessage(saveError, 'Kadro kaydedilemedi. Lütfen tekrar deneyin.');
      Alert.alert('Kaydedilemedi', message);
      if (/kilit|süre/i.test(message)) refresh().catch(() => undefined);
    } finally {
      setSaving(null);
    }
  };

  const autoCompleteSquad = () => {
    if (!canEdit) return;
    if (selected.length >= 7) {
      if (!captainId) {
        const best = [...selected].sort((a, b) => (suggestionScore[b] ?? 0) - (suggestionScore[a] ?? 0))[0];
        if (best) makeCaptain(best);
      }
      return;
    }
    const additions = suggestSquadPlayers(data?.players ?? [], selected, suggestionScore);
    if (additions.length === 0) {
      Alert.alert('Oyuncu Bulunamadı', 'Otomatik tamamlama için uygun oyuncu bulunamadı.');
      return;
    }
    const nextIds = [...selected, ...additions.map((player) => player.id)].slice(0, 7);
    setSelected(nextIds);
    if (!captainId) {
      const best = [...nextIds].sort((a, b) => (suggestionScore[b] ?? 0) - (suggestionScore[a] ?? 0))[0];
      if (best) setCaptainId(best);
    }
    setDirty(true);
    Haptics.selectionAsync().catch(() => undefined);
  };

  const confirmSubmit = () => {
    if (!submitValidation.valid) {
      Alert.alert('Kadro Kontrolü', submitValidation.errors.join('\n'));
      return;
    }
    Alert.alert(
      'Kadroyu Tamamla',
      'Kadronu tamamlamak istediğine emin misin? Kadro kilidine kadar değişiklik yapabilirsin. Kilitlendiğinde kadron değiştirilemez.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Tamamla', onPress: () => performSave(true) },
      ],
    );
  };

  const selectionHint =
    selected.length < 7
      ? `${selected.length}/7 futbolcu seçildi. ${7 - selected.length} oyuncu daha ekle.`
      : !captainId
        ? 'Tam 7 oyuncu seçtin. Şimdi kaptanını belirle.'
        : 'Kadron hazır. Tamamlayabilir veya taslak olarak kaydedebilirsin.';

  const draftDisabled = saving !== null || !dirty || selected.length === 0;
  const submitDisabled = saving !== null || (!dirty && teamStatus === 'submitted');
  const revealed = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled'].includes(match.status);

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor; çevrimdışıyken kadro kaydedilemez.`} /> : null}

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Badge label={`${match.week_number}. Hafta`} tone="gold" icon="calendar-outline" />
            <View style={{ flex: 1 }} />
            <Badge label={matchStatusLabel(match.status)} tone={matchStatusTone(match.status)} />
          </View>
          <Text style={styles.matchTitle} numberOfLines={2}>{teamA?.name ?? 'Takım A'} - {teamB?.name ?? 'Takım B'}</Text>
          <Text style={styles.matchDate}>{formatDateTimeTR(match.match_date)}</Text>

          {canEdit ? (
            <>
              <View style={styles.divider} />
              <Text style={type.label}>KADRO KİLİDİNE KALAN SÜRE</Text>
              <View style={{ marginTop: spacing.xs }}>
                <Countdown deadline={match.roster_deadline} serverTimeIso={data.serverTime} onExpire={() => refresh().catch(() => undefined)} />
              </View>
              <View style={styles.deadlineRow}>
                <Ionicons name="lock-closed-outline" size={13} color={colors.muted} />
                <Text style={styles.deadlineText}>{formatDeadlineTR(match.roster_deadline)}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, gap: spacing.xs, flexWrap: 'wrap' }}>
                <Badge
                  label={autoSaving ? 'Otomatik kaydediliyor...' : dirty ? 'Kaydedilmemiş Değişiklik' : teamStatusLabel(teamStatus)}
                  tone={autoSaving ? 'info' : dirty ? 'warning' : teamStatus === 'submitted' ? 'green' : teamStatus === 'draft' ? 'warning' : 'muted'}
                />
                <Text style={type.small}>{selected.length}/7 seçili</Text>
                {!dirty && autoSavedAt ? (
                  <Text style={[type.small, { color: colors.green }]}>Otomatik kayıt: {formatTimeTR(new Date(autoSavedAt).toISOString())}</Text>
                ) : null}
              </View>
            </>
          ) : (
            <>
              <View style={styles.divider} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                <Badge label={teamStatusLabel(teamStatus)} tone={teamStatus === 'locked' ? 'green' : teamStatus === 'incomplete' ? 'danger' : 'muted'} />
                <Text style={type.small}>{selected.length}/7 futbolcu</Text>
              </View>
              {team?.locked_at ? <Text style={[type.small, { marginTop: spacing.xs }]}>Kilitlenme: {formatDateTimeTR(team.locked_at)}</Text> : null}
            </>
          )}
        </Card>

        {!canEdit ? (
          <>
            {teamStatus === 'incomplete' ? (
              <Notice
                tone="danger"
                icon="alert-circle-outline"
                title="Kadron eksik kaldı"
                message="Kadron 7 futbolcu ve 1 kaptan tamamlanmadan kilitlendi. Bu hafta için fantasy puanı kazanamazsın. Eksik kadrolar otomatik tamamlanmaz."
              />
            ) : revealed ? (
              <Notice
                tone="info"
                icon="lock-closed-outline"
                title="Kadrolar kilitlendi"
                message="Kadron kilitlendi ve değiştirilemez. Artık rakiplerinin seçimlerini görebilirsin."
              />
            ) : (
              <Notice
                tone="warning"
                icon="information-circle-outline"
                message={
                  match.status === 'cancelled'
                    ? 'Bu maç iptal edildi. Bu hafta için puan verilmeyecek.'
                    : match.status === 'postponed'
                      ? 'Bu maç ertelendi. Yeni maç bilgisi açıklandığında güncellenecek.'
                      : 'Kadro penceresi şu anda kapalı.'
                }
              />
            )}
            <View style={styles.actionRow}>
              {revealed ? (
                <Button
                  title="Tüm Kadroları Gör"
                  icon="people-outline"
                  onPress={() => router.push({ pathname: '/kadrolar', params: { matchId: match.id } })}
                  style={{ flex: 1 }}
                />
              ) : null}
              {match.status === 'completed' && team ? (
                <Button
                  title="Puan Detayım"
                  icon="receipt-outline"
                  variant={revealed ? 'secondary' : 'primary'}
                  onPress={() => router.push({ pathname: '/puan-detayi', params: { matchId: match.id } })}
                  style={{ flex: 1 }}
                />
              ) : null}
            </View>
          </>
        ) : dirty ? (
          <Notice
            tone={autoSaveError ? 'warning' : 'info'}
            icon={autoSaving ? 'cloud-upload-outline' : autoSaveError ? 'cloud-offline-outline' : 'save-outline'}
            title={autoSaving ? 'Otomatik kaydediliyor...' : autoSaveError ? 'Otomatik kayıt bekliyor' : 'Değişiklikler otomatik kaydedilecek'}
            message={
              autoSaveError ??
              'Seçimlerin bu cihazda saklanıyor. Kısa süre sonra otomatik kaydedilir; yine de Kadroyu Tamamla ile onaylamayı unutma.'
            }
          />
        ) : teamStatus === 'submitted' ? (
          <Notice
            tone="green"
            icon="checkmark-circle-outline"
            title="Kadron tamamlandı"
            message="Kadron kayıtlı. Kilit saatine kadar futbolcu ve kaptan değişikliklerini kaydedebilirsin."
          />
        ) : null}

        <SectionTitle
          title="Futbol Sahası"
          subtitle="7 futbolcu seç, birini kaptan yap. Mevkiler yalnızca görsel düzen içindir; seçim kısıtı yoktur."
        />
        <Pitch
          players={selectedPlayers}
          captainId={captainId}
          editable={canEdit}
          onRemove={removePlayer}
          onCaptain={makeCaptain}
          onOpen={(playerId) => router.push({ pathname: '/oyuncular/[id]', params: { id: playerId } })}
          celebrate={squadComplete && canEdit}
          scores={match.status === 'completed' ? data.pointsByPlayer : undefined}
          emptyMessage="Aşağıdaki havuzdan 7 futbolcu seçerek takımını kur."
        />

        {squadComplete && canEdit ? (
          <View style={styles.readyBanner}>
            <Ionicons name="checkmark-circle" size={22} color={colors.green} />
            <View style={{ flex: 1, marginLeft: spacing.xs }}>
              <Text style={[type.h3, { color: colors.green }]}>Kadron hazır</Text>
              <Text style={type.small}>7 futbolcu ve kaptan seçildi. Kadronu tamamlayabilir veya taslak olarak kaydedebilirsin.</Text>
            </View>
          </View>
        ) : null}

        {canEdit ? (
          <>
            <Card style={{ marginTop: spacing.md, marginBottom: spacing.sm }} padding={12}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={styles.captainIcon}>
                  <Ionicons name="star" size={18} color={colors.gold} />
                </View>
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={type.label}>KAPTANIN</Text>
                  <Text style={type.h3}>{captainPlayer ? captainPlayer.full_name : 'Henüz kaptan seçilmedi'}</Text>
                  <Text style={type.small}>
                    {captainPlayer ? 'Kaptanın temel puanı 1,5 ile çarpılır.' : 'Sahadaki K düğmesine veya oyuncu kartındaki Kaptan Yap düğmesine dokun.'}
                  </Text>
                </View>
              </View>
            </Card>
            <Text style={[type.small, { marginBottom: spacing.sm, textAlign: 'center' }]}>{selectionHint}</Text>
            <Button
              title="Kadroyu Tamamla"
              icon="checkmark-done-outline"
              onPress={confirmSubmit}
              loading={saving === 'submit'}
              disabled={submitDisabled}
            />
            <Button
              title="Taslağı Kaydet"
              icon="save-outline"
              variant="secondary"
              onPress={() => performSave(false)}
              loading={saving === 'draft'}
              disabled={draftDisabled}
              style={{ marginTop: spacing.xs }}
            />
            <Text style={styles.saveNote}>
Resmi kadroların açıklanmasını beklemeden 26 aktif oyuncu arasından 7 futbolcu ve 1 kaptan seç. Kadronu Perşembe 15.00'a kadar değiştirebilir, bu süre dolmadan onaylayabilirsin. Tamamlanmayan kadrolar için puan verilmez.
            </Text>

            {selected.length < 7 || !captainId ? (
              <>
                <SectionTitle
                  title="Önerilen Oyuncular"
                  subtitle="Eksik mevkilere göre formu yüksek oyuncular"
                  actionLabel={selected.length < 7 ? 'Otomatik Tamamla' : 'Kaptanı Otomatik Seç'}
                  onAction={autoCompleteSquad}
                  style={{ marginTop: spacing.lg }}
                />
                {selected.length < 7 ? (
                  suggestedPlayers.length === 0 ? (
                    <Text style={[type.small, { marginBottom: spacing.xs }]}>Uygun öneri bulunamadı.</Text>
                  ) : (
                    suggestedPlayers.map((player) => {
                      const form = formByPlayer[player.id];
                      return (
                        <Card key={player.id} padding={12} style={{ marginBottom: spacing.xs }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={40} />
                            <View style={{ flex: 1, marginLeft: spacing.sm }}>
                              <Text style={[type.h3, { fontSize: 14.5 }]} numberOfLines={1}>{player.full_name}</Text>
                              <Text style={type.small} numberOfLines={2}>
                                {positionLabel(player.position)}
                                {form ? ` · Ort. ${formatPoints(form.avgPoints)} puan · Son 3: ${form.recentAvg === null ? '—' : formatPoints(form.recentAvg)} · ${form.goals} gol · ${form.assists} asist` : ''}
                              </Text>
                            </View>
                            <Button title="Ekle" icon="add" variant="goldOutline" size="sm" fullWidth={false} onPress={() => togglePlayer(player.id)} />
                          </View>
                        </Card>
                      );
                    })
                  )
                ) : (
                  <Text style={[type.small, { marginBottom: spacing.xs }]}>Tam 7 oyuncu seçtin. Kaptanını otomatik seçmek için yukarıdaki düğmeye dokun.</Text>
                )}
              </>
            ) : null}

            <SectionTitle
              title="Oyuncu Havuzu"
              subtitle={`${filteredPlayers.length} futbolcu listeleniyor · ${selected.length}/7 seçili`}
              style={{ marginTop: spacing.lg }}
            />
            <Input
              value={search}
              onChangeText={setSearch}
              placeholder="Oyuncu ara..."
              icon="search-outline"
              autoCapitalize="none"
            />
            <View style={styles.filterRow}>
              <Chip label="Tümü" selected={positionFilter === 'ALL'} onPress={() => setPositionFilter('ALL')} />
              {(Object.keys(POSITION_LABELS) as Position[]).map((position) => (
                <Chip
                  key={position}
                  label={POSITION_LABELS[position]}
                  selected={positionFilter === position}
                  onPress={() => setPositionFilter(position)}
                />
              ))}
            </View>

            {filteredPlayers.length === 0 ? (
              <EmptyState
                icon="search-outline"
                title="Oyuncu bulunamadı"
                message="Arama kelimesini veya mevki filtresini değiştirerek tekrar dene."
              />
            ) : (
              filteredPlayers.map((player) => (
                <PoolPlayerCard
                  key={player.id}
                  player={player}
                  form={formByPlayer[player.id]}
                  selected={selected.includes(player.id)}
                  isCaptain={captainId === player.id}
                  selectionFull={selected.length >= 7}
                  canEdit={canEdit}
                  onToggle={() => togglePlayer(player.id)}
                  onCaptain={() => makeCaptain(player.id)}
                  onOpen={() => router.push({ pathname: '/oyuncular/[id]', params: { id: player.id } })}
                />
              ))
            )}
          </>
        ) : (
          <View style={{ marginTop: spacing.md }}>
            {match.status === 'completed' && team && captainPlayer ? (
              <Text style={[type.small, { textAlign: 'center' }]}>
                Kaptanın: <Text style={{ color: colors.gold, fontWeight: '700' }}>{captainPlayer.full_name}</Text>
              </Text>
            ) : null}
            <Button
              title="Oyuncu İstatistiklerini Gör"
              icon="stats-chart-outline"
              variant="secondary"
              onPress={() => router.push('/oyuncular')}
              style={{ marginTop: spacing.xs }}
            />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchTitle: { ...type.h2, marginTop: spacing.sm },
  matchDate: { ...type.small, marginTop: 3 },
  divider: { height: 1, backgroundColor: colors.borderSoft, marginVertical: spacing.sm },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: spacing.xs },
  deadlineText: { ...type.small, flex: 1 },
  actionRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  captainIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveNote: { ...type.small, textAlign: 'center', marginTop: spacing.sm, lineHeight: 18 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
  poolCard: { marginBottom: spacing.xs },
  poolSelectedRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.borderSoft, gap: spacing.xs },
  poolHint: { ...type.small, flex: 1, fontSize: 12.5 },
  formRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 5 },
  formText: { ...type.small, flex: 1, fontSize: 12, lineHeight: 16 },
  readyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.greenBg,
    borderWidth: 1,
    borderColor: 'rgba(57,216,120,0.35)',
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.md,
  },
});
