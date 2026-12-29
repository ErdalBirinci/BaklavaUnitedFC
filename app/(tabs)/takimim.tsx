import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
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
  LoadingState,
  Notice,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SectionTitle,
} from '@/components/ui';
import { Countdown } from '@/components/Countdown';
import { Pitch } from '@/components/Pitch';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { validateSquadSelection } from '@/lib/fantasy';
import {
  POSITION_LABELS,
  POSITION_ORDER,
  formatDateTimeTR,
  formatDeadlineTR,
  formatPoints,
  matchStatusLabel,
  matchStatusTone,
  positionLabel,
  teamStatusLabel,
  trLower,
} from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyPick, FantasyTeam, HomeDashboard, Match, Player, Position, TeamStatus } from '@/lib/types';

interface TeamData {
  match: Match | null;
  players: Player[];
  team: FantasyTeam | null;
  picks: FantasyPick[];
  serverTime: string;
}

async function loadTeamData(): Promise<TeamData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const dashboardResult = await supabase.rpc('get_home_dashboard');
  if (dashboardResult.error) throw dashboardResult.error;
  const dashboard = dashboardResult.data as HomeDashboard;
  const currentId = dashboard.current_match?.id;
  if (!currentId) {
    return { match: null, players: [], team: null, picks: [], serverTime: dashboard.server_time };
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
  return { match, players, team, picks, serverTime: dashboard.server_time };
}

function PoolPlayerCard({
  player,
  selected,
  isCaptain,
  selectionFull,
  canEdit,
  onToggle,
  onCaptain,
  onOpen,
}: {
  player: Player;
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
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<Position | 'ALL'>('ALL');

  const match = data?.match ?? null;
  const team = data?.team ?? null;
  const teamStatus: TeamStatus = team?.status ?? 'none';
  const canEdit = match?.status === 'scheduled';

  const matchId = match?.id ?? null;
  const picksSignature = data ? `${data.picks.map((pick) => `${pick.player_id}:${pick.is_captain ? '1' : '0'}`).join('|')}|${data.team?.status ?? 'none'}` : '';

  useEffect(() => {
    if (!data?.match) return;
    const sortedPicks = [...data.picks].sort((a, b) => a.pick_order - b.pick_order);
    setSelected(sortedPicks.map((pick) => pick.player_id));
    setCaptainId(sortedPicks.find((pick) => pick.is_captain)?.player_id ?? null);
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, picksSignature]);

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
        <LoadingState message="Kadro ekranı hazırlanıyor..." />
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
      const { error: saveError } = await supabase.rpc('save_fantasy_team', {
        p_match_id: match.id,
        p_player_ids: selected,
        p_captain_id: captainId,
        p_submit: submit,
      });
      if (saveError) throw saveError;
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setDirty(false);
      await refresh();
      if (submit) {
        Alert.alert('Kadron Tamamlandı', 'Kadron kaydedildi. Kadro kilidine kadar değişiklik yapabilirsin. Kilitlendiğinde rakiplerinin kadroları görünür olacak.');
      } else {
        Alert.alert('Taslak Kaydedildi', 'Kadron taslak olarak kaydedildi. Tamamlamak için 7 futbolcu ve bir kaptan seçmeyi unutma.');
      }
    } catch (saveError) {
      const message = getErrorMessage(saveError, 'Kadro kaydedilemedi. Lütfen tekrar deneyin.');
      Alert.alert('Kaydedilemedi', message);
      if (/kilit|süre/i.test(message)) refresh().catch(() => undefined);
    } finally {
      setSaving(null);
    }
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
  const submitDisabled = saving !== null || !submitValidation.valid || (!dirty && teamStatus === 'submitted');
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
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, gap: spacing.xs }}>
                <Badge
                  label={dirty ? 'Kaydedilmemiş Değişiklik' : teamStatusLabel(teamStatus)}
                  tone={dirty ? 'warning' : teamStatus === 'submitted' ? 'green' : teamStatus === 'draft' ? 'warning' : 'muted'}
                />
                <Text style={type.small}>{selected.length}/7 seçili</Text>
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
            tone="warning"
            icon="save-outline"
            title="Kaydedilmemiş değişiklikler var"
            message="Değişikliklerin sunucuya kaydedilmedi. Kadronu tamamlamayı veya taslak olarak kaydetmeyi unutma."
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
        />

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
  poolHint: { ...type.small, flex: 1, fontSize: 11.5 },
});
