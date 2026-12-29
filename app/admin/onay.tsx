import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  SectionTitle,
  StackHeader,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTimeTR, formatPoints, formatShortDateTimeTR } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyTeam, Match, Player, PlayerMatchStat } from '@/lib/types';

interface ApprovalData {
  matches: Match[];
  stats: PlayerMatchStat[];
  players: Player[];
  teams: FantasyTeam[];
}

async function loadApprovalData(): Promise<ApprovalData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, statsRes, playersRes, teamsRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').in('status', ['pending_approval', 'completed']).order('match_date', { ascending: false }),
    supabase.from('player_match_stats').select('*'),
    supabase.from('players').select('*'),
    supabase.from('fantasy_teams').select('id, match_id, user_id, status'),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  if (statsRes.error) throw statsRes.error;
  if (playersRes.error) throw playersRes.error;
  if (teamsRes.error) throw teamsRes.error;
  return {
    matches: (matchesRes.data ?? []) as Match[],
    stats: (statsRes.data ?? []) as PlayerMatchStat[],
    players: (playersRes.data ?? []) as Player[],
    teams: (teamsRes.data ?? []) as FantasyTeam[],
  };
}

export default function AdminApprovalScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const focusId = typeof params.matchId === 'string' ? params.matchId : null;
  const { data, loading, error, refreshing, refresh, stale } = useQuery<ApprovalData>('admin-approval', loadApprovalData);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const pending = useMemo(() => {
    const list = (data?.matches ?? []).filter((match) => match.status === 'pending_approval');
    return [...list].sort((a, b) => {
      if (focusId && a.id === focusId) return -1;
      if (focusId && b.id === focusId) return 1;
      return new Date(a.match_date).getTime() - new Date(b.match_date).getTime();
    });
  }, [data?.matches, focusId]);

  const recent = useMemo(() => (data?.matches ?? []).filter((match) => match.status === 'completed').slice(0, 5), [data?.matches]);

  const approve = (match: Match) => {
    const note = (notes[match.id] ?? '').trim();
    Alert.alert(
      'Maçı Onayla ve Yayınla',
      `${match.week_number}. hafta maçı onaylanacak. Fantasy puanları hesaplanır, haftalık ve sezon sıralamaları güncellenir, haftanın ödülleri belirlenir ve tüm aktif üyelere sonuç bildirimleri gönderilir. Bu işlem maçı “Tamamlandı” durumuna alır.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Onayla',
          onPress: async () => {
            setBusyId(match.id);
            try {
              const { data: result, error: rpcError } = await supabase.rpc('admin_approve_match', {
                p_match_id: match.id,
                p_note: note || null,
              });
              if (rpcError) throw rpcError;
              const totals = (result as { team_totals?: Record<string, number> } | null)?.team_totals ?? {};
              const count = Object.keys(totals).length;
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
              await refresh();
              Alert.alert(
                'Maç Onaylandı',
                `Puanlar hesaplandı ve sonuçlar yayınlandı. ${count} tamamlanmış kadronun puanı hesaplandı. Sıralamalar ve ödüller güncellendi, üyelere bildirim gönderildi.`,
                [
                  { text: 'Tamam' },
                  { text: 'Maç Merkezine Git', onPress: () => router.push({ pathname: '/(tabs)/mac-merkezi', params: { matchId: match.id } }) },
                ],
              );
            } catch (err) {
              Alert.alert('Onaylanamadı', getErrorMessage(err, 'Maç onaylanamadı. Lütfen tekrar deneyin.'));
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const header = <StackHeader title="Maç Onayı" subtitle="İstatistikleri doğrula, puanları yayınla" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Onay bekleyen maçlar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Onay ekranı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <Notice
          tone="info"
          icon="shield-checkmark-outline"
          title="Onay yansımaları"
          message="Onaylanan maçta puanlar otomatik hesaplanır, kaptan çarpanı uygulanır, sıralamalar ve ödüller güncellenir, sonuçlar yayınlanır. Onaylanan istatistikler sonradan değiştirilemez; puanlar gerekirse Puan Hesaplama ekranından yeniden hesaplanır."
        />

        {pending.length === 0 ? (
          <EmptyState
            icon="checkmark-done-circle-outline"
            title="Onay Bekleyen Maç Yok"
            message="İstatistikleri girilen maçlar “Onaya Gönder” ile buraya düşer. Onay bekleyen bir maç olduğunda inceleyip onaylayabilirsin."
            actionLabel="Haftalık Maçlara Git"
            onAction={() => router.push('/admin/maclar')}
          />
        ) : (
          pending.map((match) => {
            const teams = match.match_teams ?? [];
            const teamA = teams.find((team) => team.side === 'A');
            const teamB = teams.find((team) => team.side === 'B');
            const matchStats = data.stats.filter((stat) => stat.match_id === match.id && stat.participated);
            const statsA = matchStats.filter((stat) => stat.team_side === 'A');
            const statsB = matchStats.filter((stat) => stat.team_side === 'B');
            const goalsA = statsA.reduce((sum, stat) => sum + stat.goals, 0);
            const goalsB = statsB.reduce((sum, stat) => sum + stat.goals, 0);
            const assistsA = statsA.reduce((sum, stat) => sum + stat.assists, 0);
            const assistsB = statsB.reduce((sum, stat) => sum + stat.assists, 0);
            const scoreOk = teamA?.score === goalsA && teamB?.score === goalsB;
            const contributors = matchStats
              .filter((stat) => stat.goals > 0 || stat.assists > 0)
              .sort((a, b) => b.goals - a.goals || b.assists - a.assists);
            const completeTeams = data.teams.filter((team) => team.match_id === match.id && team.status === 'locked').length;
            const isFocus = focusId === match.id;
            const busy = busyId === match.id;

            return (
              <Card key={match.id} style={[styles.matchCard, isFocus && { borderColor: colors.gold }]} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Badge label={`${match.week_number}. Hafta`} tone="gold" />
                  <View style={{ flex: 1 }} />
                  <Badge label="Onay Bekliyor" tone="warning" />
                </View>
                <Text style={styles.matchTitle} numberOfLines={2}>
                  {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
                </Text>
                <Text style={[type.small, { marginTop: 2 }]}>{formatDateTimeTR(match.match_date)}</Text>
                {match.stats_submitted_at ? <Text style={type.small}>İstatistik gönderimi: {formatShortDateTimeTR(match.stats_submitted_at)}</Text> : null}

                <View style={styles.summaryGrid}>
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryTitle}>Takım A · {teamA?.name ?? '—'}</Text>
                    <Text style={styles.summaryValue}>{statsA.length} oyuncu · {goalsA} gol · {assistsA} asist</Text>
                  </View>
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryTitle}>Takım B · {teamB?.name ?? '—'}</Text>
                    <Text style={styles.summaryValue}>{statsB.length} oyuncu · {goalsB} gol · {assistsB} asist</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs }}>
                  <Badge label={scoreOk ? 'Skor ile goller uyumlu' : 'Skor ile goller uyuşmuyor'} tone={scoreOk ? 'green' : 'danger'} size="sm" />
                  <Badge label={`${completeTeams} tamamlanmış kadro`} tone={completeTeams > 0 ? 'info' : 'warning'} size="sm" />
                </View>
                {completeTeams === 0 ? (
                  <Text style={[type.small, { marginTop: spacing.xs, color: colors.warning }]}>
                    Bu maç için tamamlanmış kadro yok. Onaylarsan puanlar hesaplanır ancak tüm yöneticiler 0 puan alır ve ödüller oluşmaz.
                  </Text>
                ) : null}

                <View style={styles.contributors}>
                  <Text style={type.label}>GOL VE ASİST YAPANLAR</Text>
                  {contributors.length === 0 ? (
                    <Text style={[type.small, { marginTop: 4 }]}>Bu maçta gol veya asist kaydı yok (0 - 0).</Text>
                  ) : (
                    contributors.map((stat) => {
                      const player = playersById[stat.player_id];
                      return (
                        <View key={stat.player_id} style={styles.contributorRow}>
                          <Ionicons name="football-outline" size={13} color={colors.gold} />
                          <Text style={[type.body, { flex: 1, marginLeft: spacing.xs, fontSize: 13.5 }]} numberOfLines={1}>
                            {player?.full_name ?? 'Futbolcu'}{player?.jersey_number ? ` (#${player.jersey_number})` : ''}
                          </Text>
                          <Text style={[type.small, { color: colors.text }]}>
                            {stat.goals} gol · {stat.assists} asist · Takım {stat.team_side}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </View>

                <Input
                  label="Onay Notu (isteğe bağlı)"
                  value={notes[match.id] ?? ''}
                  onChangeText={(value) => setNotes((prev) => ({ ...prev, [match.id]: value }))}
                  placeholder="Örn. İstatistikler yönetici tarafından doğrulandı."
                  multiline
                  numberOfLines={2}
                  maxLength={1000}
                  containerStyle={{ marginTop: spacing.sm, marginBottom: 0 }}
                  inputStyle={{ minHeight: 60, textAlignVertical: 'top' }}
                  helper="Bu not maç kaydına ve işlem geçmişine eklenir."
                />

                <View style={styles.actions}>
                  <Button
                    title="Onayla ve Puanları Yayınla"
                    icon="checkmark-done-outline"
                    size="sm"
                    fullWidth={false}
                    onPress={() => approve(match)}
                    loading={busy}
                    disabled={busyId !== null}
                  />
                  <Button
                    title="İstatistikleri Düzenle"
                    icon="create-outline"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => router.push({ pathname: '/admin/istatistik', params: { matchId: match.id } })}
                    disabled={busyId !== null}
                  />
                  <Button
                    title="Kadroları Gör"
                    icon="people-outline"
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => router.push({ pathname: '/admin/kadrolar', params: { matchId: match.id } })}
                    disabled={busyId !== null}
                  />
                </View>
                {!scoreOk ? (
                  <Text style={[type.small, { color: colors.danger, marginTop: spacing.xs }]}>
                    Skor ile gol toplamları uyuşmadığı için onay sunucu tarafından reddedilebilir. Lütfen istatistikleri düzenleyip yeniden onaya gönderin.
                  </Text>
                ) : null}
              </Card>
            );
          })
        )}

        {recent.length > 0 ? (
          <>
            <SectionTitle title="Son Onaylanan Maçlar" subtitle="Yayınlanmış son sonuçlar" style={{ marginTop: spacing.sm }} />
            {recent.map((match) => {
              const teams = match.match_teams ?? [];
              const teamA = teams.find((team) => team.side === 'A');
              const teamB = teams.find((team) => team.side === 'B');
              return (
                <Card key={match.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm} onPress={() => router.push({ pathname: '/(tabs)/mac-merkezi', params: { matchId: match.id } })}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Badge label={`${match.week_number}. Hafta`} tone="gold" size="sm" />
                    <View style={{ flex: 1 }} />
                    <Badge label="Tamamlandı" tone="green" size="sm" />
                  </View>
                  <Text style={[type.h3, { marginTop: 4, fontSize: 15 }]}>
                    {teamA?.name ?? 'Takım A'} {teamA?.score ?? '—'} - {teamB?.score ?? '—'} {teamB?.name ?? 'Takım B'}
                  </Text>
                  <Text style={type.small}>
                    Onay: {match.approved_at ? formatShortDateTimeTR(match.approved_at) : '—'}
                    {match.approval_note ? ` · Not: ${match.approval_note}` : ''}
                  </Text>
                </Card>
              );
            })}
          </>
        ) : null}

        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.md, color: colors.dim, lineHeight: 18 }]}>
          Kaptan çarpanı 1,5x uygulanır. Beraberlikte galibiyet bonusu verilmez. Toplam yönetici puanları {formatPoints(0)} tabanından başlar ve onayla birlikte kesinleşir.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchCard: { marginBottom: spacing.sm },
  matchTitle: { ...type.h3, fontSize: 19, lineHeight: 25, marginTop: spacing.sm },
  summaryGrid: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  summaryCol: { flex: 1, backgroundColor: 'rgba(7,16,11,0.4)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, padding: spacing.xs },
  summaryTitle: { ...type.label, color: colors.goldSoft, marginBottom: 3 },
  summaryValue: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 12.5, lineHeight: 17, color: colors.text },
  contributors: { marginTop: spacing.sm, backgroundColor: 'rgba(7,16,11,0.3)', borderRadius: radius.md, padding: spacing.xs },
  contributorRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
