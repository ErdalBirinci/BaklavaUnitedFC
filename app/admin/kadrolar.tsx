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
  PillTabs,
  Screen,
  StackHeader,
  StatTile,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { formatDeadlineTR } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyPick, FantasyTeam, Match, Player, Profile } from '@/lib/types';
import { formatDateTR, matchStatusLabel, matchStatusTone, positionLabel, teamStatusLabel, teamStatusTone } from '@/lib/format';

interface FantasyAdminData {
  matches: Match[];
  teams: FantasyTeam[];
  picks: FantasyPick[];
  profiles: Profile[];
  players: Player[];
}

async function loadFantasyAdmin(): Promise<FantasyAdminData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, teamsRes, picksRes, profilesRes, playersRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('fantasy_teams').select('*'),
    supabase.from('fantasy_picks').select('*'),
    supabase.from('profiles').select('*').not('league_id', 'is', null),
    supabase.from('players').select('*'),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  if (teamsRes.error) throw teamsRes.error;
  if (picksRes.error) throw picksRes.error;
  if (profilesRes.error) throw profilesRes.error;
  if (playersRes.error) throw playersRes.error;
  return {
    matches: (matchesRes.data ?? []) as Match[],
    teams: (teamsRes.data ?? []) as FantasyTeam[],
    picks: (picksRes.data ?? []) as FantasyPick[],
    profiles: (profilesRes.data ?? []) as Profile[],
    players: (playersRes.data ?? []) as Player[],
  };
}

type FilterKey = 'all' | 'complete' | 'missing';

export default function AdminFantasyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<FantasyAdminData>('admin-fantasy', loadFantasyAdmin);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    const open = data.matches.find((match) => ['pending_approval', 'rosters_locked', 'in_progress', 'stats_pending', 'scheduled'].includes(match.status));
    setSelectedId((open ?? data.matches[0]).id);
  }, [data, params.matchId, selectedId]);

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const selectedMatch = useMemo(() => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null, [data?.matches, selectedId]);

  const rows = useMemo(() => {
    if (!data || !selectedMatch) return [];
    const members = data.profiles
      .filter((profile) => profile.role === 'manager' || profile.role === 'admin')
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'tr'));
    const teamsForMatch = data.teams.filter((team) => team.match_id === selectedMatch.id);
    const teamByUser: Record<string, FantasyTeam> = {};
    for (const team of teamsForMatch) teamByUser[team.user_id] = team;
    return members.map((profile) => {
      const team = teamByUser[profile.id] ?? null;
      const picks = team ? data.picks.filter((pick) => pick.fantasy_team_id === team.id).sort((a, b) => a.pick_order - b.pick_order) : [];
      const captain = picks.find((pick) => pick.is_captain) ?? null;
      const complete = picks.length === 7 && !!captain;
      return { profile, team, picks, captain, complete };
    });
  }, [data, selectedMatch]);

  const completeCount = rows.filter((row) => row.complete).length;
  const missingCount = rows.length - completeCount;
  const filteredRows = rows.filter((row) => (filter === 'all' ? true : filter === 'complete' ? row.complete : !row.complete));

  const filterOptions: Array<{ label: string; value: FilterKey; count: number }> = [
    { label: 'Tümü', value: 'all', count: rows.length },
    { label: 'Tamamlanan', value: 'complete', count: completeCount },
    { label: 'Eksik / Taslak', value: 'missing', count: missingCount },
  ];

  const header = (
    <StackHeader
      title="Fantasy Kadroları"
      subtitle={selectedMatch ? `${selectedMatch.week_number}. Hafta · ${formatDateTR(selectedMatch.match_date)}` : 'Tüm yöneticilerin kadroları'}
      fallback="/admin"
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Fantasy kadroları yükleniyor..." />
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
        <EmptyState icon="football-outline" title="Maç Bulunamadı" message="Kadroları görmek için önce Haftalık Maçlar bölümünden bir maç oluşturun." actionLabel="Haftalık Maçlara Git" onAction={() => router.push('/admin/maclar')} />
      </Screen>
    );
  }

  const status = selectedMatch.status;
  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const locked = ['rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled'].includes(status) && new Date(selectedMatch.roster_deadline).getTime() <= Date.now();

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
            <Chip key={match.id} label={`${match.week_number}. Hafta`} selected={match.id === selectedMatch.id} onPress={() => { setSelectedId(match.id); setExpanded({}); }} />
          ))}
        </ScrollView>

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" />
            <View style={{ flex: 1 }} />
            <Badge label={matchStatusLabel(status)} tone={matchStatusTone(status)} />
          </View>
          <Text style={styles.matchTitle} numberOfLines={2}>
            {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
          </Text>
          <Text style={type.small}>Kadro son tarihi: {formatDeadlineTR(selectedMatch.roster_deadline)}</Text>
          <Text style={type.small}>{locked ? 'Kadrolar kilitlendi; tamamlanan kadrolar tüm üyelere açık.' : 'Kadro penceresi açık; diğer üyelerin kadroları yalnızca yöneticiye açıktır.'}</Text>
        </Card>

        <View style={styles.statRow}>
          <StatTile label="Tamamlanan" value={String(completeCount)} hint={`${rows.length} üye içinde`} tone="green" icon="checkmark-circle-outline" style={{ flex: 1 }} />
          <StatTile label="Eksik / Taslak" value={String(missingCount)} hint="Puanlanmaz" tone={missingCount > 0 ? 'warning' : 'muted'} icon="alert-circle-outline" style={{ flex: 1 }} />
        </View>

        <Notice
          tone="info"
          icon="eye-outline"
          message="Bu ekran yönetici görünümüdür: kilit öncesi taslaklar dahil tüm kadrolar burada görünür. Üye ekranlarında kilit öncesi yalnızca kendi kadro görünür. Tam 7 futbolcu ve 1 kaptan içermeyen kadrolar o hafta puan kazanamaz."
        />

        <PillTabs options={filterOptions} value={filter} onChange={setFilter} />

        {filteredRows.length === 0 ? (
          <Card style={{ marginTop: spacing.xs }}>
            <Text style={[type.bodyMuted, { textAlign: 'center' }]}>{filter === 'complete' ? 'Bu filtrede tamamlanmış kadro yok.' : 'Bu filtrede eksik veya taslak kadro yok.'}</Text>
          </Card>
        ) : (
          <View style={{ marginTop: spacing.xs }}>
            {filteredRows.map(({ profile, team, picks, captain, complete }) => {
              const teamStatus = team ? team.status : 'none';
              const isOpen = !!expanded[profile.id];
              const captainPlayer = captain ? playersById[captain.player_id] : null;
              return (
                <Card key={profile.id} style={{ marginBottom: spacing.xs, borderColor: teamStatus === 'incomplete' || !complete ? 'rgba(245,200,76,0.35)' : colors.border }} padding={spacing.sm}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Avatar name={profile.full_name} uri={profile.avatar_url} size={42} highlight={teamStatus === 'locked'} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={type.h3} numberOfLines={1}>{profile.full_name}</Text>
                      <Text style={type.small} numberOfLines={1}>
                        {profile.role === 'admin' ? 'Yönetici · ' : ''}{profile.status === 'active' ? 'Aktif üye' : 'Devre dışı'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Badge label={teamStatusLabel(teamStatus)} tone={teamStatusTone(teamStatus)} size="sm" />
                      <Badge label={`${picks.length}/7 · ${captainPlayer ? `K: ${captainPlayer.short_name || captainPlayer.full_name}` : 'Kaptan yok'}`} tone={complete ? 'green' : 'warning'} size="sm" />
                    </View>
                  </View>

                  <View style={styles.actions}>
                    <Button
                      title={isOpen ? 'Kadroyu Gizle' : 'Kadroyu Gör'}
                      icon={isOpen ? 'chevron-up-outline' : 'chevron-down-outline'}
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      onPress={() => setExpanded((prev) => ({ ...prev, [profile.id]: !prev[profile.id] }))}
                    />
                    {!complete ? (
                      <Badge label={!team ? 'Kadro oluşturulmadı — 0 puan' : teamStatus === 'locked' ? 'Eksik kilitlendi — 0 puan' : 'Henüz tamamlanmadı'} tone="warning" size="sm" />
                    ) : null}
                  </View>

                  {isOpen ? (
                    picks.length === 0 ? (
                      <Text style={[type.small, { marginTop: spacing.xs }]}>Bu yönetici bu maç için kadro kaydetmedi. Otomatik doldurma yapılmaz; hafta için 0 puan alır.</Text>
                    ) : (
                      <View style={styles.picksGrid}>
                        {picks.map((pick) => {
                          const player = playersById[pick.player_id];
                          return (
                            <View key={pick.id ?? `${pick.player_id}-${pick.pick_order}`} style={[styles.pickTile, pick.is_captain && styles.pickTileCaptain]}>
                              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Text style={styles.pickJersey}>#{player?.jersey_number ?? '—'}</Text>
                                <View style={{ flex: 1 }} />
                                {pick.is_captain ? (
                                  <View style={styles.captainTag}>
                                    <Ionicons name="star" size={9} color={colors.bgDeep} />
                                    <Text style={styles.captainTagText}>KAPTAN</Text>
                                  </View>
                                ) : null}
                              </View>
                              <Text style={styles.pickName} numberOfLines={1}>{player?.full_name ?? 'Futbolcu'}</Text>
                              <Text style={styles.pickPos} numberOfLines={1}>{player ? positionLabel(player.position) : '—'}</Text>
                            </View>
                          );
                        })}
                      </View>
                    )
                  ) : null}
                </Card>
              );
            })}
          </View>
        )}

        {status === 'completed' ? (
          <Button title="Puanlama ve Yeniden Hesaplama" icon="calculator-outline" variant="goldOutline" onPress={() => router.push({ pathname: '/admin/puanlama', params: { matchId: selectedMatch.id } })} style={{ marginTop: spacing.sm }} />
        ) : null}
        {status === 'pending_approval' ? (
          <Button title="Maç Onayına Git" icon="checkmark-done-outline" onPress={() => router.push({ pathname: '/admin/onay', params: { matchId: selectedMatch.id } })} style={{ marginTop: spacing.sm }} />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  matchTitle: { ...type.h3, fontSize: 19, lineHeight: 25, marginTop: spacing.sm },
  statRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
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
  pickJersey: { fontFamily: font.displayBold, fontSize: 11, color: colors.goldSoft },
  pickName: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12.5, lineHeight: 17, color: colors.text, marginTop: 2 },
  pickPos: { fontFamily: font.body, fontSize: 10.5, lineHeight: 14, color: colors.muted },
  captainTag: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.gold, borderRadius: radius.pill, paddingHorizontal: 5, paddingVertical: 1 },
  captainTagText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 7, letterSpacing: 0.5, color: colors.bgDeep, marginLeft: 2 },
});
